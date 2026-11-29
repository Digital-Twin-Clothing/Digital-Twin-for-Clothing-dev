import { unstable_cache } from "next/cache";
import { parseGarmentChart, withoutTables, type GarmentChart } from "@/lib/garment-chart";
import { REPLICAS } from "@/lib/replicas";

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
  /** Link to the product on the original store. */
  url: string;
};

type ShopifyProduct = {
  id: number;
  title: string;
  handle: string;
  body_html: string | null;
  vendor: string;
  product_type: string;
  tags: string[] | string;
  options: { name: string; values: string[] }[];
  /** `available` is missing from single-product responses; treat that as in stock. */
  variants: { price: string; available?: boolean; option1: string | null; option2: string | null; option3: string | null }[];
  images: { src: string }[];
};

type Store = {
  key: string;
  domain: string;
  pages: number;
  /** Used when a product is not tagged men's or women's. */
  defaultGender?: "men" | "women";
  /** Only keep products that come with garment measurements. */
  onlyMeasured?: boolean;
  /** Most products to keep from this store (default MAX_PER_STORE). */
  max?: number;
  /** Only these products (by handle), in this order. */
  handles?: string[];
};

const STORES: Store[] = [
  // Paused: these stores don't publish garment measurements, so sizing and the 3D
  // try-on can only guess for them. Uncomment to bring them back.
  // { key: "gs", domain: "gymshark.com", pages: 2 },
  // { key: "fn", domain: "fashionnova.com", pages: 2 },
  // { key: "ts", domain: "taylorstitch.com", pages: 1 },
  // Publishes per-size garment measurements; untagged items are menswear.
  // Only the items we have calibrated 3D replicas for (see src/lib/replicas.ts).
  { key: "ald", domain: "aimeleondore.com", pages: 8, defaultGender: "men", handles: Object.keys(REPLICAS) },
];

const MAX_PER_STORE = 130;

// Order matters: first match wins. Items that match EXCLUDE are not clothing we want.
const EXCLUDE =
  /lingerie|bra\b|bralette|underwear|thong|brief|sock|hat\b|cap\b|beanie|bag|backpack|belt|wallet|scarf|glove|sneaker|shoe|boot|sandal|slipper|heel|gift|card|bottle|towel|mask|jewel|necklace|earring|ring\b|sunglass|keychain|sticker|candle|swim|bikini|bodysuit|shapewear|placeholder|accessor/i;

// Words that name the garment itself. These win over material words, so a
// "Fleece Sweatpant" is pants and a "Denim Jacket" is outerwear.
const GARMENT_WORDS: [RegExp, ClothingType][] = [
  [/dress|gown|skirt/i, "Dresses"],
  [/jumpsuit|romper|matching set|\bset\b|co-?ord|tracksuit/i, "Sets & Jumpsuits"],
  [/legging|tights|yoga pant/i, "Leggings"],
  [/\bjeans?\b/i, "Jeans"],
  [/\bshorts?\b(?![\s-]*sleeve)/i, "Shorts"],
  [/pant|trouser|jogger|chino|\bbottoms?\b|sweatpant/i, "Pants"],
  [/jacket|coat|outerwear|parka|vest|puffer|bomber|windbreaker|anorak|overshirt|blazer/i, "Outerwear"],
  [/hoodie|sweatshirt|sweater|cardigan|pullover|crewneck|jumper|quarter-?zip|half-?zip/i, "Sweaters & Hoodies"],
  [/t-?shirt|\btees?\b/i, "T-Shirts"],
  [/shirt|button|polo|henley/i, "Shirts"],
  [/top|tank|crop|bandeau|blouse|cami|corset|ss |ls |sleeveless|jersey/i, "Tops"],
];

// Material words: only used when nothing names the garment.
const MATERIAL_WORDS: [RegExp, ClothingType][] = [
  [/denim/i, "Jeans"],
  [/knit|fleece/i, "Sweaters & Hoodies"],
  [/woven/i, "Shirts"],
];

const BOTTOM_TYPES: ClothingType[] = ["Pants", "Jeans", "Shorts", "Leggings"];

