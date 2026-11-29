// Body measurements the user enters on their profile, stored in centimetres.
// Kept in their own Datastore kind (BodyProfile, keyed by user id) so that
// uploading new avatar photos does not wipe them.

import type { Measurements } from "@/lib/fit";

export const LIMITS_CM = {
  chestCm: [60, 180],
  waistCm: [45, 170],
  hipCm: [60, 180],
} as const;

export type MeasurementKey = keyof typeof LIMITS_CM;
export const MEASUREMENT_KEYS = Object.keys(LIMITS_CM) as MeasurementKey[];

/**
 * Checks a submitted set of measurements. Each one is optional (null or
 * missing clears it). Returns the cleaned values, or an error message.
 */
export function parseMeasurements(input: unknown): { ok: true; value: Measurements } | { ok: false; error: string } {
  if (typeof input !== "object" || input === null) return { ok: false, error: "Invalid measurements" };
  const value: Measurements = {};
  for (const key of MEASUREMENT_KEYS) {
    const raw = (input as Record<string, unknown>)[key];
    if (raw === undefined || raw === null || raw === "") {
      value[key] = null;
      continue;
    }
    const [min, max] = LIMITS_CM[key];
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw < min || raw > max) {
      const word = key === "chestCm" ? "Chest" : key === "waistCm" ? "Waist" : "Hips";
      return { ok: false, error: `${word} must be between ${min} and ${max} cm` };
    }
    value[key] = Math.round(raw * 10) / 10;
  }
  const bodyType = (input as Record<string, unknown>).bodyType;
  if (bodyType === undefined || bodyType === null || bodyType === "") value.bodyType = null;
  else if (bodyType === "female" || bodyType === "male") value.bodyType = bodyType;
  else return { ok: false, error: "Body type must be female or male" };
  return { ok: true, value };
}

export function hasAnyMeasurement(m: Measurements | null | undefined): boolean {
  return !!m && MEASUREMENT_KEYS.some((k) => typeof m[k] === "number");
}
