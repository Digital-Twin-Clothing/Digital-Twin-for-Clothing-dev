"use client";

import { createElement, useEffect, useState } from "react";

/** Interactive 3D viewer (drag to rotate). Loads the web component only in the browser. */
export function ModelViewer({ src, alt }: { src: string; alt: string }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    import("@google/model-viewer")
      .then(() => !cancelled && setReady(true))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!ready) {
    return <div className="flex h-[560px] items-center justify-center text-sm text-mute">Loading 3D viewer…</div>;
  }
  return createElement("model-viewer", {
    src,
    alt,
    "camera-controls": true,
    "auto-rotate": true,
    "auto-rotate-delay": "4000",
    "rotation-per-second": "18deg",
    "interaction-prompt": "none",
    // Soft studio light, front-on, the whole body in frame.
    "environment-image": "neutral",
    "tone-mapping": "neutral",
    exposure: "1.05",
    "shadow-intensity": "0.9",
    "shadow-softness": "0.9",
    "camera-orbit": "0deg 82deg auto",
    "field-of-view": "26deg",
    style: { width: "100%", height: "560px", backgroundColor: "transparent" },
  });
}
