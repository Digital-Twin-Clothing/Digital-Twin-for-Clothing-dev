// Size recommendation: compares the user's body measurements with a product's sizes.
//
// Sizes are matched in one of three ways, and the result says which:
//   "garment":  the store published measurements of the garment itself (best); the
//               body is compared with the garment, allowing the room that type of
//               clothing normally has
//   "label":    the size itself is a measurement (waist 32, or Taylor Stitch "M - 40" = 40" chest)
//   "standard": a typical US body-measurement chart, NOT the brand's own chart
// Body-chart values are the TOP of each size's range, in inches.

import type { ClothingType } from "@/lib/shop";
import type { GarmentChart, GarmentDims } from "@/lib/garment-chart";

export type Measurements = {
  chestCm?: number | null;
  waistCm?: number | null;
  hipCm?: number | null;
  /** Body shape for the 3D body; not used for sizing. */
  bodyType?: "female" | "male" | null;
};
export type Dim = "chest" | "waist" | "hip";
export type Spec = Partial<Record<Dim, number>>;

export type Source = "garment" | "label" | "standard";

/** What the fit logic needs to know about a product. */
export type FitProduct = {
  type: ClothingType;
  gender: "men" | "women" | null;
  sizes: string[];
  garment?: GarmentChart | null;
};

export type FitResult =
  | { kind: "recommended"; size: string; source: Source; notes: string[] }
  | { kind: "too-small"; source: Source; largest: string } // the largest size in stock is too small
  | { kind: "need"; missing: Dim[] } // the user has not entered these measurements
  | { kind: "unsupported" }; // no chart for this item (one size, unknown gender, unusual labels)

const CM_PER_INCH = 2.54;
/** A measurement up to this far over a size's top still fits (measuring is not exact). */
const TOLERANCE_IN = 0.5;

const WOMEN: Record<string, Spec> = {
  XXS: { chest: 31, waist: 24, hip: 34 },
  XS: { chest: 32, waist: 25, hip: 35 },
  S: { chest: 34, waist: 27, hip: 37 },
  M: { chest: 36, waist: 29, hip: 39 },
  L: { chest: 39, waist: 32, hip: 42 },
  XL: { chest: 42, waist: 35, hip: 45 },
  XXL: { chest: 45, waist: 38, hip: 48 },
  XXXL: { chest: 48, waist: 41, hip: 51 },
  "1X": { chest: 44, waist: 37, hip: 47 },
  "2X": { chest: 47, waist: 40, hip: 50 },
  "3X": { chest: 50, waist: 43, hip: 53 },
};

const MEN: Record<string, Spec> = {
  XXS: { chest: 33, waist: 27 },
  XS: { chest: 35, waist: 29 },
  S: { chest: 38, waist: 31 },
  M: { chest: 41, waist: 34 },
  L: { chest: 44, waist: 37 },
  XL: { chest: 47, waist: 40 },
  XXL: { chest: 50, waist: 43 },
  XXXL: { chest: 53, waist: 46 },
};

/** US juniors' numeric sizes (Fashion Nova women's jeans). */
const JUNIORS: Record<string, Spec> = {
  "00": { waist: 24, hip: 34 },
  "0": { waist: 25, hip: 35 },
  "1": { waist: 26, hip: 36 },
  "3": { waist: 27, hip: 37 },
  "5": { waist: 28, hip: 38 },
  "7": { waist: 29, hip: 39 },
  "9": { waist: 30.5, hip: 40.5 },
  "11": { waist: 32, hip: 42 },
  "13": { waist: 33.5, hip: 43.5 },
  "15": { waist: 35, hip: 45 },
};

const TOPS: ClothingType[] = ["T-Shirts", "Shirts", "Tops", "Sweaters & Hoodies", "Outerwear"];
const BOTTOMS: ClothingType[] = ["Pants", "Jeans", "Shorts", "Leggings"];

function relevantDims(type: ClothingType): Dim[] {
  if (TOPS.includes(type)) return ["chest"];
  if (BOTTOMS.includes(type)) return ["waist", "hip"];
  return ["chest", "waist", "hip"]; // dresses, sets, jumpsuits
}

/** "Extra Extra Large", "2XL", "xl" -> "XXL" / "XL"; anything else is returned unchanged. */
export function normalizeLetter(label: string): string {
  const s = label.trim().toUpperCase();
  const words = /^((?:EXTRA\s+)*)(SMALL|MEDIUM|LARGE)$/.exec(s);
  if (words) {
    const extras = (words[1].match(/EXTRA/g) ?? []).length;
    if (words[2] === "MEDIUM") return "M";
    return "X".repeat(extras) + (words[2] === "SMALL" ? "S" : "L");
  }
  const n = /^([2-3])XL$/.exec(s);
  if (n) return "X".repeat(Number(n[1])) + "L";
  return s;
}

