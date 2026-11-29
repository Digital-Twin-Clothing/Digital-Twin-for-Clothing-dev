import type { GarmentDims } from "@/lib/garment-chart";

/** Display order and names for garment measurements. Girths are shown all the way round. */
export const GARMENT_FIELDS: [keyof GarmentDims, string][] = [
  ["chest", "Chest (around)"],
  ["bodyLength", "Body length"],
  ["sleeveLength", "Sleeve length"],
  ["waist", "Waist"],
  ["hip", "Hips"],
  ["inseam", "Inseam"],
  ["rise", "Front rise"],
  ["legOpening", "Leg opening (around)"],
];

/** 26.75 -> 26¾″ */
export function formatInches(v: number): string {
  const whole = Math.floor(v);
  const frac = v - whole;
  const map: [number, string][] = [
    [0.125, "⅛"], [0.25, "¼"], [0.375, "⅜"], [0.5, "½"], [0.625, "⅝"], [0.75, "¾"], [0.875, "⅞"],
  ];
  const hit = map.find(([f]) => Math.abs(frac - f) < 0.01);
  if (frac < 0.01) return `${whole}″`;
  return hit ? `${whole}${hit[1]}″` : `${v.toFixed(1)}″`;
}
