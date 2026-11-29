// Simple 3D garments for the try-on view. Each one is a generic shape for its
// clothing type (not the exact product), built around the mannequin's body layout
// and sized from the chosen size's chart measurements:
//   garment girth = the size's body measurement + the garment's ease (extra room).
// Where the garment would be smaller than the body it is drawn skin-tight and the
// fit is reported as tight.

import * as THREE from "three";
import type { ClothingType } from "@/lib/shop";
import type { Spec } from "@/lib/fit";
import type { GarmentDims } from "@/lib/garment-chart";
import type { ReplicaLook } from "@/lib/replicas";
import { DEPTH, lathe, placeArm, radiusAt, type BodyLayout, type Profile } from "@/lib/mannequin";

const CM_PER_INCH = 2.54;
/** How far fabric sits off the skin at its tightest, so it never disappears into the body. */
const SKIN_GAP = 1.035;

type Shape = {
  /** Extra room over the body measurement, in cm. Negative means stretchy and tight on purpose. */
  ease: number;
  torso?: { from: "crotch" | "hip" | "waist"; to: "waist" | "shoulder"; hem?: number };
  /** Sleeve length as a share of height (0 = none). */
  sleeve?: number;
  /** Leg hem height as a share of height. */
  legHem?: number;
  /** Skirt hem height as a share of height, and how much it flares. */
  skirt?: { hem: number; flare: number };
};

const SHAPES: Record<ClothingType, Shape> = {
  "T-Shirts": { ease: 10, torso: { from: "hip", to: "shoulder", hem: 0.49 }, sleeve: 0.11 },
  Shirts: { ease: 10, torso: { from: "hip", to: "shoulder", hem: 0.48 }, sleeve: 0.33 },
  Tops: { ease: 4, torso: { from: "waist", to: "shoulder", hem: 0.58 } },
  "Sweaters & Hoodies": { ease: 16, torso: { from: "hip", to: "shoulder", hem: 0.49 }, sleeve: 0.34 },
  Outerwear: { ease: 20, torso: { from: "hip", to: "shoulder", hem: 0.47 }, sleeve: 0.35 },
  Pants: { ease: 4, torso: { from: "crotch", to: "waist" }, legHem: 0.045 },
  Jeans: { ease: 3, torso: { from: "crotch", to: "waist" }, legHem: 0.045 },
  Shorts: { ease: 6, torso: { from: "crotch", to: "waist" }, legHem: 0.4 },
  Leggings: { ease: -4, torso: { from: "crotch", to: "waist" }, legHem: 0.05 },
  Dresses: { ease: 6, torso: { from: "hip", to: "shoulder" }, skirt: { hem: 0.3, flare: 1.25 } },
  "Sets & Jumpsuits": { ease: 6, torso: { from: "crotch", to: "shoulder" }, legHem: 0.045, sleeve: 0.11 },
};

export type GarmentInput = {
  type: ClothingType;
  color: string;
  /** The chosen size's body measurements in inches (top of range); missing values fall back to the body. */
  spec: Spec;
  /** The garment's own measurements for the chosen size, when the store published them. Used as-is, no ease added. */
  actual?: GarmentDims;
  /** Product photos for a calibrated 3D replica (used by the realistic body only). */
  look?: ReplicaLook | null;
};

const M_PER_INCH = 0.0254;

/** Scale of the garment over the body at each landmark: >1 is room, 1 means it hugs. */
export function garmentScales(layout: BodyLayout, input: GarmentInput) {
  const ease = SHAPES[input.type].ease / 100;
  const scale = (bodyGirth: number, sizeInches: number | undefined, garmentInches: number | undefined) => {
    const target =
      garmentInches !== undefined
        ? garmentInches * M_PER_INCH // the real garment: already includes its room
        : (sizeInches !== undefined ? (sizeInches * CM_PER_INCH) / 100 : bodyGirth) + ease;
    return Math.max(SKIN_GAP, target / bodyGirth);
  };
  return {
    chest: scale(layout.chest, input.spec.chest, input.actual?.chest),
    waist: scale(layout.waist, input.spec.waist, input.actual?.waist),
    hip: scale(layout.hip, input.spec.hip, input.actual?.hip),
  };
}

/** Linear blend of the landmark scales by height on the torso. */
function scaleAt(layout: BodyLayout, s: ReturnType<typeof garmentScales>, y: number): number {
  const { hip, waist, chest } = layout.y;
  if (y <= hip) return s.hip;
  if (y <= waist) return s.hip + ((s.waist - s.hip) * (y - hip)) / (waist - hip);
  if (y <= chest) return s.waist + ((s.chest - s.waist) * (y - waist)) / (chest - waist);
  return s.chest;
}

function material(color: string) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
}

/**
 * Samples a body profile between two heights, scaled outwards. Includes every
 * corner of the body's outline so the fabric never cuts inside the body.
 */
function tube(profile: Profile, from: number, to: number, scaleOf: (y: number) => number, steps = 14): Profile {
  const ys = new Set<number>();
  for (let i = 0; i <= steps; i++) ys.add(from + ((to - from) * i) / steps);
  for (const [, y] of profile) if (y > from && y < to) ys.add(y);
  return [...ys].sort((a, b) => a - b).map((y) => [radiusAt(profile, y) * scaleOf(y), y]);
}

