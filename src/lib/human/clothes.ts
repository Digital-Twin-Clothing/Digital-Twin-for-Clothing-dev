// Realistic body + garment meshes for the try-on, built on the shaped MakeHuman body.
//
// Garments are cut from MakeHuman's "tights" shell (a smooth body suit that follows
// every body shape) and its "skirt" shell:
//   * which part of the shell: by body part (torso, arms, legs) and the garment's real
//     lengths (body length, sleeve length, inseam) when the store published them
//   * how loose: each vertex is pushed out along its normal by the garment's room over
//     the body (its real chest / waist / leg-opening measurements when known); loose tops
//     hang straight down from the chest instead of following the waist in
// The body wears plain underwear wherever no garment covers it, like a store mannequin.

import * as THREE from "three";
import type { ClothingType } from "@/lib/shop";
import type { Spec } from "@/lib/fit";
import type { GarmentDims } from "@/lib/garment-chart";
import type { HumanAsset } from "./asset";
import type { HumanShape, Sex } from "./shape";
import type { PhotoMap } from "@/lib/replicas";

export type OutfitGarment = {
  type: ClothingType;
  color: string;
  /** Size-chart body measurements (inches) for the chosen size, used when there is no garment data. */
  spec: Spec;
  /** The store's measurements of the real garment for the chosen size (inches). */
  actual?: GarmentDims;
  /** Product photos to wrap onto the garment (a calibrated replica), already loaded. */
  photos?: GarmentPhotos;
};

/** Moves a photo coordinate onto the garment if it falls on the photo's background. */
export type PhotoSnap = (u: number, v: number) => [number, number];

export type GarmentPhotos = {
  front: { texture: THREE.Texture; map: PhotoMap; snap?: PhotoSnap };
  back?: { texture: THREE.Texture; map: PhotoMap; snap?: PhotoSnap };
  /** A fabric close-up, tiled wherever there is no photo. */
  fabric?: { texture: THREE.Texture; repeatCm: number };
  hood?: boolean;
  collar?: boolean;
};

const M_PER_INCH = 0.0254;
/** Fabric never sits closer to the skin than this (metres). */
const GAP = 0.004;
const SKIN = "#d8cfc5";
const UNDERWEAR = "#b9b0a6";

type Kind = "top" | "bottom" | "dress" | "set";
const KIND: Record<ClothingType, Kind> = {
  "T-Shirts": "top",
  Shirts: "top",
  Tops: "top",
  "Sweaters & Hoodies": "top",
  Outerwear: "top",
  Pants: "bottom",
  Jeans: "bottom",
  Shorts: "bottom",
  Leggings: "bottom",
  Dresses: "dress",
  "Sets & Jumpsuits": "set",
};

/** Typical room over the body (cm of circumference) when the store gives no measurement. */
const DEFAULT_EASE_CM: Record<ClothingType, { chest: number; waist: number; hip: number }> = {
  "T-Shirts": { chest: 10, waist: 12, hip: 10 },
  Shirts: { chest: 10, waist: 12, hip: 10 },
  Tops: { chest: 4, waist: 4, hip: 4 },
  "Sweaters & Hoodies": { chest: 16, waist: 18, hip: 14 },
  Outerwear: { chest: 20, waist: 22, hip: 18 },
  Pants: { chest: 0, waist: 2, hip: 8 },
  Jeans: { chest: 0, waist: 2, hip: 5 },
  Shorts: { chest: 0, waist: 2, hip: 10 },
  Leggings: { chest: 0, waist: 0, hip: 0 },
  Dresses: { chest: 6, waist: 8, hip: 10 },
  "Sets & Jumpsuits": { chest: 8, waist: 8, hip: 8 },
};

/** Default lengths (as a share of height) when the store gives none. */
const DEFAULT_LENGTH: Record<ClothingType, { hem?: number; sleeve?: number; legHem?: number }> = {
  "T-Shirts": { hem: 0.5, sleeve: 0.11 },
  Shirts: { hem: 0.48, sleeve: 0.34 },
  Tops: { hem: 0.58, sleeve: 0 },
  "Sweaters & Hoodies": { hem: 0.5, sleeve: 0.34 },
  Outerwear: { hem: 0.47, sleeve: 0.35 },
  Pants: { legHem: 0.045 },
  Jeans: { legHem: 0.045 },
  Shorts: { legHem: 0.4 },
  Leggings: { legHem: 0.05 },
  Dresses: { hem: 0.3, sleeve: 0 },
  "Sets & Jumpsuits": { sleeve: 0.11, legHem: 0.045 },
};

