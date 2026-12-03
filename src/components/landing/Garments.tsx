import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Reveal } from "@/components/ui/Reveal";
import { SOFTWEAR } from "@/lib/softwear";

// Four pieces from the try-on collection (see lib/softwear.ts). Their pictures are product shots in
// /public/home, all framed the same way with the arms lowered.
const FEATURED = ["soccertee", "woolvesttop", "regenttrenchcoat", "atldress"];

/** Featured pieces from the 3D try-on collection. Each opens the try-on page with that piece on. */
export function Garments() {
  const featured = FEATURED.flatMap((id) => SOFTWEAR.filter((g) => g.id === id));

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
            Try on in 3D
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-[18px] md:grid-cols-4">
        {featured.map((g, i) => {
          const href = `/try-on?item=softwear-${g.id}`;
          return (
            <Reveal key={g.id} delay={i * 0.08} className="group overflow-hidden rounded-[20px] border border-line bg-card">
              <Link href={href} className="relative block aspect-[3/4] overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/home/${g.id}.jpg`}
                  alt={g.title}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-700 ease-smooth group-hover:scale-[1.03]"
                />
                <span className="absolute inset-x-4 bottom-4 flex translate-y-2 items-center justify-center rounded-full bg-ink px-4 py-2.5 text-[13px] font-medium text-bg opacity-0 transition-all duration-300 group-hover:translate-y-0 group-hover:opacity-100">
                  Try on <span className="arrow ml-1.5">→</span>
                </span>
              </Link>
              <div className="flex items-start justify-between gap-3 border-t border-line px-5 py-4">
                <div className="min-w-0">
                  <Link href={href} className="block truncate text-base font-medium text-ink hover:underline">
                    {g.title}
                  </Link>
                  <p className="mt-0.5 text-[12px] uppercase tracking-[0.08em] text-mute">{g.type}</p>
                </div>
                <span className="shrink-0 pt-0.5 text-[13px] text-mute">XS–3XL</span>
              </div>
            </Reveal>
          );
        })}
      </div>
    </section>
  );
}
