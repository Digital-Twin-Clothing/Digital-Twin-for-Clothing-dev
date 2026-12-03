// Body measurements: validation (src/lib/measurements.ts) and PUT /api/measurements.
import { describe, it, expect, vi, beforeEach } from "vitest";

const authMock = vi.hoisted(() => vi.fn());
const dbMock = vi.hoisted(() => ({ key: vi.fn((p: string[]) => p), save: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: authMock }));
vi.mock("@/lib/db", () => ({ db: dbMock }));

import { PUT } from "@/app/api/measurements/route";
import { hasAnyMeasurement, measurementWarnings, measurementsUsedFor, parseMeasurements } from "@/lib/measurements";

const put = (body: unknown) =>
  new Request("http://localhost:3000/api/measurements", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("parseMeasurements", () => {
  it("accepts values in range and rounds to one decimal", () => {
    expect(parseMeasurements({ chestCm: 96.54, waistCm: 80, hipCm: 100 })).toEqual({
      ok: true,
      value: { chestCm: 96.5, waistCm: 80, hipCm: 100, bodyType: null },
    });
  });

  it("treats missing, empty or null values as not entered", () => {
    expect(parseMeasurements({ chestCm: 96, waistCm: "" })).toEqual({
      ok: true,
      value: { chestCm: 96, waistCm: null, hipCm: null, bodyType: null },
    });
  });

  it("rejects impossible or non-numeric values with a readable message", () => {
    expect(parseMeasurements({ waistCm: 20 })).toEqual({ ok: false, error: "Waist must be between 45 and 170 cm" });
    expect(parseMeasurements({ hipCm: "100" })).toEqual({ ok: false, error: "Hips must be between 60 and 180 cm" });
    expect(parseMeasurements({ chestCm: Number.NaN })).toMatchObject({ ok: false });
    expect(parseMeasurements(null)).toMatchObject({ ok: false });
  });

  it("accepts a body type of female or male, and nothing else", () => {
    expect(parseMeasurements({ bodyType: "female" })).toMatchObject({ ok: true, value: { bodyType: "female" } });
    expect(parseMeasurements({ bodyType: "male" })).toMatchObject({ ok: true, value: { bodyType: "male" } });
    expect(parseMeasurements({ bodyType: "robot" })).toEqual({ ok: false, error: "Body type must be female or male" });
  });

  it("hasAnyMeasurement", () => {
    expect(hasAnyMeasurement(null)).toBe(false);
    expect(hasAnyMeasurement({ chestCm: null, waistCm: null, hipCm: null })).toBe(false);
    expect(hasAnyMeasurement({ waistCm: 80 })).toBe(true);
  });
});

describe("measurementWarnings", () => {
  it("flags hips much smaller than the waist (a likely typo)", () => {
    // The saved profile that prompted this: chest 50", waist 30", hips 24".
    const w = measurementWarnings({ chestCm: 127, waistCm: 76.2, hipCm: 61 });
    expect(w.some((x) => /hips are much smaller/.test(x))).toBe(true);
    expect(w.some((x) => /chest is a lot bigger/.test(x))).toBe(true);
  });

  it("says nothing for ordinary measurements, or when some are missing", () => {
    expect(measurementWarnings({ chestCm: 100, waistCm: 84, hipCm: 99 })).toEqual([]);
    expect(measurementWarnings({ chestCm: 90, waistCm: 72, hipCm: 98 })).toEqual([]);
    expect(measurementWarnings({ waistCm: 80 })).toEqual([]);
  });
});

describe("measurementsUsedFor", () => {
  const m = { chestCm: 100, waistCm: 84, hipCm: 99 };
  it("lists the measurements a recommendation is based on", () => {
    expect(measurementsUsedFor("Outerwear", m)).toEqual([{ label: "chest", cm: 100 }]);
    expect(measurementsUsedFor("Pants", m)).toEqual([{ label: "waist", cm: 84 }, { label: "hips", cm: 99 }]);
    expect(measurementsUsedFor("Dresses", { chestCm: 90 })).toEqual([{ label: "chest", cm: 90 }]);
  });
});

describe("PUT /api/measurements", () => {
  beforeEach(() => {
    authMock.mockReset().mockResolvedValue({ user: { id: "u1" } });
    dbMock.save.mockReset().mockResolvedValue(undefined);
  });

  it("rejects signed-out requests", async () => {
    authMock.mockResolvedValue(null);
    expect((await PUT(put({ waistCm: 80 }))).status).toBe(401);
    expect(dbMock.save).not.toHaveBeenCalled();
  });

  it("rejects bad JSON and out-of-range values without saving", async () => {
    expect((await PUT(put("{not json"))).status).toBe(400);
    const res = await PUT(put({ waistCm: 500 }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/waist/i);
    expect(dbMock.save).not.toHaveBeenCalled();
  });

  it("saves to the signed-in user's own BodyProfile", async () => {
    const res = await PUT(put({ chestCm: 96, waistCm: 80, hipCm: 100 }));
    expect(res.status).toBe(200);
    expect(dbMock.save).toHaveBeenCalledWith({
      key: ["BodyProfile", "u1"],
      data: expect.objectContaining({ chestCm: 96, waistCm: 80, hipCm: 100, updatedAt: expect.any(Date) }),
    });
  });

  it("returns 500 if the database fails", async () => {
    dbMock.save.mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await PUT(put({ waistCm: 80 }))).status).toBe(500);
  });
});
