// A simple stand-in 3D body, built from height and chest/waist/hip girths.
// It is a smooth mannequin, not a scan of the user: it is shown until the real
// model from the photo pipeline is ready. Units are metres, y is up, feet at y = 0.
// The garments in garment.ts are built from the same layout so they follow the body.

import * as THREE from "three";

export type MannequinInput = {
  heightCm: number;
  chestCm?: number | null;
  waistCm?: number | null;
  hipCm?: number | null;
};

/** (radius, y) points of a surface of revolution, bottom to top. */
export type Profile = [number, number][];

/** Typical adult girths as a share of height, used for anything not entered. */
const DEFAULT_RATIO = { chest: 0.55, waist: 0.47, hip: 0.56 };
/** Torso cross-sections are ellipses this deep relative to their width. */
export const DEPTH = 0.72;
const SEGMENTS = 48;

/** Semi-major axis of an ellipse with axis ratio DEPTH and the given circumference (Ramanujan). */
export function semiAxisFromGirth(girth: number): number {
  const b = DEPTH;
  const perUnit = Math.PI * (3 * (1 + b) - Math.sqrt((3 + b) * (1 + 3 * b)));
  return girth / perUnit;
}

/** Ellipse circumference with semi-axes a and DEPTH·a (Ramanujan); the inverse of semiAxisFromGirth. */
export function girthFromSemiAxis(a: number): number {
  const b = DEPTH * a;
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
}

export function bodySizes(input: MannequinInput) {
  const H = input.heightCm / 100;
  const pick = (cm: number | null | undefined, ratio: number) =>
    typeof cm === "number" && cm > 0 ? cm / 100 : ratio * H;
  return {
    H,
    chest: pick(input.chestCm, DEFAULT_RATIO.chest),
    waist: pick(input.waistCm, DEFAULT_RATIO.waist),
    hip: pick(input.hipCm, DEFAULT_RATIO.hip),
  };
}

export type BodyLayout = ReturnType<typeof bodyLayout>;

/** Every shape and position of the body, shared by the mannequin and the garments. */
export function bodyLayout(input: MannequinInput) {
  const { H, chest, waist, hip } = bodySizes(input);
  const chestA = semiAxisFromGirth(chest);
  const waistA = semiAxisFromGirth(waist);
  const hipA = semiAxisFromGirth(hip);
  const neckR = 0.022 * H;

  // Heights of the landmarks, as used by the garments.
  const y = {
    crotch: 0.465 * H,
    hip: 0.515 * H,
    waist: 0.615 * H,
    chest: 0.72 * H,
    shoulder: 0.81 * H,
    neck: 0.825 * H,
    knee: 0.28 * H,
    ankle: 0.04 * H,
  };

  const torso: Profile = [
    [0, y.crotch],
    [hipA * 0.7, 0.47 * H],
    [hipA, y.hip],
    [(hipA + waistA) / 2, 0.57 * H],
    [waistA, y.waist],
    [(waistA + chestA) / 2, 0.67 * H],
    [chestA, y.chest],
    [chestA * 0.97, 0.775 * H],
    [chestA * 0.8, y.shoulder],
    [neckR * 1.6, y.neck],
    [0, 0.83 * H],
  ];

  // Legs: thigh girth follows the hips.
  const thighR = (0.58 * hip) / (2 * Math.PI);
  const kneeR = (0.37 * hip) / (2 * Math.PI);
  const calfR = (0.36 * hip) / (2 * Math.PI);
  const ankleR = (0.22 * hip) / (2 * Math.PI);
  const leg: Profile = [
    [0, 0.035 * H],
    [ankleR, y.ankle],
    [ankleR * 1.05, 0.08 * H],
    [calfR, 0.19 * H],
    [kneeR, y.knee],
    [thighR * 0.92, 0.38 * H],
    [thighR, 0.46 * H],
    [thighR * 0.9, 0.5 * H],
    [0, 0.51 * H],
  ];
  const legX = hipA * 0.48;

  // Arms hang slightly away from the body. Built pointing down from the shoulder joint (y = 0).
  const upperR = (0.33 * chest) / (2 * Math.PI);
  const elbowR = (0.27 * chest) / (2 * Math.PI);
  const wristR = (0.17 * chest) / (2 * Math.PI);
  const arm: Profile = [
    [0, -0.43 * H],
    [wristR * 0.9, -0.415 * H],
    [wristR * 1.2, -0.37 * H],
    [wristR, -0.33 * H],
    [elbowR * 1.05, -0.24 * H],
    [elbowR, -0.18 * H],
    [upperR, -0.09 * H],
    [upperR, -0.02 * H],
    [upperR * 0.85, 0.008 * H],
    [upperR * 0.5, 0.016 * H],
    [0, 0.019 * H],
  ];
  const armY = 0.785 * H;
  const armX = chestA * 0.95 + upperR * 0.5;
  // Tilt the arm out far enough that the hand clears the hips.
  const clearX = hipA + wristR * 1.3 + 0.01 * H;
  const armTilt = Math.min(0.35, Math.max(0.1, Math.atan((clearX - armX) / (armY - y.hip))));

  return { H, chest, waist, hip, chestA, waistA, hipA, neckR, y, torso, leg, legX, arm, armX, armY, armTilt };
}