function partIndex(asset: HumanAsset) {
  const n = (name: string) => asset.partNames.indexOf(name);
  return {
    torso: n("torso"),
    arms: new Set([n("upperarm-l"), n("upperarm-r"), n("lowerarm-l"), n("lowerarm-r")]),
    legs: new Set([n("upperleg-l"), n("upperleg-r"), n("lowerleg-l"), n("lowerleg-r")]),
    left: new Set([n("upperarm-l"), n("lowerarm-l"), n("hand-l"), n("upperleg-l"), n("lowerleg-l"), n("foot-l")]),
  };
}

/** Area-weighted vertex normals for a triangle list. */
function vertexNormals(pos: Float32Array, tris: Uint16Array): Float32Array {
  const n = new Float32Array(pos.length);
  for (let i = 0; i < tris.length; i += 3) {
    const [a, b, c] = [tris[i] * 3, tris[i + 1] * 3, tris[i + 2] * 3];
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const o of [a, b, c]) {
      n[o] += nx;
      n[o + 1] += ny;
      n[o + 2] += nz;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l;
    n[i + 1] /= l;
    n[i + 2] /= l;
  }
  return n;
}

/** A mesh made of the given triangles, keeping only the vertices they use. */
function meshFrom(pos: Float32Array, tris: number[], material: THREE.Material, name: string): THREE.Mesh {
  const remap = new Map<number, number>();
  const outPos: number[] = [];
  const outIdx: number[] = [];
  for (const v of tris) {
    let k = remap.get(v);
    if (k === undefined) {
      k = remap.size;
      remap.set(v, k);
      outPos.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
    }
    outIdx.push(k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(outPos, 3));
  g.setIndex(outIdx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material);
  mesh.name = name;
  return mesh;
}

function fabric(color: string) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.9,
    metalness: 0,
    sheen: 0.6,
    sheenRoughness: 0.8,
    sheenColor: new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.3),
    side: THREE.DoubleSide,
  });
}

/** Distance of each arm vertex from its shoulder, measured along the arm. */
function alongArm(asset: HumanAsset, shape: HumanShape, v: number, left: boolean): number {
  const p = shape.positions;
  const s = shape.joint(left ? "l-shoulder" : "r-shoulder");
  const h = shape.joint(left ? "l-hand" : "r-hand");
  const dir = [h[0] - s[0], h[1] - s[1], h[2] - s[2]];
  const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  return ((p[v * 3] - s[0]) * dir[0] + (p[v * 3 + 1] - s[1]) * dir[1] + (p[v * 3 + 2] - s[2]) * dir[2]) / len;
}

type Plan = {
  kind: Kind;
  /** Torso hem height for tops (m). */
  hemY?: number;
  /** Sleeve length from the shoulder joint (m); 0 for none. */
  sleeve?: number;
  /** Leg hem height (m). */
  legHemY?: number;
  /** Room over the body, as an outward offset (m). */
  chestOff: number;
  waistOff: number;
  hipOff: number;
  /** Offset at the trouser hem from the real leg opening (m), if known. */
  legOpening?: number;
};

