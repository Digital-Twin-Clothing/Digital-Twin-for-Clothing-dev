"use client";

import { useEffect, useState } from "react";
import type { MannequinInput } from "@/lib/mannequin";
import type { GarmentInput } from "@/lib/garment";
import { ModelViewer } from "./ModelViewer";

/**
 * Builds the stand-in body (optionally wearing a garment) in the browser,
 * exports it as a GLB in memory and shows it in the same viewer that will
 * later show the scanned model.
 */
export function Mannequin({ body, garment, alt }: { body: MannequinInput; garment?: GarmentInput; alt?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // Rebuild only when the inputs actually change.
  const key = JSON.stringify([body, garment ?? null]);

  useEffect(() => {
    let cancelled = false;
    let made: string | null = null;
    const [b, g] = JSON.parse(key) as [MannequinInput, GarmentInput | null];
    (async () => {
      try {
        const [{ buildMannequin, bodyLayout }, garmentLib, THREE, { GLTFExporter }] = await Promise.all([
          import("@/lib/mannequin"),
          import("@/lib/garment"),
          import("three"),
          import("three/examples/jsm/exporters/GLTFExporter.js"),
        ]);
        const scene = new THREE.Group();
        scene.add(buildMannequin(b));
        if (g) scene.add(garmentLib.buildGarment(bodyLayout(b), g));
        const glb = await new GLTFExporter().parseAsync(scene, { binary: true });
        if (cancelled) return;
        made = URL.createObjectURL(new Blob([glb as ArrayBuffer], { type: "model/gltf-binary" }));
        setUrl(made);
      } catch (error) {
        console.error("Mannequin build error:", error);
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
    return <div className="flex h-[480px] items-center justify-center text-sm text-mute">Building your 3D preview…</div>;
  }
  return <ModelViewer src={url} alt={alt ?? "Stand-in 3D body built from your height and measurements"} />;
}
