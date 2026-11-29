// Stand-in 3D body (src/lib/mannequin.ts): checks the real dimensions of the built mesh.
import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { bodySizes, buildMannequin, girthFromSemiAxis, semiAxisFromGirth } from "@/lib/mannequin";

const box = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);

/** Girth of the torso mesh at height y, measured around its outline (in metres). */
function torsoGirthAt(body: THREE.Group, y: number): number {
  const torso = body.getObjectByName("torso") as THREE.Mesh;
  torso.updateMatrixWorld(true);
  const pos = torso.geometry.getAttribute("position");
  const v = new THREE.Vector3();
  let bestDy = Infinity;
  let pts: THREE.Vector3[] = [];
  // Lathe rings share one y; find the ring closest to y.
  const rings = new Map<number, THREE.Vector3[]>();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(torso.matrixWorld);
    const key = Math.round(v.y * 1e5);
    if (!rings.has(key)) rings.set(key, []);
    rings.get(key)!.push(v.clone());
  }
  for (const [key, ring] of rings) {
    const dy = Math.abs(key / 1e5 - y);
    if (dy < bestDy) {
      bestDy = dy;
      pts = ring;
    }
  }
  const sorted = pts.sort((a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x));
  let total = 0;
  for (let i = 0; i < sorted.length; i++) total += sorted[i].distanceTo(sorted[(i + 1) % sorted.length]);
  return total;
}

describe("mannequin", () => {
  it("girth and semi-axis conversions are inverses", () => {
    expect(girthFromSemiAxis(semiAxisFromGirth(0.9))).toBeCloseTo(0.9, 6);
  });

  it("stands on the floor and is as tall as the user", () => {
    const b = box(buildMannequin({ heightCm: 182 }));
    expect(b.min.y).toBeCloseTo(0, 2);
    expect(b.max.y).toBeCloseTo(1.82, 2);
  });

  it("uses typical proportions for measurements that were not entered", () => {
    expect(bodySizes({ heightCm: 170, waistCm: null })).toEqual({ H: 1.7, chest: 0.55 * 1.7, waist: 0.47 * 1.7, hip: 0.56 * 1.7 });
  });

  it("matches the entered waist and hip girths", () => {
    const body = buildMannequin({ heightCm: 170, chestCm: 96, waistCm: 76, hipCm: 104 });
    expect(torsoGirthAt(body, 0.615 * 1.7)).toBeCloseTo(0.76, 1);
    expect(torsoGirthAt(body, 0.515 * 1.7)).toBeCloseTo(1.04, 1);
    expect(torsoGirthAt(body, 0.72 * 1.7)).toBeCloseTo(0.96, 1);
  });

  it("gets wider when the hips are bigger", () => {
    const torso = (hipCm: number) => box(buildMannequin({ heightCm: 170, hipCm }).getObjectByName("torso")!);
    const narrow = torso(90);
    const wide = torso(120);
    expect(wide.max.x - wide.min.x).toBeGreaterThan(narrow.max.x - narrow.min.x);
  });

  it("keeps the hands clear of wide hips", () => {
    for (const hipCm of [90, 120, 140]) {
      const body = buildMannequin({ heightCm: 165, chestCm: 85, hipCm });
      body.updateMatrixWorld(true);
      const hipHalfWidth = box(body.getObjectByName("torso")!).max.x;
      const arm = body.getObjectByName("arm-left") as THREE.Mesh;
      // Lowest point of the arm (the hand) must sit outside the hips.
      const pos = arm.geometry.getAttribute("position");
      let handX = Infinity;
      let lowest = Infinity;
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(arm.matrixWorld);
        if (v.y < lowest - 1e-6) {
          lowest = v.y;
          handX = v.x;
        }
      }
      expect(handX).toBeGreaterThan(hipHalfWidth);
    }
  });
});
