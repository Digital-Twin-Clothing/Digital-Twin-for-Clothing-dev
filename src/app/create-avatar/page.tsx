"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { useAvatarBuild } from "@/components/providers/AvatarBuildProvider";
import { MAX_HEIGHT_CM, MIN_HEIGHT_CM, toCm } from "@/lib/height";
import { LABEL, PILL } from "@/components/profile/profile-ui";

type PhotoSlot = "front" | "back" | "left" | "right";

const SLOTS: PhotoSlot[] = ["front", "back", "left", "right"];

const PHOTO_LABELS: Record<PhotoSlot, string> = {
  front: "Front",
  back: "Back",
  left: "Left side",
  right: "Right side",
};

const PHOTO_INSTRUCTIONS: Record<PhotoSlot, string> = {
  front: "Face the camera",
  back: "Turn your back to the camera",
  left: "Turn so your left side faces the camera",
  right: "Turn so your right side faces the camera",
};

const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 10 * 1024 * 1024;

const TIPS: [string, string][] = [
  ["Fitted clothes", "Leggings and a fitted top, or similar, so your shape is clear."],
  ["Plain wall, good light", "Stand in front of a plain background, facing the light."],
  ["Your whole body", "Head to toe in the frame, with a little space around you."],
  ["Arms slightly out", "Keep a hand's width between your arms and your body."],
  ["Camera at chest height", "About 2–3 metres away. A friend or a timer helps."],
];

/** A simple outline of the pose for each photo. */
function PoseFigure({ view, className }: { view: PhotoSlot; className?: string }) {
  const side = view === "left" || view === "right";
  const flip = view === "right" ? "scale(-1,1) translate(-60,0)" : undefined;
  return (
    <svg
      viewBox="0 0 60 120"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <g transform={flip}>
        {side ? (
          <>
            <circle cx="31" cy="13" r="7" />
            <path d="M37.5 13.5l2 1.5-2 .8" />
            <path d="M29 20v4M24 27c0-2 2-3 5-3h4c3 0 4 2 4 5l-1 14c0 4-1 7-1 10l1 6" />
            <path d="M24 27l-1 16c0 4 0 7 2 10l2 6" />
            <path d="M27 59l-1 26 1 27M35 59l-1 26 1 27M27 112h7M34 112h-7" />
            <path d="M30 28l-1 18 2 14" />
          </>
        ) : (
          <>
            <circle cx="30" cy="13" r="7" />
            <path d="M30 20v4" />
            <path d="M18 27c3-2 7-3 12-3s9 1 12 3l-2 18 2 15H18l2-15z" />
            <path d="M18 27l-7 30M42 27l7 30" />
            <path d="M23 60l-2 26 1 27M37 60l2 26-1 27" />
            {view === "back" && <path d="M30 28v28" strokeDasharray="2 3" />}
          </>
        )}
      </g>
    </svg>
  );
}

