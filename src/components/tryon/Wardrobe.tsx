"use client";

import { GlbThumbnail } from "@/components/tryon/GlbThumbnail";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { ClothingType } from "@/lib/shop";
import type { GarmentChart } from "@/lib/garment-chart";
import type { ReplicaLook } from "@/lib/replicas";
import type { Skeleton } from "@/lib/human/smplx-body";
import type { Slot } from "@/lib/wardrobe";
import { DIM_WORDS, fitOfSize, recommendSize, type Measurements, type Verdict } from "@/lib/fit";
import { LABEL } from "@/components/profile/profile-ui";
import { DressedAvatar, type Wearable } from "./DressedAvatar";
import type { SizeName } from "@/lib/human/rigged-fit";

/**
 * Something to try on. "shop": a shop item we made a 3D replica of (shaped and wrapped with its photos
 * in the browser). "catalog": a garment from the 3D catalog, which the 3D service fits onto the body.
 */
export type WardrobeItem = {
  source: "shop" | "catalog" | "softwear";
  slot: Slot;
  id: string;
  title: string;
  brand: string;
  price: number;
  /** Product photo (empty for catalog garments, which show a picture drawn from their 3D file). */
  image: string;
  type: ClothingType;
  gender: "men" | "women" | null;
  sizes: string[];
  garment: GarmentChart | null;
  color: string;
  look: ReplicaLook | null;
  /** The 3D catalog's id for the garment (catalog items only). */
  garmentId?: string;
  /** The catalog garment's 3D file, drawn as its picture (the same preview the shop shows). */
  glbUrl?: string;
  /** A rigged garment file moved onto the body in the browser (softwear items only). */
  riggedUrl?: string;
  /** Its cloth is mirrored when worn (its picture is drawn for a mirrored view). */
  mirror?: boolean;
};

const VERDICT: Record<Verdict, string> = {
  tight: "Tight at the",
  snug: "Close fit at the",
  good: "Good fit at the",
  roomy: "Roomy at the",
};

/** How the 3D service says a catalog garment fits: loose / good / tight at each region. */
type CatalogFit = { url: string; notes: string[]; best?: string };
type FitState = CatalogFit | "loading" | "error";

type Pick = { item: WardrobeItem; size: string };
type Filter = "all" | "women" | "men";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Black or white text, whichever reads on this colour. */
const textOn = (hex: string) => {
  const n = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? "#1b1b1b" : "#ffffff";
};

function Thumb({ item, className }: { item: WardrobeItem; className: string }) {
  if (!item.image && item.glbUrl) {
    return (
      <div className={`${className} overflow-hidden bg-card`}>
        <GlbThumbnail glbUrl={item.glbUrl} alt={item.title} fallbackColor={item.color} label="3D" />
      </div>
    );
  }
  return item.image ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={item.image} alt="" loading="lazy" className={`${className} bg-white object-cover`} />
  ) : (
    <div className={`${className} flex items-end p-1.5 text-[10px] leading-tight`} style={{ background: item.color, color: textOn(item.color) }} aria-hidden>
      3D
    </div>
  );
}

