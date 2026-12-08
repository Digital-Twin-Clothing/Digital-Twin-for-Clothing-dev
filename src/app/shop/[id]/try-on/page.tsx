import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getProduct } from "@/lib/shop";
import { getCurrentUser } from "@/lib/auth-helpers";
import { getBodyMeasurements } from "@/lib/body-profile";
import { DIM_WORDS, fitOfSize, recommendSize, type Verdict } from "@/lib/fit";
import { garmentColor } from "@/lib/garment";
import { replicaFor } from "@/lib/replicas";
import { fetchLiveAvatarProfile, userAvatarId } from "@/lib/tryon";
import { ShopTryOn, type SizeOption } from "@/components/shop/ShopTryOn";

export const dynamic = "force-dynamic";

const VERDICT: Record<Verdict, string> = {
  tight: "Tight at the",
  snug: "Close fit at the",
  good: "Good fit at the",
  roomy: "Roomy at the",
};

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

export default async function ShopTryOnPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const product = await getProduct(id);
  if (!product) notFound();
  // Only items we made a 3D replica of can be tried on.
  const look = replicaFor(product);
  if (!look) redirect(`/shop/${product.id}`);

  const user = await getCurrentUser();
  if (!user?.id) {
    return (
      <Gate title="See it on your 3D body" href={`/login?callbackUrl=/shop/${product.id}/try-on`} cta="Sign in">
        Sign in to see this on a 3D body built from your own photos.
      </Gate>
    );
  }

  const avatarId = userAvatarId(user.id);
  const stamp = Date.now();
  const live = await fetchLiveAvatarProfile(avatarId);
  if (!live || live.reconstruction_mode !== "camerahmr_smplx" || !live.skeleton) {
    return (
      <Gate title="Your 3D body comes first" href="/profile" cta="Go to your profile">
        Trying this on needs a 3D body built from your photos. Your profile shows its progress, or lets you upload photos.
      </Gate>
    );
  }

  const measurements = (await getBodyMeasurements(user.id)) ?? {};
  const rec = recommendSize(product, measurements);
  const recommended = rec.kind === "recommended" ? rec.size : null;

  // Every size, worked out here so the screen can switch between them without waiting.
  const options: Record<string, SizeOption> = {};
  for (const s of product.sizes) {
    const fit = fitOfSize(product, s, measurements);
    options[s] = {
      spec: (fit?.spec ?? {}) as Record<string, number>,
      actual: fit?.garment as Record<string, number> | undefined,
      notes: (fit?.verdicts ?? []).map((v) => `${VERDICT[v.verdict]} ${DIM_WORDS[v.dim]}`),
      source: !fit
        ? ""
        : fit.source === "garment"
          ? `Sized from ${product.brand}'s measurements of this garment.`
          : fit.source === "label"
            ? "Sized from the measurement in the size label."
            : "Sized from a standard US size chart. This brand's own chart may differ.",
    };
  }

  const asked = typeof query.size === "string" && product.sizes.includes(query.size) ? query.size : null;
  // Bigger than every size in stock: show the largest, which is the closest one, and say so.
  const largest = rec.kind === "too-small" ? rec.largest : null;
  const initialSize = asked ?? recommended ?? largest ?? product.sizes[Math.floor((product.sizes.length - 1) / 2)];

  return (
    <div className="min-h-screen bg-bg">
      <div className="mx-auto max-w-5xl px-6 py-16">
        <ShopTryOn
          product={{ id: product.id, title: product.title, brand: product.brand, price: product.price, image: product.image, type: product.type, sizes: product.sizes, url: product.url }}
          options={options}
          recommended={recommended}
          largest={largest}
          initialSize={initialSize}
          color={garmentColor(product)}
          look={look}
          avatarGlbUrl={`/api/tryon/static/fitted_outputs/user_avatars/${avatarId}.glb?v=${stamp}`}
          skeleton={live.skeleton}
          bodyHeightM={(live.measurements_cm?.height ?? 170) / 100}
        />
      </div>
    </div>
  );
}
