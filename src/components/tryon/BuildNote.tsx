"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useAvatarBuild } from "@/components/providers/AvatarBuildProvider";
import { BuildElapsed } from "./BuildElapsed";

/**
 * On the pages that dress the person's body: while a new body is being built they are still wearing the
 * previous one, so say so, and load the new body as soon as it is ready.
 */
export function BuildNote() {
  const router = useRouter();
  const { status, startedAt, version } = useAvatarBuild();
  const seen = useRef(version);

  useEffect(() => {
    if (version === seen.current) return;
    seen.current = version;
    router.refresh();
  }, [version, router]);

  if (status !== "building") return null;
  return (
    <p className="mb-8 rounded-xl border border-line bg-card px-4 py-3 text-sm leading-relaxed text-mute" role="status" aria-live="polite">
      Your 3D body is being rebuilt from your new photos (<BuildElapsed since={startedAt} />). You&apos;re trying clothes on your
      previous body for now. This page switches to the new one when it&apos;s ready.
    </p>
  );
}