/** Works out one size label's measurements, or null if we have no chart for it. */
function resolve(label: string, gender: "men" | "women"): { spec: Spec; source: "label" | "standard" } | null {
  const raw = label.trim();
  // Taylor Stitch: "M - 40" means a 40" chest.
  const chest = /^([A-Z]+)\s*-\s*(\d{2})$/i.exec(raw);
  if (chest) {
    const base = (gender === "women" ? WOMEN : MEN)[normalizeLetter(chest[1])] ?? {};
    return { spec: { ...base, chest: Number(chest[2]) }, source: "label" };
  }
  if (gender === "women" && JUNIORS[raw]) return { spec: JUNIORS[raw], source: "standard" };
  // A two-digit number from 24 to 50 is a waist size in inches.
  if (/^\d{2}$/.test(raw) && Number(raw) >= 24 && Number(raw) <= 50) {
    return { spec: { waist: Number(raw) }, source: "label" };
  }
  const letter = normalizeLetter(raw);
  const chart = gender === "women" ? WOMEN : MEN;
  if (chart[letter]) return { spec: chart[letter], source: "standard" };
  return null;
}

const DIM_WORD: Record<Dim, string> = { chest: "chest", waist: "waist", hip: "hips" };

export function recommendSize(product: FitProduct, m: Measurements): FitResult {
  const byGarment = recommendByGarment(product, m);
  if (byGarment) return byGarment;
  if (!product.gender) return { kind: "unsupported" };
  const gender = product.gender;

  const candidates = product.sizes
    .map((size) => ({ size, ...resolve(size, gender) }))
    .filter((c): c is { size: string; spec: Spec; source: "label" | "standard" } => !!c.spec);
  if (candidates.length === 0) return { kind: "unsupported" };

  // Only compare measurements that this item cares about AND every size has a value for.
  const dims = relevantDims(product.type).filter((d) => candidates.every((c) => c.spec[d] !== undefined));
  if (dims.length === 0) {
    // e.g. a top sold in waist sizes: fall back to whatever the sizes describe.
    const any = (["chest", "waist", "hip"] as Dim[]).filter((d) => candidates.every((c) => c.spec[d] !== undefined));
    if (any.length === 0) return { kind: "unsupported" };
    dims.push(...any);
  }

  const inches: Partial<Record<Dim, number>> = {
    chest: m.chestCm ? m.chestCm / CM_PER_INCH : undefined,
    waist: m.waistCm ? m.waistCm / CM_PER_INCH : undefined,
    hip: m.hipCm ? m.hipCm / CM_PER_INCH : undefined,
  };
  const missing = dims.filter((d) => inches[d] === undefined);
  if (missing.length) return { kind: "need", missing };

  const source = candidates.every((c) => c.source === "label") ? "label" : "standard";
  const sorted = [...candidates].sort((a, b) => dims.reduce((t, d) => t + a.spec[d]! - b.spec[d]!, 0));

  const index = sorted.findIndex((c) => dims.every((d) => inches[d]! <= c.spec[d]! + TOLERANCE_IN));
  if (index === -1) return { kind: "too-small", source, largest: sorted[sorted.length - 1].size };

  const chosen = sorted[index];
  const smaller = sorted[index - 1];
  const notes: string[] = [];
  for (const d of dims) {
    const value = inches[d]!;
    if (value > chosen.spec[d]! - 0.75) notes.push(`May be snug at the ${DIM_WORD[d]}.`);
    else if (smaller && value <= smaller.spec[d]!) notes.push(`May be roomy at the ${DIM_WORD[d]}.`);
  }
  if (!smaller && dims.every((d) => inches[d]! < chosen.spec[d]! - 3)) {
    notes.push("This is the smallest size in stock, so it may be loose.");
  }
  return { kind: "recommended", size: chosen.size, source, notes };
}

export type Verdict = "tight" | "snug" | "good" | "roomy";

export type SizeFit = {
  source: Source;
  /** Body-chart values for the size (inches), when sized from a body chart. */
  spec: Spec;
  /** The garment's own measurements for the size, when the store published them. */
  garment?: GarmentDims;
  verdicts: { dim: Dim; verdict: Verdict }[];
};

