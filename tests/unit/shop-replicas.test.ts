// The shop only lists items with 3D replicas (src/lib/shop.ts + src/lib/replicas.ts).
import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));

import { getProducts } from "@/lib/shop";
import { REPLICAS } from "@/lib/replicas";

const handles = Object.keys(REPLICAS);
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
      const products =
        page === 1
          ? [product("some-other-tee", "Plain Tee"), product(handles[0], "Fleet Tee"), product(handles[2], "Barn Jacket")]
          : page === 2
            ? [product(handles[1], "Logo Hoodie"), product(handles[3], "Fleece Sweatpant"), product(handles[4], "Gym Short")]
            : [];
      return new Response(JSON.stringify({ products }));
    }));
    const ps = await (getProducts as unknown as () => Promise<{ title: string; url: string }[]>)();
    expect(ps.map((p) => p.title)).toEqual(["Fleet Tee", "Logo Hoodie", "Barn Jacket", "Fleece Sweatpant", "Gym Short"]);
    expect(urls.filter((u) => u.includes("products.json?"))).toHaveLength(2);
  });

  it("fetches a replica directly if it isn't in the catalogue pages, showing all its sizes", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("products.json?")) {
        const page = Number(new URL(url).searchParams.get("page"));
        return new Response(JSON.stringify({ products: page === 1 ? handles.slice(0, 4).map((h) => product(h, `Item ${h}`)) : [] }));
      }
      if (url.endsWith(`/products/${handles[4]}.json`)) {
        return new Response(JSON.stringify({ product: product(handles[4], "Gym Short", undefined) }));
      }
      return new Response("not found", { status: 404 });
    }));
    const ps = await (getProducts as unknown as () => Promise<{ title: string; sizes: string[] }[]>)();
    expect(ps).toHaveLength(5);
    expect(ps.at(-1)).toMatchObject({ title: "Gym Short", sizes: ["S", "M", "L"] });
  });

  it("still shows the other replicas if one can't be fetched at all", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("products.json?") && url.includes("page=1")) {
        return new Response(JSON.stringify({ products: handles.slice(1).map((h) => product(h, `Item ${h}`)) }));
      }
      if (url.includes("products.json?")) return new Response(JSON.stringify({ products: [] }));
      return new Response("not found", { status: 404 });
    }));
    expect(await (getProducts as unknown as () => Promise<unknown[]>)()).toHaveLength(4);
  });
});
