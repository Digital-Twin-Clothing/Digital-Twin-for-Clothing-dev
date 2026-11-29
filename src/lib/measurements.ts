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

/**
 * Measurements that are allowed but unusual together, usually a typo or the wrong
 * unit (the form shows these as warnings; saving is still allowed).
 */
export function measurementWarnings(m: Measurements): string[] {
  const out: string[] = [];
  const { chestCm: c, waistCm: w, hipCm: h } = m;
  if (typeof h === "number" && typeof w === "number" && h < w - 10) {
    out.push("Your hips are much smaller than your waist. Measure hips around the fullest part of your seat.");
  }
  if (typeof c === "number" && typeof w === "number" && c < w - 15) {
    out.push("Your chest is much smaller than your waist. Measure around the fullest part of your chest.");
  }
  if (typeof c === "number" && typeof w === "number" && c > w + 45) {
    out.push("Your chest is a lot bigger than your waist. Check the unit (inches or cm) and the numbers.");
  }
  if (typeof h === "number" && typeof w === "number" && h > w + 55) {
    out.push("Your hips are a lot bigger than your waist. Check the unit (inches or cm) and the numbers.");
  }
  return out;
}

/** The measurements a size recommendation for this kind of clothing is based on. */
export function measurementsUsedFor(type: string, m: Measurements): { label: string; cm: number }[] {
  const tops = ["T-Shirts", "Shirts", "Tops", "Sweaters & Hoodies", "Outerwear"];
  const bottoms = ["Pants", "Jeans", "Shorts", "Leggings"];
  const keys: [keyof Measurements, string][] = tops.includes(type)
    ? [["chestCm", "chest"]]
    : bottoms.includes(type)
      ? [["waistCm", "waist"], ["hipCm", "hips"]]
      : [["chestCm", "chest"], ["waistCm", "waist"], ["hipCm", "hips"]];
  return keys.flatMap(([k, label]) => (typeof m[k] === "number" ? [{ label, cm: m[k] as number }] : []));
}