/** How one particular size fits, measurement by measurement. Null if we have no chart for it. */
export function fitOfSize(product: FitProduct, size: string, m: Measurements): SizeFit | null {
  const measured = garmentFor(product, size);
  if (measured) {
    const compared = relevantDims(product.type).filter((d) => measured[d] !== undefined);
    const body = inchesOf(m);
    const verdicts = compared.flatMap((dim) =>
      body[dim] === undefined ? [] : [{ dim, verdict: garmentVerdict(product.type, dim, measured[dim]! - body[dim]!) }],
    );
    if (compared.length) return { source: "garment", spec: {}, garment: measured, verdicts };
  }
  if (!product.gender) return null;
  const r = resolve(size, product.gender);
  if (!r) return null;
  const dims = relevantDims(product.type).filter((d) => r.spec[d] !== undefined);
  const use = dims.length ? dims : (["chest", "waist", "hip"] as Dim[]).filter((d) => r.spec[d] !== undefined);
  const value = (d: Dim) => {
    const cm = d === "chest" ? m.chestCm : d === "waist" ? m.waistCm : m.hipCm;
    return typeof cm === "number" ? cm / CM_PER_INCH : undefined;
  };
  const verdicts = use.flatMap((dim) => {
    const v = value(dim);
    if (v === undefined) return [];
    const top = r.spec[dim]!;
    const verdict: Verdict =
      v > top + TOLERANCE_IN ? "tight" : v > top - 0.75 ? "snug" : v < top - 2.5 ? "roomy" : "good";
    return [{ dim, verdict }];
  });
  return { source: r.source, spec: r.spec, verdicts };
}

export const DIM_WORDS = DIM_WORD;

// ---- Sizing from the garment's own measurements ----

/** The room (garment minus body, inches) a garment of this type normally has at the chest. */
const IDEAL_CHEST_EASE: Partial<Record<ClothingType, number>> = {
  "T-Shirts": 4,
  Shirts: 4,
  Tops: 2,
  "Sweaters & Hoodies": 6,
  Outerwear: 8,
  Dresses: 3,
  "Sets & Jumpsuits": 4,
};

/** Below `tight` it is too small; below `snug` close; above `roomy` loose. Inches of room. */
function easeBands(type: ClothingType, dim: Dim) {
  if (dim === "chest") {
    const ideal = IDEAL_CHEST_EASE[type] ?? 4;
    return { tight: 0, snug: Math.max(0.5, ideal - 1.5), roomy: ideal + 4 };
  }
  // A pants waist size is the body waist it is made for, so zero room is normal.
  if (dim === "waist") return { tight: -0.75, snug: 0, roomy: 3 };
  return { tight: 0, snug: 1.5, roomy: 6 };
}

function garmentVerdict(type: ClothingType, dim: Dim, room: number): Verdict {
  const b = easeBands(type, dim);
  return room < b.tight ? "tight" : room < b.snug ? "snug" : room > b.roomy ? "roomy" : "good";
}

function inchesOf(m: Measurements): Partial<Record<Dim, number>> {
  return {
    chest: m.chestCm ? m.chestCm / CM_PER_INCH : undefined,
    waist: m.waistCm ? m.waistCm / CM_PER_INCH : undefined,
    hip: m.hipCm ? m.hipCm / CM_PER_INCH : undefined,
  };
}

function garmentFor(product: FitProduct, size: string): GarmentDims | undefined {
  return product.garment?.[size] ?? product.garment?.[normalizeLetter(size)];
}

/** Recommends from garment measurements, or returns null so the body charts are used instead. */
function recommendByGarment(product: FitProduct, m: Measurements): FitResult | null {
  const candidates = product.sizes.flatMap((size) => {
    const dims = garmentFor(product, size);
    return dims ? [{ size, dims }] : [];
  });
  if (candidates.length === 0) return null;
  const dims = relevantDims(product.type).filter((d) => candidates.every((c) => c.dims[d] !== undefined));
  if (dims.length === 0) return null;

  const body = inchesOf(m);
  const missing = dims.filter((d) => body[d] === undefined);
  if (missing.length) return { kind: "need", missing };

  const sorted = [...candidates].sort((a, b) => dims.reduce((t, d) => t + a.dims[d]! - b.dims[d]!, 0));
  const rated = sorted.map((c) => ({
    ...c,
    verdicts: dims.map((d) => ({ dim: d, verdict: garmentVerdict(product.type, d, c.dims[d]! - body[d]!) })),
  }));
  const comfortable = rated.find((c) => c.verdicts.every((v) => v.verdict === "good" || v.verdict === "roomy"));
  const chosen = comfortable ?? rated.find((c) => c.verdicts.every((v) => v.verdict !== "tight"));
  if (!chosen) return { kind: "too-small", source: "garment", largest: rated[rated.length - 1].size };

  const notes = chosen.verdicts.flatMap(({ dim, verdict }) =>
    verdict === "snug"
      ? [`May be snug at the ${DIM_WORD[dim]}.`]
      : verdict === "roomy"
        ? [`May be roomy at the ${DIM_WORD[dim]}.`]
        : [],
  );
  return { kind: "recommended", size: chosen.size, source: "garment", notes };
}
