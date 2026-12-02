import { db } from "@/lib/db";
import { readObject } from "@/lib/storage";
import type { AvatarMeasurements, AvatarProfile } from "@/types/tryon";

export function tryonApiBaseUrl(): string {
  return (process.env.TRYON_API_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
}

export function userAvatarId(userId: string): string {
  const safe = userId.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "user";
  return safe.startsWith("user_") ? safe : `user_${safe}`;
}

export interface StoredAvatarState {
  avatarId: string;
  /**
   * ready: the 3D body exists. building: Niya's service is still making it (poll again).
   * error: it couldn't be built from these photos (see error). pending: the 3D service is unreachable.
   */
  avatarStatus: "ready" | "building" | "pending" | "error";
  /** Why the 3D model could not be built from the photos (for example "no person found in the left photo"). */
  error?: string;
  measurementsCm?: AvatarMeasurements;
  reconstructionMode?: string;
  /** When the running build began (ms since 1970), so pages can show how long it has been going. */
  startedAt?: number;
}

/** A build that has been "building" for longer than this is no longer assumed to be running. */
const BUILD_GIVE_UP_MS = 45 * 60 * 1000;

/** What tryon-service says about a build (POST /avatars/reconstruct and GET /avatars/{id}/build). */
type BuildResponse = {
  avatar_id?: string;
  build_status?: "none" | "queued" | "processing" | "ready" | "failed";
  error?: string;
  measurements_cm?: AvatarMeasurements;
  reconstruction_mode?: string;
};

async function saveAvatarState(userId: string, state: StoredAvatarState): Promise<void> {
  const key = db.key(["AvatarPhotos", userId]);
  const [record] = await db.get(key);
  if (!record) return;
  await db
    .save({
      key,
      data: {
        ...record,
        avatarId: state.avatarId,
        avatarStatus: state.avatarStatus,
        avatarError: state.error ?? null,
        avatarBuildStartedAt: state.avatarStatus === "building" ? (state.startedAt ?? Date.now()) : null,
        ...(state.measurementsCm ? { measurementsCm: state.measurementsCm } : {}),
        ...(state.reconstructionMode ? { reconstructionMode: state.reconstructionMode } : {}),
        avatarUpdatedAt: new Date(),
      },
    })
    .catch(() => {});
}

/** The build state saved with the person's photos: what we last knew, even if the 3D service is unreachable now. */
async function readSavedBuild(userId: string): Promise<{ status?: string; startedAt?: number }> {
  try {
    const [record] = await db.get(db.key(["AvatarPhotos", userId]));
    const startedAt = typeof record?.avatarBuildStartedAt === "number" ? record.avatarBuildStartedAt : undefined;
    return { status: record?.avatarStatus, startedAt };
  } catch {
    return {};
  }
}

function toState(avatarId: string, data: BuildResponse): StoredAvatarState {
  switch (data.build_status) {
    case "ready":
      return {
        avatarId,
        avatarStatus: "ready",
        measurementsCm: data.measurements_cm,
        reconstructionMode: data.reconstruction_mode,
      };
    case "queued":
    case "processing":
      return { avatarId, avatarStatus: "building" };
    case "failed":
      return { avatarId, avatarStatus: "error", error: data.error ?? "We couldn't build a 3D model from these photos." };
    default:
      return { avatarId, avatarStatus: "pending" };
  }
}

/**
 * Asks the 3D service to start building the signed-in user's 3D body from their
 * 4 uploaded photos + height. Returns straight away: "building" means poll
 * checkAvatarBuild. A build already running is never restarted; a failed one only
 * restarts with retry (the user asked, or uploaded new photos).
 * Non-fatal when the 3D service is unreachable ("pending").
 */
export async function reconstructUserAvatar(
  userId: string,
  { retry = false }: { retry?: boolean } = {},
): Promise<StoredAvatarState | null> {
  if (process.env.VITEST) return null;

  const key = db.key(["AvatarPhotos", userId]);
  const [record] = await db.get(key);
  if (!record || record.status !== "uploaded" || typeof record.heightCm !== "number") {
    return null;
  }

  const avatarId = userAvatarId(userId);
  const photoMap: Record<string, string> = {};
  const slots = ["front", "back", "left", "right"] as const;

  let state: StoredAvatarState;
  try {
    await Promise.all(
      slots.map(async (slot) => {
        const path = record.photos?.[slot];
        if (!path) return;
        const { data, contentType } = await readObject(path);
        photoMap[slot] = `data:${contentType};base64,${data.toString("base64")}`;
      }),
    );

    const res = await fetch(`${tryonApiBaseUrl()}/api/v1/avatars/reconstruct`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ avatar_id: avatarId, height_cm: record.heightCm, photos: photoMap, retry }),
      signal: AbortSignal.timeout(60000),
    });
    if (res.status === 422) {
      // The photos themselves are the problem (a photo missing, wrong type...): tell the user.
      const detail = ((await res.json().catch(() => ({}))) as { detail?: unknown }).detail;
      state = {
        avatarId,
        avatarStatus: "error",
        error: typeof detail === "string" ? detail : "We couldn't build a 3D model from these photos.",
      };
    } else if (!res.ok) {
      throw new Error(`3D service returned ${res.status}`);
    } else {
      state = toState(avatarId, (await res.json()) as BuildResponse);
    }
  } catch (err) {
    console.warn("3D avatar reconstruction deferred:", err);
    state = { avatarId, avatarStatus: "pending" };
  }
  if (state.avatarStatus === "building") {
    // A build that was already running keeps its start time; a new one (or a retry) starts now.
    const saved = await readSavedBuild(userId);
    state.startedAt = !retry && saved.status === "building" && saved.startedAt ? saved.startedAt : Date.now();
  }
  await saveAvatarState(userId, state);
  return state;
}

