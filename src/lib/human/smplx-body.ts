// Lets the garment code in clothes.ts dress the body built from the person's photos.
//
// clothes.ts was written for the MakeHuman stand-in body. It needs, from a body: its surface
// triangles, which vertices belong to the torso / each arm / each leg, the heights of the chest,
// waist, hips and crotch, tape girths, and a few joint positions. For the photo-built SMPL-X body
// (a plain mesh, feet on y = 0, centred on x = 0, T-pose) all of that is worked out here from the
// mesh and the 22 joint positions the 3D service stores with the avatar. Nothing from the licensed
// SMPL-X model files is used or shipped: the body and its joints are this person's own.

import type { HumanAsset } from "./asset";
import type { HumanShape } from "./shape";

export type Skeleton = { joint_names: string[]; positions_m: number[][] };
export type BodyMesh = { positions: Float32Array; tris: Uint16Array };

const PARTS = [
  "torso",
  "head",
  "upperarm-l",
  "upperarm-r",
  "lowerarm-l",
  "lowerarm-r",
  "hand-l",
  "hand-r",
  "upperleg-l",
  "upperleg-r",
  "lowerleg-l",
  "lowerleg-r",
  "foot-l",
  "foot-r",
] as const;

type V3 = [number, number, number];

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Squared distance from point p to the segment a-b. */
function segDist2(p: V3, a: V3, b: V3): number {
  const ab = sub(b, a);
  const len2 = dot(ab, ab) || 1e-12;
  const t = Math.min(1, Math.max(0, dot(sub(p, a), ab) / len2));
  const q = add(a, ab, t);
  const d = sub(p, q);
  return dot(d, d);
}

/** Perimeter of the convex hull of 2D points (what a tape measure around the body reads). */
export function hullPerimeter(points: [number, number][]): number {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return 0;
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (const p of [...pts].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  const hull = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  let total = 0;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return total;
}

/** Which body part every vertex belongs to: the nearest bone, bones being lines between joints. */
export function segmentBody(positions: Float32Array, joint: (name: string) => V3): Uint8Array {
  const bones: [V3, V3, string][] = [];
  const bone = (a: V3, b: V3, part: string) => bones.push([a, b, part]);
  const pelvis = joint("pelvis");
  const spine1 = joint("spine1");
  const spine2 = joint("spine2");
  const spine3 = joint("spine3");
  const neck = joint("neck");
  const head = joint("head");

  bone(pelvis, spine1, "torso");
  bone(spine1, spine2, "torso");
  bone(spine2, spine3, "torso");
  bone(spine3, neck, "torso");
  bone(neck, add(head, sub(head, neck), 1.3), "head");

  for (const [side, tag] of [["left", "l"], ["right", "r"]] as const) {
    const hip = joint(`${side}_hip`);
    const knee = joint(`${side}_knee`);
    const ankle = joint(`${side}_ankle`);
    const foot = joint(`${side}_foot`);
    const collar = joint(`${side}_collar`);
    const shoulder = joint(`${side}_shoulder`);
    const elbow = joint(`${side}_elbow`);
    const wrist = joint(`${side}_wrist`);

    bone(pelvis, hip, "torso");
    bone(spine3, collar, "torso");
    bone(collar, shoulder, "torso");
    bone(shoulder, elbow, `upperarm-${tag}`);
    bone(elbow, wrist, `lowerarm-${tag}`);
    bone(wrist, add(wrist, sub(wrist, elbow), 0.75), `hand-${tag}`);
    bone(hip, knee, `upperleg-${tag}`);
    bone(knee, ankle, `lowerleg-${tag}`);
    bone(ankle, foot, `foot-${tag}`);
    bone(foot, [foot[0], foot[1] * 0.5, foot[2] + 0.12], `foot-${tag}`); // towards the toes
  }

  const indexOf = (name: string) => PARTS.indexOf(name as (typeof PARTS)[number]);
  const parts = new Uint8Array(positions.length / 3);
  for (let v = 0; v < parts.length; v++) {
    const p: V3 = [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]];
    let best = Infinity;
    let name = "torso";
    for (const [a, b, part] of bones) {
      const d = segDist2(p, a, b);
      if (d < best) (best = d), (name = part);
    }
    parts[v] = indexOf(name);
  }
  return parts;
}

