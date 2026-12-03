// Shapes the MakeHuman body to a person: sex, height, and chest/waist/hip girths.
//
// The body is the base mesh plus a weighted sum of shape targets (all linear):
//   * sex:   the female or male ethnicity targets, blended equally across the three
//            ethnicities (MakeHuman's own default), so no ethnicity is singled out
//   * build: MakeHuman's min/max-weight targets, b in [-1, 1]
//   * girths: MakeHuman's bust, waist and hips measurement targets, each in [-1, 1]
// A small least-squares solver picks build and girth weights so the body's tape
// measurements (MakeHuman's own measuring loops) match the person's, then the
// body is scaled to their height.

import type { HumanAsset } from "./asset";

export type Sex = "female" | "male";

export type HumanInput = {
  sex: Sex;
  heightCm: number;
  chestCm?: number | null;
  waistCm?: number | null;
  hipCm?: number | null;
  /** How far to lower the arms from MakeHuman's A-pose, in degrees. */
  lowerArmsDeg?: number;
};

const DEFAULT_LOWER_ARMS_DEG = 22;

export type HumanShape = {
  /** Every vertex, in metres, feet on y = 0, centred on x = 0. */
  positions: Float32Array;
  /** Tape measurements of the shaped body, in cm (bust is "chest"). */
  girthsCm: { chest: number; waist: number; hip: number; thigh: number; upperarm: number };
  heightCm: number;
  /** Heights (metres) of body landmarks. */
  levels: { chest: number; waist: number; hip: number; crotch: number; shoulder: number; neck: number; knee: number; ankle: number };
  /** Centre of a joint (metres). */
  joint: (name: string) => [number, number, number];
  /** Weights chosen by the solver, for debugging and tests. */
  params: { build: number; bust: number; waist: number; hips: number };
};

const ETHNICITIES = ["african", "asian", "caucasian"];
const BODY_VERTS = 13380; // the body group is vertices 0..13379 of the base mesh

function targetWeights(sex: Sex, p: number[]): Map<string, number> {
  const [build, bust, waist, hips] = p;
  const w = new Map<string, number>();
  for (const e of ETHNICITIES) w.set(`${e}-${sex}-young`, 1 / 3);
  if (build < 0) w.set(`universal-${sex}-young-averagemuscle-minweight`, -build);
  if (build > 0) w.set(`universal-${sex}-young-averagemuscle-maxweight`, build);
  const signed = (name: string, v: number) => {
    if (v < 0) w.set(`measure-${name}-circ-decr`, -v);
    if (v > 0) w.set(`measure-${name}-circ-incr`, v);
  };
  signed("bust", bust);
  signed("underbust", bust * 0.6); // the chest below the bust follows the bust
  signed("waist", waist);
  signed("hips", hips);
  signed("thigh", hips * 0.5); // fuller hips come with fuller thighs
  return w;
}

/** Base mesh plus weighted targets, in MakeHuman units. */
export function morph(asset: HumanAsset, weights: Map<string, number>): Float32Array {
  const out = new Float32Array(asset.base);
  for (const [name, w] of weights) {
    const t = asset.targets[name];
    if (!t || w === 0) continue;
    const { idx, delta } = t;
    for (let k = 0; k < idx.length; k++) {
      const o = idx[k] * 3;
      out[o] += delta[k * 3] * w;
      out[o + 1] += delta[k * 3 + 1] * w;
      out[o + 2] += delta[k * 3 + 2] * w;
    }
  }
  return out;
}

export function loopLength(pos: Float32Array, loop: number[]): number {
  let total = 0;
  for (let i = 1; i < loop.length; i++) {
    const a = loop[i - 1] * 3;
    const b = loop[i] * 3;
    total += Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2]);
  }
  return total;
}

function bodyHeight(pos: Float32Array): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < BODY_VERTS; i++) {
    const y = pos[i * 3 + 1];
    if (y < min) min = y;
    if (y > max) max = y;
  }
  return { min, max };
}

