"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useAvatarBuild } from "@/components/providers/AvatarBuildProvider";
import { BuildElapsed } from "./BuildElapsed";

/**
 * The corner message for a 3D body build, on every page except where it is already shown (the profile and
 * the upload page): a small "building" pill while it runs, then a message when it is ready or has failed.
 */
export function BuildStatus() {
  const pathname = usePathname();
  const { status, startedAt, error, retry, dismiss } = useAvatarBuild();
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("unsupported");

  useEffect(() => {
    if (typeof Notification !== "undefined") setPermission(Notification.permission);
  }, [status]);

  // The "ready" message goes away on its own.
  useEffect(() => {
    if (status !== "ready") return;
    const t = setTimeout(dismiss, 30000);
    return () => clearTimeout(t);
  }, [status, dismiss]);

  if (pathname.startsWith("/profile") || pathname.startsWith("/create-avatar") || status === "idle") return null;

  const box = "fixed bottom-5 right-5 z-[80] flex max-w-[calc(100vw-2.5rem)] items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3 text-sm text-ink shadow-lg";
  const link = "font-medium text-ink underline underline-offset-4";

  if (status === "building") {
    return (
      <div className={box} role="status" aria-live="polite">
        <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-line border-t-ink" aria-hidden />
        <span>
          Building your 3D body · <BuildElapsed since={startedAt} />
        </span>
        {permission === "default" && (
          <button
            type="button"
            onClick={() => void Notification.requestPermission().then(setPermission)}
            className="text-mute underline underline-offset-4 hover:text-ink"
          >
            Notify me
          </button>
        )}
        <Link href="/profile" className={link}>
          View
        </Link>
      </div>
    );
  }

  const close = (
    <button type="button" onClick={dismiss} aria-label="Dismiss" className="-mr-1 ml-1 px-1 text-mute hover:text-ink">
      ×
    </button>
  );

  if (status === "ready") {
    return (
      <div className={box} role="status" aria-live="polite">
        <span className="font-medium">✓ Your 3D body is ready</span>
        <Link href="/profile" onClick={dismiss} className={link}>
          See it
        </Link>
        {close}
      </div>
    );
  }

  return (
    <div className={box} role="alert">
      <span className="max-w-xs">We couldn&apos;t build your 3D body{error ? `: ${error}` : "."}</span>
      <button type="button" onClick={() => void retry()} className={link}>
        Try again
      </button>
      {close}
    </div>
  );
}
