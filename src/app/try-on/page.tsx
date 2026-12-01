import Link from "next/link";
import { getCurrentUser } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { fetchLiveAvatarProfile, reconstructUserAvatar, userAvatarId } from "@/lib/tryon";
import { TryOnViewer } from "@/components/tryon/TryOnViewer";
import type { GarmentSize } from "@/types/tryon";

export const dynamic = "force-dynamic";

const VALID_SIZES = new Set<GarmentSize>(["S", "M", "L", "XL"]);

export default async function TryOnPage({
  searchParams,
}: {
  searchParams: Promise<{ garment?: string; size?: string; product?: string; color?: string }>;
}) {
  const params = await searchParams;
  const user = await getCurrentUser();

  let personalAvatarId: string | null = null;
  let hasUploadedPhotos = false;
  let initialAvatarId = "avatar_athletic";

  if (user) {
    const candidateId = userAvatarId(user.id);
    const [record] = await db.get(db.key(["AvatarPhotos", user.id]));
    hasUploadedPhotos = record?.status === "uploaded";

    let live = await fetchLiveAvatarProfile(candidateId);
    if (!live && hasUploadedPhotos) {
      const state = await reconstructUserAvatar(user.id);
      if (state?.avatarStatus === "ready") {
        live = await fetchLiveAvatarProfile(candidateId);
      }
    }
    if (live) {
      personalAvatarId = candidateId;
      initialAvatarId = candidateId;
    }
  }

  const rawSize = (params.size ?? "M").toUpperCase() as GarmentSize;
  const initialSize: GarmentSize = VALID_SIZES.has(rawSize) ? rawSize : "M";

  return (
    <div className="min-h-screen bg-bg">
      <div className="mx-auto max-w-7xl px-6 py-12">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link
              href="/"
              className="mb-3 inline-flex items-center text-sm text-mute transition-colors hover:text-ink"
            >
              ← Back to home
            </Link>
            <h1 className="font-serif text-4xl text-ink">3D Virtual Try-On Studio</h1>
            <p className="mt-1 text-sm text-mute">
              Rotate 360°, switch sizes in real time, and inspect per-region fit &amp; tension heat-maps.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/shop"
              className="rounded-full border border-line px-4 py-2 text-sm text-ink transition-colors hover:border-ink"
            >
              Shop Catalog
            </Link>
            <Link
              href={user ? "/profile" : "/create-avatar"}
              className="rounded-full bg-ink px-5 py-2 text-sm text-bg transition-opacity hover:opacity-90"
            >
              {user ? "My 3D Profile" : "Create My Twin"}
            </Link>
          </div>
        </div>

        <TryOnViewer
          initialAvatarId={initialAvatarId}
          personalAvatarId={personalAvatarId}
          hasUploadedPhotos={hasUploadedPhotos}
          initialGarmentId={params.garment}
          initialSize={initialSize}
          initialColorHex={params.color ?? null}
          linkedProductTitle={params.product}
        />
      </div>
    </div>
  );
}
