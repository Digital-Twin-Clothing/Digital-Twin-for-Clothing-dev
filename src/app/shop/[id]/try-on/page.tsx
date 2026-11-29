import Link from "next/link";
import { notFound } from "next/navigation";
import { getProduct } from "@/lib/shop";
import { getCurrentUser } from "@/lib/auth-helpers";
import { DEFAULT_HEIGHT_CM, getHeightCm, getMeasurements } from "@/lib/body-profile";
import { DIM_WORDS, fitOfSize, recommendSize, type Measurements, type Verdict } from "@/lib/fit";
import { garmentColor } from "@/lib/garment";
import { Mannequin } from "@/components/profile/Mannequin";
import { replicaFor } from "@/lib/replicas";
import { measurementsUsedFor } from "@/lib/measurements";
import { UsedMeasurements } from "../ProductDetail";
import { GARMENT_FIELDS, formatInches } from "@/components/shop/garment-format";

const VERDICT: Record<Verdict, string> = {
  tight: "Tight at the",
  snug: "Close fit at the",
  good: "Good fit at the",
  roomy: "Roomy at the",
};

type Shopper =
  | { state: "signed-out" }
  | { state: "signed-in"; heightCm?: number; measurements: Measurements | null }
  | { state: "unavailable" };

async function shopper(): Promise<Shopper> {
  const user = await getCurrentUser();
  if (!user?.id) return { state: "signed-out" };
  try {
    const [heightCm, measurements] = await Promise.all([getHeightCm(user.id), getMeasurements(user.id)]);
    return { state: "signed-in", heightCm, measurements };
  } catch (error) {
    console.error("Try-on body lookup error:", error);
    return { state: "unavailable" };
  }
}