/** Solves A x = b for a small dense system (Gaussian elimination with pivoting). */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / d;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / (M[i][i] || 1e-12));
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function shapeHuman(asset: HumanAsset, input: HumanInput): HumanShape {
  const units = asset.unitsPerMetre;
  const wanted = { chest: input.chestCm, waist: input.waistCm, hip: input.hipCm };
  const loops = { chest: asset.measures.bust, waist: asset.measures.waist, hip: asset.measures.hips };
  const keys = (["chest", "waist", "hip"] as const).filter((k) => typeof wanted[k] === "number" && wanted[k]! > 0);

  // Residuals in cm: measured girth (after scaling to the person's height) minus wanted,
  // plus gentle pulls towards zero so unconstrained weights stay average.
  const residuals = (p: number[]) => {
    const pos = morph(asset, targetWeights(input.sex, p));
    const { min, max } = bodyHeight(pos);
    const scale = input.heightCm / ((max - min) * (100 / units)); // mesh cm -> person cm
    const r = keys.map((k) => loopLength(pos, loops[k]) * (100 / units) * scale - wanted[k]!);
    r.push(p[0] * 2, p[1] * 4, p[2] * 4, p[3] * 4); // prefer build over local reshaping
    return r;
  };

  let p = [0, 0, 0, 0];
  if (keys.length) {
    for (let iter = 0; iter < 8; iter++) {
      const r0 = residuals(p);
      const J = p.map((_, j) => {
        const q = [...p];
        q[j] += 0.05;
        const r1 = residuals(q);
        return r1.map((v, i) => (v - r0[i]) / 0.05);
      }); // J[j][i] = d r_i / d p_j
      const JTJ = p.map((_, a) => p.map((__, b) => J[a].reduce((s, v, i) => s + v * J[b][i], 0) + (a === b ? 1e-3 : 0)));
      const JTr = p.map((_, a) => J[a].reduce((s, v, i) => s + v * r0[i], 0));
      const step = solve(JTJ, JTr);
      p = p.map((v, j) => clamp(v - step[j], -1, 1));
      if (step.every((s) => Math.abs(s) < 1e-3)) break;
    }
  }

  const raw = morph(asset, targetWeights(input.sex, p));
  const { min, max } = bodyHeight(raw);
  const s = input.heightCm / 100 / ((max - min) / units); // mesh units -> metres
  const positions = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i += 3) {
    positions[i] = (raw[i] / units) * s;
    positions[i + 1] = ((raw[i + 1] - min) / units) * s;
    positions[i + 2] = (raw[i + 2] / units) * s;
  }

  const girth = (loop: number[]) => loopLength(positions, loop) * 100;
  // Measure first, then pose: lowering the arms must not change the tape measurements.
  const girthsCm = {
    chest: girth(asset.measures.bust),
    waist: girth(asset.measures.waist),
    hip: girth(asset.measures.hips),
    thigh: girth(asset.measures.thigh),
    upperarm: girth(asset.measures.upperarm),
  };
  lowerArms(asset, positions, ((input.lowerArmsDeg ?? DEFAULT_LOWER_ARMS_DEG) * Math.PI) / 180);
  const avgY = (ids: number[]) => ids.reduce((t, i) => t + positions[i * 3 + 1], 0) / ids.length;
  const joint = (name: string): [number, number, number] => {
    const ids = asset.joints[name];
    if (!ids?.length) throw new Error(`Unknown joint ${name}`);
    const c: [number, number, number] = [0, 0, 0];
    for (const i of ids) for (let k = 0; k < 3; k++) c[k] += positions[i * 3 + k] / ids.length;
    return c;
  };

  const torso = asset.partNames.indexOf("torso");
  let crotch = Infinity;
  for (let i = 0; i < BODY_VERTS; i++) {
    if (asset.parts[i] === torso && Math.abs(positions[i * 3]) < 0.03) crotch = Math.min(crotch, positions[i * 3 + 1]);
  }

  return {
    positions,
    girthsCm,
    heightCm: input.heightCm,
    levels: {
      chest: avgY(asset.measures.bust),
      waist: avgY(asset.measures.waist),
      hip: avgY(asset.measures.hips),
      crotch,
      shoulder: (joint("l-shoulder")[1] + joint("r-shoulder")[1]) / 2,
      neck: joint("neck")[1],
      knee: (joint("l-knee")[1] + joint("r-knee")[1]) / 2,
      ankle: (joint("l-ankle")[1] + joint("r-ankle")[1]) / 2,
    },
    joint,
    params: { build: p[0], bust: p[1], waist: p[2], hips: p[3] },
  };
}

function centre(asset: HumanAsset, pos: Float32Array, joint: string): [number, number, number] {
  const ids = asset.joints[joint];
  const c: [number, number, number] = [0, 0, 0];
  for (const i of ids) for (let k = 0; k < 3; k++) c[k] += pos[i * 3 + k] / ids.length;
  return c;
}

/**
 * Rotates each arm down about its shoulder joint, in the body's front plane.
 * Each vertex moves by its arm weight (linear blend skinning with one bone),
 * so the shoulder bends smoothly instead of creasing.
 */
function lowerArms(asset: HumanAsset, pos: Float32Array, angle: number) {
  if (!angle) return;
  for (const side of ["L", "R"] as const) {
    const [px, py] = centre(asset, pos, side === "L" ? "l-shoulder" : "r-shoulder");
    const a = px > 0 ? -angle : angle; // bring the hand towards the body on either side
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const weights = asset.armWeights[side];
    for (let i = 0; i < weights.length; i++) {
      const w = weights[i] / 255;
      if (!w) continue;
      const o = i * 3;
      const x = pos[o] - px;
      const y = pos[o + 1] - py;
      pos[o] += w * (x * cos - y * sin - x);
      pos[o + 1] += w * (x * sin + y * cos - y);
    }
  }
}
