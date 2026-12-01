"use client";

import { useState } from "react";
import Link from "next/link";
import { GlbViewport } from "./GlbViewport";
import type { AvatarMeasurements } from "@/types/tryon";

interface ProfileAvatarSectionProps {
  avatarId: string;
  initialReady: boolean;
  hasPhotos: boolean;
  /** Shown until the person's own 3D model is ready (for example a stand-in body). */
  placeholder?: React.ReactNode;
  initialMeasurements?: AvatarMeasurements | null;
  initialMode?: string | null;
}

export function ProfileAvatarSection({
  avatarId,
  initialReady,
  hasPhotos,
  placeholder,
  initialMeasurements = null,
  initialMode = null,
}: ProfileAvatarSectionProps) {
  const [ready, setReady] = useState(initialReady);
  const [measurements, setMeasurements] = useState<AvatarMeasurements | null>(initialMeasurements);
  const [mode, setMode] = useState<string | null>(initialMode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  const glbUrl = ready ? `/api/tryon/static/fitted_outputs/user_avatars/${avatarId}.glb?v=${version}` : null;

  const handleReconstruct = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/avatar-reconstruct", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not build 3D twin");
      setReady(true);
      setMeasurements(data.measurementsCm ?? null);
      setMode(data.reconstructionMode ?? null);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not build 3D twin");
    } finally {
      setBusy(false);
    }
  };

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

  return (
    <div className="mb-12 rounded-2xl border border-line bg-card p-6 md:p-8">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-serif text-2xl text-ink">Your 3D Digital Twin</h2>
          <p className="mt-1 text-sm text-mute">
            {ready
              ? mode === "camerahmr_smplx"
                ? "Your 3D body, built from your 4 photos and your height."
                : mode === "custom_obj_upload"
                  ? "Your 3D body, from the .obj file you uploaded."
                  : "A stand-in body scaled to your height. It isn't built from your photos yet (the photo-to-3D service isn't set up here)."
              : hasPhotos
                ? "Your 4 photos are uploaded — generate your 3D avatar below."
                : "Upload 4 photos or load an .obj body mesh to preview your 3D twin."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {hasPhotos && (
            <button
              type="button"
              onClick={handleReconstruct}
              disabled={busy}
              className="rounded-full border border-line bg-bg px-4 py-2 text-xs font-medium text-ink transition-colors hover:border-ink disabled:opacity-50"
            >
              {busy ? "Building 3D Twin..." : ready ? "Rebuild 3D Twin" : "Generate 3D Twin"}
            </button>
          )}
          <label className="cursor-pointer rounded-full border border-line bg-bg px-4 py-2 text-xs font-medium text-ink transition-colors hover:border-ink">
            <input
              type="file"
              accept=".obj"
              className="hidden"
              onChange={(e) => handleUploadObj(e.target.files?.[0])}
            />
            Upload .OBJ
          </label>
          <Link
            href="/try-on"
            className="rounded-full bg-ink px-5 py-2 text-xs font-medium text-bg transition-opacity hover:opacity-90"
          >
            Try On Clothes in 3D →
          </Link>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          {error}
        </div>
      )}

      {ready && glbUrl ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <GlbViewport avatarGlbUrl={glbUrl} className="min-h-[420px]" />
          </div>
          <div className="flex flex-col justify-between gap-4 lg:col-span-5">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-mute">
                Extracted Body Measurements
              </h3>
              {measurements ? (
                <div className="mt-3 grid grid-cols-2 gap-3">
                  {[
                    ["Height", `${measurements.height} cm`],
                    ["Chest", `${measurements.chest} cm`],
                    ["Waist", `${measurements.waist} cm`],
                    ["Hips", `${measurements.hips} cm`],
                    ["Shoulders", `${measurements.shoulder_width} cm`],
                    ["Inseam", `${measurements.inseam} cm`],
                  ].map(([label, val]) => (
                    <div key={label} className="rounded-xl border border-line bg-bg p-3">
                      <div className="text-xs text-mute">{label}</div>
                      <div className="mt-0.5 text-lg font-medium text-ink">{val}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-sm text-mute">Measurements ready in the 3D try-on studio.</p>
              )}
            </div>
            <Link
              href="/try-on"
              className="btn btn-primary flex w-full items-center justify-center"
            >
              <span>Open 3D Virtual Fitting Room →</span>
            </Link>
          </div>
        </div>
      ) : placeholder ? (
        <div className="overflow-hidden rounded-xl border border-line bg-bg">{placeholder}</div>
      ) : (
        <div className="flex min-h-[220px] flex-col items-center justify-center rounded-xl border border-dashed border-line bg-bg p-8 text-center">
          <p className="text-sm text-mute">
            {hasPhotos
              ? "Click \"Generate 3D Twin\" above once the Python 3D service is running."
              : "No 3D avatar mesh generated yet."}
          </p>
          {!hasPhotos && (
            <Link
              href="/create-avatar"
              className="mt-4 rounded-full bg-ink px-5 py-2.5 text-sm text-bg"
            >
              Upload 4 Photos →
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
