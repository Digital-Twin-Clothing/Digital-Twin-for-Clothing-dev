"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { GlbViewport } from "./GlbViewport";
import type {
  AvatarProfile,
  GarmentCatalog,
  GarmentMetadata,
  GarmentSize,
  TryOnFitResponse,
} from "@/types/tryon";

interface TryOnViewerProps {
  apiBaseUrl?: string;
  initialAvatarId?: string;
  personalAvatarId?: string | null;
  hasUploadedPhotos?: boolean;
  initialGarmentId?: string;
  initialSize?: GarmentSize;
  initialColorHex?: string | null;
  linkedProductTitle?: string;
}

const COLORWAYS = [
  { label: "Default", hex: null },
  { label: "Charcoal", hex: "#373a40" },
  { label: "Navy", hex: "#263b59" },
  { label: "Olive", hex: "#4f5f47" },
  { label: "Cream", hex: "#e9e3d7" },
  { label: "Terracotta", hex: "#8c4338" },
] as const;

const FIT_BADGE: Record<string, string> = {
  good: "bg-emerald-100 text-emerald-800 border-emerald-300",
  tight: "bg-amber-100 text-amber-800 border-amber-300",
  too_tight: "bg-red-100 text-red-800 border-red-300",
  loose: "bg-blue-100 text-blue-800 border-blue-300",
};

const PRESET_AVATARS = [
  { id: "avatar_slim", label: "Slim" },
  { id: "avatar_athletic", label: "Athletic" },
  { id: "avatar_plus", label: "Plus" },
];