/** Stores mark this in the product type ("Womens>Apparel>…") or the tags ("WOMENS", "MENS"). */
export function genderOf(p: Pick<ShopifyProduct, "product_type" | "tags">): "men" | "women" | null {
  const text = `${p.product_type} ${Array.isArray(p.tags) ? p.tags.join(" ") : p.tags}`;
  if (/\bwom[ae]n'?s?\b/i.test(text)) return "women";
  if (/\bm[ae]n'?s?\b/i.test(text)) return "men";
  return null;
}

/**
 * The clothing type, from the product's name first, then the store's category,
 * then material words. When the store published garment measurements, those decide
 * between top and bottom wear: an inseam or rise means bottoms, a chest or sleeve tops.
 */
export function classify(p: Pick<ShopifyProduct, "product_type" | "title">, chart?: GarmentChart | null): ClothingType | null {
  if (EXCLUDE.test(`${p.product_type} ${p.title}`)) return null;
  const match = (rules: [RegExp, ClothingType][], texts: string[]) => {
    for (const text of texts) for (const [re, type] of rules) if (re.test(text)) return type;
    return null;
  };
  let type =
    match(GARMENT_WORDS, [p.title, p.product_type]) ?? match(MATERIAL_WORDS, [p.title, p.product_type]);

  const rows = Object.values(chart ?? {});
  const bottomChart = rows.some((r) => r.inseam !== undefined || r.rise !== undefined);
  const topChart = rows.some((r) => r.chest !== undefined || r.sleeveLength !== undefined);
  if (bottomChart && !topChart && (!type || !BOTTOM_TYPES.includes(type))) {
    const inseam = Math.max(...rows.map((r) => r.inseam ?? 0));
    type = inseam > 0 && inseam < 12 ? "Shorts" : "Pants";
  } else if (topChart && !bottomChart && (!type || BOTTOM_TYPES.includes(type))) {
    const tops = GARMENT_WORDS.filter(([, t]) => !BOTTOM_TYPES.includes(t));
    type = match(tops, [p.title, p.product_type]) ?? "Tops";
  }
  return type;
}

const FIBER = /\b(cotton|polyester|nylon|elastane|spandex|wool|linen|viscose|rayon|cashmere|lyocra|modal|acrylic|lyocell|silk|leather)\b/i;

function stripHtml(html: string): string {
  return html
    .replace(/<(br|\/p|\/li|\/div)\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

function extractMaterials(text: string): string | null {
  const line = text
    .split(/\n|(?<=\.)\s/)
    .map((l) => l.trim())
    .find((l) => l.length < 200 && FIBER.test(l) && /%|fabric|made|blend|material|cotton|polyester/i.test(l));
  return line ?? null;
}

function sized(url: string): string {
  return url + (url.includes("?") ? "&" : "?") + "width=900";
}

function normalize(p: ShopifyProduct, store: Store): Product | null {
  const chart = parseGarmentChart(p.body_html);
  const type = classify(p, chart);
  if (!type || p.images.length === 0) return null;

  const idx = p.options.findIndex((o) => /size/i.test(o.name));
  const available = p.variants.filter((v) => v.available !== false);
  if (available.length === 0) return null;

  const sizeOf = (v: ShopifyProduct["variants"][number]) => (idx === 0 ? v.option1 : idx === 1 ? v.option2 : idx === 2 ? v.option3 : null);
  const order = idx >= 0 ? p.options[idx].values : [];
  const sizes = Array.from(new Set(available.map(sizeOf).filter((s): s is string => !!s && s !== "Default Title"))).sort(
    (a, b) => order.indexOf(a) - order.indexOf(b),
  );
  if (sizes.length === 0) sizes.push("One size");

  const colorIdx = p.options.findIndex((o) => /colou?r/i.test(o.name));
  const colorOf = (v: ShopifyProduct["variants"][number]) =>
    colorIdx === 0 ? v.option1 : colorIdx === 1 ? v.option2 : colorIdx === 2 ? v.option3 : null;
  const colors = Array.from(new Set(available.map(colorOf).filter((c): c is string => !!c)));

  const price = Math.min(...available.map((v) => parseFloat(v.price)));
  if (!isFinite(price) || price <= 0) return null;

  const text = stripHtml(withoutTables(p.body_html ?? ""));
  const description = text.length > 420 ? text.slice(0, 417).trimEnd() + "…" : text;

  return {
    id: `${store.key}-${p.id}`,
    title: p.title,
    price,
    image: sized(p.images[0].src),
    images: p.images.slice(0, 6).map((i) => sized(i.src)),
    description: description || `${p.title} from ${p.vendor}.`,
    materials: extractMaterials(text),
    brand: p.vendor,
    type,
    gender: genderOf(p) ?? store.defaultGender ?? null,
    sizes,
    colors,
    garment: chart,
    url: `https://${store.domain}/products/${p.handle}`,
  };
}

const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; digital-twins-shop/0.1)" };

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(15000) });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

async function fetchStore(store: Store): Promise<Product[]> {
  const wanted = store.handles ? new Set(store.handles) : null;
  const found = new Map<string, ShopifyProduct>();
  const out: Product[] = [];
  for (let page = 1; page <= store.pages; page++) {
    const data = await fetchJson<{ products: (ShopifyProduct & { handle: string })[] }>(
      `https://${store.domain}/products.json?limit=${wanted ? 250 : 100}&page=${page}`,
    );
    if (!data?.products.length) break;
    for (const p of data.products) {
      if (wanted) {
        if (wanted.has(p.handle)) found.set(p.handle, p);
        continue;
      }
      const n = normalize(p, store);
      if (n) out.push(n);
    }
    if (wanted && found.size === wanted.size) break; // got them all, stop early
  }
  if (wanted) {
    // Anything not in the catalogue pages is fetched directly (sizes then show without stock info).
    for (const handle of store.handles!) {
      const p = found.get(handle) ?? (await fetchJson<{ product: ShopifyProduct }>(`https://${store.domain}/products/${handle}.json`))?.product;
      const n = p && normalize(p, store);
      if (n) out.push(n);
    }
    return out;
  }
  const kept = store.onlyMeasured ? out.filter((p) => p.garment) : out;
  return kept.slice(0, store.max ?? MAX_PER_STORE);
}

/** Pulls clothing from every store; a failing store is skipped, not fatal. */
async function loadProducts(): Promise<Product[]> {
  const settled = await Promise.allSettled(STORES.map(fetchStore));
  const lists = settled.map((r) => (r.status === "fulfilled" ? r.value : []));
  // Interleave so the default view mixes stores instead of showing one brand first.
  const mixed: Product[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) mixed.push(l[i]);
  return mixed;
}

export const getProducts = unstable_cache(loadProducts, ["shop-products-v7", ...Object.keys(REPLICAS)], { revalidate: 3600 });

export async function getProduct(id: string): Promise<Product | undefined> {
  return (await getProducts()).find((p) => p.id === id);
}

/** Same-type items first, topped up with others, never the product itself. */
export async function getSuggested(product: Product, count = 8): Promise<Product[]> {
  const all = (await getProducts()).filter((p) => p.id !== product.id);
  const same = all.filter((p) => p.type === product.type);
  const rest = all.filter((p) => p.type !== product.type);
  return [...same, ...rest].slice(0, count);
}