export function Wardrobe({
  items,
  measurements,
  avatarId,
  avatarGlbUrl,
  version,
  skeleton,
  bodyHeightM,
  initialItemId,
  initialSize,
}: {
  /** Everything that can be worn. Only the 3D catalog is listed to pick from; a shop replica is worn only when a shop page links to it. */
  items: WardrobeItem[];
  measurements: Measurements;
  avatarId: string;
  avatarGlbUrl: string;
  version: number;
  skeleton: Skeleton;
  bodyHeightM: number;
  initialItemId: string | null;
  initialSize: string | null;
}) {
  /**
   * The size to start on. Shop clothes and the 3D collection use the standard size chart for the person's
   * measurements: the recommended size, or the largest when they are bigger than every size. The 3D service's
   * garments start at M.
   */
  const defaultSize = (item: WardrobeItem) => {
    if (item.source === "catalog") return item.sizes.includes("M") ? "M" : item.sizes[0];
    const rec = recommendSize(item, measurements);
    if (rec.kind === "recommended") return rec.size;
    if (rec.kind === "too-small") return rec.largest;
    return item.sizes.includes("M") ? "M" : item.sizes[Math.floor((item.sizes.length - 1) / 2)];
  };

  const [picks, setPicks] = useState<Record<Slot, Pick | null>>(() => {
    const start: Record<Slot, Pick | null> = { top: null, bottom: null };
    const item = items.find((i) => i.id === initialItemId);
    if (item) start[item.slot] = { item, size: initialSize && item.sizes.includes(initialSize) ? initialSize : defaultSize(item) };
    return start;
  });
  const [filter, setFilter] = useState<Filter>("all");
  const [fits, setFits] = useState<Record<string, FitState>>({});

  const choose = (item: WardrobeItem) =>
    setPicks((p) => (p[item.slot]?.item.id === item.id ? { ...p, [item.slot]: null } : { ...p, [item.slot]: { item, size: defaultSize(item) } }));
  const setSize = (slot: Slot, size: string) => {
    setPicks((p) => (p[slot] ? { ...p, [slot]: { ...p[slot]!, size } } : p));
  };

  // A catalog garment is fitted to the body by the 3D service (fast, and remembered per size).
  useEffect(() => {
    for (const slot of ["top", "bottom"] as const) {
      const pick = picks[slot];
      if (!pick || pick.item.source !== "catalog") continue;
      const key = `${pick.item.garmentId}|${pick.size}`;
      if (fits[key]) continue;
      setFits((f) => ({ ...f, [key]: "loading" }));
      fetch("/api/tryon/fit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatar_id: avatarId, garment_id: pick.item.garmentId, size: pick.size }),
      })
        .then(async (r) => {
          const d = await r.json();
          if (!r.ok) throw new Error(d.detail || d.error || "fit failed");
          const regions = Object.entries((d.region_scores ?? {}) as Record<string, { fit?: string }>);
          const notes = regions.flatMap(([region, v]) =>
            v.fit ? [`${v.fit === "good" ? "Good fit at the" : `${cap(v.fit)} at the`} ${region}`] : [],
          );
          setFits((f) => ({
            ...f,
            [key]: { url: `/api/tryon/static/${d.fitted_glb_path}?v=${version}`, notes, best: d.fit_summary?.recommended_size },
          }));
        })
        .catch(() => setFits((f) => ({ ...f, [key]: "error" })));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picks, avatarId, version]);

  const fitOf = (slot: Slot): { notes: string[]; best?: string; state: "ready" | "loading" | "error" | "none"; url?: string } => {
    const pick = picks[slot];
    if (!pick) return { notes: [], state: "none" };
    if (pick.item.source === "softwear") {
      const fit = fitOfSize(pick.item, pick.size, measurements);
      const rec = recommendSize(pick.item, measurements);
      const notes = (fit?.verdicts ?? []).map((v) => `${VERDICT[v.verdict]} ${DIM_WORDS[v.dim]}`);
      if (notes.length === 0) notes.push("Add your measurements to see how this size fits");
      if (rec.kind === "too-small") notes.unshift(`Your size is not available. Our largest is ${rec.largest}, and it fits tight`);
      else notes.push("from a standard size chart");
      return { notes, best: rec.kind === "recommended" ? rec.size : rec.kind === "too-small" ? rec.largest : undefined, state: "ready" };
    }
    if (pick.item.source === "catalog") {
      const f = fits[`${pick.item.garmentId}|${pick.size}`];
      if (!f || f === "loading") return { notes: [], state: "loading" };
      if (f === "error") return { notes: [], state: "error" };
      return { notes: f.notes, best: f.best, state: "ready", url: f.url };
    }
    const fit = fitOfSize(pick.item, pick.size, measurements);
    return { notes: (fit?.verdicts ?? []).map((v) => `${VERDICT[v.verdict]} ${DIM_WORDS[v.dim]}`), state: "ready" };
  };

  // The bottom goes on first so a top hangs over it.
  const wearing: Wearable[] = (["bottom", "top"] as const).flatMap((slot): Wearable[] => {
    const pick = picks[slot];
    if (!pick) return [];
    if (pick.item.source === "softwear") return pick.item.riggedUrl ? [{ riggedUrl: pick.item.riggedUrl, mirror: pick.item.mirror, size: pick.size as SizeName }] : [];
    if (pick.item.source === "catalog") {
      const f = fitOf(slot);
      return f.url ? [{ glbUrl: f.url }] : [];
    }
    const fit = fitOfSize(pick.item, pick.size, measurements);
    return [{ type: pick.item.type, color: pick.item.color, spec: fit?.spec ?? {}, actual: fit?.garment, look: pick.item.look }];
  });

  const visible = useMemo(() => items.filter((i) => i.source !== "shop" && (filter === "all" || !i.gender || i.gender === filter)), [items, filter]);
  const catalog = visible;
  // Only the kinds of clothing that exist here get a slot (there are no bottoms in the catalog for now).
  const slots = (["top", "bottom"] as const).filter((slot) => items.some((i) => i.slot === slot && i.source !== "shop") || picks[slot]);

  const Tile = ({ item }: { item: WardrobeItem }) => {
    const on = picks[item.slot]?.item.id === item.id;
    return (
      <li>
        <button type="button" onClick={() => choose(item)} aria-pressed={on} className="group block w-full text-left">
          <div
            className={
              "aspect-[3/4] overflow-hidden rounded-lg border transition-colors " +
              (on ? "border-ink ring-1 ring-ink" : "border-line group-hover:border-ink")
            }
          >
            <Thumb item={item} className="h-full w-full" />
          </div>
          <p className="mt-1.5 line-clamp-2 text-xs leading-snug text-ink">{item.title}</p>
          {item.price > 0 && <p className="text-xs text-mute">${item.price.toFixed(2)}</p>}
        </button>
      </li>
    );
  };

  return (
    <div className="grid gap-x-16 gap-y-12 lg:grid-cols-12 lg:items-start">
      {/* The body, wearing the outfit */}
      <div className="lg:sticky lg:top-24 lg:col-span-7">
        <div className="relative aspect-square w-full">
          <div className="absolute inset-0">
            <DressedAvatar avatarGlbUrl={avatarGlbUrl} skeleton={skeleton} bodyHeightM={bodyHeightM} wearing={wearing} />
          </div>
        </div>
        <p className="mt-3 text-center text-xs text-mute">Drag to rotate</p>
      </div>

      <div className="lg:col-span-5">
        {/* What is on */}
        <h2 className={LABEL}>You are wearing</h2>
        <div className="mt-3">
          {slots.map((slot) => {
            const pick = picks[slot];
            const f = fitOf(slot);
            return (
              <div key={slot} className="border-b border-line/70 py-4 first:pt-1 last:border-b-0">
                {pick ? (
                  <>
                    <div className="flex items-start gap-3">
                      <Thumb item={pick.item} className="h-14 w-11 shrink-0 rounded-md border border-line" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-mute/80">
                          {pick.item.source === "shop" ? `${slot} · shop` : "3D catalog"}
                        </p>
                        <p className="truncate text-sm text-ink">{pick.item.title}</p>
                        <p className="text-xs text-mute">
                          {[pick.item.brand, pick.item.price > 0 ? `$${pick.item.price.toFixed(2)}` : ""].filter(Boolean).join(" · ")}
                          {pick.item.source === "shop" && (
                            <>
                              {" · "}
                              <Link href={`/shop/${pick.item.id}`} className="underline underline-offset-4 hover:text-ink">
                                View product
                              </Link>
                            </>
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => choose(pick.item)}
                        aria-label={`Take off the ${slot}`}
                        className="text-xs text-mute underline underline-offset-4 hover:text-ink"
                      >
                        Remove
                      </button>
                    </div>
                    <div className={pick.item.sizes.length > 1 ? "mt-3 flex flex-wrap gap-1.5" : "hidden"} role="group" aria-label={`${slot} size`}>
                      {pick.item.sizes.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setSize(slot, s)}
                          aria-pressed={s === pick.size}
                          className={
                            "min-w-10 rounded-full border px-3 py-1 text-xs transition-colors " +
                            (s === pick.size ? "border-ink bg-ink text-bg" : "border-line text-ink hover:border-ink")
                          }
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                    <p className="mt-2 text-xs text-mute" aria-live="polite">
                      {f.state === "loading"
                        ? "Fitting it to your body…"
                        : f.state === "error"
                          ? "Couldn't fit this one right now."
                          : [f.notes.join(" · "), f.best && f.best !== pick.size ? `Best size: ${f.best}` : ""].filter(Boolean).join(" · ")}
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-mute">
                    <span className="mr-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-mute/80">{slot}</span>
                    Choose one below
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {/* The wardrobe */}
        <div className="mt-12 flex items-end justify-between gap-4">
          <h2 className={LABEL}>Clothes</h2>
          <div className="flex gap-1.5" role="group" aria-label="Show">
            {(["all", "women", "men"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                aria-pressed={filter === f}
                className={
                  "rounded-full border px-3 py-1 text-xs transition-colors " +
                  (filter === f ? "border-ink bg-ink text-bg" : "border-line text-ink hover:border-ink")
                }
              >
                {f === "all" ? "All" : f === "women" ? "Women" : "Men"}
              </button>
            ))}
          </div>
        </div>

        {catalog.length > 0 && (
          <>
            <ul className="mt-4 grid grid-cols-3 gap-3">
              {catalog.map((item) => (
                <Tile key={item.id} item={item} />
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
