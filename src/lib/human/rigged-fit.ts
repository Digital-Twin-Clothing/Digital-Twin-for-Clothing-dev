// Puts a rigged garment (made for the standard SMPL-X body) onto this person's own body.
//
// These garments come skinned to the same 22 body joints the 3D service stores for the person
// (pelvis, hips, knees, spine, collars, shoulders...), only placed for an average male body.
// Moving each of the garment's joints to where this person's joint is, and scaling around it by the
// ratio of this person's bone lengths to the garment's, carries the cloth to the right place and size.
// A last pass then pushes any cloth that ended up inside the body back out to its surface.

import * as THREE from "three";
import { hullPerimeter, type Skeleton } from "./smplx-body";

/** The body surface: positions and outward normals, metres, feet on y = 0. */
export type BodySurface = {
  positions: Float32Array;
  normals: Float32Array;
  /** 1 for the vertices of the torso (not arms, legs or head); lets the cloth be widened to the body's girth. */
  torso?: Uint8Array;
};

const PARENT: Record<string, string | null> = {
  pelvis: null,
  left_hip: "pelvis",
  right_hip: "pelvis",
  spine1: "pelvis",
  left_knee: "left_hip",
  right_knee: "right_hip",
  spine2: "spine1",
  left_ankle: "left_knee",
  right_ankle: "right_knee",
  spine3: "spine2",
  left_foot: "left_ankle",
  right_foot: "right_ankle",
  neck: "spine3",
  left_collar: "spine3",
  right_collar: "spine3",
  head: "neck",
  left_shoulder: "left_collar",
  right_shoulder: "right_collar",
  left_elbow: "left_shoulder",
  right_elbow: "right_shoulder",
  left_wrist: "left_elbow",
  right_wrist: "right_elbow",
};

const FINGER = /^(left|right)_(index|middle|pinky|ring|thumb)\d$/;

/** The body joint a garment bone follows (fingers follow the wrist, the face follows the head). */
function bodyJointOf(bone: string): string {
  if (bone === "root") return "pelvis";
  if (FINGER.test(bone)) return bone.startsWith("left") ? "left_wrist" : "right_wrist";
  if (bone === "jaw" || bone.endsWith("_smplhf")) return "head";
  if (bone.startsWith("right_shoulder")) return "right_shoulder";
  return bone;
}

export type SizeName = "XS" | "S" | "M" | "L" | "XL" | "XXL" | "3XL";
/** Every size the rigged garments come in, smallest first. */
export const SIZE_NAMES: readonly SizeName[] = ["XS", "S", "M", "L", "XL", "XXL", "3XL"];
/**
 * How much wider (or narrower) each size's torso is than size M, as in real size grading: about 5% a step,
 * a little more at the large end. M is the garment as it was made.
 */
export const SIZE_GIRTH: Record<SizeName, number> = { XS: 0.9, S: 0.95, M: 1, L: 1.05, XL: 1.12, XXL: 1.2, "3XL": 1.28 };

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** How much to scale the cloth around each joint: this person's bone length over the garment's. */
function jointScales(base: Map<string, THREE.Vector3>, user: Map<string, THREE.Vector3>): Map<string, number> {
  const ratios = new Map<string, number[]>();
  for (const [child, parent] of Object.entries(PARENT)) {
    if (!parent) continue;
    const [bc, bp, uc, up] = [base.get(child), base.get(parent), user.get(child), user.get(parent)];
    if (!bc || !bp || !uc || !up) continue;
    const lb = bc.distanceTo(bp);
    if (lb < 0.02) continue;
    const list = ratios.get(parent) ?? [];
    list.push(uc.distanceTo(up) / lb);
    ratios.set(parent, list);
  }
  const scales = new Map<string, number>();
  const resolve = (joint: string): number => {
    const known = scales.get(joint);
    if (known !== undefined) return known;
    const list = ratios.get(joint);
    const own = list?.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
    const parent = PARENT[joint];
    const value = clamp(own ?? (parent ? resolve(parent) : 1), 0.7, 1.5);
    scales.set(joint, value);
    return value;
  };
  for (const joint of Object.keys(PARENT)) resolve(joint);
  return scales;
}

