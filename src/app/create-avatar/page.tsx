"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { MAX_HEIGHT_CM, MIN_HEIGHT_CM, toCm } from "@/lib/height";

type PhotoSlot = "front" | "back" | "left" | "right";

interface UploadedPhotos {
  front: File | null;
  back: File | null;
  left: File | null;
  right: File | null;
}

const PHOTO_LABELS: Record<PhotoSlot, string> = {
  front: "Front View",
  back: "Back View",
  left: "Left Side",
  right: "Right Side",
};

const PHOTO_INSTRUCTIONS: Record<PhotoSlot, string> = {
  front: "Face the camera directly, arms at your sides",
  back: "Turn around, arms at your sides",
  left: "Turn to your left side, arms at your sides",
  right: "Turn to your right side, arms at your sides",
};

export default function CreateAvatarPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();
  const [photos, setPhotos] = useState<UploadedPhotos>({
    front: null,
    back: null,
    left: null,
    right: null,
  });
  const [previews, setPreviews] = useState<Record<PhotoSlot, string | null>>({
    front: null,
    back: null,
    left: null,
    right: null,
  });
  const [heightUnit, setHeightUnit] = useState<"cm" | "ftin">("cm");
  const [heightCmText, setHeightCmText] = useState("");
  const [heightFt, setHeightFt] = useState("");
  const [heightIn, setHeightIn] = useState("");
  const [uploading, setUploading] = useState(false);
  const [success, setSuccess] = useState(false);

  // Redirect to login if not authenticated
  if (!isLoading && !isAuthenticated) {
    router.push("/login?callbackUrl=/create-avatar");
    return null;
  }

  const handleFileChange = (slot: PhotoSlot, file: File | null) => {
    if (!file) return;

    // Validate file type
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      alert("Please upload a JPG, PNG or WebP image");
      return;
    }

    // Validate file size (max 10MB)
    if (file.size > 10 * 1024 * 1024) {
      alert("Image size must be less than 10MB");
      return;
    }

    // Update photo
    setPhotos((prev) => ({ ...prev, [slot]: file }));

    // Create preview
    const reader = new FileReader();
    reader.onloadend = () => {
      setPreviews((prev) => ({ ...prev, [slot]: reader.result as string }));
    };
    reader.readAsDataURL(file);
  };

  const handleRemovePhoto = (slot: PhotoSlot) => {
    setPhotos((prev) => ({ ...prev, [slot]: null }));
    setPreviews((prev) => ({ ...prev, [slot]: null }));
  };

  const allPhotosUploaded = Object.values(photos).every((photo) => photo !== null);
  const heightCm =
    heightUnit === "cm"
      ? toCm({ unit: "cm", cm: heightCmText })
      : toCm({ unit: "ftin", ft: heightFt, inch: heightIn });
  const readyToSubmit = allPhotosUploaded && heightCm !== null;

  const handleSubmit = async () => {
    if (!allPhotosUploaded) {
      alert("Please upload all 4 photos");
      return;
    }
    if (heightCm === null) {
      alert(`Please enter your height (${MIN_HEIGHT_CM}-${MAX_HEIGHT_CM} cm)`);
      return;
    }

    setUploading(true);

    try {
      const batch = crypto.randomUUID();
      for (const [slot, file] of Object.entries(photos)) {
        if (!file) continue;
        const formData = new FormData();
        formData.append("slot", slot);
        formData.append("batch", batch);
        formData.append("heightCm", String(heightCm));
        formData.append("file", file);
        const res = await fetch("/api/avatar-photos", { method: "POST", body: formData });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          alert(data.error || `Upload of ${PHOTO_LABELS[slot as PhotoSlot]} failed. Please try again.`);
          setUploading(false);
          return;
        }
      }
    } catch {
      alert("Upload failed. Please check your connection and try again.");
      setUploading(false);
      return;
    }

    setUploading(false);
    setSuccess(true);
  };

  if (success) {
    return (
      <div className="min-h-screen bg-bg flex items-center justify-center px-4">
        <div className="max-w-md w-full text-center">
          <div className="mb-8">
            <div className="w-20 h-20 bg-ink rounded-full mx-auto flex items-center justify-center mb-6">
              <svg
                className="w-10 h-10 text-bg"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M5 13l4 4L19 7"
                />
              </svg>
            </div>
            <h1 className="text-3xl font-serif text-ink mb-3">
              Photos uploaded successfully!
            </h1>
            <p className="text-mute">
              Your digital twin is being created. This may take a few moments.
            </p>
          </div>

          <div className="bg-card border border-line rounded-2xl p-8">
            <h2 className="text-lg font-serif text-ink mb-4">Next Steps</h2>
            <div className="space-y-3 text-left text-sm text-mute">
              <div className="flex gap-3">
                <span className="text-ink font-mono">1.</span>
                <span>We'll process your photos to create your 3D avatar</span>
              </div>
              <div className="flex gap-3">
                <span className="text-ink font-mono">2.</span>
                <span>You'll receive an email when your avatar is ready</span>
              </div>
              <div className="flex gap-3">
                <span className="text-ink font-mono">3.</span>
                <span>Start trying on garments with accurate fit predictions</span>
              </div>
            </div>
          </div>

          <div className="mt-8 space-y-3">
            <Link
              href="/try-on"
              className="btn btn-primary w-full flex justify-center items-center"
            >
              <span className="lbl" data-t="Try On Clothes in 3D">
                <span>Try On Clothes in 3D</span>
              </span>
              <span className="arrow" aria-hidden="true">
                →
              </span>
            </Link>
            <Link
              href="/profile"
              className="btn w-full flex justify-center items-center border border-line bg-card text-ink hover:border-ink"
            >
              <span>View Profile &amp; 3D Avatar</span>
            </Link>
            <Link href="/dashboard" className="block text-sm text-mute hover:text-ink transition-colors">
              Go to Dashboard
            </Link>
            <Link href="/" className="block text-sm text-mute hover:text-ink transition-colors">
              ← Back to home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-bg py-12 px-4">
      <div className="max-w-5xl mx-auto">
        {/* Header */}
        <div className="mb-12">
          <Link
            href="/"
            className="inline-flex items-center text-sm text-mute hover:text-ink transition-colors mb-8"
          >
            ← Back to home
          </Link>
          <h1 className="text-4xl font-serif text-ink mb-3">Create Your Avatar</h1>
          <p className="text-mute">
            Upload 4 photos to create your digital twin. Make sure you're wearing fitted
            clothing and standing in good lighting.
          </p>
        </div>

        {/* Height: the 3D model scales your avatar to this */}
        <div className="bg-card border border-line rounded-2xl p-6 mb-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h3 className="text-lg font-serif text-ink mb-1">Your height</h3>
              <p className="text-xs text-mute">
                We scale your avatar to your real height so clothes fit correctly.
              </p>
            </div>
            <div className="flex items-center gap-3">
              {heightUnit === "cm" ? (
                <label className="flex items-center gap-2 text-sm text-ink">
                  <span className="sr-only">Height in centimetres</span>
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
                    className="w-24 px-3 py-2 bg-bg border border-line rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-ink"
                  />
                  cm
                </label>
              ) : (
                <div className="flex items-center gap-2 text-sm text-ink">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={3}
                    max={8}
                    value={heightFt}
                    onChange={(e) => setHeightFt(e.target.value)}
                    placeholder="5"
                    aria-label="Height, feet"
                    className="w-16 px-3 py-2 bg-bg border border-line rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-ink"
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
                    className="w-16 px-3 py-2 bg-bg border border-line rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-ink"
                  />
                  in
                </div>
              )}
              <button
                type="button"
                onClick={() => setHeightUnit(heightUnit === "cm" ? "ftin" : "cm")}
                className="text-sm text-mute underline underline-offset-4 hover:text-ink"
              >
                {heightUnit === "cm" ? "Use ft / in" : "Use cm"}
              </button>
            </div>
          </div>
        </div>

        {/* Photo Upload Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
          {(["front", "back", "left", "right"] as PhotoSlot[]).map((slot) => (
            <div
              key={slot}
              className="bg-card border border-line rounded-2xl p-6 transition-all hover:border-ink"
            >
              <div className="flex items-start justify-between mb-4">
                <div>
                  <h3 className="text-lg font-serif text-ink mb-1">
                    {PHOTO_LABELS[slot]}
                  </h3>
                  <p className="text-xs text-mute">{PHOTO_INSTRUCTIONS[slot]}</p>
                </div>
                {photos[slot] && (
                  <button
                    onClick={() => handleRemovePhoto(slot)}
                    className="text-mute hover:text-ink transition-colors"
                    aria-label="Remove photo"
                  >
                    <svg
                      className="w-5 h-5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M6 18L18 6M6 6l12 12"
                      />
                    </svg>
                  </button>
                )}
              </div>

              {/* Preview or Upload Area */}
              <div className="relative">
                {previews[slot] ? (
                  <div className="aspect-[3/4] rounded-lg overflow-hidden bg-bg">
                    <img
                      src={previews[slot]!}
                      alt={`${PHOTO_LABELS[slot]} preview`}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <label className="aspect-[3/4] rounded-lg border-2 border-dashed border-line bg-bg flex flex-col items-center justify-center cursor-pointer hover:border-ink transition-colors">
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleFileChange(slot, file);
                      }}
                    />
                    <svg
                      className="w-12 h-12 text-mute mb-3"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1.5}
                        d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                      />
                    </svg>
                    <span className="text-sm text-ink font-medium">Click to upload</span>
                    <span className="text-xs text-mute mt-1">PNG, JPG up to 10MB</span>
                  </label>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Tips */}
        <div className="bg-card border border-line rounded-2xl p-6 mb-8">
          <h3 className="text-lg font-serif text-ink mb-4">Tips for best results</h3>
          <ul className="space-y-2 text-sm text-mute">
            <li className="flex gap-2">
              <span className="text-ink">•</span>
              <span>Wear fitted clothing that shows your body shape clearly</span>
            </li>
            <li className="flex gap-2">
              <span className="text-ink">•</span>
              <span>Stand in a well-lit area with a plain background</span>
            </li>
            <li className="flex gap-2">
              <span className="text-ink">•</span>
              <span>Keep your arms slightly away from your body</span>
            </li>
            <li className="flex gap-2">
              <span className="text-ink">•</span>
              <span>Make sure your full body is visible from head to toe</span>
            </li>
          </ul>
        </div>

        {/* Submit Button */}
        <div className="flex justify-center">
          <button
            onClick={handleSubmit}
            disabled={!readyToSubmit || uploading}
            className={`btn btn-primary ${
              !readyToSubmit || uploading ? "opacity-50 cursor-not-allowed" : ""
            }`}
          >
            {uploading ? (
              <span className="lbl" data-t="Processing...">
                <span>Processing...</span>
              </span>
            ) : (
              <span className="lbl" data-t="Create My Avatar">
                <span>Create My Avatar</span>
              </span>
            )}
            {!uploading && (
              <span className="arrow" aria-hidden="true">
                →
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
