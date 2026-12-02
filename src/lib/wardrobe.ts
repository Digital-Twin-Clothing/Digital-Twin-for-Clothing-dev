import type { ClothingType } from "@/lib/shop";

/** What a piece of clothing covers: tops (and jackets) or bottoms. A top and a bottom can be worn together. */
export type Slot = "top" | "bottom";

const TOPS = new Set<ClothingType>(["T-Shirts", "Shirts", "Tops", "Sweaters & Hoodies", "Outerwear", "Dresses", "Sets & Jumpsuits"]);
const BOTTOMS = new Set<ClothingType>(["Pants", "Jeans", "Shorts", "Leggings"]);

export function slotOf(type: ClothingType): Slot | null {
  return TOPS.has(type) ? "top" : BOTTOMS.has(type) ? "bottom" : null;
}
