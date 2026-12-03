// The running clock on a 3D body build (src/components/tryon/avatar-build.ts).
import { describe, it, expect } from "vitest";
import { formatElapsed } from "@/components/tryon/avatar-build";

describe("formatElapsed", () => {
  it("shows minutes and zero-padded seconds", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(45_000)).toBe("0:45");
    expect(formatElapsed(125_000)).toBe("2:05");
    expect(formatElapsed(12 * 60_000 + 30_000)).toBe("12:30");
  });
  it("never goes negative (a clock a little behind the server's)", () => {
    expect(formatElapsed(-5000)).toBe("0:00");
  });
});
