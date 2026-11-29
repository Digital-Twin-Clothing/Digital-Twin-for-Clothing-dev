// A simple stand-in 3D body, built from height and chest/waist/hip girths.
// It is a smooth mannequin, not a scan of the user: it is shown until the real
// model from the photo pipeline is ready. Units are metres, y is up, feet at y = 0.

import * as THREE from "three";

export type MannequinInput = {
  heightCm: number;
  chestCm?: number | null;
  waistCm?: number | null;
  hipCm?: number | null;
};

/** Typical adult girths as a share of height, used for anything not entered. */
const DEFAULT_RATIO = { chest: 0.55, waist: 0.47, hip: 0.56 };
/** Torso cross-sections are ellipses this deep relative to their width. */
const DEPTH = 0.72;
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

/** A closed surface of revolution through (radius, y) points, bottom to top. */
function lathe(points: [number, number][], material: THREE.Material): THREE.Mesh {
  const pts = points.map(([r, y]) => new THREE.Vector2(Math.max(r, 0), y));
  const geometry = new THREE.LatheGeometry(pts, SEGMENTS);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material);
}

export function buildMannequin(input: MannequinInput): THREE.Group {
  const { H, chest, waist, hip } = bodySizes(input);
  const material = new THREE.MeshStandardMaterial({ color: 0xd8d2c8, roughness: 0.75, metalness: 0 });
  const body = new THREE.Group();
  body.name = "mannequin";

  const chestA = semiAxisFromGirth(chest);
  const waistA = semiAxisFromGirth(waist);
  const hipA = semiAxisFromGirth(hip);
  const neckR = 0.022 * H;

  // Torso: crotch to neck base, elliptical in cross-section.
  const torso = lathe(
    [
      [0, 0.465 * H],
      [hipA * 0.7, 0.47 * H],
      [hipA, 0.515 * H],
      [(hipA + waistA) / 2, 0.57 * H],
      [waistA, 0.615 * H],
      [(waistA + chestA) / 2, 0.67 * H],
      [chestA, 0.72 * H],
      [chestA * 0.97, 0.775 * H],
      [chestA * 0.8, 0.81 * H],
      [neckR * 1.6, 0.825 * H],
      [0, 0.83 * H],
    ],
    material,
  );
  torso.scale.set(1, 1, DEPTH);
  torso.name = "torso";
  body.add(torso);

  // Neck and head.
  const neck = lathe(
    [
      [0, 0.8 * H],
      [neckR, 0.8 * H],
      [neckR, 0.875 * H],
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

  // Legs: thigh girth follows the hips.
  const thighR = (0.58 * hip) / (2 * Math.PI);
  const kneeR = (0.37 * hip) / (2 * Math.PI);
  const calfR = (0.36 * hip) / (2 * Math.PI);
  const ankleR = (0.22 * hip) / (2 * Math.PI);
  for (const side of [-1, 1]) {
    const leg = lathe(
      [
        [0, 0.035 * H],
        [ankleR, 0.04 * H],
        [ankleR * 1.05, 0.08 * H],
        [calfR, 0.19 * H],
        [kneeR, 0.28 * H],
        [thighR * 0.92, 0.38 * H],
        [thighR, 0.46 * H],
        [thighR * 0.9, 0.5 * H],
        [0, 0.51 * H],
      ],
      material,
    );
    leg.position.x = side * hipA * 0.48;
    leg.name = side < 0 ? "leg-right" : "leg-left";
    body.add(leg);

    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.055 * H, 0.04 * H, 0.15 * H), material);
    foot.position.set(side * hipA * 0.5, 0.02 * H, 0.035 * H);
    foot.name = side < 0 ? "foot-right" : "foot-left";
    body.add(foot);
  }

  // Arms hang slightly away from the body. Built pointing down from the shoulder joint.
  const upperR = (0.33 * chest) / (2 * Math.PI);
  const elbowR = (0.27 * chest) / (2 * Math.PI);
  const wristR = (0.17 * chest) / (2 * Math.PI);
  for (const side of [-1, 1]) {
    const arm = lathe(
      [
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
      ],
      material,
    );
    // Tilt the arm out far enough that the hand clears the hips.
    const shoulderX = chestA * 0.95 + upperR * 0.5;
    const clearX = hipA + wristR * 1.3 + 0.01 * H;
    const tilt = Math.min(0.35, Math.max(0.1, Math.atan((clearX - shoulderX) / (0.785 * H - 0.515 * H))));
    arm.position.set(side * shoulderX, 0.785 * H, 0);
    arm.rotation.z = side * tilt;
    arm.name = side < 0 ? "arm-right" : "arm-left";
    body.add(arm);
  }

  return body;
}