/** Nearest-vertex lookup on a coarse grid. */
function bodyGrid(positions: Float32Array, cell: number) {
  const cells = new Map<number, number[]>();
  const key = (x: number, y: number, z: number) => (x + 512) * 1048576 + (y + 512) * 1024 + (z + 512);
  const at = (v: number) => Math.floor(v / cell);
  for (let i = 0; i < positions.length / 3; i++) {
    const k = key(at(positions[i * 3]), at(positions[i * 3 + 1]), at(positions[i * 3 + 2]));
    const list = cells.get(k);
    if (list) list.push(i);
    else cells.set(k, [i]);
  }
  return (x: number, y: number, z: number): number => {
    const [cx, cy, cz] = [at(x), at(y), at(z)];
    // Look in the cells next to the point; if the body is not that close (cloth deep inside a large body),
    // look further out, up to about a quarter of a metre.
    for (const reach of [1, 3, 8]) {
      let best = -1;
      let bestD = Infinity;
      for (let dx = -reach; dx <= reach; dx++)
        for (let dy = -reach; dy <= reach; dy++)
          for (let dz = -reach; dz <= reach; dz++) {
            const list = cells.get(key(cx + dx, cy + dy, cz + dz));
            if (!list) continue;
            for (const i of list) {
              const d = (positions[i * 3] - x) ** 2 + (positions[i * 3 + 1] - y) ** 2 + (positions[i * 3 + 2] - z) ** 2;
              if (d < bestD) (bestD = d), (best = i);
            }
          }
      if (best >= 0) return best;
    }
    return -1;
  };
}

/** The torso's size by height: where its middle is and how wide it is (as a circle of the same girth). */
function torsoProfile(body: BodySurface, step = 0.02) {
  const levels: { y: number; cx: number; cz: number; r: number }[] = [];
  if (!body.torso) return levels;
  let lo = Infinity;
  let hi = -Infinity;
  for (let v = 0; v < body.torso.length; v++) {
    if (!body.torso[v]) continue;
    lo = Math.min(lo, body.positions[v * 3 + 1]);
    hi = Math.max(hi, body.positions[v * 3 + 1]);
  }
  for (let y = lo; y <= hi; y += step) {
    const ring: [number, number][] = [];
    for (let v = 0; v < body.torso.length; v++) {
      if (body.torso[v] && Math.abs(body.positions[v * 3 + 1] - y) < step / 2) ring.push([body.positions[v * 3], body.positions[v * 3 + 2]]);
    }
    if (ring.length < 8) continue;
    const xs = ring.map((p) => p[0]);
    const zs = ring.map((p) => p[1]);
    levels.push({ y, cx: (Math.min(...xs) + Math.max(...xs)) / 2, cz: (Math.min(...zs) + Math.max(...zs)) / 2, r: hullPerimeter(ring) / (2 * Math.PI) });
  }
  return levels;
}

/** A plain mesh (same material, picture coordinates and triangles) with the fitted positions. */
function meshFrom(mesh: THREE.SkinnedMesh, positions: Float32Array, mirror: boolean): THREE.Mesh {
  const geometry = mesh.geometry;
  const fitted = new THREE.BufferGeometry();
  fitted.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  // The picture coordinates (a material can read its picture from any of these sets).
  for (const name of ["uv", "uv1", "uv2", "uv3", "color"]) {
    const attribute = geometry.getAttribute(name);
    if (attribute) fitted.setAttribute(name, attribute.clone());
  }
  const index = geometry.getIndex();
  if (index) {
    const flipped = index.clone();
    // Mirroring turns the triangles inside out; swap two corners of each to turn them back.
    if (mirror) for (let i = 0; i + 2 < flipped.count; i += 3) {
      const [b, c] = [flipped.getX(i + 1), flipped.getX(i + 2)];
      flipped.setX(i + 1, c);
      flipped.setX(i + 2, b);
    }
    fitted.setIndex(flipped);
  }
  fitted.computeVertexNormals();
  const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material).clone();
  material.side = THREE.DoubleSide;
  return new THREE.Mesh(fitted, material);
}

/**
 * Fits every skinned mesh in `garment` to the person. Returns plain meshes (same materials) in the
 * body's own coordinates, ready to be added next to the body.
 */
