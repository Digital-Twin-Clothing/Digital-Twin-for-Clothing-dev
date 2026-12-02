"use client";

import { createElement, useEffect, useState } from "react";

const FOV_DEG = 30;

/**
 * Camera for a standing body of the given height (feet on y = 0) in a SQUARE viewer.
 * The model is a T-pose, so its arm span is about as wide as it is tall: framing the whole
 * bounding box (the default) leaves a big empty band above and below the head. Instead the camera
 * looks at the middle of the body and sits just far enough back for the body, with a little
 * margin, to fill the frame. Zoom is off, so the framing can't be broken.
 */
export function frameBody(heightM: number) {
  const half = Math.tan((FOV_DEG * Math.PI) / 360);
  // Half the frame is a bit more than half the height (the arm span is about the height, so width fits too).
  const distance = ((heightM / 2) * 1.1) / half;
  return { distance, target: `0m ${(heightM / 2).toFixed(3)}m 0m` };
}

/** Interactive 3D viewer (drag to rotate). Loads the web component only in the browser. */
export function ModelViewer({
  src,
  alt,
  height = 560,
  bodyHeightM,
}: {
  src: string;
  alt: string;
  height?: number;
  /** A standing body of this height: use the tight, fixed framing above (the viewer fills a square box). */
  bodyHeightM?: number;
}) {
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

  const framing = bodyHeightM ? frameBody(bodyHeightM) : null;
  if (!ready) {
    return <div className="flex h-full items-center justify-center text-sm text-mute" style={framing ? undefined : { height }}>Loading 3D viewer…</div>;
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
    ...(framing ? {} : { "camera-orbit": "0deg 82deg auto", "field-of-view": "26deg" }),
    ...(framing
      ? {
          "camera-orbit": `0deg 84deg ${framing.distance.toFixed(2)}m`,
          "camera-target": framing.target,
          "field-of-view": `${FOV_DEG}deg`,
          "min-camera-orbit": `auto 72deg ${framing.distance.toFixed(2)}m`,
          "max-camera-orbit": `auto 96deg ${framing.distance.toFixed(2)}m`,
          "disable-zoom": true,
          "disable-pan": true,
        }
      : {}),
    style: { width: "100%", height: framing ? "100%" : `${height}px`, backgroundColor: "transparent" },
  });
}
