"use client";

import Link from "next/link";
import { useState } from "react";
import type { Dim, FitResult, Source } from "@/lib/fit";
import { GARMENT_FIELDS, formatInches } from "@/components/shop/garment-format";
import { replicaFor } from "@/lib/replicas";
import { inferProductColorHex, mapProductToTryOnGarment, type Product } from "@/lib/shop-utils";
import { GlbViewport } from "@/components/tryon/GlbViewport";

const TRYON_SIZES = new Set(["S", "M", "L", "XL"]);

function normalizeTryOnSize(raw: string | null): string {
  if (!raw) return "M";
  const upper = raw.trim().toUpperCase();
  if (TRYON_SIZES.has(upper)) return upper;
  if (upper === "XS") return "S";
  if (upper === "XXL" || upper === "2XL") return "XL";
  return "M";
}

function catalogTryOnHref(product: Product, size: string | null): string {
  const params = new URLSearchParams({
    garment: mapProductToTryOnGarment(product),
    size: normalizeTryOnSize(size),
    product: product.title,
  });
  const color = inferProductColorHex(product.title);
  if (color && !product.is3DReady) params.set("color", color);
  return `/try-on?${params.toString()}`;
}

function replicaTryOnHref(product: Product, size: string | null): string {
  return `/shop/${product.id}/try-on${size ? `?size=${encodeURIComponent(size)}` : ""}`;
}

export type FitInfo =
  | { state: "signed-out" }
  | { state: "no-measurements" }
  | { state: "unavailable" }
  | { state: "result"; result: FitResult; used?: { label: string; cm: number }[] };

const DIM_WORD: Record<Dim, string> = { chest: "chest", waist: "waist", hip: "hips" };

const BASIS = (source: Source, brand: string) =>
  source === "garment"
    ? `Based on ${brand}'s measurements of this garment.`
    : source === "label"
      ? "Matched to the measurement in the size label."
      : "Based on a standard US size chart. This brand's own chart may differ.";

function FitBox({ fit, brand }: { fit: FitInfo; brand: string }) {
  let body: React.ReactNode;
  if (fit.state === "signed-out") {
    body = (
      <p className="text-mute">
        <Link href="/login" className="text-ink underline underline-offset-4">
          Sign in
        </Link>{" "}
        and add your measurements to see your size.
      </p>
    );
  } else if (fit.state === "no-measurements") {
    body = (
      <p className="text-mute">
        <Link href="/profile#measurements" className="text-ink underline underline-offset-4">
          Add your measurements
        </Link>{" "}
        to see which size should fit you.
      </p>
    );
  } else if (fit.state === "unavailable") {
    body = <p className="text-mute">Size recommendations are unavailable right now.</p>;
  } else {
    const r = fit.result;
    if (r.kind === "recommended") {
      body = (
        <>
          <p className="text-ink">
            Recommended size: <span className="font-semibold">{r.size}</span>
          </p>
          {r.notes.map((n) => (
            <p key={n} className="mt-1 text-mute">
              {n}
            </p>
          ))}
          <p className="mt-2 text-xs text-mute">{BASIS(r.source, brand)}</p>
        </>
      );
    } else if (r.kind === "too-small") {
      body = (
        <>
          <p className="text-ink">The largest size in stock may be too small for you.</p>
          <p className="mt-2 text-xs text-mute">{BASIS(r.source, brand)}</p>
        </>
      );
    } else if (r.kind === "need") {
      body = (
        <p className="text-mute">
          <Link href="/profile#measurements" className="text-ink underline underline-offset-4">
            Add your {r.missing.map((d) => DIM_WORD[d]).join(" and ")} measurement
          </Link>{" "}
          to see your size for this item.
        </p>
      );
    } else {
      body = <p className="text-mute">We don&apos;t have size information for this {brand} item yet.</p>;
    }
  }
  return (
    <div className="mb-4 rounded-xl border border-line bg-card px-4 py-3 text-sm" aria-live="polite">
      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-mute">Your size</p>
      {body}
      {fit.state === "result" && fit.used && fit.used.length > 0 && <UsedMeasurements used={fit.used} />}
    </div>
  );
}

/** "Based on your chest 50″ (127 cm) · Edit" so a mistyped measurement is easy to spot. */
export function UsedMeasurements({ used }: { used: { label: string; cm: number }[] }) {
  return (
    <p className="mt-2 text-xs text-mute">
      Based on your{" "}
      {used.map((u, i) => (
        <span key={u.label}>
          {i > 0 && (i === used.length - 1 ? " and " : ", ")}
          {u.label} {Math.round((u.cm / 2.54) * 10) / 10}″ ({Math.round(u.cm)} cm)
        </span>
      ))}
      {" · "}
      <Link href="/profile#measurements" className="text-ink underline underline-offset-4">
        Edit
      </Link>
    </p>
  );
}