export function fitRiggedGarment(garment: THREE.Object3D, skeleton: Skeleton, body: BodySurface, options: { margin?: number; mirror?: boolean; size?: SizeName } = {}): THREE.Mesh[] {
  const margin = options.margin ?? 0.014;
  const floor = margin / 2;
  const mirror = options.mirror ?? false;
  const girthScale = SIZE_GIRTH[options.size ?? "M"];
  const swapSide = (joint: string) => (mirror ? joint.replace(/^left_|^right_/, (m) => (m === "left_" ? "right_" : "left_")) : joint);
  garment.updateMatrixWorld(true);

  const user = new Map<string, THREE.Vector3>();
  skeleton.joint_names.forEach((name, i) => user.set(name, new THREE.Vector3(...(skeleton.positions_m[i] as [number, number, number]))));

  const skinned: THREE.SkinnedMesh[] = [];
  garment.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned.push(o as THREE.SkinnedMesh);
  });
  if (skinned.length === 0) throw new Error("This garment has no skeleton to fit it with");

  // Where the garment's own joints are when it was bound to its skeleton: the inverse of each bone's
  // inverse bind matrix (the file's current bone poses can differ, so they are not used).
  const base = new Map<string, THREE.Vector3>();
  const first = skinned[0];
  first.skeleton.bones.forEach((bone, i) => base.set(bone.name, new THREE.Vector3().setFromMatrixPosition(first.skeleton.boneInverses[i].clone().invert())));

  const scales = jointScales(base, user);
  const nearest = bodyGrid(body.positions, 0.03);
  const out: THREE.Mesh[] = [];
  const TORSO_JOINTS = new Set(["pelvis", "spine1", "spine2", "spine3"]);

  // Step 1: every mesh is moved onto this person's joints (bone lengths), and how much of each point
  // belongs to the torso is noted.
  const passes: { mesh: THREE.SkinnedMesh; next: Float32Array; torso: Float32Array }[] = [];
  for (const mesh of skinned) {
    const geometry = mesh.geometry;
    const pos = geometry.getAttribute("position");
    const skinIndex = geometry.getAttribute("skinIndex");
    const skinWeight = geometry.getAttribute("skinWeight");
    const bones = mesh.skeleton.bones;

    // Per bone: the body joint it follows, that joint's garment and person positions, and its scale.
    const follow = bones.map((bone) => {
      const joint = swapSide(bodyJointOf(bone.name));
      return { from: base.get(joint), to: user.get(joint), scale: scales.get(joint) ?? 1, torso: TORSO_JOINTS.has(joint) };
    });

    const next = new Float32Array(pos.count * 3);
    const torso = new Float32Array(pos.count);
    const p = new THREE.Vector3();
    for (let v = 0; v < pos.count; v++) {
      p.fromBufferAttribute(pos, v).applyMatrix4(mesh.bindMatrix);
      if (mirror) p.x = -p.x;
      let x = 0;
      let y = 0;
      let z = 0;
      let total = 0;
      let inTorso = 0;
      for (let k = 0; k < 4; k++) {
        const w = skinWeight.getComponent(v, k);
        if (w <= 0) continue;
        const f = follow[skinIndex.getComponent(v, k)];
        if (!f?.from || !f.to) continue;
        x += w * (f.to.x + f.scale * (p.x - f.from.x));
        y += w * (f.to.y + f.scale * (p.y - f.from.y));
        z += w * (f.to.z + f.scale * (p.z - f.from.z));
        total += w;
        if (f.torso) inTorso += w;
      }
      if (total <= 0) (x = p.x), (y = p.y), (z = p.z);
      else (x /= total), (y /= total), (z /= total), (torso[v] = inTorso / total);
      next[v * 3] = x;
      next[v * 3 + 1] = y;
      next[v * 3 + 2] = z;
    }
    passes.push({ mesh, next, torso });
  }

  const profile = torsoProfile(body);
  const centreAt = (y: number) => {
    if (profile.length === 0) return null;
    let i = 0;
    while (i < profile.length - 1 && profile[i + 1].y <= y) i++;
    const a = profile[i];
    const b = profile[Math.min(profile.length - 1, i + 1)];
    const t = b.y === a.y ? 0 : Math.min(1, Math.max(0, (y - a.y) / (b.y - a.y)));
    return { cx: a.cx * (1 - t) + b.cx * t, cz: a.cz * (1 - t) + b.cz * t };
  };

  // The size: the torso of the cloth is made wider or narrower than size M by the size's grading, around
  // the body's middle. (Sleeves keep the garment's own width.)
  if (girthScale !== 1) {
    for (const { next, torso } of passes) {
      for (let v = 0; v < torso.length; v++) {
        const c = torso[v] > 0 ? centreAt(next[v * 3 + 1]) : null;
        if (!c) continue;
        const f = 1 + (girthScale - 1) * torso[v];
        next[v * 3] = c.cx + (next[v * 3] - c.cx) * f;
        next[v * 3 + 2] = c.cz + (next[v * 3 + 2] - c.cz) * f;
      }
    }
  }

  const widen = (() => {
    if (profile.length === 0) return null;
    const scale = profile.map((level) => {
      const ring: [number, number][] = [];
      for (const { next, torso } of passes) {
        for (let v = 0; v < torso.length; v++) {
          if (torso[v] < 0.6 || Math.abs(next[v * 3 + 1] - level.y) > 0.012) continue;
          if (Math.hypot(next[v * 3] - level.cx, next[v * 3 + 2] - level.cz) < level.r * 1.8) ring.push([next[v * 3], next[v * 3 + 2]]);
        }
      }
      if (ring.length < 12) return 1;
      const cloth = hullPerimeter(ring) / (2 * Math.PI);
      return Math.min(2.2, Math.max(1, (level.r + 0.012) / cloth));
    });
    // Smooth over neighbouring heights so the cloth does not step.
    return scale.map((_, i) => {
      const near = scale.slice(Math.max(0, i - 2), i + 3);
      return near.reduce((a, b) => a + b, 0) / near.length;
    });
  })();
  const widenAt = (y: number) => {
    if (!widen) return null;
    let i = 0;
    while (i < profile.length - 1 && profile[i + 1].y <= y) i++;
    const a = profile[i];
    const b = profile[Math.min(profile.length - 1, i + 1)];
    const t = b.y === a.y ? 0 : Math.min(1, Math.max(0, (y - a.y) / (b.y - a.y)));
    const at = (k: number) => widen[Math.min(profile.length - 1, Math.max(0, k))];
    // Beyond the torso's ends, the nearest level's value fades out.
    const edge = y < profile[0].y ? Math.max(0, 1 - (profile[0].y - y) / 0.08) : y > profile[profile.length - 1].y ? Math.max(0, 1 - (y - profile[profile.length - 1].y) / 0.08) : 1;
    return { s: 1 + (at(i) * (1 - t) + at(i + 1) * t - 1) * edge, cx: a.cx * (1 - t) + b.cx * t, cz: a.cz * (1 - t) + b.cz * t };
  };

  // Step 3: cloth inside (or too close to) the body is moved out to a clear gap, along the nearest body
  // point's outward direction. The move is a smooth curve that keeps the order of layers, so a shirt under
  // a jacket stays under it.
  for (const { mesh, next, torso } of passes) {
    const geometry = mesh.geometry;
    for (let v = 0; v < torso.length; v++) {
      let [x, y, z] = [next[v * 3], next[v * 3 + 1], next[v * 3 + 2]];
      if (torso[v] > 0) {
        const w = widenAt(y);
        if (w) {
          const f = 1 + (w.s - 1) * torso[v];
          x = w.cx + (x - w.cx) * f;
          z = w.cz + (z - w.cz) * f;
        }
      }
      const q = nearest(x, y, z);
      if (q >= 0) {
        const d = (x - body.positions[q * 3]) * body.normals[q * 3] + (y - body.positions[q * 3 + 1]) * body.normals[q * 3 + 1] + (z - body.positions[q * 3 + 2]) * body.normals[q * 3 + 2];
        const target = d >= margin ? d : floor + (margin - floor) * Math.exp((d - margin) / (margin - floor));
        const move = Math.max(target, floor) - d;
        x += body.normals[q * 3] * move;
        y += body.normals[q * 3 + 1] * move;
        z += body.normals[q * 3 + 2] * move;
      }
      next[v * 3] = x;
      next[v * 3 + 1] = y;
      next[v * 3 + 2] = z;
    }

    out.push(meshFrom(mesh, next, mirror));
  }
  return out;
}
