"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Measurements } from "@/lib/fit";
import { LIMITS_CM, MEASUREMENT_KEYS, measurementWarnings, type MeasurementKey } from "@/lib/measurements";

const CM_PER_INCH = 2.54;
const LABELS: Record<MeasurementKey, [string, string]> = {
  chestCm: ["Chest / bust", "Around the fullest part of your chest"],
  waistCm: ["Waist", "Around your natural waist, above the belly button"],
  hipCm: ["Hips", "Around the fullest part of your hips"],
};

type Unit = "cm" | "in";

function show(cm: number | null | undefined, unit: Unit): string {
  if (typeof cm !== "number") return "";
  return String(unit === "cm" ? Math.round(cm * 10) / 10 : Math.round((cm / CM_PER_INCH) * 10) / 10);
}

/** Chest, waist and hips, entered in cm or inches and saved in cm. */
export function MeasurementsForm({ initial }: { initial: Measurements | null }) {
  const router = useRouter();
  const [unit, setUnit] = useState<Unit>("in");
  const [values, setValues] = useState<Record<MeasurementKey, string>>({
    chestCm: show(initial?.chestCm, "in"),
    waistCm: show(initial?.waistCm, "in"),
    hipCm: show(initial?.hipCm, "in"),
  });
  const [bodyType, setBodyType] = useState<"female" | "male" | "">(initial?.bodyType ?? "");
  const [status, setStatus] = useState<{ kind: "idle" | "saving" | "saved" } | { kind: "error"; message: string }>({
    kind: "idle",
  });

  const switchUnit = (next: Unit) => {
    if (next === unit) return;
    const converted = { ...values };
    for (const key of MEASUREMENT_KEYS) {
      const n = Number(values[key]);
      if (values[key].trim() === "" || !Number.isFinite(n)) continue;
      const cm = unit === "cm" ? n : n * CM_PER_INCH;
      converted[key] = show(cm, next);
    }
    setValues(converted);
    setUnit(next);
  };

  // Warn about unusual combinations as the person types (saving is still allowed).
  const warnings = measurementWarnings(
    Object.fromEntries(
      MEASUREMENT_KEYS.map((k) => {
        const n = Number(values[k]);
        return [k, values[k].trim() === "" || !Number.isFinite(n) ? null : unit === "cm" ? n : n * CM_PER_INCH];
      }),
    ),
  );

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const body: Record<string, number | string | null> = { bodyType: bodyType || null };
    for (const key of MEASUREMENT_KEYS) {
      const raw = values[key].trim();
      if (raw === "") {
        body[key] = null;
        continue;
      }
      const n = Number(raw);
      if (!Number.isFinite(n)) {
        setStatus({ kind: "error", message: `${LABELS[key][0]} must be a number` });
        return;
      }
      body[key] = unit === "cm" ? n : n * CM_PER_INCH;
    }
    setStatus({ kind: "saving" });
    try {
      const res = await fetch("/api/measurements", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus({ kind: "error", message: data.error ?? "Could not save" });
        return;
      }
      setStatus({ kind: "saved" });
      router.refresh();
    } catch {
      setStatus({ kind: "error", message: "Could not save. Check your connection." });
    }
  };

  return (
    <form onSubmit={save} className="rounded-2xl border border-line bg-card p-8">
      <div className="mb-6 flex items-center justify-between gap-4">
        <p className="text-sm text-mute">Used for size recommendations in the shop and for your stand-in 3D body.</p>
        <div className="flex shrink-0 rounded-full border border-line p-0.5 text-sm" role="group" aria-label="Units">
          {(["in", "cm"] as const).map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => switchUnit(u)}
              aria-pressed={unit === u}
              className={"rounded-full px-3 py-1 " + (unit === u ? "bg-ink text-bg" : "text-mute hover:text-ink")}
            >
              {u}
            </button>
          ))}
        </div>
      </div>

      <fieldset className="mb-6">
        <legend className="text-sm font-medium text-ink">Body shape</legend>
        <span className="mt-0.5 block text-xs text-mute">Shapes your 3D body. It doesn&apos;t change size recommendations.</span>
        <div className="mt-2 flex gap-2" role="radiogroup" aria-label="Body shape">
          {(
            [
              ["female", "Female"],
              ["male", "Male"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={bodyType === value}
              onClick={() => {
                setBodyType(value);
                setStatus({ kind: "idle" });
              }}
              className={
                "rounded-full border px-4 py-1.5 text-sm " +
                (bodyType === value ? "border-ink bg-ink text-bg" : "border-line text-ink hover:border-ink")
              }
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-3">
        {MEASUREMENT_KEYS.map((key) => {
          const [min, max] = LIMITS_CM[key];
          const range = unit === "cm" ? `${min}–${max}` : `${Math.ceil(min / CM_PER_INCH)}–${Math.floor(max / CM_PER_INCH)}`;
          return (
            <label key={key} className="block">
              <span className="text-sm font-medium text-ink">{LABELS[key][0]}</span>
              <span className="mt-0.5 block text-xs text-mute">{LABELS[key][1]}</span>
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={values[key]}
                  onChange={(e) => {
                    setValues({ ...values, [key]: e.target.value });
                    setStatus({ kind: "idle" });
                  }}
                  placeholder={range}
                  aria-label={`${LABELS[key][0]} in ${unit}`}
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink outline-none focus:border-ink"
                />
                <span className="text-sm text-mute">{unit}</span>
              </div>
            </label>
          );
        })}
      </div>

      {warnings.length > 0 && (
        <ul role="status" className="mt-5 space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}

      <div className="mt-6 flex items-center gap-4">
        <button
          type="submit"
          disabled={status.kind === "saving"}
          className="rounded-full bg-ink px-5 py-2 text-sm text-bg transition-opacity disabled:opacity-50"
        >
          {status.kind === "saving" ? "Saving…" : "Save measurements"}
        </button>
        {status.kind === "saved" && <span className="text-sm text-mute">Saved</span>}
        {status.kind === "error" && (
          <span role="alert" className="text-sm text-red-600">
            {status.message}
          </span>
        )}
      </div>
    </form>
  );
}