function plan(shape: HumanShape, g: OutfitGarment): Plan {
  const H = shape.heightCm / 100;
  const L = shape.levels;
  const kind = KIND[g.type];
  const ease = DEFAULT_EASE_CM[g.type];
  const def = DEFAULT_LENGTH[g.type];
  const a = g.actual ?? {};

  // Garment girth (cm): the real garment's, else the size chart's body measurement + typical room.
  const girth = (real: number | undefined, chart: number | undefined, body: number, room: number) =>
    real !== undefined ? real * 2.54 : (chart !== undefined ? chart * 2.54 : body) + room;
  const off = (garmentCm: number, bodyCm: number) => Math.max(GAP, (garmentCm - bodyCm) / 100 / (2 * Math.PI) + GAP);

  const shoulderToNeck = Math.abs(shape.joint("l-shoulder")[0]);
  return {
    kind,
    hemY:
      kind === "top" || kind === "set"
        ? a.bodyLength
          ? Math.min(L.chest - 0.08, Math.max(L.crotch - 0.15, L.neck + 0.03 - a.bodyLength * M_PER_INCH))
          : (def.hem ?? 0.5) * H
        : kind === "dress"
          ? (a.bodyLength ? L.neck + 0.03 - a.bodyLength * M_PER_INCH : (def.hem ?? 0.3) * H)
          : undefined,
    sleeve: a.sleeveLength
      ? Math.max(0.04, a.sleeveLength * M_PER_INCH - shoulderToNeck)
      : (def.sleeve ?? 0) * H,
    legHemY:
      kind === "bottom" || kind === "set"
        ? a.inseam
          ? Math.max(L.ankle + 0.02, L.crotch - a.inseam * M_PER_INCH)
          : (def.legHem ?? 0.045) * H
        : undefined,
    chestOff: off(girth(a.chest, g.spec.chest, shape.girthsCm.chest, ease.chest), shape.girthsCm.chest),
    waistOff: off(girth(a.waist, g.spec.waist, shape.girthsCm.waist, ease.waist), shape.girthsCm.waist),
    hipOff: off(girth(a.hip, g.spec.hip, shape.girthsCm.hip, ease.hip), shape.girthsCm.hip),
    legOpening: a.legOpening ? a.legOpening * 2.54 : undefined,
  };
}

/** Builds the garment from the tights shell (and the skirt shell for dresses). */
export function buildGarmentMesh(asset: HumanAsset, shape: HumanShape, g: OutfitGarment): THREE.Group {
  const P = plan(shape, g);
  const L = shape.levels;
  const parts = partIndex(asset);
  const src = shape.positions;
  const tris = asset.meshes.tights;
  const normals = vertexNormals(src, tris);
  const pos = new Float32Array(src); // garment positions, offset below

  const include = new Map<number, boolean>();
  const offset = new Map<number, number>();
  const isTop = P.kind === "top" || P.kind === "set" || P.kind === "dress";
  const isBottom = P.kind === "bottom" || P.kind === "set";

  const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));
  const torsoOffset = (y: number) => {
    if (y >= L.chest) return lerp(P.chestOff, GAP * 2, (y - L.chest) / Math.max(0.01, L.neck - L.chest)); // eases in towards the neck
    if (y >= L.waist) return lerp(P.waistOff, P.chestOff, (y - L.waist) / (L.chest - L.waist));
    return lerp(P.hipOff, P.waistOff, (y - L.hip) / (L.waist - L.hip));
  };

  for (let k = 0; k < tris.length; k++) {
    const v = tris[k];
    if (include.has(v)) continue;
    const part = asset.parts[v];
    const y = src[v * 3 + 1];
    let inc = false;
    let off = GAP;
    if (part === parts.torso) {
      if (isTop && y >= (P.kind === "dress" ? L.waist - 0.02 : P.hemY!)) {
        inc = true;
        off = torsoOffset(y);
      }
      if (isBottom && y <= L.waist + 0.03) {
        inc = true;
        off = Math.max(off, torsoOffset(Math.min(y, L.waist)));
      }
    } else if (parts.arms.has(part) && isTop && P.sleeve) {
      const t = alongArm(asset, shape, v, parts.left.has(part));
      if (t <= P.sleeve) {
        inc = true;
        off = lerp(GAP + (P.chestOff - GAP) * 0.55, GAP + (P.chestOff - GAP) * 0.35, t / Math.max(P.sleeve, 0.05));
      }
    } else if (parts.legs.has(part) && P.kind === "top" && y >= P.hemY! && P.hemY! < L.crotch + 0.03) {
      // A long top (jacket, long hoodie) covers the thighs down to its hem.
      inc = true;
      off = P.hipOff;
    } else if (parts.legs.has(part) && isBottom && y >= P.legHemY!) {
      inc = true;
      const t = (L.crotch - y) / Math.max(0.05, L.crotch - P.legHemY!); // 0 at the crotch, 1 at the hem
      off = lerp(P.hipOff * 0.9, legHemOffset(asset, shape, P, parts), t);
    }
    include.set(v, inc);
    if (inc) offset.set(v, off);
  }

  for (const [v, d] of offset) {
    for (let c = 0; c < 3; c++) pos[v * 3 + c] = src[v * 3 + c] + normals[v * 3 + c] * d;
  }

  // Loose tops hang straight down from the chest instead of following the waist in.
  if (isTop && P.chestOff > 0.012) {
    const hangs = (v: number) => asset.parts[v] === parts.torso || (P.kind === "top" && parts.legs.has(asset.parts[v]));
    hangFromChest(pos, offset, hangs, L.chest, P.hemY ?? L.hip);
  }
  // Loose fabric smooths over the body's detail instead of hugging it.
  smoothLoose(pos, src, normals, tris, offset);
  if (g.photos?.hood) addHood(asset, shape, pos, normals, offset, parts.torso);
  if (g.photos?.collar) addCollar(asset, shape, pos, normals, offset, parts.torso);
  // Gentle horizontal folds on loose fabric.
  addFolds(pos, normals, offset, (v) => (asset.parts[v] === parts.torso ? P.chestOff : P.hipOff));

  const faces: number[] = [];
  for (let i = 0; i < tris.length; i += 3) {
    if (include.get(tris[i]) && include.get(tris[i + 1]) && include.get(tris[i + 2])) faces.push(tris[i], tris[i + 1], tris[i + 2]);
  }

  const group = new THREE.Group();
  group.name = "garment";
  const material = fabric(g.color);
  if (g.photos) {
    for (const mesh of photoMeshes(asset, shape, P, g, pos, src, faces, parts)) group.add(mesh);
  } else {
    group.add(meshFrom(pos, faces, material, "garment-main"));
  }

  if (P.kind === "dress") group.add(skirtMesh(asset, shape, P, material));
  return group;
}

