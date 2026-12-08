import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { formatHeight } from "@/lib/height";
import { getMeasurements } from "@/lib/body-profile";
// import { Mannequin } from "@/components/profile/Mannequin"; // stand-in body: hidden for now
import { MeasurementsForm } from "@/components/profile/MeasurementsForm";
import { checkAvatarBuild, fetchLiveAvatarProfile, reconstructUserAvatar, userAvatarId } from "@/lib/tryon";
import { ProfileAvatarSection } from "@/components/tryon/ProfileAvatarSection";
import { ProfileDataControls } from "@/components/tryon/ProfileDataControls";
import { PILL, Row, SectionHead } from "@/components/profile/profile-ui";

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

  const avatarId = userAvatarId(user.id);
  let liveAvatar = await fetchLiveAvatarProfile(avatarId);
  // With photos uploaded:
  //  - no 3D body yet, or only the stand-in: start building the real one (returns straight away);
  //  - a body already exists: ask whether a rebuild is running (for example after replacing the photos),
  //    so the page can say so instead of showing the old body as if nothing were happening.
  // A failed build is left as it is until the person asks again.
  const standIn = !liveAvatar || liveAvatar.reconstruction_mode === "smplx_template_fallback";
  // "pending" was saved when the photos went up but the 3D service could not be reached: the new photos
  // were never processed, so the body shown would be an old one. Start the build now.
  const neverStarted = record?.avatarStatus === "pending";
  const build = allPhotosUploaded
    ? standIn || neverStarted
      ? await reconstructUserAvatar(user.id)
      : await checkAvatarBuild(user.id)
    : null;
  if (build?.avatarStatus === "ready") {
    liveAvatar = await fetchLiveAvatarProfile(avatarId);
  }

  return (
    <div className="min-h-screen bg-bg">
      <div className="mx-auto max-w-5xl px-6 py-16">
        <Link href="/" className="mb-8 inline-flex items-center text-sm text-mute transition-colors hover:text-ink">
          ← Back to home
        </Link>
        <h1 className="mb-12 font-serif text-4xl text-ink">Your profile</h1>

        <ProfileAvatarSection
          avatarId={avatarId}
          initialReady={!!liveAvatar}
          hasPhotos={allPhotosUploaded}
          initialMeasurements={liveAvatar?.measurements_cm ?? record?.measurementsCm ?? null}
          initialEstimated={liveAvatar?.estimated_cm ?? null}
          initialMode={liveAvatar?.reconstruction_mode ?? record?.reconstructionMode ?? null}
          initialBuilding={build?.avatarStatus === "building"}
          initialStartedAt={build?.startedAt ?? null}
          initialError={build?.avatarStatus === "error" ? (build.error ?? null) : null}
          account={
            <div>
              <SectionHead title="Account" />
              <dl>
                <Row label="Name" value={user.name} />
                <Row label="Email" value={user.email} />
                {typeof record?.heightCm === "number" && <Row label="Height" value={formatHeight(record.heightCm)} />}
              </dl>
            </div>
          }
        />

        {/* Typed measurements are only used until a 3D body is built from photos; after that the 3D body supplies the sizes. */}
        {liveAvatar?.reconstruction_mode !== "camerahmr_smplx" && (
          <div id="measurements" className="mb-10 scroll-mt-24">
            <h2 className="mb-4 font-serif text-2xl text-ink">Your measurements</h2>
            <MeasurementsForm initial={await getMeasurements(user.id)} />
          </div>
        )}

        <section className="mt-20">
          <SectionHead
            title="Your photos"
            note={
              updatedAt
                ? `Last updated ${updatedAt.toLocaleDateString("en-US", { dateStyle: "medium" })}${record?.status === "uploading" ? " · upload incomplete" : ""}`
                : undefined
            }
            action={
              <Link href="/create-avatar" className={PILL}>
                {hasPhotos ? "Replace photos" : "Upload photos"}
              </Link>
            }
          />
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
                  <p className="mt-2 text-xs text-mute">{label}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-mute">You haven&apos;t uploaded any photos yet.</p>
          )}
        </section>

        <ProfileDataControls hasAvatarData={hasPhotos || !!liveAvatar} />
      </div>
    </div>
  );
}
