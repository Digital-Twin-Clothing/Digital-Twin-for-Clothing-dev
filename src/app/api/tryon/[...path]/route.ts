import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { tryonApiBaseUrl, userAvatarId } from "@/lib/tryon";

const PRESET_AVATARS = new Set(["avatar_slim", "avatar_athletic", "avatar_plus"]);
const ALLOWED_STATIC_PREFIXES = ["catalog/", "fitted_outputs/"];

async function getSignedInUserId(): Promise<string | null> {
  try {
    return (await auth())?.user?.id ?? null;
  } catch {
    return null;
  }
}

function isAllowedAvatarId(avatarId: string, userId: string | null): boolean {
  if (PRESET_AVATARS.has(avatarId)) return true;
  return Boolean(userId && avatarId === userAvatarId(userId));
}

function isAllowedFittedStatic(rel: string, userId: string | null): boolean {
  const ownAvatarId = userId ? userAvatarId(userId) : null;
  if (rel.startsWith("fitted_outputs/user_avatars/")) {
    const file = rel.slice("fitted_outputs/user_avatars/".length);
    if (file.includes("/") || !ownAvatarId) return false;
    return file === `${ownAvatarId}.glb`;
  }
  if (rel.startsWith("fitted_outputs/fit_")) {
    const file = rel.slice("fitted_outputs/".length);
    if (file.includes("/")) return false;
    for (const preset of PRESET_AVATARS) {
      if (file.startsWith(`fit_${preset}_`)) return true;
    }
    return Boolean(ownAvatarId && file.startsWith(`fit_${ownAvatarId}_`));
  }
  return false;
}

function buildUpstreamUrl(segments: string[], search: string, userId: string | null): { url: string; filterAvatars?: boolean } | { error: string; status: number } {
  if (segments.some((s) => !s || s === "." || s === ".." || s.includes("\\"))) {
    return { error: "Invalid try-on path", status: 400 };
  }
  const joined = segments.join("/");
  const base = tryonApiBaseUrl();

  if (joined === "health") return { url: `${base}/health${search}` };
  if (joined === "catalog") return { url: `${base}/api/v1/catalog${search}` };
  if (joined === "fit") return { url: `${base}/api/v1/tryon/fit${search}` };
  if (joined === "avatars") return { url: `${base}/api/v1/avatars${search}`, filterAvatars: true };

  if (segments[0] === "avatars" && segments.length === 2) {
    const target = segments[1];
    if (target === "upload" || target === "reconstruct") {
      if (!userId) return { error: "Sign in to upload or build a personal avatar", status: 401 };
      const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
      params.set("avatar_id", userAvatarId(userId));
      return { url: `${base}/api/v1/avatars/${target}?${params.toString()}` };
    }
    if (!isAllowedAvatarId(target, userId)) {
      return { error: userId ? "Forbidden" : "Not signed in", status: userId ? 403 : 401 };
    }
    return { url: `${base}/api/v1/avatars/${encodeURIComponent(target)}${search}` };
  }

  if (segments[0] === "static") {
    const rel = segments.slice(1).join("/");
    if (!ALLOWED_STATIC_PREFIXES.some((p) => rel.startsWith(p))) {
      return { error: "Invalid try-on path", status: 400 };
    }
    if (rel.startsWith("fitted_outputs/") && !isAllowedFittedStatic(rel, userId)) {
      return { error: userId ? "Forbidden" : "Not signed in", status: userId ? 403 : 401 };
    }
    return { url: `${base}/static/${rel}${search}` };
  }

  return { error: "Not found", status: 404 };
}

async function proxy(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const reqUrl = new URL(request.url);
  const userId = await getSignedInUserId();
  const target = buildUpstreamUrl(path, reqUrl.search, userId);

  if ("error" in target) {
    return NextResponse.json({ error: target.error }, { status: target.status });
  }

  try {
    const init: RequestInit = {
      method: request.method,
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    };

    if (request.method !== "GET" && request.method !== "HEAD") {
      const contentType = request.headers.get("content-type");
      if (path.join("/") === "fit") {
        const payload = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (!payload || typeof payload.avatar_id !== "string") {
          return NextResponse.json({ error: "Invalid fit request" }, { status: 400 });
        }
        if (!isAllowedAvatarId(payload.avatar_id, userId)) {
          return NextResponse.json({ error: userId ? "Forbidden" : "Not signed in" }, { status: userId ? 403 : 401 });
        }
        delete payload.custom_body_obj_path;
        init.headers = { "Content-Type": "application/json" };
        init.body = JSON.stringify(payload);
      } else if (path.join("/") === "avatars/reconstruct") {
        const payload = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (!payload || !userId) {
          return NextResponse.json({ error: "Invalid request" }, { status: 400 });
        }
        payload.avatar_id = userAvatarId(userId);
        init.headers = { "Content-Type": "application/json" };
        init.body = JSON.stringify(payload);
      } else {
        if (contentType) init.headers = { "Content-Type": contentType };
        init.body = await request.arrayBuffer();
      }
    }

    const res = await fetch(target.url, init);
    if (target.filterAvatars && res.ok) {
      const data = (await res.json()) as { avatars?: Array<{ avatar_id: string }> };
      const filtered = (data.avatars ?? []).filter((a) => isAllowedAvatarId(a.avatar_id, userId));
      return NextResponse.json({ avatars: filtered }, { status: res.status });
    }

    const body = await res.arrayBuffer();
    const headers = new Headers();
    const resType = res.headers.get("content-type");
    if (resType) headers.set("Content-Type", resType);
    if (path[0] === "static" && path.at(-1)?.endsWith(".glb")) {
      headers.set("Content-Type", "model/gltf-binary");
      headers.set("Cache-Control", path[1] === "catalog" ? "public, max-age=3600" : "no-store");
    }

    return new Response(body, { status: res.status, headers });
  } catch (err) {
    console.error("Try-on proxy error:", err);
    return NextResponse.json(
      {
        error:
          "3D Try-On service is offline. Start it locally with: cd tryon-service && uvicorn server:app --port 8000",
      },
      { status: 503 },
    );
  }
}

export async function GET(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return proxy(request, ctx);
}

export async function POST(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return proxy(request, ctx);
}
