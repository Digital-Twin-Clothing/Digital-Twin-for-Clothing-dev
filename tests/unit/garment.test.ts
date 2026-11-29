// 3D try-on garments (src/lib/garment.ts) and per-size fit verdicts (fitOfSize in src/lib/fit.ts).
import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { bodyLayout, radiusAt } from "@/lib/mannequin";
import { buildGarment, garmentColor, garmentScales } from "@/lib/garment";
import { fitOfSize } from "@/lib/fit";
import type { ClothingType } from "@/lib/shop";

const body = { heightCm: 170, chestCm: 92, waistCm: 76, hipCm: 100 };
const layout = bodyLayout(body);
const TYPES: ClothingType[] = [
  "T-Shirts", "Shirts", "Tops", "Sweaters & Hoodies", "Outerwear",
  "Pants", "Jeans", "Shorts", "Leggings", "Dresses", "Sets & Jumpsuits",
];

describe("buildGarment", () => {
  it("builds every clothing type with valid geometry inside the body's height", () => {
    for (const type of TYPES) {
      const g = buildGarment(layout, { type, color: "#333", spec: {} });
      expect(g.children.length, type).toBeGreaterThan(0);
      g.traverse((o) => {
        const pos = (o as THREE.Mesh).geometry?.getAttribute("position");
        if (pos) for (const v of pos.array as Float32Array) expect(Number.isFinite(v), type).toBe(true);
      });
      const box = new THREE.Box3().setFromObject(g);
      expect(box.min.y, type).toBeGreaterThanOrEqual(0);
      expect(box.max.y, type).toBeLessThan(layout.H);
    }
  });

  it("tops have sleeves, tanks do not, and bottoms have two legs", () => {
    const names = (type: ClothingType) => {
      const out: string[] = [];
      buildGarment(layout, { type, color: "#333", spec: {} }).traverse((o) => o.name && out.push(o.name));
      return out;
    };
    expect(names("T-Shirts")).toContain("garment-sleeve-left");
    expect(names("Tops")).not.toContain("garment-sleeve-left");
    expect(names("Jeans").filter((n) => n.startsWith("garment-leg"))).toHaveLength(2);
    expect(names("Dresses")).toContain("garment-skirt");
  });

  it("a bigger size is roomier, and a too-small size hugs the body instead of going inside it", () => {
    const small = garmentScales(layout, { type: "T-Shirts", color: "#333", spec: { chest: 30 } });
    const large = garmentScales(layout, { type: "T-Shirts", color: "#333", spec: { chest: 44 } });
    expect(large.chest).toBeGreaterThan(small.chest);
    expect(small.chest).toBeGreaterThan(1); // never smaller than the body
    expect(small.chest).toBeLessThan(1.05);
  });

  it("the garment surface stays outside the body", () => {
    const g = buildGarment(layout, { type: "Leggings", color: "#333", spec: { waist: 24, hip: 30 } });
    const torso = g.getObjectByName("garment-torso") as THREE.Mesh;
    const pos = torso.geometry.getAttribute("position");
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      if (v.y <= layout.y.hip || v.y >= layout.y.waist) continue;
      expect(Math.hypot(v.x, v.z)).toBeGreaterThanOrEqual(radiusAt(layout.torso, v.y) * 0.999);
    }
  });
});

describe("garmentColor", () => {
  it("uses the colour option first, then the product name, then a neutral", () => {
    expect(garmentColor({ title: "Essential Tee", colors: ["Black"] })).toBe("#1d1d1f");
    expect(garmentColor({ title: "Rib Tank - Navy", colors: [] })).toBe("#1f2a44");
    expect(garmentColor({ title: "Essential Tee", colors: ["Sage Green"] })).toBe("#5b6b45");
    expect(garmentColor({ title: "Essential Tee", colors: [] })).toBe("#5c6470");
  });
});

describe("fitOfSize", () => {
  const leggings = { type: "Leggings" as const, gender: "women" as const, sizes: ["XS", "S", "M", "L"] };
  const m = { waistCm: 28 * 2.54, hipCm: 38 * 2.54 };

  it("rates each measurement for the chosen size", () => {
    expect(fitOfSize(leggings, "M", m)?.verdicts).toEqual([
      { dim: "waist", verdict: "good" },
      { dim: "hip", verdict: "good" },
    ]);
    expect(fitOfSize(leggings, "XS", m)?.verdicts).toEqual([
      { dim: "waist", verdict: "tight" },
      { dim: "hip", verdict: "tight" },
    ]);
    expect(fitOfSize(leggings, "L", m)?.verdicts.map((v) => v.verdict)).toEqual(["roomy", "roomy"]);
  });

  it("returns the size's chart values even without measurements", () => {
    expect(fitOfSize(leggings, "S", {})).toEqual({
      source: "standard",
      spec: { chest: 34, waist: 27, hip: 37 },
      verdicts: [],
    });
  });

  it("returns null for sizes it cannot chart", () => {
    expect(fitOfSize(leggings, "One size", m)).toBeNull();
    expect(fitOfSize({ ...leggings, gender: null }, "M", m)).toBeNull();
  });
});
