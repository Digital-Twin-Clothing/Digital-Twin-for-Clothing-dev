import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { uploadObject } from "@/lib/storage";
import { downloadTwinMesh, getTwinJob } from "@/lib/twin-worker";

async function persistStatus(
  key: ReturnType<typeof db.key>,
  jobId: string,
  status: string,
  updates: Record<string, unknown> = {},
) {
  const tx = db.transaction();
  await tx.run();
  try {
    const [record] = await tx.get(key);
    if (record?.twinJobId === jobId) {
      tx.save({ key, data: { ...record, twinStatus: status, ...updates } });
    }
    await tx.commit();
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }
}

export async function GET() {
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  try {
    const key = db.key(["AvatarPhotos", userId]);
    const [record] = await db.get(key);
    const jobId: unknown = record?.twinJobId;
    if (typeof jobId !== "string") {
      const savedStatus = typeof record?.twinStatus === "string" ? record.twinStatus : undefined;
      const status = savedStatus === "not_started" && record?.status === "uploaded" ? "uploaded" : savedStatus ?? "not_started";
      return NextResponse.json({
        status,
      });
    }

    const job = await getTwinJob(jobId);
    if (job.status === "done" && !record?.avatarGlbPath) {
      const mesh = await downloadTwinMesh(jobId);
      const avatarGlbPath = await uploadObject(`avatars/${userId}/body.glb`, mesh, "model/gltf-binary");
      await persistStatus(key, jobId, "ready", {
        avatarGlbPath,
        twinError: null,
        avatarUpdatedAt: new Date(),
      });
      return NextResponse.json({ status: "ready", modelUrl: `/api/avatar/model?v=${Date.now()}` });
    }

    if (job.status === "failed") {
      const message = job.error ?? job.body?.error ?? "Avatar processing failed. Please retry.";
      await persistStatus(key, jobId, "failed", { twinError: message });
      return NextResponse.json({ status: "failed", error: message });
    }

    const status = job.status === "done" ? "ready" : job.status;
    await persistStatus(key, jobId, status);
    return NextResponse.json({
      status,
      ...(status === "ready"
        ? { modelUrl: `/api/avatar/model?v=${record?.avatarUpdatedAt instanceof Date ? record.avatarUpdatedAt.getTime() : 0}` }
        : {}),
    });
  } catch (error) {
    console.error("Avatar status check failed:", error);
    return NextResponse.json({ error: "Could not check avatar processing status" }, { status: 503 });
  }
}
