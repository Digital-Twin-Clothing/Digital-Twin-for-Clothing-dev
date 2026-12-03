import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/health/route";

afterEach(() => vi.unstubAllEnvs());

describe("GET /api/health", () => {
  it("reports ok with the commit and environment the image was built for", async () => {
    vi.stubEnv("COMMIT_SHA", "abc123def456");
    vi.stubEnv("APP_ENV", "dev");
    const res = GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ status: "ok", commit: "abc123def456", environment: "dev" });
  });

  it("says local when no commit was baked in", async () => {
    vi.stubEnv("COMMIT_SHA", "");
    const body = await GET().json();
    expect(body.commit).toBe("local");
  });
});
