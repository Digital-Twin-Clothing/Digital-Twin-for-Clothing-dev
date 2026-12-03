// From the stores, the shop only lists items with 3D replicas (src/lib/shop.ts + src/lib/replicas.ts).
// The try-on service's own catalog garments (ids starting "3d-") are listed too, and left out here.
import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));

import { getProducts } from "@/lib/shop";
import { REPLICAS } from "@/lib/replicas";

const handles = Object.keys(REPLICAS);
/** The products that came from the stores. */
const storeProducts = async <T extends { id: string }>() =>
  ((await (getProducts as unknown as () => Promise<T[]>)()).filter((p) => !p.id.startsWith("3d-")));
const product = (handle: string, title: string, available: boolean | undefined = true) => ({
  id: handle.length * 1000 + title.length,
  title,
  handle,
  body_html: "<p>Soft cotton.</p>",
  vendor: "Aimé Leon Dore",
  product_type: "",
  tags: [],
  options: [{ name: "Size", values: ["S", "M", "L"] }],
  variants: ["S", "M", "L"].map((s) => ({ price: "95.00", available, option1: s, option2: null, option3: null })),
  images: [1, 2, 3, 4, 5].map((i) => ({ src: `https://cdn.shopify.com/${handle}-${i}.jpg` })),
});

afterEach(() => vi.unstubAllGlobals());

describe("shop with replicas only", () => {
  it("keeps only the replica items, in order, and stops reading pages once all are found", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      const page = Number(new URL(url).searchParams.get("page"));
      // Page 1: something else plus the even-numbered replicas, page 2: the rest (reversed), page 3 never needed.
      const even = handles.filter((_, i) => i % 2 === 0);
      const odd = handles.filter((_, i) => i % 2 === 1).reverse();
      const products =
        page === 1
          ? [product("some-other-tee", "Plain Tee"), ...even.map((h) => product(h, `Item ${h}`))]
          : page === 2
            ? odd.map((h) => product(h, `Item ${h}`))
            : [product("late-item", "Late Item")];
      return new Response(JSON.stringify({ products }));
    }));
    const ps = await storeProducts<{ id: string; title: string; url: string }>();
    expect(ps.map((p) => p.title)).toEqual(handles.map((h) => `Item ${h}`)); // replica order, nothing else
    expect(urls.filter((u) => u.includes("products.json?"))).toHaveLength(2);
  });

  it("fetches a replica directly if it isn't in the catalogue pages, showing all its sizes", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("products.json?")) {
        const page = Number(new URL(url).searchParams.get("page"));
        return new Response(JSON.stringify({ products: page === 1 ? handles.slice(0, -1).map((h) => product(h, `Item ${h}`)) : [] }));
      }
      const last = handles.at(-1)!;
      if (url.endsWith(`/products/${last}.json`)) {
        return new Response(JSON.stringify({ product: product(last, "Fetched Directly Tee", undefined) }));
      }
      return new Response("not found", { status: 404 });
    }));
    const ps = await storeProducts<{ id: string; title: string; sizes: string[] }>();
    expect(ps).toHaveLength(handles.length);
    expect(ps.at(-1)).toMatchObject({ title: "Fetched Directly Tee", sizes: ["S", "M", "L"] });
  });

  it("still shows the other replicas if one can't be fetched at all", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("products.json?") && url.includes("page=1")) {
        return new Response(JSON.stringify({ products: handles.slice(1).map((h) => product(h, `Item ${h}`)) }));
      }
      if (url.includes("products.json?")) return new Response(JSON.stringify({ products: [] }));
      return new Response("not found", { status: 404 });
    }));
    expect(await storeProducts()).toHaveLength(handles.length - 1);
  });
});
