import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { submitTwinJob } from "@/lib/twin-worker";

const SLOTS = ["front", "back", "left", "right"] as const;

async function saveWorkerState(
  key: ReturnType<typeof db.key>,
  batch: string,
  requestId: string,
  updates: Record<string, unknown>,
) {
  const tx = db.transaction();
  await tx.run();
  try {
    const [current] = await tx.get(key);
    if (current?.batch === batch && current?.twinRequestId === requestId) {
      tx.save({ key, data: { ...current, ...updates } });
    }
    await tx.commit();
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }
}

export async function POST() {
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const key = db.key(["AvatarPhotos", userId]);
  const tx = db.transaction();
  await tx.run();
  let record: Record<string, unknown> | undefined;
  let requestId: string;
  let batch: string;
  try {
    const [stored] = await tx.get(key);
    record = stored as Record<string, unknown> | undefined;
    if (record?.status !== "uploaded" || typeof record.batch !== "string") {
      await tx.rollback();
      return NextResponse.json({ error: "Upload all four photos first." }, { status: 409 });
    }
    batch = record.batch;
    const photos = record.photos as Record<string, string> | undefined;
    if (!photos || !SLOTS.every((slot) => typeof photos[slot] === "string")) {
      await tx.rollback();
      return NextResponse.json({ error: "Upload all four photos first." }, { status: 409 });
    }
    if (typeof record.heightCm !== "number") {
      await tx.rollback();
      return NextResponse.json({ error: "Your height is missing. Upload the photos again." }, { status: 409 });
    }

    const sameBatch = record.twinBatch === batch;
    const currentStatus = sameBatch ? record.twinStatus : undefined;
    const existingJobId = sameBatch && typeof record.twinJobId === "string" ? record.twinJobId : undefined;
    if (existingJobId && currentStatus !== "failed") {
      await tx.rollback();
      return NextResponse.json({ jobId: existingJobId, status: currentStatus ?? "queued" });
    }

    requestId =
      sameBatch && currentStatus === "submitting" && typeof record.twinRequestId === "string"
        ? record.twinRequestId
        : randomUUID();
    tx.save({
      key,
      data: {
        ...record,
        twinBatch: batch,
        twinRequestId: requestId,
        twinJobId: null,
        twinStatus: "submitting",
        twinError: null,
        avatarGlbPath: null,
      },
    });
    await tx.commit();
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }

  let job: Awaited<ReturnType<typeof submitTwinJob>>;
  try {
    const photos = record.photos as Record<string, string>;
    const heightCm = record.heightCm as number;
    job = await submitTwinJob(photos, heightCm, requestId);
  } catch (error) {
    console.error("Could not submit avatar job:", error);
    const message = error instanceof Error ? error.message : "Could not start avatar processing";
    await saveWorkerState(key, batch, requestId, { twinStatus: "failed", twinError: message });
    return NextResponse.json({ error: "Could not start avatar processing. Please retry." }, { status: 503 });
  }

  await saveWorkerState(key, batch, requestId, {
    twinJobId: job.jobId,
    twinStatus: job.status,
    twinError: null,
  });
  return NextResponse.json({ jobId: job.jobId, status: job.status }, { status: 202 });
}
