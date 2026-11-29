import { db } from "@/lib/db";
import type { Measurements } from "@/lib/fit";

/** The user's saved measurements, or null if they have not entered any. */
export async function getMeasurements(userId: string): Promise<Measurements | null> {
  const [record] = await db.get(db.key(["BodyProfile", userId]));
  if (!record) return null;
  return { chestCm: record.chestCm ?? null, waistCm: record.waistCm ?? null, hipCm: record.hipCm ?? null };
}