/** Interpolated radius of a profile at height y (0 outside it). */
export function radiusAt(profile: Profile, y: number): number {
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, y0] = profile[i];
    const [r1, y1] = profile[i + 1];
    if (y >= y0 && y <= y1) return y1 === y0 ? Math.max(r0, r1) : r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return 0;
}

/** A surface of revolution through (radius, y) points, bottom to top. */
export function lathe(points: Profile, material: THREE.Material): THREE.Mesh {
  const pts = points.map(([r, y]) => new THREE.Vector2(Math.max(r, 0), y));
  const geometry = new THREE.LatheGeometry(pts, SEGMENTS);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material);
}

/** Places a mesh built along y=0-down as a left (+1) or right (-1) arm. */
export function placeArm(mesh: THREE.Object3D, layout: BodyLayout, side: number) {
  mesh.position.set(side * layout.armX, layout.armY, 0);
  mesh.rotation.z = side * layout.armTilt;
}

export function buildMannequin(input: MannequinInput): THREE.Group {
  const L = bodyLayout(input);
  const { H } = L;
  const material = new THREE.MeshStandardMaterial({ color: 0xd8d2c8, roughness: 0.75, metalness: 0 });
  const body = new THREE.Group();
  body.name = "mannequin";

  const torso = lathe(L.torso, material);
  torso.scale.set(1, 1, DEPTH);
  torso.name = "torso";
  body.add(torso);

  const neck = lathe(
    [
      [0, 0.8 * H],
      [L.neckR, 0.8 * H],
      [L.neckR, 0.875 * H],
      [0, 0.875 * H],
    ],
    material,
  );
  neck.name = "neck";
  body.add(neck);

  const headR = 0.062 * H;
  const head = new THREE.Mesh(new THREE.SphereGeometry(headR, SEGMENTS, SEGMENTS / 2), material);
  head.scale.set(0.82, 1, 0.95);
  head.position.set(0, H - headR, 0);
  head.name = "head";
  body.add(head);

  for (const side of [-1, 1]) {
    const leg = lathe(L.leg, material);
    leg.position.x = side * L.legX;
    leg.name = side < 0 ? "leg-right" : "leg-left";
    body.add(leg);

    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.055 * H, 0.04 * H, 0.15 * H), material);
    foot.position.set(side * L.hipA * 0.5, 0.02 * H, 0.035 * H);
    foot.name = side < 0 ? "foot-right" : "foot-left";
    body.add(foot);

    const arm = lathe(L.arm, material);
    placeArm(arm, L, side);
    arm.name = side < 0 ? "arm-right" : "arm-left";
    body.add(arm);
  }

  return body;
}
