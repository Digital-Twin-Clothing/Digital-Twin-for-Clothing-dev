import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ readObject: vi.fn() }));
vi.mock("@/lib/storage", () => ({ readObject: mocks.readObject }));

import { submitTwinJob } from "@/lib/twin-worker";

describe("submitTwinJob", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    mocks.readObject.mockReset();
  });

  it("starts all private photo reads concurrently before awaiting any result", async () => {
    vi.stubEnv("TWIN_WORKER_URL", "https://worker.example");
    vi.stubEnv("TWIN_WORKER_TOKEN", "test-token");

    let releaseReads!: () => void;
    const readsReleased = new Promise<void>((resolve) => {
      releaseReads = resolve;
    });
    let startedReads = 0;
    mocks.readObject.mockImplementation(async () => {
      startedReads += 1;
      await readsReleased;
      return { data: Buffer.from("photo"), contentType: "image/jpeg" };
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ job_id: "a".repeat(32), status: "queued" }), { status: 202 }),
      ),
    );

    const submission = submitTwinJob(
      { front: "front", back: "back", left: "left", right: "right" },
      175,
      "request-id",
    );
    await vi.waitFor(() => expect(startedReads).toBe(4));
    releaseReads();

    await expect(submission).resolves.toEqual({ jobId: "a".repeat(32), status: "queued" });
    expect(mocks.readObject).toHaveBeenCalledTimes(4);
  });
});
