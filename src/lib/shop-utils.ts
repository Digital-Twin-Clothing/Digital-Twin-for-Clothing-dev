import type { GarmentChart } from "@/lib/garment-chart";

export type ClothingType =
  | "T-Shirts"
  | "Shirts"
  | "Tops"
  | "Sweaters & Hoodies"
  | "Outerwear"
  | "Pants"
  | "Jeans"
  | "Shorts"
  | "Leggings"
  | "Dresses"
  | "Sets & Jumpsuits";

export type Product = {
  id: string;
  title: string;
  price: number;
  image: string;
  images: string[];
  description: string;
  materials: string | null;
  brand: string;
  type: ClothingType;
  /** Whose size chart applies; null when the store does not say. */
  gender: "men" | "women" | null;
  sizes: string[];
  /** Colour names from the store's colour option, if it has one. */
  colors: string[];
  /** The store's own measurements of this garment per size, when it publishes them. */
  garment: GarmentChart | null;
  /** Link to the product on the original store, or /try-on for 3D catalog items. */
  url: string;
  is3DReady?: boolean;
  garmentId?: string;
  glbUrl?: string;
  colorHex?: string;
};

/** Maps any shop product to the closest rigged 3D garment in the try-on catalog. */
export function mapProductToTryOnGarment(
  product: Pick<Product, "title" | "type"> & { garmentId?: string },
): string {
  if (product.garmentId) return product.garmentId;
  const t = product.title.toLowerCase();
  if (product.type === "Jeans" || /\b(jean|denim)\b/i.test(t)) return "relaxed-denim-jeans";
  if (product.type === "Pants" || product.type === "Leggings" || product.type === "Shorts") {
    return /jogger|sweatpant|track|legging|tight/i.test(t)
      ? "tapered-athletic-joggers"
      : "straight-leg-chinos";
  }
  if (/suede|biker/i.test(t)) return "suede-biker-jacket";
  if (/leather|moto/i.test(t)) return "classic-leather-jacket";
  if (/blazer|suit|coat|trench|jacket|parka|bomber/i.test(t) || product.type === "Outerwear") {
    return "tailored-suit-blazer";
  }
  if (/cardigan|knit|sweater|hoodie|sweatshirt|pullover|fleece/i.test(t) || product.type === "Sweaters & Hoodies") {
    return "knit-button-cardigan";
  }
  if (/polo/i.test(t)) return "classic-pique-polo";
  if (/tank|crop|seamless|set|legging|active|sport/i.test(t) || product.type === "Sets & Jumpsuits" || product.type === "Tops") {
    return "athletic-active-set";
  }
  if (/shirt|button|oxford|poplin|woven/i.test(t) || product.type === "Shirts") {
    return "smart-button-shirt";
  }
  return "classic-pique-polo";
}

const COLOR_MAP: [RegExp, string][] = [
  [/\b(black|onyx|obsidian|midnight)\b/i, "#242629"],
  [/\b(charcoal|graphite|slate|ash)\b/i, "#464b52"],
  [/\b(white|ivory|cream|ecru|oat|bone)\b/i, "#ebe6dc"],
  [/\b(navy|indigo)\b/i, "#253852"],
  [/\b(blue|cobalt|sky|denim)\b/i, "#3b6598"],
  [/\b(olive|sage|moss|forest|green)\b/i, "#4c5c46"],
  [/\b(khaki|beige|sand|tan|camel|taupe)\b/i, "#b8a68e"],
  [/\b(brown|espresso|chocolate|mocha|suede)\b/i, "#5c4333"],
  [/\b(burgundy|maroon|wine|crimson|red|rust|terracotta)\b/i, "#7f3430"],
  [/\b(pink|rose|blush|coral)\b/i, "#c9858c"],
  [/\b(grey|gray|heather)\b/i, "#8a8f96"],
];

export function inferProductColorHex(title: string): string | null {
  for (const [re, hex] of COLOR_MAP) if (re.test(title)) return hex;
  return null;
}
