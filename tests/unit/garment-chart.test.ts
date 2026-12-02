// Store-published garment measurements: parsing (src/lib/garment-chart.ts), sizing from them
// (src/lib/fit.ts) and the 3D garment following them (src/lib/garment.ts).
import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { parseGarmentChart, parseInches, withoutTables } from "@/lib/garment-chart";
import { fitOfSize, recommendSize } from "@/lib/fit";
import { bodyLayout } from "@/lib/mannequin";
import { buildGarment } from "@/lib/garment";

// Same markup as aimeleondore.com product descriptions.
const row = (cells: string[], head = false) =>
  `<tr style="height: 22px;">\n${cells.map((c, i) => (i === 0 || head ? `<th>${c}</th>` : `<td>${c}</td>`)).join("\n")}\n</tr>`;
const table = (rows: string[][]) =>
  `<div>• Imported</div><table cellspacing="0"><tbody>${rows.map((r, i) => row(r, i === 0)).join("")}</tbody></table>`;

const TEE = table([
  ["SIZE", "BODY LENGTH", "CHEST WIDTH", "SLEEVE LENGTH"],
  ["S", "25⅞", "20½", "17¾"],
  ["M", "26¾", "21½", "18½"],
  ["L", "27⅝", "22½", "19¼"],
  ["XL", "28½", "24", "20"],
]);
const PANTS = table([
  ["SIZE", "WAIST (RELAXED)", "INSEAM LENGTH", "FRONT RISE", "LEG OPENING"],
  ["S", "30", "30¼", "12⅛", "7¾"],
  ["M", "32", "30¼", "12⅝", "8"],
  ["L", "34", "30¼", "13⅛", "8¼"],
]);

describe("parseInches", () => {
  it("reads whole numbers, fractions, decimals and inch marks", () => {
    expect(parseInches("26¾")).toBe(26.75);
    expect(parseInches("30")).toBe(30);
    expect(parseInches("12.5")).toBe(12.5);
    expect(parseInches('33"')).toBe(33);
    expect(parseInches("N/A")).toBeNull();
  });
});

describe("parseGarmentChart", () => {
  it("reads a tops table and turns the flat chest width into a circumference", () => {
    expect(parseGarmentChart(TEE)!.M).toEqual({ bodyLength: 26.75, chest: 43, sleeveLength: 18.5 });
  });

  it("reads a pants table: the waist is already a full waist size, the leg opening is flat", () => {
    expect(parseGarmentChart(PANTS)!.M).toEqual({ waist: 32, inseam: 30.25, rise: 12.625, legOpening: 16 });
  });

  it("ignores descriptions without a SIZE table", () => {
    expect(parseGarmentChart("<p>Soft cotton</p>")).toBeNull();
    expect(parseGarmentChart(null)).toBeNull();
    expect(parseGarmentChart(table([["COLOR", "BLACK"], ["S", "1"]]))).toBeNull();
  });

  it("removes tables from the description text", () => {
    expect(withoutTables(`<p>Soft</p>${TEE}<p>Care</p>`)).not.toMatch(/CHEST WIDTH/);
  });
});

describe("sizing from garment measurements", () => {
  const tee = { type: "T-Shirts" as const, gender: "men" as const, sizes: ["S", "M", "L", "XL"], garment: parseGarmentChart(TEE) };
  const pants = { type: "Pants" as const, gender: "men" as const, sizes: ["S", "M", "L"], garment: parseGarmentChart(PANTS) };
  const chest = (inches: number) => ({ chestCm: inches * 2.54 });

  it("picks the smallest size with comfortable room for a tee", () => {
    // 39" chest: S gives 2" of room (snug for a tee), M gives 4" (good).
    expect(recommendSize(tee, chest(39))).toEqual({ kind: "recommended", size: "M", source: "garment", notes: [] });
  });

  it("rates each size against the real garment", () => {
    expect(fitOfSize(tee, "S", chest(39))?.verdicts).toEqual([{ dim: "chest", verdict: "snug" }]);
    expect(fitOfSize(tee, "XL", chest(39))?.verdicts).toEqual([{ dim: "chest", verdict: "roomy" }]);
    expect(fitOfSize(tee, "S", chest(42))?.verdicts).toEqual([{ dim: "chest", verdict: "tight" }]);
    expect(fitOfSize(tee, "M", chest(39))).toMatchObject({ source: "garment", garment: { chest: 43 } });
  });

  it("treats a pants waist size equal to your waist as a good fit", () => {
    expect(recommendSize(pants, { waistCm: 32 * 2.54 })).toMatchObject({ kind: "recommended", size: "M" });
    expect(recommendSize(pants, { waistCm: 36 * 2.54 })).toMatchObject({ kind: "too-small", source: "garment" });
  });

  it("asks for the measurement the garment is sized by", () => {
    expect(recommendSize(pants, chest(40))).toEqual({ kind: "need", missing: ["waist"] });
  });

  it("falls back to the body chart when an item has no garment table", () => {
    expect(recommendSize({ ...tee, garment: null }, chest(39))).toMatchObject({ source: "standard" });
  });
});

describe("3D garment from real measurements", () => {
  const layout = bodyLayout({ heightCm: 178, chestCm: 99 });
  const box = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);

  it("a longer body length gives a lower hem", () => {
    const hem = (bodyLength: number) =>
      box(buildGarment(layout, { type: "T-Shirts", color: "#333", spec: {}, actual: { chest: 43, bodyLength } }).getObjectByName("garment-torso")!).min.y;
    expect(hem(30) - hem(26)).toBeCloseTo(-4 * 0.0254, 3);
  });

  it("a real inseam sets where the trousers end", () => {
    const g = buildGarment(layout, { type: "Pants", color: "#333", spec: {}, actual: { waist: 32, inseam: 27, legOpening: 16 } });
    const legBottom = box(g.getObjectByName("garment-leg-left")!).min.y;
    expect(legBottom).toBeCloseTo(layout.y.crotch - 27 * 0.0254, 2);
  });

  it("a very long inseam stops at the ankle instead of blowing up the leg", () => {
    const g = buildGarment(layout, { type: "Pants", color: "#333", spec: {}, actual: { waist: 32, inseam: 36, legOpening: 16 } });
    const leg = box(g.getObjectByName("garment-leg-left")!);
    expect(leg.min.y).toBeGreaterThan(layout.y.ankle);
    expect(leg.max.x - leg.min.x).toBeLessThan(0.3); // a trouser leg, not a wall
  });

  it("a bigger garment chest is drawn wider", () => {
    const width = (chest: number) => {
      const b = box(buildGarment(layout, { type: "T-Shirts", color: "#333", spec: {}, actual: { chest } }).getObjectByName("garment-torso")!);
      return b.max.x - b.min.x;
    };
    expect(width(48)).toBeGreaterThan(width(42));
  });
});
