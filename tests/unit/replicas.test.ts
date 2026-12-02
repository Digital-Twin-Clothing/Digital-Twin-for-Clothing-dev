// 3D replicas: config lookup (src/lib/replicas.ts), photo mapping onto the garment
// (src/lib/human/clothes.ts) and photo background fill (src/lib/human/photos.ts).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { REPLICAS, handleOf, replicaFor } from "@/lib/replicas";
import { decodeHumanAsset } from "@/lib/human/asset";
import { shapeHuman } from "@/lib/human/shape";
import { buildOutfit, type GarmentPhotos } from "@/lib/human/clothes";
import { fillBackground } from "@/lib/human/photos";

const asset = decodeHumanAsset(JSON.parse(readFileSync("public/models/human-body.json", "utf8")));
const shape = shapeHuman(asset, { sex: "male", heightCm: 178, chestCm: 100, waistCm: 84, hipCm: 99 });

describe("replicaFor", () => {
  const images = ["a.jpg", "b.jpg", "c.jpg", "d.jpg", "e.jpg"];
  it("finds a product's replica by its store handle and resolves the photos", () => {
    expect(handleOf("https://aimeleondore.com/products/ald-porsche-fleet-tee-2")).toBe("ald-porsche-fleet-tee-2");
    const look = replicaFor({ url: "https://aimeleondore.com/products/ald-porsche-fleet-tee-2", images });
    expect(look?.front.url).toBe("c.jpg");
    expect(look?.back?.url).toBe("b.jpg");
  });

  it("returns null for other products, or when the photo is missing", () => {
    expect(replicaFor({ url: "https://aimeleondore.com/products/something-else", images })).toBeNull();
    expect(replicaFor({ url: "https://aimeleondore.com/products/ald-porsche-fleet-tee-2", images: ["a.jpg"] })).toBeNull();
  });

  it("every replica's photo boxes lie inside the photo", () => {
    for (const spec of Object.values(REPLICAS)) {
      for (const side of [spec.front, spec.back].filter(Boolean)) {
        const { x0, x1, y0, y1 } = side!.map.torso;
        expect(0 <= x0 && x0 < x1 && x1 <= 1 && 0 <= y0 && y0 < y1 && y1 <= 1).toBe(true);
      }
    }
  });
});

describe("photo mapping", () => {
  const tex = (name: string) => Object.assign(new THREE.Texture(), { name });
  const spec = REPLICAS["ald-porsche-fleet-tee-2"];
  const photos: GarmentPhotos = {
    front: { texture: tex("front"), map: spec.front.map },
    back: { texture: tex("back"), map: spec.back!.map },
  };
  const outfit = buildOutfit(asset, shape, "male", {
    type: "T-Shirts", color: "#fff", spec: {}, actual: { bodyLength: 28, chest: 44, sleeveLength: 19 }, photos,
  });
  const front = outfit.getObjectByName("garment-front") as THREE.Mesh;
  const back = outfit.getObjectByName("garment-back") as THREE.Mesh;

  it("splits the garment into a front with the front photo and a back with the back photo", () => {
    expect((front.material as THREE.MeshPhysicalMaterial).map?.name).toBe("front");
    expect((back.material as THREE.MeshPhysicalMaterial).map?.name).toBe("back");
    const z = (m: THREE.Mesh) => new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3()).z;
    expect(z(front)).toBeGreaterThan(z(back));
  });

  it("the chest centre lands in the middle of the photo's torso, the hem at its bottom", () => {
    const { x0, x1, y0, y1 } = spec.front.map.torso;
    const pos = front.geometry.getAttribute("position");
    const uv = front.geometry.getAttribute("uv");
    let chest = { d: Infinity, u: 0 }, hem = { y: Infinity, v: 0 };
    for (let i = 0; i < pos.count; i++) {
      const d = Math.abs(pos.getX(i)) + Math.abs(pos.getY(i) - shape.levels.chest);
      if (d < chest.d) chest = { d, u: uv.getX(i) };
      if (Math.abs(pos.getX(i)) < 0.05 && pos.getY(i) < hem.y) hem = { y: pos.getY(i), v: 1 - uv.getY(i) };
    }
    expect(chest.u).toBeCloseTo((x0 + x1) / 2, 1);
    expect(hem.v).toBeCloseTo(y1, 1);
    expect(hem.v).toBeGreaterThan(y0);
  });

  it("sleeves take their texture from along the photo's sleeves", () => {
    const pos = front.geometry.getAttribute("position");
    const uv = front.geometry.getAttribute("uv");
    const right = spec.front.map.sleeves![1]; // the person's left arm is on the photo's right
    const elbow = shape.joint("l-elbow");
    let best = { d: Infinity, u: 0, v: 0 };
    for (let i = 0; i < pos.count; i++) {
      // the sleeve end is the left-arm garment point closest to the elbow
      const d = Math.hypot(pos.getX(i) - elbow[0], pos.getY(i) - elbow[1], pos.getZ(i) - elbow[2]);
      if (pos.getX(i) > 0.15 && d < best.d) best = { d, u: uv.getX(i), v: 1 - uv.getY(i) };
    }
    expect(Math.abs(best.u - right.ex)).toBeLessThan(right.half * 1.5);
    expect(Math.abs(best.v - right.ey)).toBeLessThan(0.06);
  });

  it("uses the tiled fabric close-up where there is no back photo", () => {
    const hoodie = REPLICAS["ald-new-balance-sonny-ny-logo-hoodie-1"];
    const g = buildOutfit(asset, shape, "male", {
      type: "Sweaters & Hoodies", color: "#ccc", spec: {}, actual: { bodyLength: 27.5, chest: 47, sleeveLength: 35 },
      photos: { front: { texture: tex("front"), map: hoodie.front.map }, fabric: { texture: tex("fabric"), repeatCm: 12 }, hood: true },
    });
    const backMat = (g.getObjectByName("garment-back") as THREE.Mesh).material as THREE.MeshPhysicalMaterial;
    expect(backMat.map?.name).toBe("fabric");
    expect(backMat.map?.wrapS).toBe(THREE.RepeatWrapping);
  });

  it("the hood stands out from the upper back", () => {
    const hoodie = REPLICAS["ald-new-balance-sonny-ny-logo-hoodie-1"];
    const make = (hood: boolean) =>
      buildOutfit(asset, shape, "male", {
        type: "Sweaters & Hoodies", color: "#ccc", spec: {}, actual: { bodyLength: 27.5, chest: 47, sleeveLength: 35 },
        photos: { front: { texture: tex("front"), map: hoodie.front.map }, hood },
      }).getObjectByName("garment-back")!;
    /** How far back the garment reaches across the upper back, just below the neck. */
    const upperBack = (o: THREE.Object3D) => {
      const pos = (o as THREE.Mesh).geometry.getAttribute("position");
      let z = Infinity;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (y > shape.levels.neck - 0.08 && y < shape.levels.neck && Math.abs(pos.getX(i)) < 0.06) z = Math.min(z, pos.getZ(i));
      }
      return z;
    };
    expect(upperBack(make(true))).toBeLessThan(upperBack(make(false)) - 0.02);
  });
});

