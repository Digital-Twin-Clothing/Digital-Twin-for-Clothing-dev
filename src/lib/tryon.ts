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
  avatarStatus: "ready" | "pending" | "error";
  /** Why the 3D model could not be built from the photos (for example "no person found in the left photo"). */
  error?: string;
  measurementsCm?: AvatarMeasurements;
  reconstructionMode?: string;
  glbPath?: string;
}

/**
 * Reads the signed-in user's uploaded 4 photos + heightCm from storage/db
 * and asks the Python 3D service to reconstruct & register their 3D twin.
 * Non-fatal when the 3D service is unreachable (marks avatarStatus: "pending").
 */
export async function reconstructUserAvatar(
  userId: string,
  { timeoutMs = 25000 }: { timeoutMs?: number } = {},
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
      body: JSON.stringify({
        avatar_id: avatarId,
        height_cm: record.heightCm,
        photos: photoMap,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 422) {
      // The photos themselves are the problem (no person found, a photo missing...): tell the user.
      const detail = ((await res.json().catch(() => ({}))) as { detail?: unknown }).detail;
      const error = typeof detail === "string" ? detail : "We couldn't build a 3D model from these photos.";
      await db.save({ key, data: { ...record, avatarId, avatarStatus: "error", avatarError: error } }).catch(() => {});
      return { avatarId, avatarStatus: "error", error };
    }
    if (!res.ok) {
      throw new Error(`3D service returned ${res.status}`);
    }

    const profile = (await res.json()) as AvatarProfile;
    const state: StoredAvatarState = {
      avatarId: profile.avatar_id,
      avatarStatus: "ready",
      measurementsCm: profile.measurements_cm,
      reconstructionMode: profile.reconstruction_mode,
      glbPath: profile.files?.glb,
    };

    await db.save({
      key,
      data: {
        ...record,
        avatarId: state.avatarId,
        avatarStatus: state.avatarStatus,
        measurementsCm: state.measurementsCm,
        reconstructionMode: state.reconstructionMode,
        avatarGlbPath: state.glbPath,
        avatarUpdatedAt: new Date(),
      },
    });
    return state;
  } catch (err) {
    console.warn("3D avatar reconstruction deferred:", err);
    await db
      .save({
        key,
        data: {
          ...record,
          avatarId,
          avatarStatus: "pending",
        },
      })
      .catch(() => {});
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
