// QA DEF-01: deleting an account must also remove the saved body measurements.
import { beforeEach, describe, expect, it, vi } from "vitest";

const deleted: unknown[] = [];
vi.mock("@/lib/auth", () => ({ auth: async () => ({ user: { id: "u1", email: "a@b.c" } }) }));
vi.mock("@/lib/db", () => ({
  db: {
    key: (path: string[]) => path.join("/"),
    get: async () => [{ photos: { front: "local://x/front.jpg" } }],
    delete: async (key: unknown) => void deleted.push(key),
  },
}));
vi.mock("@/lib/storage", () => ({ deleteObject: async () => undefined }));
vi.mock("@/lib/tryon", () => ({ deleteUserAvatarMesh: async () => undefined }));
vi.mock("@/lib/users", () => ({ deleteUserByEmail: async () => undefined }));

import { DELETE } from "@/app/api/account/route";

describe("DELETE /api/account", () => {
  beforeEach(() => {
    deleted.length = 0;
  });
  it("removes the photo record and the body measurements", async () => {
    const res = await DELETE();
    expect(res.status).toBe(200);
    expect(deleted).toContain("AvatarPhotos/u1");
    expect(deleted).toContain("BodyProfile/u1");
  });
});
