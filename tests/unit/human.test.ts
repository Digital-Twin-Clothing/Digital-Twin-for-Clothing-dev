// @vitest-environment jsdom
// Realistic body (src/lib/human/*): MakeHuman asset decoding, shaping to measurements,
// garments cut from the body-suit shell, and GLB export.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { decodeHumanAsset, type RawHumanAsset } from "@/lib/human/asset";
import { shapeHuman } from "@/lib/human/shape";
import { buildOutfit } from "@/lib/human/clothes";

const asset = decodeHumanAsset(JSON.parse(readFileSync("public/models/human-body.json", "utf8")) as RawHumanAsset);
const man = { sex: "male" as const, heightCm: 178, chestCm: 100, waistCm: 84, hipCm: 99 };
const woman = { sex: "female" as const, heightCm: 165, chestCm: 90, waistCm: 72, hipCm: 98 };
const box = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);
const names = (g: THREE.Object3D) => {
  const out: string[] = [];
  g.traverse((o) => o.name && out.push(o.name));
  return out;
};

describe("asset", () => {
  it("decodes the CC0 MakeHuman body with its shells, targets and measuring loops", () => {
    expect(asset.vertexCount).toBe(19158);
    expect(asset.base.length).toBe(19158 * 3);
    for (const mesh of Object.values(asset.meshes)) expect(mesh.length % 3).toBe(0);
    expect(asset.meshes.body.length / 3).toBeGreaterThan(20000);
    expect(Object.keys(asset.targets)).toEqual(expect.arrayContaining(["caucasian-male-young", "measure-waist-circ-incr"]));
    expect(asset.measures.waist[0]).toBe(asset.measures.waist.at(-1)); // closed tape loop
  });
});

describe("shapeHuman", () => {
  it("is exactly the person's height, standing on the floor and centred", () => {
    const s = shapeHuman(asset, man);
    let minY = Infinity, maxY = -Infinity, sumX = 0;
    for (let i = 0; i < 13380; i++) {
      minY = Math.min(minY, s.positions[i * 3 + 1]);
      maxY = Math.max(maxY, s.positions[i * 3 + 1]);
      sumX += s.positions[i * 3];
    }
    expect(minY).toBeCloseTo(0, 5);
    expect(maxY).toBeCloseTo(1.78, 3);
    expect(Math.abs(sumX / 13380)).toBeLessThan(0.01);
  });

  it("matches the chest, waist and hips it was asked for", () => {
    for (const person of [man, woman, { sex: "male" as const, heightCm: 185, chestCm: 92, waistCm: 76, hipCm: 92 }]) {
      const g = shapeHuman(asset, person).girthsCm;
      expect(Math.abs(g.chest - person.chestCm)).toBeLessThan(1.5);
      expect(Math.abs(g.waist - person.waistCm)).toBeLessThan(1.5);
      expect(Math.abs(g.hip - person.hipCm)).toBeLessThan(1.5);
    }
  });

  it("keeps an average build when no measurements are given", () => {
    expect(shapeHuman(asset, { sex: "female", heightCm: 170 }).params).toEqual({ build: 0, bust: 0, waist: 0, hips: 0 });
  });

  it("is a different shape for a female and a male body of the same size", () => {
    const f = shapeHuman(asset, { ...woman, sex: "female" });
    const m = shapeHuman(asset, { ...woman, sex: "male" });
    let diff = 0;
    for (let i = 0; i < 13380 * 3; i++) diff = Math.max(diff, Math.abs(f.positions[i] - m.positions[i]));
    expect(diff).toBeGreaterThan(0.02);
  });

  it("lowers the arms from MakeHuman's A-pose", () => {
    const aPose = shapeHuman(asset, { ...man, lowerArmsDeg: 0 }).joint("l-hand");
    const lowered = shapeHuman(asset, man).joint("l-hand");
    expect(Math.abs(lowered[0])).toBeLessThan(Math.abs(aPose[0]) - 0.05);
    expect(lowered[1]).toBeLessThan(aPose[1]);
  });
});

