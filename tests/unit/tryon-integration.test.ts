import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const authMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ auth: authMock }));

import { mapProductToTryOnGarment } from "@/lib/shop-utils";
import { load3DCatalogProducts } from "@/lib/shop";
import { GET as tryonGet, POST as tryonPost } from "@/app/api/tryon/[...path]/route";

describe("mapProductToTryOnGarment & 3D catalog", () => {
  it("loads the 3D catalog products directly for /shop", () => {
    const items = load3DCatalogProducts();
    expect(items.length).toBeGreaterThanOrEqual(7);
    expect(items[0].is3DReady).toBe(true);
    expect(items[0].glbUrl).toContain("/api/tryon/static/");
  });

  it("maps pants/joggers/chinos/jeans to the right 3D bottom garment", () => {
    expect(mapProductToTryOnGarment({ title: "Crest Joggers", type: "Pants" })).toBe("tapered-athletic-joggers");
    expect(mapProductToTryOnGarment({ title: "Everyday Chino Pant", type: "Pants" })).toBe("straight-leg-chinos");
    expect(mapProductToTryOnGarment({ title: "Slim Denim", type: "Jeans" })).toBe("relaxed-denim-jeans");
  });

  it("maps outerwear, shirts, knitwear, and activewear to real 3D models", () => {
    expect(mapProductToTryOnGarment({ title: "Moto Leather Jacket", type: "Outerwear" })).toBe(
      "classic-leather-jacket",
    );
    expect(mapProductToTryOnGarment({ title: "Suede Biker", type: "Outerwear" })).toBe("suede-biker-jacket");
    expect(mapProductToTryOnGarment({ title: "Tailored Wool Blazer", type: "Outerwear" })).toBe(
      "tailored-suit-blazer",
    );
    expect(mapProductToTryOnGarment({ title: "Fine Knit Cardigan", type: "Sweaters & Hoodies" })).toBe(
      "knit-button-cardigan",
    );
    expect(mapProductToTryOnGarment({ title: "Selvedge Poplin Shirt", type: "Shirts" })).toBe("smart-button-shirt");
    expect(mapProductToTryOnGarment({ title: "Seamless Tank Set", type: "Tops" })).toBe("athletic-active-set");
  });
});

describe("/api/tryon/[...path] proxy", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    authMock.mockReset().mockResolvedValue(null);
    fetchMock = vi.fn().mockImplementation(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rejects path traversal and disallowed static prefixes", async () => {
    const traversal = await tryonGet(new Request("http://localhost:3000/api/tryon/.."), {
      params: Promise.resolve({ path: ["..", "secret"] }),
    });
    expect(traversal.status).toBe(400);

    const badStatic = await tryonGet(new Request("http://localhost:3000/api/tryon/static/server.py"), {
      params: Promise.resolve({ path: ["static", "server.py"] }),
    });
    expect(badStatic.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards catalog and fit requests to the Python try-on service", async () => {
    const res = await tryonGet(new Request("http://localhost:3000/api/tryon/catalog"), {
      params: Promise.resolve({ path: ["catalog"] }),
    });
    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe("http://127.0.0.1:8000/api/v1/catalog");

    const fitRes = await tryonPost(
      new Request("http://localhost:3000/api/tryon/fit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatar_id: "avatar_slim", garment_id: "classic-leather-jacket", size: "M" }),
      }),
      { params: Promise.resolve({ path: ["fit"] }) },
    );
    expect(fitRes.status).toBe(200);
    expect(fetchMock.mock.calls[1][0]).toBe("http://127.0.0.1:8000/api/v1/tryon/fit");
  });

  it("serves static GLB files with model/gltf-binary content type", async () => {
    fetchMock.mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    const res = await tryonGet(
      new Request("http://localhost:3000/api/tryon/static/catalog/avatars/avatar_slim.glb"),
      { params: Promise.resolve({ path: ["static", "catalog", "avatars", "avatar_slim.glb"] }) },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("model/gltf-binary");
  });

  it("blocks anonymous and cross-user access to private user avatars and strips custom_body_obj_path", async () => {
    const anonPrivateGlb = await tryonGet(
      new Request("http://localhost:3000/api/tryon/static/fitted_outputs/user_avatars/user_victim.glb"),
      { params: Promise.resolve({ path: ["static", "fitted_outputs", "user_avatars", "user_victim.glb"] }) },
    );
    expect(anonPrivateGlb.status).toBe(401);

    const anonUpload = await tryonPost(
      new Request("http://localhost:3000/api/tryon/avatars/upload", { method: "POST", body: "v 0 0 0" }),
      { params: Promise.resolve({ path: ["avatars", "upload"] }) },
    );
    expect(anonUpload.status).toBe(401);

    authMock.mockResolvedValue({ user: { id: "u1" } });
    const crossUser = await tryonGet(
      new Request("http://localhost:3000/api/tryon/static/fitted_outputs/user_avatars/user_victim.glb"),
      { params: Promise.resolve({ path: ["static", "fitted_outputs", "user_avatars", "user_victim.glb"] }) },
    );
    expect(crossUser.status).toBe(403);

    fetchMock.mockImplementationOnce(
      async () =>
        new Response(
          JSON.stringify({ avatars: [{ avatar_id: "avatar_slim" }, { avatar_id: "user_u1" }, { avatar_id: "user_other" }] }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );
    const listRes = await tryonGet(new Request("http://localhost:3000/api/tryon/avatars"), {
      params: Promise.resolve({ path: ["avatars"] }),
    });
    const listJson = (await listRes.json()) as { avatars: Array<{ avatar_id: string }> };
    expect(listJson.avatars.map((a) => a.avatar_id)).toEqual(["avatar_slim", "user_u1"]);

    const fitRes = await tryonPost(
      new Request("http://localhost:3000/api/tryon/fit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          avatar_id: "user_u1",
          garment_id: "smart-button-shirt",
          size: "M",
          custom_body_obj_path: "/etc/passwd",
        }),
      }),
      { params: Promise.resolve({ path: ["fit"] }) },
    );
    expect(fitRes.status).toBe(200);
    const forwardedBody = JSON.parse(fetchMock.mock.calls.at(-1)![1].body as string);
    expect(forwardedBody.custom_body_obj_path).toBeUndefined();
  });
});