export function buildGarment(layout: BodyLayout, input: GarmentInput): THREE.Group {
  const shape = SHAPES[input.type];
  const s = garmentScales(layout, input);
  const mat = material(input.color);
  const { H, y } = layout;
  const group = new THREE.Group();
  group.name = "garment";

  if (shape.torso) {
    let bottom = shape.torso.hem !== undefined ? shape.torso.hem * H : y[shape.torso.from] + (shape.torso.from === "crotch" ? 0.002 * H : 0);
    // Real body length is measured from the top of the shoulder by the neck.
    if (shape.torso.to === "shoulder" && !shape.skirt && input.actual?.bodyLength) {
      bottom = clamp(y.neck - input.actual.bodyLength * M_PER_INCH, 0.3 * H, y.chest - 0.05 * H);
    }
    const top = shape.torso.to === "shoulder" ? y.shoulder : y.waist + 0.01 * H;
    // Tops hang straight down from the chest instead of following the waist in.
    const boxy = !!shape.sleeve || input.type === "Outerwear";
    const scaleOf = (yy: number) => scaleAt(layout, s, yy);
    let points = tube(layout.torso, bottom, top, scaleOf);
    if (boxy) {
      const chestR = radiusAt(layout.torso, y.chest) * s.chest;
      points = points.map(([r, yy]) => [yy < y.chest ? Math.max(r, chestR * 0.96) : r, yy]);
    }
    if (shape.torso.to === "shoulder") points.push([layout.neckR * 1.9, y.neck]); // neckline
    if (shape.torso.from === "crotch") points.unshift([0, y.crotch - 0.01 * H]); // close the seat, just below the body
    const torso = lathe(points, mat);
    torso.scale.set(1, 1, DEPTH);
    torso.name = "garment-torso";
    group.add(torso);
  }

  if (shape.skirt) {
    const hem = shape.skirt.hem * H;
    const hipR = radiusAt(layout.torso, y.hip) * s.hip;
    const skirt = lathe(
      [
        [hipR * shape.skirt.flare, hem],
        [hipR * 1.08, (hem + y.hip) / 2],
        [hipR, y.hip],
        [radiusAt(layout.torso, y.hip + 0.03 * H) * scaleAt(layout, s, y.hip + 0.03 * H), y.hip + 0.03 * H],
      ],
      mat,
    );
    skirt.scale.set(1, 1, DEPTH);
    skirt.name = "garment-skirt";
    group.add(skirt);
  }

  if (shape.legHem !== undefined) {
    const top = 0.505 * H;
    // Long trousers stop at the ankle (they rest on the shoe), however long the inseam is.
    const hem = input.actual?.inseam
      ? clamp(y.crotch - input.actual.inseam * M_PER_INCH, y.ankle + 0.005 * H, 0.45 * H)
      : shape.legHem * H;
    const legScale = Math.max(SKIN_GAP, Math.min(s.hip, 1.6));
    // With a real leg opening, taper from the thigh down to that opening.
    let hemScale = legScale;
    if (input.actual?.legOpening) {
      const openingR = (input.actual.legOpening * M_PER_INCH) / (2 * Math.PI);
      hemScale = clamp(openingR / Math.max(radiusAt(layout.leg, hem), 0.01 * H), SKIN_GAP, 2.5);
    }
    const legScaleAt = (yy: number) => hemScale + ((legScale - hemScale) * (yy - hem)) / (top - hem);
    for (const side of [-1, 1]) {
      const leg = lathe(tube(layout.leg, hem, top, legScaleAt), mat);
      leg.position.x = side * layout.legX;
      leg.name = side < 0 ? "garment-leg-right" : "garment-leg-left";
      group.add(leg);
    }
  }

  if (shape.sleeve) {
    // Real sleeve length is measured from the centre back of the neck, so take off the shoulder.
    const length = input.actual?.sleeveLength
      ? clamp(input.actual.sleeveLength * M_PER_INCH - layout.armX, 0.04 * H, 0.42 * H)
      : shape.sleeve * H;
    const sleeveScale = Math.max(SKIN_GAP, Math.min(s.chest * 1.05, 1.7));
    for (const side of [-1, 1]) {
      const points = tube(layout.arm, -length, 0, () => sleeveScale);
      points.push([radiusAt(layout.arm, 0.012 * H) * sleeveScale, 0.012 * H]);
      const sleeve = lathe(points, mat);
      placeArm(sleeve, layout, side);
      sleeve.name = side < 0 ? "garment-sleeve-right" : "garment-sleeve-left";
      group.add(sleeve);
    }
  }

  return group;
}

/** Common colour words in product names and colour options, to a display colour. */
const COLORS: [RegExp, string][] = [
  [/black|onyx|jet|charcoal black/i, "#1d1d1f"],
  [/charcoal|graphite|asphalt|slate/i, "#3c3f44"],
  [/grey|gray|heather|marl|silver|stone/i, "#9a9a9e"],
  [/white|ivory|cream|off-white|ecru|bone|natural/i, "#eeebe4"],
  [/navy|midnight|indigo|dark blue/i, "#1f2a44"],
  [/denim|blue|cobalt|sky|teal|aqua/i, "#4a6fa5"],
  [/green|olive|khaki|sage|forest|moss|army|mint/i, "#5b6b45"],
  [/brown|chocolate|coffee|mocha|espresso|tobacco|rust|camel|tan|sand|beige|taupe|oat/i, "#8b6e52"],
  [/red|burgundy|wine|maroon|cherry|brick/i, "#8e2a2f"],
  [/pink|rose|blush|fuchsia|magenta|mauve/i, "#d89aa8"],
  [/purple|lilac|lavender|violet|plum/i, "#7b5a92"],
  [/yellow|mustard|gold|lemon/i, "#d8b245"],
  [/orange|coral|peach|apricot/i, "#d77a45"],
];

/** Picks a garment colour from the colour option or the product name; neutral if nothing matches. */
export function garmentColor(product: { title: string; colors: string[] }, colorName?: string | null): string {
  for (const text of [colorName ?? "", ...product.colors.slice(0, 1), product.title]) {
    for (const [re, hex] of COLORS) if (re.test(text)) return hex;
  }
  return "#5c6470";
}

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}
