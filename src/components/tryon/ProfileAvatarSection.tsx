"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ModelViewer } from "@/components/profile/ModelViewer";
import { PILL, Row, SectionHead } from "@/components/profile/profile-ui";
import type { AvatarBuild } from "./avatar-build";
import { BuildElapsed } from "./BuildElapsed";
import { useAvatarBuild } from "@/components/providers/AvatarBuildProvider";
import type { AvatarMeasurements, AvatarProfile } from "@/types/tryon";

interface ProfileAvatarSectionProps {
  avatarId: string;
  initialReady: boolean;
  hasPhotos: boolean;
  initialMeasurements?: AvatarMeasurements | null;
  /** Extra measurements from the photo-built body (cm), keyed like "waist_cm". */
  initialEstimated?: Record<string, number> | null;
  initialMode?: string | null;
  /** A build from the photos is already running: show progress and follow it. */
  initialBuilding?: boolean;
  /** When that running build began (ms since 1970). */
  initialStartedAt?: number | null;
  /** The last build failed for this reason (for example "no person found in the left photo"). */
  initialError?: string | null;
  /** Shown above the measurements, in the column beside the body (for example the account details). */
  account?: React.ReactNode;
}

export function ProfileAvatarSection({
  avatarId,
  initialReady,
  hasPhotos,
  initialMeasurements = null,
  initialEstimated = null,
  initialMode = null,
  initialBuilding = false,
  initialStartedAt = null,
  initialError = null,
  account,
}: ProfileAvatarSectionProps) {
  const [ready, setReady] = useState(initialReady);
  const [measurements, setMeasurements] = useState<AvatarMeasurements | null>(initialMeasurements);
  const [estimated, setEstimated] = useState<Record<string, number>>(initialEstimated ?? {});
  const [mode, setMode] = useState<string | null>(initialMode);
  const [busy, setBusy] = useState(false);
  const [building, setBuilding] = useState(initialBuilding);
  const [error, setError] = useState<string | null>(initialError ? `We couldn't build your 3D model: ${initialError}` : null);
  const [version, setVersion] = useState(0);

  const glbUrl = ready ? `/api/tryon/static/fitted_outputs/user_avatars/${avatarId}.glb?v=${version}` : null;

  const showBuilt = (data: AvatarBuild | null) => {
    if (!data) return;
    setReady(true);
    setMeasurements(data.measurementsCm ?? null);
    setMode(data.reconstructionMode ?? null);
    setVersion((v) => v + 1);
    // The build just finished: also fetch its extra measurements (waist, hips, neck, thigh...).
    fetch(`/api/tryon/avatars/${encodeURIComponent(avatarId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<AvatarProfile>) : null))
      .then((profile) => setEstimated(profile?.estimated_cm ?? {}))
      .catch(() => undefined);
  };

  // The site-wide build follower does the checking (and the notifying); this page just shows its state.
  const build = useAvatarBuild();

  const handleReconstruct = () => {
    setBuilding(true);
    setError(null);
    void build.retry();
  };

  // A build that was already running when the page opened: follow it.
  useEffect(() => {
    if (initialBuilding) build.begin(initialStartedAt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const previousStatus = useRef(build.status);
  useEffect(() => {
    const was = previousStatus.current;
    previousStatus.current = build.status;
    if (build.status === "building") {
      setBuilding(true);
      setError(null);
    } else if (build.status === "error") {
      setBuilding(false);
      setError(`We couldn't build your 3D model: ${build.error}`);
    } else if (build.status === "idle" && was === "building") {
      setBuilding(false); // the build is no longer running and there was nothing to announce
    }
  }, [build.status, build.error]);

  // A build finished: show the new body and its measurements.
  const seenVersion = useRef(build.version);
  useEffect(() => {
    if (build.version === seenVersion.current) return;
    seenVersion.current = build.version;
    setBuilding(false);
    showBuilt(build.lastBuild);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [build.version]);

  const handleUploadObj = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const buf = await file.arrayBuffer();
      const qs = new URLSearchParams({ filename: file.name, avatar_id: avatarId });
      const res = await fetch(`/api/tryon/avatars/upload?${qs.toString()}`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: buf,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || "Failed to upload .obj");
      setReady(true);
      setMeasurements(data.measurements_cm ?? null);
      setMode("custom_obj_upload");
      setVersion((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to upload .obj");
    } finally {
      setBusy(false);
    }
  };

  const subtitle = building
    ? ready
      ? "Rebuilding from your new photos. Your previous body is replaced when it's done."
      : "Building your 3D body from your photos."
    : ready
      ? mode === "camerahmr_smplx"
        ? "Built from your 4 photos and your height."
        : mode === "custom_obj_upload"
          ? "From the .obj file you uploaded."
          : "A stand-in body scaled to your height, not built from your photos."
      : hasPhotos
        ? "Your photos are uploaded. Build your 3D body from them."
        : "Upload 4 photos to get a 3D body made from you.";

  const rows = new Map(measurements ? measurementRows(measurements, estimated) : []);
  const groups: [string, string[]][] = [
    ["Torso", ["Chest", "Waist", "Hips"]],
    ["Upper body", ["Neck", "Shoulders", "Arm length"]],
    ["Legs", ["Inseam", "Thigh", "Calf"]],
  ];

  return (
    <section>
      {error && (
        <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="alert">
          {error}
        </div>
      )}

      <div className="grid gap-x-16 gap-y-12 lg:grid-cols-12 lg:items-start">
        {/* Left: the body, standing free on the page */}
        <div className="lg:sticky lg:top-24 lg:col-span-7">
          <div className="relative aspect-square w-full">
            {building ? (
              <div className="absolute inset-0 mx-auto flex max-w-xs flex-col items-center justify-center text-center" role="status" aria-live="polite">
                <div className="h-12 w-12 animate-spin rounded-full border-2 border-line border-t-ink" />
                <h3 className="mt-6 font-serif text-2xl text-ink">Building your 3D body…</h3>
                <p className="mt-2 text-sm text-mute">
                  Running for <BuildElapsed since={build.startedAt ?? initialStartedAt} />
                </p>
                <p className="mt-3 text-sm leading-relaxed text-mute">
                  We&apos;re turning your four photos into a 3D model. This usually takes about five minutes. You can
                  leave this page and look around: we&apos;ll tell you when it&apos;s ready.
                </p>
                <div className="mt-6 h-1 w-40 overflow-hidden rounded-full bg-line">
                  <div className="h-full w-1/3 animate-pulse rounded-full bg-ink" />
                </div>
              </div>
            ) : ready && glbUrl ? (
              <div className="absolute inset-0">
                <ModelViewer
                  src={glbUrl}
                  alt="Your 3D body, built from your photos"
                  bodyHeightM={measurements?.height ? measurements.height / 100 : 1.7}
                />
              </div>
            ) : (
              <div className="absolute inset-0 mx-auto flex max-w-xs flex-col items-center justify-center text-center">
                <p className="text-sm leading-relaxed text-mute">
                  {hasPhotos
                    ? "Your 3D body will show here once it's built from your photos."
                    : "You haven't made a 3D body yet."}
                </p>
                {!hasPhotos && (
                  <Link href="/create-avatar" className="mt-5 rounded-full bg-ink px-5 py-2.5 text-sm text-bg">
                    Upload 4 photos →
                  </Link>
                )}
              </div>
            )}
          </div>
          <p className="mt-3 text-center text-xs text-mute">{ready && !building ? "Drag to rotate" : "\u00a0"}</p>
        </div>

        {/* Right: account, measurements, and what to do next */}
        <div className="lg:col-span-5">
          {account}

          <div className={account ? "mt-12" : undefined}>
            <SectionHead
              title="Measurements"
              note={subtitle}
              action={
                hasPhotos && !building ? (
                  <button type="button" onClick={handleReconstruct} disabled={busy} className={PILL}>
                    {ready ? "Rebuild" : "Build"}
                  </button>
                ) : undefined
              }
            />
            {building || !measurements ? (
              <div className="space-y-3 pt-2" aria-hidden="true">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className={"h-4 animate-pulse rounded bg-line/70" + (i % 2 ? " w-4/5" : " w-full")} />
                ))}
              </div>
            ) : (
              groups.map(([title, labels]) => {
                const present = labels.filter((l) => rows.has(l));
                if (!present.length) return null;
                return (
                  <div key={title} className="mt-6 first:mt-0">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-mute/80">{title}</p>
                    <dl>
                      {present.map((l) => (
                        <Row key={l} label={l} value={rows.get(l)} />
                      ))}
                    </dl>
                  </div>
                );
              })
            )}
          </div>

          <div className="mt-10">
            <Link
              href="/try-on"
              className="flex w-full items-center justify-center rounded-full bg-ink px-6 py-3 text-sm font-medium text-bg transition-opacity hover:opacity-90"
            >
              Try on clothes in 3D →
            </Link>
            {ready && mode === "camerahmr_smplx" && (
              <p className="mt-3 text-center text-xs text-mute">
                Estimated from your photos, not tape-measured. Sizes can differ by a few centimetres.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** The measurement tiles: the body's own measurements where it has them, else the 3D service's. */
function measurementRows(m: AvatarMeasurements, est: Record<string, number>): [string, string][] {
  const rows: [string, number | undefined][] = [
    ["Height", m.height],
    ["Chest", est.chest_cm ?? m.chest],
    ["Waist", est.waist_cm ?? m.waist],
    ["Hips", est.hips_cm ?? m.hips],
    ["Neck", est.neck_cm],
    ["Shoulders", m.shoulder_width],
    ["Arm length", est.arm_length_cm],
    ["Inseam", est.inseam_cm ?? m.inseam],
    ["Thigh", est.thigh_cm],
    ["Calf", est.calf_cm],
  ];
  return rows
    .filter((row): row is [string, number] => typeof row[1] === "number")
    .map(([label, value]) => [label, `${Math.round(value * 10) / 10} cm`]);
}
