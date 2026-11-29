"use client";

import { useEffect, useState } from "react";
import type { MannequinInput } from "@/lib/mannequin";
import { ModelViewer } from "./ModelViewer";

/**
 * Builds the stand-in body in the browser, exports it as a GLB in memory and
 * shows it in the same viewer that will later show the scanned model.
 */
export function Mannequin(props: MannequinInput) {
  const { heightCm, chestCm, waistCm, hipCm } = props;
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let made: string | null = null;
    (async () => {
      try {
        const [{ buildMannequin }, { GLTFExporter }] = await Promise.all([
          import("@/lib/mannequin"),
          import("three/examples/jsm/exporters/GLTFExporter.js"),
        ]);
        const glb = await new GLTFExporter().parseAsync(buildMannequin({ heightCm, chestCm, waistCm, hipCm }), {
          binary: true,
        });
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
  }, [heightCm, chestCm, waistCm, hipCm]);

  if (failed) return <p className="p-8 text-mute">The 3D preview could not be shown in this browser.</p>;
  if (!url) {
    return <div className="flex h-[480px] items-center justify-center text-sm text-mute">Building your stand-in body…</div>;
  }
  return <ModelViewer src={url} alt="Stand-in 3D body built from your height and measurements" />;
}
