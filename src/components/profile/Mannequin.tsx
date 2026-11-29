"use client";

import { useEffect, useState } from "react";
import type { MannequinInput } from "@/lib/mannequin";
import type { GarmentInput } from "@/lib/garment";
import { ModelViewer } from "./ModelViewer";

export type BodyInput = MannequinInput & { bodyType?: "female" | "male" | null };

/**
 * Builds the person's body (optionally wearing a garment) in the browser, exports
 * it as a GLB in memory and shows it in the same viewer that will later show the
 * scanned model. Uses the realistic MakeHuman body; if that can't load, falls back
 * to the simple mannequin.
 */
export function Mannequin({
  body,
  garment,
  alt,
  defaultBodyType = "male",
}: {
  body: BodyInput;
  garment?: GarmentInput;
  alt?: string;
  /** Used when the person hasn't chosen a body shape. */
  defaultBodyType?: "female" | "male";
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  /** Set when the 3D body could not be shaped as large or small as the person's measurements. */
  const [limitNote, setLimitNote] = useState<string | null>(null);
  // Rebuild only when the inputs actually change.
  const key = JSON.stringify([body, garment ?? null, defaultBodyType]);

  useEffect(() => {
    let cancelled = false;
    let made: string | null = null;
    const [b, g, fallbackSex] = JSON.parse(key) as [BodyInput, GarmentInput | null, "female" | "male"];
    (async () => {
      try {
        const THREE = await import("three");
        const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
        let scene: InstanceType<typeof THREE.Group>;
        try {
          const [{ loadHumanAsset }, { shapeHuman }, { buildOutfit }, { loadReplicaPhotos }] = await Promise.all([
            import("@/lib/human/asset"),
            import("@/lib/human/shape"),
            import("@/lib/human/clothes"),
            import("@/lib/human/photos"),
          ]);
          const [asset, photos] = await Promise.all([
            loadHumanAsset(),
            g?.look
              ? loadReplicaPhotos(g.look).catch((error) => {
                  console.error("Product photos unavailable, using the plain colour:", error);
                  return undefined;
                })
              : Promise.resolve(undefined),
          ]);
          const sex = b.bodyType ?? fallbackSex;
          const shape = shapeHuman(asset, { sex, heightCm: b.heightCm, chestCm: b.chestCm, waistCm: b.waistCm, hipCm: b.hipCm });
          if (!cancelled) setLimitNote(bodyLimitNote(b, shape.girthsCm));
          scene = buildOutfit(asset, shape, sex, g ? { ...g, photos } : undefined);
        } catch (error) {
          console.error("Realistic body unavailable, using the simple mannequin:", error);
          const [{ buildMannequin, bodyLayout }, { buildGarment }] = await Promise.all([
            import("@/lib/mannequin"),
            import("@/lib/garment"),
          ]);
          scene = new THREE.Group();
          scene.add(buildMannequin(b));
          if (g) scene.add(buildGarment(bodyLayout(b), g));
        }
        const glb = await new GLTFExporter().parseAsync(scene, { binary: true });
        if (cancelled) return;
        made = URL.createObjectURL(new Blob([glb as ArrayBuffer], { type: "model/gltf-binary" }));
        setUrl(made);
      } catch (error) {
        console.error("3D preview build error:", error);
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [key]);

  if (failed) return <p className="p-8 text-mute">The 3D preview could not be shown in this browser.</p>;
  if (!url) {
    return <div className="flex h-[560px] items-center justify-center text-sm text-mute">Building your 3D preview…</div>;
  }
  return (
    <>
      <ModelViewer src={url} alt={alt ?? "3D body built from your height and measurements"} />
      {limitNote && <p className="border-t border-line px-6 py-3 text-xs text-mute">{limitNote}</p>}
    </>
  );
}

/**
 * The body model has a natural range. When a measurement is outside it, say what the
 * 3D body shows instead, so the picture and the size advice don't seem to disagree.
 */
export function bodyLimitNote(
  wanted: { chestCm?: number | null; waistCm?: number | null; hipCm?: number | null },
  shown: { chest: number; waist: number; hip: number },
): string | null {
  const parts = (
    [
      ["chest", wanted.chestCm, shown.chest],
      ["waist", wanted.waistCm, shown.waist],
      ["hips", wanted.hipCm, shown.hip],
    ] as const
  ).flatMap(([label, w, s]) =>
    typeof w === "number" && Math.abs(w - s) > 4 ? [`${label} ${Math.round(s)} cm (yours: ${Math.round(w)} cm)`] : [],
  );
  if (!parts.length) return null;
  return `The 3D body is drawn with ${parts.join(", ")}, the closest the body model can reach. Size advice uses your own measurements.`;
}
