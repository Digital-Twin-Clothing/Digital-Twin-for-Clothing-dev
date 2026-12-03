"use client";

import { useEffect } from "react";

export function AvatarModel({ src }: { src: string }) {
  useEffect(() => {
    void import("@google/model-viewer");
  }, []);

  return (
    <model-viewer
      src={src}
      alt="Your 3D avatar"
      camera-controls
      auto-rotate
      shadow-intensity="1"
      touch-action="pan-y"
      className="h-[32rem] w-full rounded-2xl bg-card"
    />
  );
}