/** Outward offset at the trouser hem, from the real leg opening when known. */
function legHemOffset(asset: HumanAsset, shape: HumanShape, P: Plan, parts: ReturnType<typeof partIndex>): number {
  if (!P.legOpening) return Math.max(GAP, P.hipOff * 0.6);
  // Circumference of the leg shell at the hem: average distance from the leg's centre.
  const p = shape.positions;
  const tris = asset.meshes.tights;
  const left = [...parts.left].filter((x) => parts.legs.has(x));
  const ring: number[][] = [];
  const seen = new Set<number>();
  for (const v of tris) {
    if (seen.has(v) || !left.includes(asset.parts[v])) continue;
    seen.add(v);
    if (Math.abs(p[v * 3 + 1] - P.legHemY!) < 0.015) ring.push([p[v * 3], p[v * 3 + 2]]);
  }
  if (ring.length < 4) return Math.max(GAP, P.hipOff * 0.6);
  const cx = ring.reduce((t, q) => t + q[0], 0) / ring.length;
  const cz = ring.reduce((t, q) => t + q[1], 0) / ring.length;
  const r = ring.reduce((t, q) => t + Math.hypot(q[0] - cx, q[1] - cz), 0) / ring.length;
  return Math.max(GAP, P.legOpening / 100 / (2 * Math.PI) - r);
}

function hangFromChest(pos: Float32Array, offset: Map<number, number>, hangs: (v: number) => boolean, chestY: number, hemY: number) {
  const BINS = 48;
  const ids = [...offset.keys()].filter(hangs);
  // Centre of the torso at chest height, and the chest's outline by angle.
  const ring = ids.filter((v) => Math.abs(pos[v * 3 + 1] - chestY) < 0.03);
  if (ring.length < 8) return;
  const cx = 0;
  const cz = ring.reduce((t, v) => t + pos[v * 3 + 2], 0) / ring.length;
  const reach = new Float32Array(BINS);
  const bin = (x: number, z: number) => Math.floor(((Math.atan2(z - cz, x - cx) + Math.PI) / (2 * Math.PI)) * BINS) % BINS;
  for (const v of ring) {
    const x = pos[v * 3], z = pos[v * 3 + 2];
    const b = bin(x, z);
    reach[b] = Math.max(reach[b], Math.hypot(x - cx, z - cz));
  }
  for (let b = 0; b < BINS; b++) if (!reach[b]) reach[b] = Math.max(reach[(b + BINS - 1) % BINS], reach[(b + 1) % BINS]);
  for (const v of ids) {
    const y = pos[v * 3 + 1];
    if (y >= chestY) continue;
    const x = pos[v * 3], z = pos[v * 3 + 2];
    const r = Math.hypot(x - cx, z - cz);
    const taper = 1 - 0.04 * Math.min(1, (chestY - y) / Math.max(0.05, chestY - hemY));
    const want = reach[bin(x, z)] * taper;
    if (r < want && r > 1e-6) {
      pos[v * 3] = cx + ((x - cx) * want) / r;
      pos[v * 3 + 2] = cz + ((z - cz) * want) / r;
    }
  }
}

