"use client";

import Link from "next/link";
import { useState } from "react";
import type { ReplicaLook } from "@/lib/replicas";
import type { ClothingType } from "@/lib/shop-utils";
import type { Skeleton } from "@/lib/human/smplx-body";
import { DressedAvatar } from "@/components/tryon/DressedAvatar";
import { LABEL } from "@/components/profile/profile-ui";
import { AddToBag } from "@/components/shop/AddToBag";
import { BuildNote } from "@/components/tryon/BuildNote";

/** What one size looks like on this person: the numbers the garment is built from, and the fit notes. */
export type SizeOption = {
  spec: Record<string, number>;
  actual?: Record<string, number>;
  notes: string[];
  /** Where the sizing comes from, in words. */
  source: string;
};

/**
 * One shop product on the person's own 3D body, in the size they pick. Nothing else on the screen:
 * the body, the size, how it fits.
 */
export function ShopTryOn({
  product,
  options,
  recommended,
  largest,
  initialSize,
  color,
  look,
  avatarGlbUrl,
  skeleton,
  bodyHeightM,
}: {
  product: { id: string; title: string; brand: string; price: number; image: string; url?: string; type: ClothingType; sizes: string[] };
  options: Record<string, SizeOption>;
  recommended: string | null;
  /** Set when the person is bigger than every size in stock: the largest size, the closest one. */
  largest: string | null;
  initialSize: string;
  color: string;
  look: ReplicaLook | null;
  avatarGlbUrl: string;
  skeleton: Skeleton;
  bodyHeightM: number;
}) {
  const [size, setSize] = useState(initialSize);
  const option = options[size];

  return (
    <>
    <BuildNote />
    <div className="grid gap-x-16 gap-y-10 lg:grid-cols-12 lg:items-start">
      <div className="lg:sticky lg:top-24 lg:col-span-7">
        <div className="relative aspect-square w-full">
          <div className="absolute inset-0">
            <DressedAvatar
              avatarGlbUrl={avatarGlbUrl}
              skeleton={skeleton}
              bodyHeightM={bodyHeightM}
              wearing={[{ type: product.type, color, spec: option?.spec ?? {}, actual: option?.actual, look }]}
            />
          </div>
        </div>
        <p className="mt-3 text-center text-xs text-mute">Drag to rotate</p>
      </div>

      <div className="lg:col-span-5">
        <Link href={`/shop/${product.id}`} className="inline-flex items-center text-sm text-mute transition-colors hover:text-ink">
          ← Back to product
        </Link>
        <p className="mt-8 text-xs uppercase tracking-wide text-mute">{product.brand}</p>
        <h1 className="mt-1 font-serif text-3xl text-ink">{product.title}</h1>
        <p className="mt-2 text-ink">${product.price.toFixed(2)}</p>

        <h2 className={`${LABEL} mt-10`}>Size</h2>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Size">
          {product.sizes.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSize(s)}
              aria-pressed={s === size}
              aria-label={s === recommended ? `${s} (recommended for you)` : undefined}
              className={
                "relative min-w-14 rounded-lg border px-4 py-2.5 text-sm transition-colors " +
                (s === size ? "border-ink bg-ink text-bg" : s === recommended ? "border-dashed border-ink text-ink" : "border-line text-ink hover:border-ink")
              }
            >
              {s}
              {s === recommended && <span className="absolute -right-1.5 -top-1.5 h-3 w-3 rounded-full border-2 border-bg bg-ink" aria-hidden />}
            </button>
          ))}
        </div>

        <div className="mt-6 text-sm" aria-live="polite">
          {option && option.notes.length > 0 ? (
            <ul className="space-y-0.5 text-ink">
              {option.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          ) : (
            <p className="text-mute">There is no size chart for this size, so it is shown with typical room.</p>
          )}
          {largest && (
            <p className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
              Your size is not available. Our largest is {largest}, and it will fit tight.
            </p>
          )}
          {recommended && recommended !== size && (
            <p className="mt-2 text-mute">
              We recommend{" "}
              <button type="button" onClick={() => setSize(recommended)} className="text-ink underline underline-offset-4">
                {recommended}
              </button>{" "}
              for you.
            </p>
          )}
          {option && <p className="mt-3 text-xs text-mute">{option.source}</p>}
        </div>

        <div className="mt-10">
          <AddToBag product={product} size={size} variant="solid" />
        </div>
      </div>
    </div>
    </>
  );
}