function MeasurementsTable({ product }: { product: Product }) {
  const chart = product.garment!;
  const sizes = Object.keys(chart);
  const fields = GARMENT_FIELDS.filter(([k]) => sizes.some((sz) => chart[sz][k] !== undefined));
  return (
    <div className="mt-10">
      <h2 className="mb-1 text-sm font-medium text-ink">Garment measurements</h2>
      <p className="mb-3 text-xs text-mute">
        {product.brand}&apos;s measurements of the garment itself, in inches. Chest and leg opening are all the way round.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-line text-mute">
              <th className="py-2 pr-4 font-normal">Size</th>
              {fields.map(([k, label]) => (
                <th key={k} className="py-2 pr-4 font-normal">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sizes.map((sz) => (
              <tr key={sz} className="border-b border-line last:border-0">
                <td className="py-2 pr-4 font-medium text-ink">{sz}</td>
                {fields.map(([k]) => (
                  <td key={k} className="py-2 pr-4 text-ink">
                    {chart[sz][k] !== undefined ? formatInches(chart[sz][k]!) : "–"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ProductDetail({ product, fit }: { product: Product; fit: FitInfo }) {
  const [imgIndex, setImgIndex] = useState(0);
  const [size, setSize] = useState<string | null>(product.is3DReady ? "M" : null);
  const recommended = fit.state === "result" && fit.result.kind === "recommended" ? fit.result.size : null;
  // Catalog garments from the try-on service open its /try-on page; store products open
  // our replica try-on, which uses this garment's own measurements and photos.
  const tryOnHref = product.is3DReady ? catalogTryOnHref(product, size) : replicaTryOnHref(product, size ?? recommended);
  const tryOnLabel = product.is3DReady
    ? `Try on My 3D Avatar${size ? ` (Size ${normalizeTryOnSize(size)})` : ""} →`
    : replicaFor(product)
      ? "Try on the 3D replica"
      : "Try on in 3D";

  const rows = [
    ["Category", product.type],
    ["Materials", product.materials ?? "See the store listing for fabric details"],
    ["Sizes in stock", product.sizes.join(", ")],
    ["Sold by", product.brand],
  ];

  const isExternalUrl = product.url.startsWith("http");

  return (
    <div className="grid gap-10 lg:grid-cols-2 lg:gap-16">
      <div className="flex flex-col-reverse gap-4 sm:flex-row">
        {product.is3DReady && product.glbUrl ? (
          <div className="flex-1">
            <GlbViewport
              avatarGlbUrl={null}
              garmentGlbUrl={product.glbUrl}
              autoFocusGarment
              className="min-h-[480px] lg:min-h-[540px]"
            />
          </div>
        ) : (
          <>
            {product.images.length > 1 && (
              <div className="flex gap-3 sm:flex-col">
                {product.images.slice(0, 5).map((src, i) => (
                  <button
                    key={src}
                    onClick={() => setImgIndex(i)}
                    aria-label={`View image ${i + 1}`}
                    className={
                      "h-20 w-16 overflow-hidden rounded-lg border bg-white " +
                      (i === imgIndex ? "border-ink" : "border-line")
                    }
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt="" className="h-full w-full object-contain" />
                  </button>
                ))}
              </div>
            )}
            <div className="aspect-[4/5] flex-1 overflow-hidden rounded-2xl bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={product.images[imgIndex]}
                alt={product.title}
                className="h-full w-full object-cover"
              />
            </div>
          </>
        )}
      </div>

      <div>
        <div className="flex items-center gap-2">
          <p className="text-xs uppercase tracking-wide text-mute">{product.brand}</p>
          {product.is3DReady && (
            <span className="rounded-full bg-ink px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-bg">
              3D Try-On Ready
            </span>
          )}
        </div>
        <h1 className="mt-2 font-serif text-4xl text-ink">{product.title}</h1>
        <p className="mt-4 text-2xl text-ink">${product.price.toFixed(2)}</p>
        <p className="mt-6 whitespace-pre-line leading-relaxed text-mute">{product.description}</p>

        <div className="mt-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-medium text-ink">Size</h2>
            <span className="text-sm text-mute">{size ? `Selected: ${size}` : "Select a size"}</span>
          </div>
          <FitBox fit={fit} brand={product.brand} />
          <div className="flex flex-wrap gap-2" role="group" aria-label="Size">
            {product.sizes.map((s) => (
              <button
                key={s}
                onClick={() => setSize(s)}
                aria-pressed={size === s}
                aria-label={s === recommended ? `${s} (recommended for you)` : undefined}
                className={
                  "relative min-w-14 rounded-lg border px-4 py-2.5 text-sm transition-colors " +
                  (size === s
                    ? "border-ink bg-ink text-bg"
                    : s === recommended
                      ? "border-ink border-dashed text-ink"
                      : "border-line text-ink hover:border-ink")
                }
              >
                {s}
                {s === recommended && (
                  <span className="absolute -right-1.5 -top-1.5 h-3 w-3 rounded-full border-2 border-bg bg-ink" aria-hidden />
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-8 flex flex-col gap-3">
          <Link
            href={tryOnHref}
            className="w-full rounded-full bg-ink px-6 py-3.5 text-center text-sm font-medium text-bg transition-opacity hover:opacity-90"
          >
            {tryOnLabel}
          </Link>
          <button
            disabled={!size}
            className="w-full rounded-full border border-ink px-6 py-3 text-sm text-ink transition-opacity disabled:opacity-40"
          >
            {size ? "Add to bag" : "Select a size"}
          </button>
        </div>

        {isExternalUrl && (
          <a
            href={product.url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 block text-center text-sm text-mute underline-offset-4 hover:text-ink hover:underline"
          >
            View on {new URL(product.url).hostname.replace("www.", "")} ↗
          </a>
        )}

        {product.garment && <MeasurementsTable product={product} />}

        <dl className="mt-10 divide-y divide-line border-t border-line">
          {rows.map(([k, v]) => (
            <div key={k} className="grid grid-cols-3 gap-4 py-4 text-sm">
              <dt className="text-mute">{k}</dt>
              <dd className="col-span-2 text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
