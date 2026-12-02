// Size recommendation (src/lib/fit.ts) and gender detection (src/lib/shop.ts).
import { describe, it, expect, vi } from "vitest";

vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));

import { normalizeLetter, recommendSize } from "@/lib/fit";
import { genderOf } from "@/lib/shop";

const IN = 2.54;
const inches = (chest?: number, waist?: number, hip?: number) => ({
  chestCm: chest ? chest * IN : null,
  waistCm: waist ? waist * IN : null,
  hipCm: hip ? hip * IN : null,
});

describe("normalizeLetter", () => {
  it("turns store wording into letter sizes", () => {
    expect(normalizeLetter("Extra Extra Small")).toBe("XXS");
    expect(normalizeLetter("Extra Small")).toBe("XS");
    expect(normalizeLetter("Medium")).toBe("M");
    expect(normalizeLetter("Extra Extra Extra Large")).toBe("XXXL");
    expect(normalizeLetter("2XL")).toBe("XXL");
    expect(normalizeLetter("xl")).toBe("XL");
  });
});

describe("genderOf", () => {
  it("reads Gymshark product types and Fashion Nova / Taylor Stitch tags", () => {
    expect(genderOf({ product_type: "Womens>Apparel>Leggings", tags: [] })).toBe("women");
    expect(genderOf({ product_type: "Mens>Apparel>SS Tops", tags: [] })).toBe("men");
    expect(genderOf({ product_type: "Jeans", tags: ["WOMENS", "Denim"] })).toBe("women");
    expect(genderOf({ product_type: "Wovens", tags: "MENS, Parent Category:mens-shirts" })).toBe("men");
    expect(genderOf({ product_type: "Accessories", tags: ["Sale"] })).toBeNull();
  });
});

describe("recommendSize", () => {
  const womensLeggings = { type: "Leggings" as const, gender: "women" as const, sizes: ["XS", "S", "M", "L", "XL"] };

  it("picks the smallest size that fits every measurement that matters", () => {
    const r = recommendSize(womensLeggings, inches(undefined, 28, 38));
    expect(r).toMatchObject({ kind: "recommended", size: "M", source: "standard" });
  });

  it("sizes up when one measurement needs it, and says where it will be roomy", () => {
    const r = recommendSize(womensLeggings, inches(undefined, 26, 41));
    expect(r).toMatchObject({ kind: "recommended", size: "L" });
    if (r.kind === "recommended") expect(r.notes).toContain("May be roomy at the waist.");
  });

  it("warns when the size will be snug", () => {
    const r = recommendSize(womensLeggings, inches(undefined, 28.8, 37));
    expect(r).toMatchObject({ kind: "recommended", size: "M" });
    if (r.kind === "recommended") expect(r.notes).toContain("May be snug at the waist.");
  });

  it("understands Gymshark's spelled-out sizes", () => {
    const r = recommendSize(
      { type: "T-Shirts", gender: "men", sizes: ["Extra Small", "Small", "Medium", "Large", "Extra Large"] },
      inches(40),
    );
    expect(r).toMatchObject({ kind: "recommended", size: "Medium" });
  });

  it("uses the chest size in Taylor Stitch labels", () => {
    const r = recommendSize(
      { type: "Shirts", gender: "men", sizes: ["S - 38", "M - 40", "L - 42", "XL - 44"] },
      inches(41),
    );
    expect(r).toMatchObject({ kind: "recommended", size: "L - 42", source: "label" });
  });

  it("treats two-digit sizes as waist inches", () => {
    const r = recommendSize({ type: "Jeans", gender: "men", sizes: ["30", "32", "34", "36"] }, inches(undefined, 33));
    expect(r).toMatchObject({ kind: "recommended", size: "34", source: "label" });
  });

  it("handles women's juniors jean sizes", () => {
    const r = recommendSize(
      { type: "Jeans", gender: "women", sizes: ["1", "3", "5", "7", "9", "11"] },
      inches(undefined, 28, 38),
    );
    expect(r).toMatchObject({ kind: "recommended", size: "5", source: "standard" });
  });

  it("allows a little over a size's top before sizing up", () => {
    const r = recommendSize({ type: "Jeans", gender: "men", sizes: ["30", "32", "34"] }, inches(undefined, 32.4));
    expect(r).toMatchObject({ kind: "recommended", size: "32" });
  });

  it("says when even the largest size in stock is too small", () => {
    const r = recommendSize(womensLeggings, inches(undefined, 40, 50));
    expect(r).toMatchObject({ kind: "too-small", source: "standard" });
    expect((r as { largest: string }).largest).toBe("XL"); // the biggest size in stock is offered as the closest
  });

  it("asks for the measurements it needs", () => {
    expect(recommendSize(womensLeggings, inches(36))).toEqual({ kind: "need", missing: ["waist", "hip"] });
    expect(recommendSize({ type: "Dresses", gender: "women", sizes: ["S", "M"] }, inches(undefined, 27))).toEqual({
      kind: "need",
      missing: ["chest", "hip"],
    });
  });

  it("only compares what the size chart has (men's charts have no hips)", () => {
    const r = recommendSize({ type: "Pants", gender: "men", sizes: ["S", "M", "L"] }, inches(undefined, 33));
    expect(r).toMatchObject({ kind: "recommended", size: "M" });
  });

  it("gives up honestly on items it cannot size", () => {
    expect(recommendSize({ type: "Tops", gender: null, sizes: ["S", "M"] }, inches(36))).toEqual({ kind: "unsupported" });
    expect(recommendSize({ type: "Tops", gender: "women", sizes: ["One size"] }, inches(36))).toEqual({
      kind: "unsupported",
    });
  });

  it("only recommends sizes that are in stock", () => {
    const r = recommendSize({ type: "Leggings", gender: "women", sizes: ["XS", "L"] }, inches(undefined, 28, 38));
    expect(r).toMatchObject({ kind: "recommended", size: "L" });
  });
});

describe("the 3D collection's sizes (XS to 3XL, from the standard chart)", () => {
  const sizes = ["XS", "S", "M", "L", "XL", "XXL", "3XL"];
  const dress = { type: "Dresses" as const, gender: "women" as const, sizes };
  const jacket = { type: "Outerwear" as const, gender: "men" as const, sizes };
  const body = (chest: number, waist: number, hip: number) => ({ chestCm: chest * 2.54, waistCm: waist * 2.54, hipCm: hip * 2.54 });

  it("gives a small body a small size and a larger body a larger one", () => {
    const slim = recommendSize(jacket, body(34, 28, 36));
    const big = recommendSize(jacket, body(46, 40, 46));
    expect(slim).toMatchObject({ kind: "recommended" });
    expect(big).toMatchObject({ kind: "recommended" });
    expect(sizes.indexOf((slim as { size: string }).size)).toBeLessThan(sizes.indexOf((big as { size: string }).size));
  });

  it("finds a size for a plus-size body, up to 3XL", () => {
    expect(recommendSize(dress, body(46, 39, 49))).toMatchObject({ kind: "recommended", size: "3XL" });
    expect(recommendSize(jacket, body(48, 42, 48))).toMatchObject({ kind: "recommended" });
  });

  it("says the largest, 3XL, is the closest when the body is bigger than every size", () => {
    expect(recommendSize(dress, body(62, 61, 64))).toMatchObject({ kind: "too-small", largest: "3XL" });
  });
});