/**
 * A few rounds of neighbour averaging on loose parts of the garment (the looser, the
 * more), then pushes anything that sank too close back out to keep it off the skin.
 */
function smoothLoose(pos: Float32Array, src: Float32Array, normals: Float32Array, tris: Uint16Array, offset: Map<number, number>) {
  const neighbours = new Map<number, Set<number>>();
  for (let i = 0; i < tris.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = tris[i + k];
      const b = tris[i + ((k + 1) % 3)];
      if (!offset.has(a) || !offset.has(b)) continue;
      if (!neighbours.has(a)) neighbours.set(a, new Set());
      if (!neighbours.has(b)) neighbours.set(b, new Set());
      neighbours.get(a)!.add(b);
      neighbours.get(b)!.add(a);
    }
  }
  for (let round = 0; round < 6; round++) {
    const next = new Float32Array(pos);
    for (const [v, ns] of neighbours) {
      const amount = 0.5 * Math.min(1, Math.max(0, (offset.get(v)! - 0.006) / 0.025));
      if (!amount || ns.size < 2) continue;
      for (let c = 0; c < 3; c++) {
        let avg = 0;
        for (const n of ns) avg += pos[n * 3 + c];
        avg /= ns.size;
        next[v * 3 + c] = pos[v * 3 + c] + amount * (avg - pos[v * 3 + c]);
      }
    }
    pos.set(next);
  }
  for (const v of offset.keys()) {
    const o = v * 3;
    const d = (pos[o] - src[o]) * normals[o] + (pos[o + 1] - src[o + 1]) * normals[o + 1] + (pos[o + 2] - src[o + 2]) * normals[o + 2];
    if (d < GAP) for (let c = 0; c < 3; c++) pos[o + c] += normals[o + c] * (GAP - d);
  }
}

function addFolds(pos: Float32Array, normals: Float32Array, offset: Map<number, number>, looseness: (v: number) => number) {
  for (const [v] of offset) {
    const loose = looseness(v);
    if (loose < 0.01) continue;
    const amp = Math.min(0.004, loose * 0.08);
    const y = pos[v * 3 + 1];
    const a = Math.atan2(pos[v * 3 + 2], pos[v * 3]);
    const d = amp * Math.sin(y * 55 + Math.sin(a * 3) * 1.5) * (0.6 + 0.4 * Math.sin(a * 5));
    for (let c = 0; c < 3; c++) pos[v * 3 + c] += normals[v * 3 + c] * d;
  }
}

function skirtMesh(asset: HumanAsset, shape: HumanShape, P: Plan, material: THREE.Material): THREE.Mesh {
  const src = shape.positions;
  const tris = asset.meshes.skirt;
  const normals = vertexNormals(src, tris);
  const pos = new Float32Array(src);
  const keep = new Set<number>();
  for (const v of tris) {
    const y = src[v * 3 + 1];
    if (y >= (P.hemY ?? 0) && y <= shape.levels.waist + 0.02) keep.add(v);
  }
  for (const v of keep) for (let c = 0; c < 3; c++) pos[v * 3 + c] += normals[v * 3 + c] * (P.hipOff + GAP);
  const faces: number[] = [];
  for (let i = 0; i < tris.length; i += 3) if (keep.has(tris[i]) && keep.has(tris[i + 1]) && keep.has(tris[i + 2])) faces.push(tris[i], tris[i + 1], tris[i + 2]);
  return meshFrom(pos, faces, material, "garment-skirt");
}