/** Maps the garment code's joint names ("l-shoulder", "r-hand"...) to the skeleton's. */
function jointLookup(sk: Skeleton): (name: string) => V3 {
  return (name: string) => {
    const m = /^([lr])-(.+)$/.exec(name);
    const key = m ? `${m[1] === "l" ? "left" : "right"}_${m[2] === "hand" ? "wrist" : m[2]}` : name;
    const i = sk.joint_names.indexOf(key);
    if (i < 0) throw new Error(`Unknown joint ${name}`);
    const p = sk.positions_m[i];
    return [p[0], p[1], p[2]];
  };
}

/**
 * The body as clothes.ts wants it. `positions` must be in metres with the feet on y = 0, like the
 * avatar files the 3D service writes.
 */
export function dressableBody(mesh: BodyMesh, sk: Skeleton): { asset: HumanAsset; shape: HumanShape } {
  const { positions, tris } = mesh;
  const n = positions.length / 3;
  const joint = jointLookup(sk);
  const parts = segmentBody(positions, joint);
  const torso = PARTS.indexOf("torso");
  const leftThigh = PARTS.indexOf("upperleg-l");

  let maxY = 0;
  for (let i = 0; i < n; i++) maxY = Math.max(maxY, positions[i * 3 + 1]);
  const heightCm = maxY * 100;

  // Tape girth (cm) of a body part in a thin horizontal band around height y.
  const girthAt = (y: number, inPart: (v: number) => boolean, band = 0.008) => {
    const ring: [number, number][] = [];
    for (let v = 0; v < n; v++) {
      if (Math.abs(positions[v * 3 + 1] - y) < band && inPart(v)) ring.push([positions[v * 3], positions[v * 3 + 2]]);
    }
    return hullPerimeter(ring) * 100;
  };
  const isTorso = (v: number) => parts[v] === torso;
  const scan = (y0: number, y1: number, pick: "min" | "max") => {
    let best: { y: number; girth: number } | null = null;
    for (let i = 0; i <= 24; i++) {
      const y = y0 + ((y1 - y0) * i) / 24;
      const girth = girthAt(y, isTorso);
      if (!girth) continue;
      if (!best || (pick === "min" ? girth < best.girth : girth > best.girth)) best = { y, girth };
    }
    return best ?? { y: (y0 + y1) / 2, girth: 0 };
  };

  const pelvisY = joint("pelvis")[1];
  const hipY = (joint("l-hip")[1] + joint("r-hip")[1]) / 2;
  const s1 = joint("spine1")[1];
  const s2 = joint("spine2")[1];
  const s3 = joint("spine3")[1];

  // Same rules as the 3D service uses for the waist and hips, plus the chest above them.
  const waist = scan(s1, (s1 + s2) / 2, "min");
  const hip = scan(Math.min(hipY, pelvisY), Math.max(hipY, pelvisY), "max");
  const chest = scan(s2, s2 + 0.6 * (s3 - s2), "max");

  // The crotch is the lowest point on the body's centre line: below it the legs are apart.
  let crotch = Infinity;
  for (let v = 0; v < n; v++) {
    if (Math.abs(positions[v * 3]) < 0.012 && positions[v * 3 + 1] > 0.3 * maxY) crotch = Math.min(crotch, positions[v * 3 + 1]);
  }
  if (!isFinite(crotch)) crotch = hipY - 0.1;

  const thigh = girthAt(crotch - 0.06, (v) => parts[v] === leftThigh);
  const avg = (a: string, b: string) => (joint(a)[1] + joint(b)[1]) / 2;

  const shape: HumanShape = {
    positions,
    heightCm,
    girthsCm: { chest: chest.girth, waist: waist.girth, hip: hip.girth, thigh, upperarm: thigh * 0.55 },
    levels: {
      chest: chest.y,
      waist: waist.y,
      hip: hip.y,
      crotch,
      shoulder: avg("l-shoulder", "r-shoulder"),
      neck: joint("neck")[1],
      knee: avg("l-knee", "r-knee"),
      ankle: avg("l-ankle", "r-ankle"),
    },
    joint,
    params: { build: 0, bust: 0, waist: 0, hips: 0 },
  };

  const none = new Uint16Array(0);
  const asset: HumanAsset = {
    unitsPerMetre: 1,
    vertexCount: n,
    base: positions,
    meshes: { body: tris, eyes: none, tights: tris, skirt: none },
    partNames: [...PARTS],
    parts,
    armWeights: { L: new Uint8Array(n), R: new Uint8Array(n) },
    joints: {},
    measures: {},
    targets: {},
  };
  return { asset, shape };
}
