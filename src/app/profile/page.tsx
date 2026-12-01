import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { formatHeight } from "@/lib/height";
import { DEFAULT_HEIGHT_CM, getMeasurements } from "@/lib/body-profile";
import { Mannequin } from "@/components/profile/Mannequin";
import { MeasurementsForm } from "@/components/profile/MeasurementsForm";
import { fetchLiveAvatarProfile, reconstructUserAvatar, userAvatarId } from "@/lib/tryon";
import { ProfileAvatarSection } from "@/components/tryon/ProfileAvatarSection";
import { ProfileDataControls } from "@/components/tryon/ProfileDataControls";

const SLOTS = [
  ["front", "Front"],
  ["back", "Back"],
  ["left", "Left side"],
  ["right", "Right side"],
] as const;

export default async function ProfilePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?callbackUrl=/profile");

  const [record] = await db.get(db.key(["AvatarPhotos", user.id]));
  const photos: Record<string, string> = record?.photos ?? {};
  const hasPhotos = SLOTS.some(([slot]) => photos[slot]);
  const allPhotosUploaded = record?.status === "uploaded";
  const updatedAt: Date | undefined = record?.updatedAt;
  const heightCm: number | undefined = typeof record?.heightCm === "number" ? record.heightCm : undefined;
  const measurements = await getMeasurements(user.id);

  const avatarId = userAvatarId(user.id);
  let liveAvatar = await fetchLiveAvatarProfile(avatarId);
  if (!liveAvatar && allPhotosUploaded) {
    const state = await reconstructUserAvatar(user.id);
    if (state?.avatarStatus === "ready") {
      liveAvatar = await fetchLiveAvatarProfile(avatarId);
    }
  }

  return (
    <div className="min-h-screen bg-bg">
      <div className="mx-auto max-w-4xl px-6 py-20">
        <Link href="/" className="mb-8 inline-flex items-center text-sm text-mute transition-colors hover:text-ink">
          ← Back to home
        </Link>
        <h1 className="mb-3 font-serif text-4xl text-ink">Your profile</h1>

        <div className="mb-10 rounded-2xl border border-line bg-card p-8">
          <div className="flex justify-between border-b border-line py-3">
            <span className="text-mute">Name</span>
            <span className="font-medium text-ink">{user.name}</span>
          </div>
          <div className={"flex justify-between py-3" + (typeof record?.heightCm === "number" ? " border-b border-line" : "")}>
            <span className="text-mute">Email</span>
            <span className="font-medium text-ink">{user.email}</span>
          </div>
          {typeof record?.heightCm === "number" && (
            <div className="flex justify-between py-3">
              <span className="text-mute">Height</span>
              <span className="font-medium text-ink">{formatHeight(record.heightCm)}</span>
            </div>
          )}
        </div>

        <ProfileAvatarSection
          avatarId={avatarId}
          initialReady={!!liveAvatar}
          hasPhotos={allPhotosUploaded}
          initialMeasurements={liveAvatar?.measurements_cm ?? record?.measurementsCm ?? null}
          initialMode={liveAvatar?.reconstruction_mode ?? record?.reconstructionMode ?? null}
          placeholder={
            <>
              <Mannequin body={{ heightCm: heightCm ?? DEFAULT_HEIGHT_CM, ...(measurements ?? {}) }} />
              <p className="border-t border-line px-6 py-3 text-sm text-mute">
                {allPhotosUploaded
                  ? "This is a stand-in body built from your height and measurements. Your own 3D model will replace it once it's built from your photos."
                  : "This is a stand-in body built from your height and measurements. Upload photos to get a model made from you."}
                {heightCm === undefined && ` It uses an average height (${DEFAULT_HEIGHT_CM} cm) until you upload photos with your height.`}
              </p>
            </>
          }
        />

        <div id="measurements" className="mb-10 scroll-mt-24">
          <h2 className="mb-4 font-serif text-2xl text-ink">Your measurements</h2>
          <MeasurementsForm initial={measurements} />
        </div>

        <div className="mb-6 flex items-end justify-between gap-4">
          <div>
            <h2 className="font-serif text-2xl text-ink">Your avatar photos</h2>
            {updatedAt && (
              <p className="mt-1 text-sm text-mute">
                Last updated {updatedAt.toLocaleDateString("en-US", { dateStyle: "medium" })}
                {record?.status === "uploading" && " · upload incomplete"}
              </p>
            )}
          </div>
          <Link
            href="/create-avatar"
            className="rounded-full border border-ink px-5 py-2 text-sm text-ink transition-colors hover:bg-ink hover:text-bg"
          >
            {hasPhotos ? "Replace photos" : "Upload photos"}
          </Link>
        </div>

        {hasPhotos ? (
          <ul className="grid grid-cols-2 gap-5 md:grid-cols-4">
            {SLOTS.map(([slot, label]) => (
              <li key={slot}>
                <div className="aspect-[3/4] overflow-hidden rounded-xl border border-line bg-card">
                  {photos[slot] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/avatar-photos/${slot}?v=${updatedAt?.getTime() ?? 0}`}
                      alt={`${label} view`}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-sm text-mute">Missing</div>
                  )}
                </div>
                <p className="mt-2 text-sm text-mute">{label}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-2xl border border-line bg-card p-8 text-mute">
            You haven&apos;t uploaded any photos yet.
          </p>
        )}

        <ProfileDataControls hasAvatarData={hasPhotos || !!liveAvatar} />
      </div>
    </div>
  );
}