/** Plain briefs (and a bralette on a female body) cut from the tights shell. */
function underwear(asset: HumanAsset, shape: HumanShape, sex: Sex, covered: { hips: boolean; chest: boolean }): THREE.Mesh | null {
  const L = shape.levels;
  const parts = partIndex(asset);
  const src = shape.positions;
  const tris = asset.meshes.tights;
  const normals = vertexNormals(src, tris);
  const pos = new Float32Array(src);
  const keep = new Set<number>();
  const seen = new Set<number>();
  for (const v of tris) {
    if (seen.has(v)) continue;
    seen.add(v);
    const y = src[v * 3 + 1];
    const part = asset.parts[v];
    const briefs = !covered.hips && ((part === parts.torso && y <= (L.hip + L.waist) / 2) || (parts.legs.has(part) && y >= L.crotch - 0.035));
    const bra = !covered.chest && sex === "female" && part === parts.torso && y >= L.chest - 0.07 && y <= L.chest + 0.06;
    if (briefs || bra) keep.add(v);
  }
  if (!keep.size) return null;
  for (const v of keep) for (let c = 0; c < 3; c++) pos[v * 3 + c] += normals[v * 3 + c] * 0.002;
  const faces: number[] = [];
  for (let i = 0; i < tris.length; i += 3) if (keep.has(tris[i]) && keep.has(tris[i + 1]) && keep.has(tris[i + 2])) faces.push(tris[i], tris[i + 1], tris[i + 2]);
  const material = new THREE.MeshStandardMaterial({ color: UNDERWEAR, roughness: 0.85, side: THREE.DoubleSide });
  return meshFrom(pos, faces, material, "underwear");
}

/** The shaped body (a smooth, mannequin-toned figure), wearing the garment if given. */
export function buildOutfit(asset: HumanAsset, shape: HumanShape, sex: Sex, garment?: OutfitGarment): THREE.Group {
  const group = new THREE.Group();
  group.name = "outfit";
  const skin = new THREE.MeshPhysicalMaterial({ color: SKIN, roughness: 0.55, metalness: 0, clearcoat: 0.05 });
  const body: number[] = Array.from(asset.meshes.body);
  group.add(meshFrom(shape.positions, body, skin, "body"));
  group.add(meshFrom(shape.positions, Array.from(asset.meshes.eyes), skin, "eyes"));

  const kind = garment ? KIND[garment.type] : null;
  const under = underwear(asset, shape, sex, {
    hips: kind === "bottom" || kind === "dress" || kind === "set",
    chest: kind === "top" || kind === "dress" || kind === "set",
  });
  if (under) group.add(under);
  if (garment) group.add(buildGarmentMesh(asset, shape, garment));
  return group;
}

// ---- Replicas: the product's own photos wrapped onto the garment ----

/** A hood lying on the upper back: a soft bulge behind the neck. */
function addHood(asset: HumanAsset, shape: HumanShape, pos: Float32Array, normals: Float32Array, offset: Map<number, number>, torso: number) {
  const neckZ = shape.joint("neck")[2];
  const peakY = shape.levels.neck - 0.035;
  for (const v of offset.keys()) {
    if (asset.parts[v] !== torso) continue;
    const o = v * 3;
    const x = pos[o], y = pos[o + 1], z = pos[o + 2];
    const behind = Math.min(1, Math.max(0, (neckZ - z) / 0.04));
    const bump = 0.045 * Math.exp(-(((y - peakY) / 0.075) ** 2)) * Math.exp(-((x / 0.12) ** 2)) * behind;
    for (let c = 0; c < 3; c++) pos[o + c] += normals[o + c] * bump;
  }
}

/** A stand-up collar: the neckline turned out and up a little. */
function addCollar(asset: HumanAsset, shape: HumanShape, pos: Float32Array, normals: Float32Array, offset: Map<number, number>, torso: number) {
  const from = shape.levels.neck - 0.06;
  for (const v of offset.keys()) {
    if (asset.parts[v] !== torso) continue;
    const o = v * 3;
    const t = Math.min(1, Math.max(0, (pos[o + 1] - from) / 0.06));
    if (!t) continue;
    for (let c = 0; c < 3; c++) pos[o + c] += normals[o + c] * 0.014 * t;
    pos[o + 1] += 0.012 * t;
  }
}

function photoMaterial(texture: THREE.Texture) {
  return new THREE.MeshPhysicalMaterial({
    map: texture,
    color: "#ffffff",
    roughness: 0.9,
    metalness: 0,
    sheen: 0.25,
    sheenRoughness: 0.8,
    side: THREE.DoubleSide,
  });
}

