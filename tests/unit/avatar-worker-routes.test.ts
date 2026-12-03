import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const state: { record: Record<string, unknown> | null } = { record: null };
  const tx = {
    run: vi.fn(),
    get: vi.fn(async () => [state.record]),
    save: vi.fn((entity: { data: Record<string, unknown> }) => {
      state.record = { ...state.record, ...entity.data };
    }),
    commit: vi.fn(),
    rollback: vi.fn(),
  };
  return {
    state,
    tx,
    auth: vi.fn(),
    worker: {
      submitTwinJob: vi.fn(),
      getTwinJob: vi.fn(),
      downloadTwinMesh: vi.fn(),
    },
    storage: {
      uploadObject: vi.fn(),
      readObject: vi.fn(),
    },
    db: {
      key: vi.fn((path: string[]) => path),
      get: vi.fn(async () => [state.record]),
      transaction: vi.fn(() => tx),
    },
  };
});

vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/db", () => ({ db: mocks.db }));
vi.mock("@/lib/twin-worker", () => mocks.worker);
vi.mock("@/lib/storage", () => mocks.storage);

import { POST as processAvatar } from "@/app/api/avatar-photos/process/route";
import { GET as getAvatarStatus } from "@/app/api/avatar-photos/status/route";
import { GET as getAvatarModel } from "@/app/api/avatar/model/route";

const JOB_ID = "a".repeat(32);
const photos = { front: "gs://bucket/front.jpg", back: "gs://bucket/back.jpg", left: "gs://bucket/left.jpg", right: "gs://bucket/right.jpg" };

beforeEach(() => {
  mocks.state.record = null;
  mocks.auth.mockReset().mockResolvedValue({ user: { id: "u1" } });
  mocks.tx.run.mockReset().mockResolvedValue(undefined);
  mocks.tx.get.mockReset().mockImplementation(async () => [mocks.state.record]);
  mocks.tx.save.mockReset().mockImplementation((entity) => {
    mocks.state.record = { ...mocks.state.record, ...entity.data };
  });
  mocks.tx.commit.mockReset().mockResolvedValue(undefined);
  mocks.tx.rollback.mockReset().mockResolvedValue(undefined);
  mocks.db.key.mockClear();
  mocks.db.get.mockReset().mockImplementation(async () => [mocks.state.record]);
  mocks.db.transaction.mockClear();
  mocks.worker.submitTwinJob.mockReset();
  mocks.worker.getTwinJob.mockReset();
  mocks.worker.downloadTwinMesh.mockReset();
  mocks.storage.uploadObject.mockReset();
  mocks.storage.readObject.mockReset();
});

describe("avatar worker API routes", () => {
  it("only starts processing when all photos and height are present", async () => {
    mocks.state.record = { status: "uploading", batch: "batch-1", photos, heightCm: 175 };

    const response = await processAvatar();

    expect(response.status).toBe(409);
    expect(mocks.worker.submitTwinJob).not.toHaveBeenCalled();
  });

  it("submits a complete batch once and reuses the saved worker job", async () => {
    mocks.state.record = { status: "uploaded", batch: "batch-1", photos, heightCm: 175 };
    mocks.worker.submitTwinJob.mockResolvedValue({ jobId: JOB_ID, status: "queued" });

    const first = await processAvatar();
    expect(first.status).toBe(202);
    expect(mocks.worker.submitTwinJob).toHaveBeenCalledWith(photos, 175, expect.any(String));

    const second = await processAvatar();
    expect(second.status).toBe(200);
    expect(mocks.worker.submitTwinJob).toHaveBeenCalledTimes(1);
  });

  it("reports a completed upload that has not been submitted to the worker yet", async () => {
    mocks.state.record = { status: "uploaded", twinStatus: "not_started", batch: "batch-1" };

    const response = await getAvatarStatus();

    expect(await response.json()).toEqual({ status: "uploaded" });
    expect(mocks.worker.getTwinJob).not.toHaveBeenCalled();
  });

  it("stores the generated GLB privately when the worker reports completion", async () => {
    mocks.state.record = {
      status: "uploaded",
      batch: "batch-1",
      twinJobId: JOB_ID,
      twinStatus: "processing",
      avatarGlbPath: null,
    };
    mocks.worker.getTwinJob.mockResolvedValue({ job_id: JOB_ID, status: "done" });
    mocks.worker.downloadTwinMesh.mockResolvedValue(Buffer.from("glb"));
    mocks.storage.uploadObject.mockResolvedValue("gs://bucket/avatars/u1/body.glb");

    const response = await getAvatarStatus();

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ready" });
    expect(mocks.storage.uploadObject).toHaveBeenCalledWith(
      "avatars/u1/body.glb",
      Buffer.from("glb"),
      "model/gltf-binary",
    );
    expect(mocks.state.record?.twinStatus).toBe("ready");
  });

  it("serves the avatar model only to the signed-in user", async () => {
    mocks.state.record = { avatarGlbPath: "gs://bucket/avatars/u1/body.glb" };
    mocks.storage.readObject.mockResolvedValue({
      data: Buffer.from("glb"),
      contentType: "model/gltf-binary",
    });

    const response = await getAvatarModel();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("model/gltf-binary");
    mocks.auth.mockResolvedValue(null);
    expect((await getAvatarModel()).status).toBe(401);
  });
});