export default function CreateAvatarPage() {
  const router = useRouter();
  const build = useAvatarBuild();
  const { isAuthenticated, isLoading } = useAuth();
  const [photos, setPhotos] = useState<Record<PhotoSlot, File | null>>({ front: null, back: null, left: null, right: null });
  const [previews, setPreviews] = useState<Record<PhotoSlot, string | null>>({
    front: null,
    back: null,
    left: null,
    right: null,
  });
  const [dragOver, setDragOver] = useState<PhotoSlot | null>(null);
  const [heightUnit, setHeightUnit] = useState<"cm" | "ftin">("cm");
  const [heightCmText, setHeightCmText] = useState("");
  const [heightFt, setHeightFt] = useState("");
  const [heightIn, setHeightIn] = useState("");
  const [uploading, setUploading] = useState<number | null>(null); // which photo (1-4) is uploading
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  // Redirect to login if not authenticated
  if (!isLoading && !isAuthenticated) {
    router.push("/login?callbackUrl=/create-avatar");
    return null;
  }

  const handleFileChange = (slot: PhotoSlot, file: File | null) => {
    if (!file) return;
    if (!ACCEPTED.includes(file.type)) {
      setError("Please upload a JPG, PNG or WebP image");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("Image size must be less than 10MB");
      return;
    }
    setError(null);
    setPhotos((prev) => ({ ...prev, [slot]: file }));
    const reader = new FileReader();
    reader.onloadend = () => setPreviews((prev) => ({ ...prev, [slot]: reader.result as string }));
    reader.readAsDataURL(file);
  };

  const handleRemovePhoto = (slot: PhotoSlot) => {
    setPhotos((prev) => ({ ...prev, [slot]: null }));
    setPreviews((prev) => ({ ...prev, [slot]: null }));
  };

  const added = SLOTS.filter((s) => photos[s]).length;
  const heightCm =
    heightUnit === "cm"
      ? toCm({ unit: "cm", cm: heightCmText })
      : toCm({ unit: "ftin", ft: heightFt, inch: heightIn });
  const readyToSubmit = added === 4 && heightCm !== null;

  const missing = [
    heightCm === null ? "your height" : null,
    added < 4 ? `${4 - added} more photo${4 - added === 1 ? "" : "s"}` : null,
  ].filter(Boolean);

  const handleSubmit = async () => {
    if (!readyToSubmit || heightCm === null) return;
    setError(null);
    try {
      const batch = crypto.randomUUID();
      for (const [i, slot] of SLOTS.entries()) {
        const file = photos[slot]!;
        setUploading(i + 1);
        const formData = new FormData();
        formData.append("slot", slot);
        formData.append("batch", batch);
        formData.append("heightCm", String(heightCm));
        formData.append("file", file);
        const res = await fetch("/api/avatar-photos", { method: "POST", body: formData });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setError(data.error || `Upload of the ${PHOTO_LABELS[slot].toLowerCase()} photo failed. Please try again.`);
          setUploading(null);
          return;
        }
      }
    } catch {
      setError("Upload failed. Please check your connection and try again.");
      setUploading(null);
      return;
    }
    setUploading(null);
    setSuccess(true);
    // The upload started the build; follow it from here on, on every page, and say when it is done.
    build.begin();
  };

  const PRIMARY =
    "inline-flex items-center justify-center rounded-full bg-ink px-6 py-3 text-sm font-medium text-bg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40";

  if (success) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg px-6">
        <div className="w-full max-w-sm text-center">
          <div className="mx-auto mb-6 h-10 w-10 animate-spin rounded-full border-2 border-line border-t-ink" aria-hidden />
          <h1 className="font-serif text-3xl text-ink">Building your 3D body</h1>
          <p className="mt-3 text-sm leading-relaxed text-mute">
            Your photos are in. Turning them into a 3D body takes about five minutes. Look around the site meanwhile: a
            message appears when it&apos;s ready. Replace the photos any time and it rebuilds.
          </p>
          <Link href="/profile" className={`${PRIMARY} mt-8 w-full`}>
            Go to your profile →
          </Link>
          <Link href="/shop" className="mt-4 inline-block text-sm text-mute transition-colors hover:text-ink">
            Browse the shop
          </Link>
        </div>
      </div>
    );
  }

  const field = "rounded-lg border border-line bg-card px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ink";

  return (
    <div className="min-h-screen bg-bg">
      <div className="mx-auto max-w-5xl px-6 py-16">
        <Link href="/" className="mb-8 inline-flex items-center text-sm text-mute transition-colors hover:text-ink">
          ← Back to home
        </Link>
        <h1 className="font-serif text-4xl text-ink">Create your avatar</h1>
        <p className="mt-3 max-w-xl text-mute">
          Your height and four photos are all it takes to build a 3D body that matches yours.
        </p>

        {/* 1. Height */}
        <section className="mt-14 flex flex-wrap items-center justify-between gap-x-10 gap-y-4 border-t border-line pt-8">
          <div>
            <h2 className={LABEL}>1 · Your height</h2>
            <p className="mt-1.5 text-sm text-mute">Your 3D body is scaled to it.</p>
          </div>
          <div className="flex items-center gap-4">
            {heightUnit === "cm" ? (
              <label className="flex items-center gap-2 text-sm text-mute">
                <input
                  type="number"
                  inputMode="decimal"
                  min={MIN_HEIGHT_CM}
                  max={MAX_HEIGHT_CM}
                  step="0.1"
                  value={heightCmText}
                  onChange={(e) => setHeightCmText(e.target.value)}
                  placeholder="175"
                  aria-label="Height in centimetres"
                  className={`w-24 ${field}`}
                />
                cm
              </label>
            ) : (
              <div className="flex items-center gap-2 text-sm text-mute">
                <input
                  type="number"
                  inputMode="numeric"
                  min={3}
                  max={8}
                  value={heightFt}
                  onChange={(e) => setHeightFt(e.target.value)}
                  placeholder="5"
                  aria-label="Height, feet"
                  className={`w-16 ${field}`}
                />
                ft
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={11.9}
                  step="0.1"
                  value={heightIn}
                  onChange={(e) => setHeightIn(e.target.value)}
                  placeholder="9"
                  aria-label="Height, inches"
                  className={`w-16 ${field}`}
                />
                in
              </div>
            )}
            <button
              type="button"
              onClick={() => setHeightUnit(heightUnit === "cm" ? "ftin" : "cm")}
              className="text-xs text-mute underline underline-offset-4 hover:text-ink"
            >
              {heightUnit === "cm" ? "Use ft / in" : "Use cm"}
            </button>
          </div>
        </section>

        {/* 2. Photos */}
        <section className="mt-12 border-t border-line pt-8">
          <div className="mb-6 flex items-end justify-between gap-4">
            <div>
              <h2 className={LABEL}>2 · Your photos</h2>
              <p className="mt-1.5 text-sm text-mute">Fitted clothes, a plain wall, and your whole body in the frame.</p>
            </div>
            <p className="text-sm text-mute" aria-live="polite">
              {added} of 4 added
            </p>
          </div>

          <ul className="grid grid-cols-2 gap-5 md:grid-cols-4">
            {SLOTS.map((slot) => {
              const preview = previews[slot];
              return (
                <li key={slot}>
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOver(slot);
                    }}
                    onDragLeave={() => setDragOver(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOver(null);
                      handleFileChange(slot, e.dataTransfer.files?.[0] ?? null);
                    }}
                    className={
                      "group relative aspect-[3/4] overflow-hidden rounded-xl border transition-colors " +
                      (preview
                        ? "border-line"
                        : dragOver === slot
                          ? "border-ink bg-card"
                          : "border-dashed border-line bg-card hover:border-ink")
                    }
                  >
                    {preview ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={preview} alt={`${PHOTO_LABELS[slot]} preview`} className="h-full w-full object-cover" />
                        <button
                          type="button"
                          onClick={() => handleRemovePhoto(slot)}
                          aria-label="Remove photo"
                          className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-bg/90 text-ink shadow-sm hover:bg-bg"
                        >
                          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                        <label className="absolute inset-x-2 bottom-2 cursor-pointer rounded-lg bg-bg/90 py-1.5 text-center text-xs font-medium text-ink opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                          Replace
                          <input
                            type="file"
                            accept={ACCEPTED.join(",")}
                            className="sr-only"
                            aria-label={`Replace ${PHOTO_LABELS[slot].toLowerCase()} photo`}
                            onChange={(e) => handleFileChange(slot, e.target.files?.[0] ?? null)}
                          />
                        </label>
                      </>
                    ) : (
                      <label className="flex h-full cursor-pointer flex-col items-center justify-center px-2 text-center">
                        <input
                          type="file"
                          accept={ACCEPTED.join(",")}
                          className="sr-only"
                          aria-label={`Upload ${PHOTO_LABELS[slot].toLowerCase()} photo`}
                          onChange={(e) => handleFileChange(slot, e.target.files?.[0] ?? null)}
                        />
                        <PoseFigure view={slot} className="mb-4 h-24 w-12 text-line transition-colors group-hover:text-mute" />
                        <span className="text-xs text-mute">Add or drop a photo</span>
                      </label>
                    )}
                  </div>
                  <p className="mt-2 text-sm text-ink">{PHOTO_LABELS[slot]}</p>
                  <p className="text-xs text-mute">{PHOTO_INSTRUCTIONS[slot]}</p>
                </li>
              );
            })}
          </ul>

          <details className="group mt-8 text-sm">
            <summary className="cursor-pointer text-mute transition-colors hover:text-ink">Tips for good photos</summary>
            <ul className="mt-3 grid gap-x-10 gap-y-2 text-mute sm:grid-cols-2">
              {TIPS.map(([title, detail]) => (
                <li key={title}>
                  <span className="text-ink">{title}.</span> {detail}
                </li>
              ))}
            </ul>
          </details>
        </section>

        {error && (
          <p role="alert" className="mt-8 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </p>
        )}

        {/* Submit */}
        <div className="mt-12 flex flex-col gap-4 border-t border-line pt-8 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm" aria-live="polite">
            {uploading !== null ? (
              <div className="w-56">
                <p className="mb-2 text-ink">Uploading {uploading} of 4…</p>
                <div className="h-1 overflow-hidden rounded-full bg-line">
                  <div className="h-full bg-ink transition-all" style={{ width: `${(uploading / 4) * 100}%` }} />
                </div>
              </div>
            ) : readyToSubmit ? (
              <p className="text-ink">Ready when you are.</p>
            ) : (
              <p className="text-mute">Still needed: {missing.join(" and ")}.</p>
            )}
            <p className="mt-1 text-xs text-mute">Private to your account. JPG, PNG or WebP, up to 10 MB each.</p>
          </div>
          <button onClick={handleSubmit} disabled={!readyToSubmit || uploading !== null} className={PRIMARY}>
            Create my avatar →
          </button>
        </div>
      </div>
    </div>
  );
}
