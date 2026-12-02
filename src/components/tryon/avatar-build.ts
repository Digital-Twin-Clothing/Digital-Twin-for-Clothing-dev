import type { AvatarMeasurements } from "@/types/tryon";

export type AvatarBuild = {
  avatarId: string;
  avatarStatus: "ready" | "building" | "pending" | "error";
  error?: string;
  measurementsCm?: AvatarMeasurements;
  reconstructionMode?: string;
  /** When the running build began (ms since 1970). */
  startedAt?: number;
};

/** How often the page asks whether the 3D body is finished. */
export const POLL_MS = 4000;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Starts building the user's 3D body (start: true) or just follows a build that is
 * already running, and resolves once it is ready. Building from photos can take a
 * few minutes, so it asks again every POLL_MS. Throws with a readable message if
 * the build fails. Stops early when isCancelled() returns true (the page closed).
 */
export async function followAvatarBuild({
  start,
  isCancelled = () => false,
}: {
  start: boolean;
  isCancelled?: () => boolean;
}): Promise<AvatarBuild | null> {
  let res = await fetch("/api/avatar-reconstruct", { method: start ? "POST" : "GET" });
  for (;;) {
    const data = (await res.json()) as AvatarBuild & { error?: string };
    if (!res.ok) throw new Error(data.error || "Could not build your 3D model");
    if (data.avatarStatus !== "building") return data;
    await wait(POLL_MS);
    if (isCancelled()) return null;
    res = await fetch("/api/avatar-reconstruct", { cache: "no-store" });
  }
}

/** "0:45", "2:05", "12:30": how long a build has been running. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