export function TryOnViewer({
  apiBaseUrl = "/api/tryon",
  initialAvatarId = "avatar_athletic",
  personalAvatarId = null,
  hasUploadedPhotos = false,
  initialGarmentId,
  initialSize = "M",
  initialColorHex = null,
  linkedProductTitle,
}: TryOnViewerProps) {
  const [catalog, setCatalog] = useState<GarmentMetadata[]>([]);
  const [avatars, setAvatars] = useState<AvatarProfile[]>([]);
  const [avatarId, setAvatarId] = useState<string>(initialAvatarId);
  const [selectedGarment, setSelectedGarment] = useState<GarmentMetadata | null>(null);
  const [size, setSize] = useState<GarmentSize>(initialSize);
  const [heatmap, setHeatmap] = useState<boolean>(false);
  const [tintHex, setTintHex] = useState<string | null>(initialColorHex);
  const [fitResult, setFitResult] = useState<TryOnFitResponse | null>(null);
  const [loadingFit, setLoadingFit] = useState<boolean>(false);
  const [rebuilding, setRebuilding] = useState<boolean>(false);
  const [uploadingObj, setUploadingObj] = useState<boolean>(false);
  const [serviceError, setServiceError] = useState<string | null>(null);
  const [avatarVersion, setAvatarVersion] = useState<number>(0);

  const loadAvatars = useCallback(async () => {
    const res = await fetch(`${apiBaseUrl}/avatars`, { cache: "no-store" });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || "Could not reach 3D service");
    }
    const data = (await res.json()) as { avatars: AvatarProfile[] };
    setAvatars(data.avatars ?? []);
    return data.avatars ?? [];
  }, [apiBaseUrl]);

  // Initial catalog + avatar load
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [catRes, avList] = await Promise.all([
          fetch(`${apiBaseUrl}/catalog`, { cache: "no-store" }),
          loadAvatars(),
        ]);
        if (!catRes.ok) {
          const err = await catRes.json().catch(() => ({}));
          throw new Error(err.error || "Failed to load 3D catalog");
        }
        const cat = (await catRes.json()) as GarmentCatalog;
        if (cancelled) return;
        setCatalog(cat.garments);
        const preferred =
          (initialGarmentId && cat.garments.find((g) => g.garment_id === initialGarmentId)) ||
          cat.garments[0] ||
          null;
        setSelectedGarment(preferred);
        if (personalAvatarId && avList.some((a) => a.avatar_id === personalAvatarId)) {
          setAvatarId(personalAvatarId);
        } else if (!avList.some((a) => a.avatar_id === initialAvatarId)) {
          setAvatarId("avatar_athletic");
        }
        setServiceError(null);
      } catch (e) {
        if (!cancelled) setServiceError(e instanceof Error ? e.message : "3D service unavailable");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, initialAvatarId, initialGarmentId, loadAvatars, personalAvatarId]);

  // Run fast backend LBS + collision push-out whenever garment/size/avatar/heatmap changes
  useEffect(() => {
    if (!selectedGarment || !avatarId) return;
    let cancelled = false;
    setLoadingFit(true);
    fetch(`${apiBaseUrl}/fit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        avatar_id: avatarId,
        garment_id: selectedGarment.garment_id,
        size,
        heatmap,
      }),
    })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.detail || data.error || "Fit computation failed");
        return data as TryOnFitResponse;
      })
      .then((data) => {
        if (!cancelled) {
          setFitResult(data);
          setServiceError(null);
        }
      })
      .catch((e) => {
        if (!cancelled) setServiceError(e instanceof Error ? e.message : "Fit computation failed");
      })
      .finally(() => {
        if (!cancelled) setLoadingFit(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, avatarId, selectedGarment, size, heatmap, avatarVersion]);

  const activeAvatar = useMemo(
    () => avatars.find((a) => a.avatar_id === avatarId) ?? null,
    [avatars, avatarId],
  );

  const customAvatars = useMemo(
    () => avatars.filter((a) => !PRESET_AVATARS.some((p) => p.id === a.avatar_id)),
    [avatars],
  );

  const avatarGlbUrl = activeAvatar
    ? `${apiBaseUrl}/static/${activeAvatar.files.glb}?v=${avatarVersion}`
    : `${apiBaseUrl}/static/catalog/avatars/${avatarId}.glb`;

  const garmentGlbUrl = fitResult
    ? `${apiBaseUrl}/static/${fitResult.fitted_glb_path}?v=${avatarVersion}`
    : null;

  const handleRebuildPersonalAvatar = async () => {
    setRebuilding(true);
    setServiceError(null);
    try {
      const res = await fetch("/api/avatar-reconstruct", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Reconstruction failed");
      await loadAvatars();
      setAvatarId(data.avatarId);
      setAvatarVersion((v) => v + 1);
    } catch (e) {
      setServiceError(e instanceof Error ? e.message : "Reconstruction failed");
    } finally {
      setRebuilding(false);
    }
  };

  const handleUploadObj = async (file: File | undefined) => {
    if (!file) return;
    setUploadingObj(true);
    setServiceError(null);
    try {
      const buf = await file.arrayBuffer();
      const qs = new URLSearchParams({ filename: file.name });
      if (personalAvatarId) qs.set("avatar_id", personalAvatarId);
      const res = await fetch(`${apiBaseUrl}/avatars/upload?${qs.toString()}`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: buf,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || "Failed to upload .obj");
      await loadAvatars();
      setAvatarId(data.avatar_id);
      setAvatarVersion((v) => v + 1);
    } catch (e) {
      setServiceError(e instanceof Error ? e.message : "Failed to upload .obj");
    } finally {
      setUploadingObj(false);
    }
  };

  return (
    <div className="space-y-6">
      {linkedProductTitle && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card px-5 py-3.5 text-sm">
          <div>
            <span className="text-mute">Shop item mapped to 3D fit model: </span>
            <strong className="font-medium text-ink">{linkedProductTitle}</strong>
          </div>
          <Link href="/shop" className="text-xs text-mute underline underline-offset-4 hover:text-ink">
            Browse all shop items
          </Link>
        </div>
      )}

      {serviceError && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 text-sm text-amber-900">
          <p className="font-medium">3D Service Notice</p>
          <p className="mt-1 text-xs">{serviceError}</p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* 3D Viewport */}
        <div className="lg:col-span-8">
          <GlbViewport
            avatarGlbUrl={avatarGlbUrl}
            garmentGlbUrl={garmentGlbUrl}
            useVertexColors={heatmap}
            garmentTintHex={tintHex}
            loading={loadingFit}
            className="min-h-[560px] lg:min-h-[660px]"
          />
        </div>

        {/* Controls & Fit Assessment Panel */}
        <div className="flex flex-col gap-5 rounded-2xl border border-line bg-card p-5 lg:col-span-4">
          {/* Avatar Selection */}
          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wide text-mute">
                Body Avatar
              </label>
              {hasUploadedPhotos && !customAvatars.some((a) => a.avatar_id === personalAvatarId) && (
                <button
                  type="button"
                  onClick={handleRebuildPersonalAvatar}
                  disabled={rebuilding}
                  className="text-xs font-medium text-ink underline underline-offset-4 hover:opacity-75 disabled:opacity-50"
                >
                  {rebuilding ? "Generating..." : "Build my 3D twin"}
                </button>
              )}
            </div>

            {customAvatars.length > 0 && (
              <div className="mt-2 grid grid-cols-1 gap-1.5">
                {customAvatars.map((a) => (
                  <button
                    key={a.avatar_id}
                    type="button"
                    onClick={() => setAvatarId(a.avatar_id)}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors ${
                      avatarId === a.avatar_id
                        ? "border-ink bg-ink text-bg"
                        : "border-line bg-bg text-ink hover:border-ink"
                    }`}
                  >
                    <span>
                      {a.avatar_id === personalAvatarId ? "My 3D Twin" : a.avatar_id}
                    </span>
                    <span className="opacity-75">{a.measurements_cm?.height} cm</span>
                  </button>
                ))}
              </div>
            )}

            <div className="mt-2 grid grid-cols-3 gap-2">
              {PRESET_AVATARS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setAvatarId(p.id)}
                  className={`rounded-xl border px-2 py-2 text-xs font-medium transition-colors ${
                    avatarId === p.id
                      ? "border-ink bg-ink text-bg"
                      : "border-line bg-bg text-ink hover:border-ink"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-2">
              <label className="cursor-pointer text-xs text-mute underline underline-offset-4 hover:text-ink">
                <input
                  type="file"
                  accept=".obj"
                  className="hidden"
                  onChange={(e) => handleUploadObj(e.target.files?.[0])}
                />
                {uploadingObj ? "Uploading .obj..." : "Load custom .obj mesh"}
              </label>
              <Link href="/create-avatar" className="text-xs text-mute underline underline-offset-4 hover:text-ink">
                {hasUploadedPhotos ? "Update photos" : "Create from 4 photos"}
              </Link>
            </div>
          </div>

          {/* Measurements summary */}
          {activeAvatar?.measurements_cm && (
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-line bg-bg p-3 text-center">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-mute">Height</div>
                <div className="text-xs font-semibold text-ink">{activeAvatar.measurements_cm.height} cm</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-mute">Chest</div>
                <div className="text-xs font-semibold text-ink">{activeAvatar.measurements_cm.chest} cm</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-mute">Waist</div>
                <div className="text-xs font-semibold text-ink">{activeAvatar.measurements_cm.waist} cm</div>
              </div>
            </div>
          )}

          {/* Garment Catalog */}
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-mute">
              3D Garment Catalog ({catalog.length} items)
            </label>
            <div className="mt-2 grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto pr-1">
              {catalog.map((g) => (
                <button
                  key={g.garment_id}
                  type="button"
                  onClick={() => setSelectedGarment(g)}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-sm transition-colors ${
                    selectedGarment?.garment_id === g.garment_id
                      ? "border-ink bg-bg font-medium text-ink"
                      : "border-line bg-card text-ink hover:border-ink"
                  }`}
                >
                  <span className="truncate pr-2">{g.name}</span>
                  <span className="shrink-0 text-xs capitalize text-mute">{g.category}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Size & Heatmap Toggle */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex gap-1.5" role="group" aria-label="Garment size">
              {(["S", "M", "L", "XL"] as GarmentSize[]).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setSize(sz)}
                  className={`h-9 w-10 rounded-lg border text-sm font-semibold transition-colors ${
                    size === sz
                      ? "border-ink bg-ink text-bg"
                      : "border-line bg-bg text-ink hover:border-ink"
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-ink">
              <input
                type="checkbox"
                checked={heatmap}
                onChange={(e) => setHeatmap(e.target.checked)}
              />
              Fit Heat-Map
            </label>
          </div>

          {!heatmap && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-mute">Colorway</span>
              <div className="flex items-center gap-1.5">
                {COLORWAYS.map((c) => {
                  const active = tintHex === c.hex;
                  return (
                    <button
                      key={c.label}
                      type="button"
                      title={c.label}
                      aria-label={`Colorway: ${c.label}`}
                      onClick={() => setTintHex(c.hex)}
                      className={`h-6 w-6 rounded-full border transition-transform ${
                        active ? "scale-110 border-ink ring-2 ring-ink/30" : "border-line hover:scale-105"
                      }`}
                      style={{
                        background:
                          c.hex ??
                          "linear-gradient(135deg, #2f5d8c 0%, #2f5d8c 50%, #d8d3c8 50%, #d8d3c8 100%)",
                      }}
                    />
                  );
                })}
              </div>
            </div>
          )}

          {/* Fit Score Report */}
          {fitResult && (
            <div className="space-y-3 rounded-xl border border-line bg-bg p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-ink">
                  Fit Score: {fitResult.fit_summary.overall_score}/100
                </span>
                <span className="rounded-full bg-ink px-2.5 py-0.5 text-xs font-medium text-bg">
                  Best Size: {fitResult.fit_summary.recommended_size}
                </span>
              </div>

              <div className="space-y-1.5">
                {Object.entries(fitResult.region_scores).map(([region, r]) => (
                  <div key={region} className="flex items-center justify-between text-xs">
                    <span className="font-medium capitalize text-ink">{region}</span>
                    <span className={`rounded border px-2 py-0.5 capitalize ${FIT_BADGE[r.fit] ?? ""}`}>
                      {r.fit.replace("_", " ")} ({r.delta_cm >= 0 ? `+${r.delta_cm}` : r.delta_cm} cm)
                    </span>
                  </div>
                ))}
              </div>

              {heatmap && (
                <div className="flex flex-wrap gap-3 border-t border-line pt-2 text-[11px] text-mute">
                  <span className="flex items-center gap-1">
                    <i className="inline-block h-2.5 w-2.5 rounded-full bg-[#33c76b]" /> Good
                  </span>
                  <span className="flex items-center gap-1">
                    <i className="inline-block h-2.5 w-2.5 rounded-full bg-[#f29429]" /> Tight
                  </span>
                  <span className="flex items-center gap-1">
                    <i className="inline-block h-2.5 w-2.5 rounded-full bg-[#eb3833]" /> Too tight
                  </span>
                  <span className="flex items-center gap-1">
                    <i className="inline-block h-2.5 w-2.5 rounded-full bg-[#3d8ceb]" /> Loose
                  </span>
                </div>
              )}

              <div className="border-t border-line pt-2 text-[11px] text-mute">
                Swap latency: {fitResult.latency_ms} ms ({fitResult.cached ? "cached" : "live"}) •{" "}
                {fitResult.glb_size_kb} KB GLB
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
