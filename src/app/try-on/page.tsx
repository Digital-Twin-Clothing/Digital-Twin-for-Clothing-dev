import Link from "next/link";
import { getCurrentUser } from "@/lib/auth-helpers";
import { getBodyMeasurements } from "@/lib/body-profile";
import { garmentColor } from "@/lib/garment";
import { replicaFor } from "@/lib/replicas";
import { getCatalogProducts, getProducts } from "@/lib/shop";
import { fetchLiveAvatarProfile, userAvatarId } from "@/lib/tryon";
import { slotOf } from "@/lib/wardrobe";
import { SOFTWEAR } from "@/lib/softwear";
import { SIZE_NAMES } from "@/lib/human/rigged-fit";
import { Wardrobe, type WardrobeItem } from "@/components/tryon/Wardrobe";
import { BuildNote } from "@/components/tryon/BuildNote";

export const dynamic = "force-dynamic";

function Gate({ title, children, href, cta }: { title: string; children: React.ReactNode; href: string; cta: string }) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-6">
      <div className="max-w-sm text-center">
        <h1 className="font-serif text-3xl text-ink">{title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-mute">{children}</p>
        <Link
          href={href}
          className="mt-8 inline-flex w-full items-center justify-center rounded-full bg-ink px-6 py-3 text-sm font-medium text-bg transition-opacity hover:opacity-90"
        >
          {cta}
        </Link>
      </div>
    </div>
  );
}

export default async function TryOnPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;

  const user = await getCurrentUser();
  if (!user?.id) {
    return (
      <Gate title="Try clothes on your 3D body" href="/login?callbackUrl=/try-on" cta="Sign in">
        Sign in to see our clothes on a 3D body built from your own photos.
      </Gate>
    );
  }

  const avatarId = userAvatarId(user.id);
  const stamp = Date.now();
  const live = await fetchLiveAvatarProfile(avatarId);
  if (!live || live.reconstruction_mode !== "camerahmr_smplx" || !live.skeleton) {
    return (
      <Gate title="Your 3D body comes first" href="/profile" cta="Go to your profile">
        Trying clothes on needs a 3D body built from your photos. Your profile shows its progress, or lets you upload photos.
      </Gate>
    );
  }

  const [measurements, shop, catalog] = await Promise.all([getBodyMeasurements(user.id), getProducts(), getCatalogProducts()]);
  const products = [...catalog, ...shop];

  // Prashant's catalog tops that the softwear set also has (the same garments) are left out, and for
  // now there are no bottoms. The shop replicas stay reachable by link only.
  const DUPLICATES = new Set(["classic-leather-jacket", "classic-pique-polo", "smart-button-shirt", "knit-button-cardigan", "suede-biker-jacket", "tailored-suit-blazer", "athletic-active-set"]);
  const items: WardrobeItem[] = [
    ...SOFTWEAR.flatMap((g): WardrobeItem[] => {
      const slot = slotOf(g.type);
      if (!slot) return [];
      return [
        { source: "softwear", slot, id: `softwear-${g.id}`, title: g.title, brand: "", price: 0, image: `/softwear/${g.id}.jpg`, type: g.type,
          gender: g.gender, sizes: [...SIZE_NAMES], garment: null, color: g.color, look: null, riggedUrl: `/softwear/${g.id}.glb`, mirror: g.mirror },
      ];
    }),
    ...products.flatMap((p): WardrobeItem[] => {
      const slot = slotOf(p.type);
      if (!slot) return [];
      const look = replicaFor(p);
      if (look) {
        return [
          { source: "shop", slot, id: p.id, title: p.title, brand: p.brand, price: p.price, image: p.image, type: p.type,
            gender: p.gender, sizes: p.sizes, garment: p.garment, color: garmentColor(p), look },
        ];
      }
      if (p.is3DReady && p.garmentId && slot === "top" && !DUPLICATES.has(p.garmentId)) {
        return [
          { source: "catalog", slot, garmentId: p.garmentId, id: p.id, title: p.title, brand: p.brand, price: p.price,
            image: "", glbUrl: p.glbUrl, type: p.type, gender: null, sizes: p.sizes, garment: null, color: p.colorHex ?? "#6b7280", look: null },
        ];
      }
      return [];
    }),
  ];

  return (
    <div className="min-h-screen bg-bg">
      <div className="mx-auto max-w-5xl px-6 py-16">
        <Link href="/" className="mb-8 inline-flex items-center text-sm text-mute transition-colors hover:text-ink">
          ← Back to home
        </Link>
        <h1 className="font-serif text-4xl text-ink">Try on</h1>
        <p className="mb-12 mt-3 max-w-xl text-mute">Your own 3D body, wearing the 3D catalog. Pick something to try on.</p>
        <BuildNote />
        <Wardrobe
          items={items}
          measurements={measurements ?? {}}
          avatarId={avatarId}
          version={stamp}
          avatarGlbUrl={`/api/tryon/static/fitted_outputs/user_avatars/${avatarId}.glb?v=${stamp}`}
          skeleton={live.skeleton}
          bodyHeightM={(live.measurements_cm?.height ?? 170) / 100}
          initialItemId={typeof params.item === "string" ? params.item : typeof params.garment === "string" ? `3d-${params.garment}` : null}
          initialSize={typeof params.size === "string" ? params.size : null}
        />
      </div>
    </div>
  );
}
