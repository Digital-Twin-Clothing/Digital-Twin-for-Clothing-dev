// Clothing type detection (classify in src/lib/shop.ts).
import { describe, it, expect, vi } from "vitest";

vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));

import { classify } from "@/lib/shop";
import { parseGarmentChart } from "@/lib/garment-chart";

const p = (title: string, product_type = "") => ({ title, product_type });
const table = (head: string[], row: string[]) =>
  `<table><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr><tr>${row.map((c) => `<td>${c}</td>`).join("")}</tr></table>`;
const PANTS_CHART = parseGarmentChart(table(["SIZE", "WAIST (RELAXED)", "INSEAM LENGTH", "FRONT RISE"], ["M", "32", "30", "12"]));
const SHORTS_CHART = parseGarmentChart(table(["SIZE", "WAIST (RELAXED)", "INSEAM LENGTH"], ["M", "32", "7"]));
const TOP_CHART = parseGarmentChart(table(["SIZE", "BODY LENGTH", "CHEST WIDTH", "SLEEVE LENGTH"], ["M", "28", "22", "34"]));

describe("classify", () => {
  it("lets the garment's name win over its material", () => {
    expect(classify(p("ALD / Porsche Performance Fleece Sweatpant", "Pants"))).toBe("Pants");
    expect(classify(p("Cashmere Embroidered Logo Sweatpant", "Sweatpants"))).toBe("Pants");
    expect(classify(p("ALD / The North Face Denali Fleece Pant"))).toBe("Pants");
    expect(classify(p("Denim Chore Coat"))).toBe("Outerwear");
    expect(classify(p("Flocked Denim Jacket"))).toBe("Outerwear");
    expect(classify(p("Denim Western Shirt"))).toBe("Shirts");
  });

  it("still uses material words when nothing names the garment", () => {
    expect(classify(p("Selvedge Denim", "Bottoms"))).toBe("Pants");
    expect(classify(p("Heavyweight Fleece"))).toBe("Sweaters & Hoodies");
    expect(classify(p("Indigo Denim"))).toBe("Jeans");
  });

  it("does not read a short-sleeve shirt as shorts", () => {
    expect(classify(p("Linen Short Sleeve Shirt"))).toBe("Shirts");
    expect(classify(p("ALD / New Balance SONNY NY Gym Short"))).toBe("Shorts");
  });

  it("trusts the garment measurements over the words for top vs bottom", () => {
    expect(classify(p("Fleece Jogger Sweater Knit"), PANTS_CHART)).toBe("Pants");
    expect(classify(p("Mesh Knit Practice"), SHORTS_CHART)).toBe("Shorts");
    expect(classify(p("Selvedge Denim"), TOP_CHART)).toBe("Tops");
    expect(classify(p("Denim Trucker Jacket"), TOP_CHART)).toBe("Outerwear");
  });

  it("still leaves out things that aren't clothing", () => {
    expect(classify(p("Logo Hat"))).toBeNull();
    expect(classify(p("Wool Socks"))).toBeNull();
  });
});