describe("shoulder caps", () => {
  it("read a spread of the photo instead of one spot (no smeared shoulders)", () => {
    const spec = REPLICAS["ald-porsche-racing-polo"];
    const tex = (name: string) => Object.assign(new THREE.Texture(), { name });
    const g = buildOutfit(asset, shape, "male", {
      type: "Shirts", color: "#000", spec: {}, actual: { chest: 44, bodyLength: 28, sleeveLength: 19 },
      photos: { front: { texture: tex("front"), map: spec.front.map }, back: { texture: tex("back"), map: spec.back!.map } },
    });
    const front = g.getObjectByName("garment-front") as THREE.Mesh;
    const pos = front.geometry.getAttribute("position"), uv = front.geometry.getAttribute("uv");
    const S = shape.joint("r-shoulder");
    const us: number[] = [], vs: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getX(i) - S[0]) < 0.05 && pos.getY(i) > S[1] - 0.02) (us.push(uv.getX(i)), vs.push(uv.getY(i)));
    }
    expect(us.length).toBeGreaterThan(5);
    expect(Math.max(...us) - Math.min(...us) + Math.max(...vs) - Math.min(...vs)).toBeGreaterThan(0.06);
  });
});

describe("fillBackground", () => {
  const garmentAt = (x: number, y: number) => x >= 6 && x < 14 && y >= 6 && y < 14;
  const photo = (extra?: (x: number, y: number) => number[] | null) => {
    const w = 20, h = 20;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      data.set(extra?.(x, y) ?? (garmentAt(x, y) ? [20, 90, 60, 255] : [246, 246, 246, 255]), (y * w + x) * 4);
    }
    return { w, h, data };
  };
  const at = (d: Uint8ClampedArray, w: number, x: number, y: number) => Array.from(d.slice((y * w + x) * 4, (y * w + x) * 4 + 3));

  it("paints the background in the garment's colour and leaves the garment alone", () => {
    const { w, h, data } = photo();
    fillBackground(data, w, h);
    expect(at(data, w, 10, 10)).toEqual([20, 90, 60]); // garment kept
    expect(at(data, w, 4, 10)).toEqual([20, 90, 60]); // background filled
    expect(at(data, w, 0, 0)).toEqual([20, 90, 60]); // even the far corner
  });

  it("paints over the thin bright halo around the garment, which would otherwise streak", () => {
    // A one-pixel ring brighter than the background, as anti-aliasing and JPEG compression leave.
    const { w, h, data } = photo((x, y) => {
      const ring = x >= 5 && x < 15 && y >= 5 && y < 15 && !garmentAt(x, y);
      return ring ? [255, 255, 255, 255] : null;
    });
    fillBackground(data, w, h);
    expect(at(data, w, 5, 10)).toEqual([20, 90, 60]);
    expect(at(data, w, 10, 5)).toEqual([20, 90, 60]);
  });

  it("returns photo coordinates clamped to the photo, so points outside the garment read the filled area", () => {
    const { w, h, data } = photo();
    const snap = fillBackground(data, w, h);
    expect(snap(0.5, 0.5)).toEqual([0.5, 0.5]);
    expect(snap(0.05, 0.05)).toEqual([0.05, 0.05]);
    expect(snap(1.4, -0.2)).toEqual([1, 0]);
  });
});
