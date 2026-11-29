import { db } from "@/lib/db";
import type { Measurements } from "@/lib/fit";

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

/** The height saved with the user's avatar photos, if any. */
export async function getHeightCm(userId: string): Promise<number | undefined> {
  const [record] = await db.get(db.key(["AvatarPhotos", userId]));
  return typeof record?.heightCm === "number" ? record.heightCm : undefined;
}

/** Used for the stand-in body when the user has not given a height. */
export const DEFAULT_HEIGHT_CM = 170;