/** A mesh of the given triangles with per-vertex texture coordinates. */
function meshWithUV(pos: Float32Array, tris: number[], uvOf: (v: number) => [number, number], material: THREE.Material, name: string) {
  const mesh = meshFrom(pos, tris, material, name);
  const order: number[] = [];
  const seen = new Set<number>();
  for (const v of tris) if (!seen.has(v)) (seen.add(v), order.push(v)); // same order meshFrom used
  const uv = new Float32Array(order.length * 2);
  order.forEach((v, i) => {
    const [u, w] = uvOf(v);
    uv[i * 2] = u;
    uv[i * 2 + 1] = w;
  });
  mesh.geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return mesh;
}

/**
 * Splits the garment into its front and back halves and gives each the right photo:
 * the torso (and legs, for bottoms) are projected straight onto the photo's garment area,
 * sleeves follow the sleeve's line in the photo. Where there is no photo, a fabric
 * close-up is tiled, or the garment's plain colour is used.
 */
function photoMeshes(
  asset: HumanAsset,
  shape: HumanShape,
  P: Plan,
  g: OutfitGarment,
  pos: Float32Array,
  src: Float32Array,
  faces: number[],
  parts: ReturnType<typeof partIndex>,
): THREE.Mesh[] {
  const photos = g.photos!;
  const L = shape.levels;
  const isArm = (v: number) => (P.kind === "top" || P.kind === "set") && parts.arms.has(asset.parts[v]);

  // The garment area that maps onto the photo's torso box.
  const flat = new Set(faces.filter((v) => !isArm(v)));
  let xmin = Infinity, xmax = -Infinity, ytop = -Infinity, yhem = Infinity;
  for (const v of flat) {
    const x = pos[v * 3], y = pos[v * 3 + 1];
    ytop = Math.max(ytop, y);
    yhem = Math.min(yhem, y);
    const widthBand = P.kind === "bottom" || Math.abs(src[v * 3 + 1] - L.chest) < 0.03;
    if (widthBand) {
      xmin = Math.min(xmin, x);
      xmax = Math.max(xmax, x);
    }
  }
  if (!isFinite(xmin)) for (const v of flat) (xmin = Math.min(xmin, pos[v * 3])), (xmax = Math.max(xmax, pos[v * 3]));

  // How much each point faces sideways (0 facing the camera, 1 edge-on). Projecting the photo straight on,
  // those points would all read the photo's edge column and smear it over the side of the garment.
  const sideways = new Float32Array(pos.length / 3);
  {
    const normal = new Float32Array(pos.length);
    for (let i = 0; i + 2 < faces.length; i += 3) {
      const [a, b, c] = [faces[i] * 3, faces[i + 1] * 3, faces[i + 2] * 3];
      const e1 = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]];
      const e2 = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      for (const k of [a, b, c]) for (let d = 0; d < 3; d++) normal[k + d] += n[d];
    }
    for (let v = 0; v < sideways.length; v++) {
      const len = Math.hypot(normal[v * 3], normal[v * 3 + 1], normal[v * 3 + 2]);
      if (len > 0) sideways[v] = 1 - Math.abs(normal[v * 3 + 2]) / len;
    }
  }

  const torsoUV = (v: number, map: PhotoMap, mirrored: boolean): [number, number] => {
    const { x0, x1, y0, y1 } = map.torso;
    let t = (pos[v * 3] - xmin) / Math.max(1e-6, xmax - xmin);
    // Points facing sideways are moved out past the photo's garment edge, where the photo is filled with
    // the garment's own colour, so the cloth fades to plain colour there instead of smearing the edge.
    const g = Math.min(1, Math.max(0, (sideways[v] - 0.5) / 0.4));
    t += (t >= 0.5 ? 1 : -1) * g * 0.15;
    const k = (ytop - pos[v * 3 + 1]) / Math.max(1e-6, ytop - yhem);
    return [mirrored ? x1 - t * (x1 - x0) : x0 + t * (x1 - x0), y0 + k * (y1 - y0)];
  };

  /** Photo coordinate along the photo's sleeve, plus how far down the arm (m) the point is. */
  const sleeveUV = (v: number, map: PhotoMap, back: boolean): [number, number, number] => {
    const left = parts.left.has(asset.parts[v]);
    const S = shape.joint(left ? "l-shoulder" : "r-shoulder");
    const Hn = shape.joint(left ? "l-hand" : "r-hand");
    const dir = [Hn[0] - S[0], Hn[1] - S[1], Hn[2] - S[2]];
    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    for (let c = 0; c < 3; c++) dir[c] /= len;
    const p = [src[v * 3] - S[0], src[v * 3 + 1] - S[1], src[v * 3 + 2] - S[2]];
    const along = p[0] * dir[0] + p[1] * dir[1] + p[2] * dir[2];
    const d = [p[0] - dir[0] * along, p[1] - dir[1] * along, p[2] - dir[2] * along];
    let o = [dir[1], -dir[0]];
    if (o[0] * (left ? 1 : -1) < 0) o = [-o[0], -o[1]];
    const across = (d[0] * o[0] + d[1] * o[1]) / (Math.hypot(d[0], d[1], d[2]) || 1); // -1 inner .. 1 outer
    // In the front photo the person's left sleeve is on the photo's right; in the back photo, on its left.
    const sl = map.sleeves![left !== back ? 1 : 0];
    const ax = sl.ex - sl.sx, ay = sl.ey - sl.sy;
    let px = -ay, py = ax;
    const pl = Math.hypot(px, py) || 1;
    px /= pl;
    py /= pl;
    if (px * (sl.sx - 0.5) < 0) (px = -px), (py = -py);
    const t = Math.min(1, Math.max(0, along / Math.max(P.sleeve ?? 0.1, 0.05)));
    return [sl.sx + t * ax + across * sl.half * px, sl.sy + t * ay + across * sl.half * py, along];
  };

  /**
   * Sleeves follow the photo's sleeve, but the shoulder cap (above and just below the
   * shoulder joint) continues the torso's mapping outwards, blending into the sleeve over
   * SHOULDER_BLEND metres. Otherwise the whole cap reads one spot of the photo and smears it.
   */
  const SHOULDER_BLEND = 0.08;
  const armUV = (v: number, map: PhotoMap, back: boolean): [number, number] => {
    const [su, sv, along] = sleeveUV(v, map, back);
    if (along >= SHOULDER_BLEND) return [su, sv];
    const [tu, tv] = torsoUV(v, map, back);
    const w = Math.min(1, Math.max(0, along / SHOULDER_BLEND));
    return [tu + (su - tu) * w, tv + (sv - tv) * w];
  };

  const front: number[] = [];
  const back: number[] = [];
  for (let i = 0; i < faces.length; i += 3) {
    const [a, b, c] = [faces[i] * 3, faces[i + 1] * 3, faces[i + 2] * 3];
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1];
    const nz = ux * vy - uy * vx;
    (nz >= 0 ? front : back).push(faces[i], faces[i + 1], faces[i + 2]);
  }

  const meshes: THREE.Mesh[] = [];
  const side = (tris: number[], photo: GarmentPhotos["front"] | undefined, isBack: boolean, name: string) => {
    if (!tris.length) return;
    if (photo) {
      const uv = (v: number): [number, number] => {
        let [u, y] = isArm(v) && photo.map.sleeves ? armUV(v, photo.map, isBack) : torsoUV(v, photo.map, isBack);
        // Never show the photo's background (e.g. above a sloping shoulder seam): move onto the garment.
        if (photo.snap) [u, y] = photo.snap(u, y);
        return [u, 1 - y];
      };
      meshes.push(meshWithUV(pos, tris, uv, photoMaterial(photo.texture), name));
    } else if (photos.fabric) {
      const rep = photos.fabric.repeatCm / 100;
      photos.fabric.texture.wrapS = photos.fabric.texture.wrapT = THREE.RepeatWrapping;
      const uv = (v: number): [number, number] => [pos[v * 3] / rep, pos[v * 3 + 1] / rep];
      meshes.push(meshWithUV(pos, tris, uv, photoMaterial(photos.fabric.texture), name));
    } else {
      meshes.push(meshFrom(pos, tris, fabric(g.color), name));
    }
  };
  side(front, photos.front, false, "garment-front");
  side(back, photos.back, true, "garment-back");
  return meshes;
}