describe("buildOutfit", () => {
  const shape = shapeHuman(asset, man);
  const L = shape.levels;

  it("dresses a bare body in briefs, and a female body in a bralette too", () => {
    expect(names(buildOutfit(asset, shape, "male"))).toEqual(expect.arrayContaining(["body", "eyes", "underwear"]));
    const fShape = shapeHuman(asset, woman);
    const under = buildOutfit(asset, fShape, "female").getObjectByName("underwear")!;
    expect(box(under).max.y).toBeGreaterThan(fShape.levels.chest); // covers the bust
    expect(box(buildOutfit(asset, shape, "male").getObjectByName("underwear")!).max.y).toBeLessThan(L.waist);
  });

  /** Closest garment point to the middle of the left forearm (m). */
  const forearmGap = (g: THREE.Object3D) => {
    const e = shape.joint("l-elbow"), h = shape.joint("l-hand");
    const mid = new THREE.Vector3((e[0] + h[0]) / 2, (e[1] + h[1]) / 2, (e[2] + h[2]) / 2);
    let best = Infinity;
    g.traverse((o) => {
      const pos = (o as THREE.Mesh).geometry?.getAttribute("position");
      if (pos) for (let i = 0; i < pos.count; i++) best = Math.min(best, mid.distanceTo(new THREE.Vector3().fromBufferAttribute(pos, i)));
    });
    return best;
  };

  it("a tee ends at its real body length and leaves the forearms bare; long sleeves cover them", () => {
    const tee = buildOutfit(asset, shape, "male", {
      type: "T-Shirts", color: "#333", spec: {}, actual: { bodyLength: 26.75, chest: 43, sleeveLength: 18.5 },
    }).getObjectByName("garment")!;
    expect(box(tee).min.y).toBeCloseTo(L.neck + 0.03 - 26.75 * 0.0254, 1);
    expect(forearmGap(tee)).toBeGreaterThan(0.07);
    const sweater = buildOutfit(asset, shape, "male", {
      type: "Sweaters & Hoodies", color: "#333", spec: {}, actual: { bodyLength: 27, chest: 46, sleeveLength: 34 },
    }).getObjectByName("garment")!;
    expect(forearmGap(sweater)).toBeLessThan(0.06);
  });

  it("trousers reach the ankle and replace the briefs", () => {
    const outfit = buildOutfit(asset, shape, "male", {
      type: "Pants", color: "#333", spec: {}, actual: { waist: 32, inseam: 32, legOpening: 16 },
    });
    expect(box(outfit.getObjectByName("garment")!).min.y).toBeLessThan(L.ankle + 0.05);
    expect(names(outfit)).not.toContain("underwear");
  });

  it("a looser garment sits further from the body", () => {
    /** Front-to-back depth of the garment at chest height, near the centre line. */
    const depth = (chest: number) => {
      const g = buildOutfit(asset, shape, "male", { type: "Sweaters & Hoodies", color: "#333", spec: {}, actual: { chest, bodyLength: 27, sleeveLength: 34 } }).getObjectByName("garment")!;
      let lo = Infinity, hi = -Infinity;
      g.traverse((o) => {
        const pos = (o as THREE.Mesh).geometry?.getAttribute("position");
        if (pos) for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getY(i) - L.chest) < 0.02 && Math.abs(pos.getX(i)) < 0.06) {
          lo = Math.min(lo, pos.getZ(i));
          hi = Math.max(hi, pos.getZ(i));
        }
      });
      return hi - lo;
    };
    expect(depth(50)).toBeGreaterThan(depth(41) + 0.02);
  });

  it("keeps fabric outside the skin at the chest", () => {
    const g = buildOutfit(asset, shape, "male", { type: "T-Shirts", color: "#333", spec: {}, actual: { chest: 40, bodyLength: 27, sleeveLength: 18 } });
    const front = (o: THREE.Object3D) => {
      let z = -Infinity;
      o.traverse((m) => {
        const pos = (m as THREE.Mesh).geometry?.getAttribute("position");
        if (pos) for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getY(i) - L.chest) < 0.02 && Math.abs(pos.getX(i)) < 0.05) z = Math.max(z, pos.getZ(i));
      });
      return z;
    };
    expect(front(g.getObjectByName("garment")!)).toBeGreaterThan(front(g.getObjectByName("body")!));
  });

  it("exports as a valid GLB with fabric and body materials", async () => {
    const outfit = buildOutfit(asset, shape, "male", { type: "Outerwear", color: "#4a3b2a", spec: {}, actual: { chest: 50, bodyLength: 34, sleeveLength: 35 } });
    const glb = (await new GLTFExporter().parseAsync(outfit, { binary: true })) as ArrayBuffer;
    expect(new TextDecoder().decode(new Uint8Array(glb, 0, 4))).toBe("glTF");
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, new DataView(glb).getUint32(12, true))));
    expect(json.nodes.map((n: { name?: string }) => n.name)).toEqual(expect.arrayContaining(["body", "garment-main"]));
    expect(json.materials.some((m: { doubleSided?: boolean }) => m.doubleSided)).toBe(true);
    expect(glb.byteLength).toBeLessThan(4_000_000);
  });
});

describe("bodyLimitNote", () => {
  it("explains when the 3D body can't match the measurements, and stays quiet otherwise", async () => {
    const { bodyLimitNote } = await import("@/components/profile/Mannequin");
    const saved = { sex: "female" as const, heightCm: 162.6, chestCm: 127, waistCm: 76.2, hipCm: 61 };
    const shown = shapeHuman(asset, saved).girthsCm;
    expect(bodyLimitNote(saved, shown)).toMatch(/chest \d+ cm \(yours: 127 cm\)/);
    const normal = shapeHuman(asset, man).girthsCm;
    expect(bodyLimitNote(man, normal)).toBeNull();
  });
});