/** How the signed-in user's 3D body build is going (see reconstructUserAvatar). */
export async function checkAvatarBuild(userId: string): Promise<StoredAvatarState> {
  const avatarId = userAvatarId(userId);
  try {
    const res = await fetch(`${tryonApiBaseUrl()}/api/v1/avatars/${encodeURIComponent(avatarId)}/build`, {
      cache: "no-store",
      signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) throw new Error(`3D service returned ${res.status}`);
    const state = toState(avatarId, (await res.json()) as BuildResponse);
    if (state.avatarStatus === "ready" && !state.measurementsCm) {
      const profile = await fetchLiveAvatarProfile(avatarId);
      state.measurementsCm = profile?.measurements_cm;
      state.reconstructionMode = profile?.reconstruction_mode;
    }
    if (state.avatarStatus === "building") {
      const saved = await readSavedBuild(userId);
      state.startedAt = saved.status === "building" && saved.startedAt ? saved.startedAt : Date.now();
      if (saved.status !== "building") await saveAvatarState(userId, state);
    } else {
      await saveAvatarState(userId, state);
    }
    return state;
  } catch (err) {
    console.warn("3D avatar build check failed:", err);
    // The 3D service may just be busy or restarting. If a build was running when we last heard,
    // say so (an older body must not look like the finished result).
    const saved = await readSavedBuild(userId);
    if (saved.status === "building" && saved.startedAt && Date.now() - saved.startedAt < BUILD_GIVE_UP_MS) {
      return { avatarId, avatarStatus: "building", startedAt: saved.startedAt };
    }
    return { avatarId, avatarStatus: "pending" };
  }
}

/** Checks if the user already has a live avatar registered on the 3D service. */
export async function fetchLiveAvatarProfile(avatarId: string): Promise<AvatarProfile | null> {
  try {
    const res = await fetch(`${tryonApiBaseUrl()}/api/v1/avatars/${encodeURIComponent(avatarId)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    return (await res.json()) as AvatarProfile;
  } catch {
    return null;
  }
}

/** Deletes a user's generated 3D avatar and cached garment fits on tryon-service. */
export async function deleteUserAvatarMesh(userId: string): Promise<void> {
  if (process.env.VITEST) return;
  try {
    const avatarId = userAvatarId(userId);
    await fetch(`${tryonApiBaseUrl()}/api/v1/avatars/${encodeURIComponent(avatarId)}`, {
      method: "DELETE",
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // Best-effort cleanup when the 3D service is offline.
  }
}
