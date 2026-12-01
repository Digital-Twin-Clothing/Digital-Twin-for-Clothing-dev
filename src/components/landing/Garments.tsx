import Link from "next/link";
import { GlbThumbnail } from "@/components/tryon/GlbThumbnail";
import { Button } from "@/components/ui/Button";
import { Reveal } from "@/components/ui/Reveal";
import { load3DCatalogProducts, type Product } from "@/lib/shop";

const FEATURED_GARMENT_IDS = [
  "classic-leather-jacket",
  "smart-button-shirt",
  "classic-pique-polo",
  "relaxed-denim-jeans",
];

function selectFeaturedGarments(all: Product[]): Product[] {
  const byGarmentId = new Map(all.map((p) => [p.garmentId, p]));
  const picked = FEATURED_GARMENT_IDS.map((id) => byGarmentId.get(id)).filter((p): p is Product => Boolean(p));
  if (picked.length >= 4) return picked.slice(0, 4);
  const seen = new Set(picked.map((p) => p.id));
  for (const p of all) {
    if (!seen.has(p.id)) {
      picked.push(p);
      seen.add(p.id);
    }
    if (picked.length >= 4) break;
  }
  return picked;
}

/** Featured 3D garments rendered from the live try-on catalog. */
export function Garments() {
  const featured = selectFeaturedGarments(load3DCatalogProducts());

  return (
    <section id="garments" className="border-t border-line px-[var(--pad)] py-[120px]">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="eyebrow">3D Collection</p>
          <h2 className="mt-3.5 font-serif text-[clamp(40px,5vw,72px)] font-normal leading-none tracking-[-0.01em]">
            Ready to try on
          </h2>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button href="/shop">Browse shop</Button>
          <Button href="/try-on" variant="primary" arrow>
            Open 3D studio
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-[18px] md:grid-cols-4">
        {featured.map((g, i) => {
          const sizesLabel =
            g.sizes.length >= 2 ? `${g.sizes[0]}–${g.sizes[g.sizes.length - 1]}` : (g.sizes[0] ?? "S–XL");
          const tryOnHref = `/try-on?garment=${encodeURIComponent(g.garmentId ?? "smart-button-shirt")}`;
          return (
            <Reveal
              key={g.id}
              delay={i * 0.08}
              className="garment-card group flex flex-col rounded-[20px] border border-line bg-card p-[18px]"
            >
              <Link
                href={`/shop/${g.id}`}
                className="relative mb-4 block aspect-[3/4] overflow-hidden rounded-[14px] border border-line bg-bg"
              >
                {g.glbUrl ? (
                  <GlbThumbnail
                    glbUrl={g.glbUrl}
                    alt={g.title}
                    fallbackColor={g.colorHex}
                    label={g.type}
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xs text-mute">
                    {g.type}
                  </div>
                )}
              </Link>
              <p className="text-[11px] uppercase tracking-[0.08em] text-mute">{g.brand}</p>
              <Link href={`/shop/${g.id}`} className="mt-0.5 text-base font-medium text-ink hover:underline">
                {g.title}
              </Link>
              <div className="mt-auto flex items-center justify-between pt-2 text-[13px] text-mute">
                <span>
                  ${g.price.toFixed(0)} · {sizesLabel}
                </span>
                <Link href={tryOnHref} className="font-medium text-ink hover:underline">
                  Try on <span className="arrow">→</span>
                </Link>
              </div>
            </Reveal>
          );
        })}
      </div>
    </section>
  );
}