export default async function TryOnPage({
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

  const who = await shopper();
  const measurements: Measurements = who.state === "signed-in" ? (who.measurements ?? {}) : {};
  const heightCm = (who.state === "signed-in" && who.heightCm) || DEFAULT_HEIGHT_CM;

  // The size to show: the one asked for, else the recommended one, else the middle size.
  const asked = typeof query.size === "string" && product.sizes.includes(query.size) ? query.size : null;
  const rec = recommendSize(product, measurements);
  const size =
    asked ?? (rec.kind === "recommended" ? rec.size : product.sizes[Math.floor((product.sizes.length - 1) / 2)]);

  const fit = fitOfSize(product, size, measurements);
  const look = replicaFor(product);
  const color = garmentColor(product);
  const body = { heightCm, ...measurements };

  let bodyNote: React.ReactNode = null;
  if (who.state === "signed-out") {
    bodyNote = (
      <>
        Shown on an average body.{" "}
        <Link href={`/login?callbackUrl=/shop/${product.id}/try-on`} className="text-ink underline underline-offset-4">
          Sign in
        </Link>{" "}
        to see it on yours.
      </>
    );
  } else if (who.state === "unavailable") {
    bodyNote = "Your measurements couldn't be loaded, so this is an average body.";
  } else if (!who.measurements) {
    bodyNote = (
      <>
        Shown on an average body for your height.{" "}
        <Link href="/profile#measurements" className="text-ink underline underline-offset-4">
          Add your measurements
        </Link>{" "}
        to see it on yours.
      </>
    );
  }

  return (
    <div className="min-h-screen bg-bg">
      <div className="mx-auto max-w-6xl px-6 py-16">
        <Link
          href={`/shop/${product.id}`}
          className="mb-8 inline-flex items-center text-sm text-mute transition-colors hover:text-ink"
        >
          ← Back to product
        </Link>

        <div className="grid gap-10 lg:grid-cols-[3fr_2fr]">
          <div className="overflow-hidden rounded-2xl border border-line bg-card">
            <Mannequin
              body={body}
              garment={{ type: product.type, color, spec: fit?.spec ?? {}, actual: fit?.garment, look }}
              alt={`${product.title} in size ${size} on a 3D body`}
              defaultBodyType={product.gender === "women" ? "female" : "male"}
            />
          </div>

          <div>
            <div className="flex gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={product.image} alt="" className="h-24 w-20 rounded-lg bg-white object-cover" />
              <div>
                <p className="text-xs uppercase tracking-wide text-mute">{product.brand}</p>
                <h1 className="mt-1 font-serif text-2xl text-ink">{product.title}</h1>
                <p className="mt-1 text-ink">${product.price.toFixed(2)}</p>
              </div>
            </div>

            <h2 className="mb-3 mt-8 text-sm font-medium text-ink">Size</h2>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Size">
              {product.sizes.map((s) => (
                <Link
                  key={s}
                  href={`/shop/${product.id}/try-on?size=${encodeURIComponent(s)}`}
                  aria-current={s === size ? "true" : undefined}
                  replace
                  scroll={false}
                  className={
                    "min-w-14 rounded-lg border px-4 py-2.5 text-center text-sm transition-colors " +
                    (s === size ? "border-ink bg-ink text-bg" : "border-line text-ink hover:border-ink")
                  }
                >
                  {s}
                </Link>
              ))}
            </div>

            <div className="mt-6 rounded-xl border border-line bg-card px-4 py-3 text-sm" aria-live="polite">
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-mute">How {size} fits</p>
              {fit && fit.verdicts.length > 0 ? (
                <ul>
                  {fit.verdicts.map(({ dim, verdict }) => (
                    <li key={dim} className={verdict === "tight" ? "font-medium text-ink" : "text-ink"}>
                      {VERDICT[verdict]} {DIM_WORDS[dim]}
                    </li>
                  ))}
                </ul>
              ) : fit ? (
                <p className="text-mute">Add your measurements to see how this size fits.</p>
              ) : (
                <p className="text-mute">There&apos;s no size chart for this size, so it&apos;s shown with typical room.</p>
              )}
              {rec.kind === "recommended" && rec.size !== size && (
                <p className="mt-2 text-mute">
                  We recommend{" "}
                  <Link
                    href={`/shop/${product.id}/try-on?size=${encodeURIComponent(rec.size)}`}
                    replace
                    scroll={false}
                    className="text-ink underline underline-offset-4"
                  >
                    {rec.size}
                  </Link>{" "}
                  for you.
                </p>
              )}
              {fit && (
                <p className="mt-2 text-xs text-mute">
                  {fit.source === "garment"
                    ? `Sized from ${product.brand}'s measurements of this garment.`
                    : fit.source === "label"
                      ? "Sized from the measurement in the size label."
                      : "Sized from a standard US size chart. This brand's own chart may differ."}
                </p>
              )}
            </div>

            {measurementsUsedFor(product.type, measurements).length > 0 && (
              <UsedMeasurements used={measurementsUsedFor(product.type, measurements)} />
            )}

            {fit?.garment && (
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl border border-line px-4 py-3 text-sm">
                <p className="col-span-2 mb-1 text-xs font-medium uppercase tracking-wide text-mute">
                  This garment in {size}
                </p>
                {GARMENT_FIELDS.filter(([k]) => fit.garment![k] !== undefined).map(([k, label]) => (
                  <div key={k} className="contents">
                    <dt className="text-mute">{label}</dt>
                    <dd className="text-ink">{formatInches(fit.garment![k]!)}</dd>
                  </div>
                ))}
              </dl>
            )}

            {bodyNote && <p className="mt-4 text-sm text-mute">{bodyNote}</p>}

            {look ? (
              <p className="mt-6 text-xs leading-relaxed text-mute">
                <span className="font-medium text-ink">3D replica.</span> Made from this item&apos;s own product photos and
                measurements, so the colour, print and fit follow the real garment. Fabric drape is approximated.
              </p>
            ) : (
              <p className="mt-6 text-xs leading-relaxed text-mute">
                This is a simple {product.type.toLowerCase()} shape in the item&apos;s colour, not the exact garment.{" "}
                {fit?.garment
                  ? "Its size, length and sleeves follow the store's measurements of the real garment."
                  : "It shows roughly how much room the size gives you."}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
