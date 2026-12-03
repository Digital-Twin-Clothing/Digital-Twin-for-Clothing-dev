import { readObject } from "@/lib/storage";

const SLOTS = ["front", "back", "left", "right"] as const;
const EXTENSIONS: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

export type TwinJobStatus = "queued" | "processing" | "done" | "failed";

export interface TwinWorkerJob {
  job_id: string;
  status: TwinJobStatus;
  error?: string | null;
  body?: { error?: string };
}

function workerConfig() {
  const baseUrl = process.env.TWIN_WORKER_URL?.replace(/\/$/, "");
  const token = process.env.TWIN_WORKER_TOKEN;
  if (!baseUrl || !token) throw new Error("Avatar worker is not configured");
  return { baseUrl, token };
}

async function workerResponse(path: string, init: RequestInit = {}): Promise<Response> {
  const { baseUrl, token } = workerConfig();
  return fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      ...init.headers,
      Authorization: `Bearer ${token}`,
    },
    cache: "no-store",
  });
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(`Avatar worker returned an invalid response (${response.status})`);
  }
  if (!response.ok) {
    const detail =
      typeof value === "object" && value !== null && "detail" in value && typeof value.detail === "string"
        ? value.detail
        : `Avatar worker request failed (${response.status})`;
    throw new Error(detail);
  }
  if (typeof value !== "object" || value === null) {
    throw new Error("Avatar worker returned an invalid response");
  }
  return value as Record<string, unknown>;
}

export async function submitTwinJob(
  photos: Record<string, string>,
  heightCm: number,
  requestId: string,
): Promise<{ jobId: string; status: TwinJobStatus }> {
  const form = new FormData();
  form.set("height_cm", String(heightCm));

  const photoObjects = await Promise.all(
    SLOTS.map(async (slot) => {
      const path = photos[slot];
      if (!path) throw new Error(`Missing ${slot} avatar photo`);
      return { slot, ...(await readObject(path)) };
    }),
  );

  for (const { slot, data, contentType } of photoObjects) {
    const extension = EXTENSIONS[contentType];
    if (!extension) throw new Error(`Unsupported ${slot} photo type`);
    const photo = new Blob([Uint8Array.from(data)], { type: contentType });
    form.set(slot, photo, `${slot}${extension}`);
  }

  const response = await workerResponse("/twins", {
    method: "POST",
    headers: { "Idempotency-Key": requestId },
    body: form,
    signal: AbortSignal.timeout(90_000),
  });
  const body = await readJson(response);
  if (typeof body.job_id !== "string" || !/^[0-9a-f]{32}$/.test(body.job_id)) {
    throw new Error("Avatar worker returned an invalid job id");
  }
  if (body.status !== "queued" && body.status !== "processing" && body.status !== "done" && body.status !== "failed") {
    throw new Error("Avatar worker returned an invalid job status");
  }
  return { jobId: body.job_id, status: body.status };
}

export async function getTwinJob(jobId: string): Promise<TwinWorkerJob> {
  if (!/^[0-9a-f]{32}$/.test(jobId)) throw new Error("Invalid avatar job id");
  const body = await readJson(await workerResponse(`/twins/${jobId}`));
  if (
    body.job_id !== jobId ||
    (body.status !== "queued" && body.status !== "processing" && body.status !== "done" && body.status !== "failed")
  ) {
    throw new Error("Avatar worker returned an invalid job status");
  }
  return body as unknown as TwinWorkerJob;
}

export async function downloadTwinMesh(jobId: string): Promise<Buffer> {
  if (!/^[0-9a-f]{32}$/.test(jobId)) throw new Error("Invalid avatar job id");
  const response = await workerResponse(`/twins/${jobId}/body.glb`);
  if (!response.ok) {
    throw new Error(`Avatar worker could not return the model (${response.status})`);
  }
  return Buffer.from(await response.arrayBuffer());
}
