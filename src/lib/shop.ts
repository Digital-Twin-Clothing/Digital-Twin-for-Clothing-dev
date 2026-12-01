import fs from "node:fs";
import path from "node:path";
import { unstable_cache } from "next/cache";
import { parseGarmentChart, withoutTables, type GarmentChart } from "@/lib/garment-chart";
import { REPLICAS } from "@/lib/replicas";
import {
  inferProductColorHex,
  mapProductToTryOnGarment,
  type ClothingType,
  type Product,
} from "@/lib/shop-utils";
import { tryonApiBaseUrl } from "@/lib/tryon";

export { inferProductColorHex, mapProductToTryOnGarment, type ClothingType, type Product };

type CatalogGarment = {
  garment_id: string;
  name: string;
  brand_style: string;
  shop_type?: ClothingType;
  price?: number;
  description?: string;
  category: "top" | "bottom";
  fabric_type: string;
  color_hex: string;
  sizes: string[];
  variants: Record<string, { glb_path: string }>;
};

function mapCatalogGarments(garments: CatalogGarment[]): Product[] {
  return garments.map((g) => {
    const mGlb = g.variants?.M?.glb_path ?? Object.values(g.variants ?? {})[0]?.glb_path ?? "";
    const glbUrl = mGlb ? `/api/tryon/static/${mGlb}` : undefined;
    const defaultType: ClothingType = g.category === "bottom" ? "Pants" : "Outerwear";
    return {
      id: `3d-${g.garment_id}`,
      title: g.name,
      price: g.price ?? (g.category === "bottom" ? 88 : 128),
      image: "",
      images: [],
      description:
        g.description ??
        `${g.name} (${g.fabric_type}) — rigged 3D garment ready for virtual try-on on your digital twin.`,
      materials: g.fabric_type,
      brand: g.brand_style,
      type: g.shop_type ?? defaultType,
      sizes: g.sizes ?? ["S", "M", "L", "XL"],
      gender: null,
      colors: [],
      garment: null,
      url: `/try-on?garment=${encodeURIComponent(g.garment_id)}`,
      is3DReady: true,
      garmentId: g.garment_id,
      glbUrl,
      colorHex: g.color_hex,
    };
  });
}

export function load3DCatalogProducts(): Product[] {
  try {
    const catPath = path.join(process.cwd(), "tryon-service", "catalog", "catalog.json");
    const raw = fs.readFileSync(catPath, "utf-8");
    const parsed = JSON.parse(raw) as { garments?: CatalogGarment[] };
    return mapCatalogGarments(parsed.garments ?? []);
  } catch {
    return [];
  }
}

async function fetchRemote3DCatalog(): Promise<Product[]> {
  try {
    const res = await fetch(`${tryonApiBaseUrl()}/api/v1/catalog`, {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const parsed = (await res.json()) as { garments?: CatalogGarment[] };
    return mapCatalogGarments(parsed.garments ?? []);
  } catch {
    return [];
  }
}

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

const MAX_PER_STORE = 80;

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

/** Pulls 3D catalog items first, followed by live partner store clothing. */
async function loadRemoteProducts(): Promise<Product[]> {
  const settled = await Promise.allSettled(STORES.map(fetchStore));
  const lists = settled.map((r) => (r.status === "fulfilled" ? r.value : []));
  const mixed: Product[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) mixed.push(l[i]);
  return mixed;
}

const getRemoteProducts = unstable_cache(loadRemoteProducts, ["shop-products-v8", ...Object.keys(REPLICAS)], { revalidate: 3600 });

export async function getProducts(): Promise<Product[]> {
  const local3D = load3DCatalogProducts();
  const threeD = local3D.length > 0 ? local3D : await fetchRemote3DCatalog();
  const remote = await getRemoteProducts();
  return [...threeD, ...remote];
}

export async function getProduct(id: string): Promise<Product | undefined> {
  if (id.startsWith("3d-")) {
    const localMatch = load3DCatalogProducts().find((p) => p.id === id);
    if (localMatch) return localMatch;
    const remoteMatch = (await fetchRemote3DCatalog()).find((p) => p.id === id);
    if (remoteMatch) return remoteMatch;
  }
  return (await getProducts()).find((p) => p.id === id);
}

/** Same-type items first, topped up with others, never the product itself. */
export async function getSuggested(product: Product, count = 8): Promise<Product[]> {
  const all = (await getProducts()).filter((p) => p.id !== product.id);
  const same = all.filter((p) => p.type === product.type);
  const rest = all.filter((p) => p.type !== product.type);
  return [...same, ...rest].slice(0, count);
}
