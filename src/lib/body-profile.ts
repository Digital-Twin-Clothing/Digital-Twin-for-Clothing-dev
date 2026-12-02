import { db } from "@/lib/db";
import type { Measurements } from "@/lib/fit";
import { fetchLiveAvatarProfile, userAvatarId } from "@/lib/tryon";

/** The user's saved measurements, or null if they have not entered any. */
export async function getMeasurements(userId: string): Promise<Measurements | null> {
  const [record] = await db.get(db.key(["BodyProfile", userId]));
  if (!record) return null;
  return {
    chestCm: record.chestCm ?? null,
    waistCm: record.waistCm ?? null,
    hipCm: record.hipCm ?? null,
    bodyType: record.bodyType === "female" || record.bodyType === "male" ? record.bodyType : null,
  };
}

/**
 * The measurements to size clothes with. By default these are the ones from the 3D body built from
 * the person's photos, so sizes always agree with the body on screen; with prefer "typed" the ones
 * the person typed in win and the 3D body only fills the empty ones.
 * Only a body really built from photos counts (not the stand-in), and if the 3D service is
 * down this is just the typed measurements.
 */
export async function getBodyMeasurements(userId: string, prefer: "typed" | "body" = "body"): Promise<Measurements | null> {
  const saved = await getMeasurements(userId);
  const live = await fetchLiveAvatarProfile(userAvatarId(userId));
  const photo = live?.reconstruction_mode === "camerahmr_smplx" ? live : undefined;
  if (!photo) return saved;
  const est = photo.estimated_cm ?? {};
  // "body": the sizes follow the 3D body being shown, so a typed number that disagrees with it cannot contradict what is on screen.
  const typed = prefer === "body" ? null : saved;
  return {
    chestCm: typed?.chestCm ?? est.chest_cm ?? photo.measurements_cm.chest,
    waistCm: typed?.waistCm ?? est.waist_cm ?? photo.measurements_cm.waist,
    hipCm: typed?.hipCm ?? est.hips_cm ?? photo.measurements_cm.hips,
    bodyType: saved?.bodyType ?? null,
  };
}

/** The height saved with the user's avatar photos, if any. */
export async function getHeightCm(userId: string): Promise<number | undefined> {
  const [record] = await db.get(db.key(["AvatarPhotos", userId]));
  return typeof record?.heightCm === "number" ? record.heightCm : undefined;
}

/** Used for the stand-in body when the user has not given a height. */
export const DEFAULT_HEIGHT_CM = 170;
