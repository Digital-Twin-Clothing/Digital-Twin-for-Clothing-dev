"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { POLL_MS, type AvatarBuild } from "@/components/tryon/avatar-build";
import { useAuth } from "@/hooks/useAuth";

type Status = "idle" | "building" | "ready" | "error";

type AvatarBuildContext = {
  status: Status;
  /** When the running build began (ms since 1970). */
  startedAt: number | null;
  error: string | null;
  /** Counts finished builds, so pages can refresh their body when it changes. */
  version: number;
  /** What the last finished build reported (measurements, mode). */
  lastBuild: AvatarBuild | null;
  /** Follow a build that has just started (or one that is already running). */
  begin: (startedAt?: number | null) => void;
  /** Starts the build again from the saved photos. */
  retry: () => Promise<void>;
  /** Hides the "ready" or "error" message. */
  dismiss: () => void;
};

/** Used when there is no provider (for example in a test): nothing is running and nothing happens. */
const NONE: AvatarBuildContext = {
  status: "idle",
  startedAt: null,
  error: null,
  version: 0,
  lastBuild: null,
  begin: () => undefined,
  retry: async () => undefined,
  dismiss: () => undefined,
};

const Ctx = createContext<AvatarBuildContext>(NONE);

/** A tab title with a tick on it, so a finished build is noticed from another tab. */
function markTabDone() {
  if (typeof document === "undefined" || !document.hidden) return;
  const original = document.title;
  document.title = `✓ 3D body ready · ${original}`;
  const restore = () => {
    if (document.hidden) return;
    document.title = original;
    document.removeEventListener("visibilitychange", restore);
  };
  document.addEventListener("visibilitychange", restore);
}

function notify(title: string, body: string) {
  try {
    if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.hidden) {
      const n = new Notification(title, { body });
      n.onclick = () => {
        window.focus();
        window.location.assign("/profile");
        n.close();
      };
    }
  } catch {
    /* some browsers only allow notifications from a service worker: the on-page message still shows */
  }
}

/**
 * Follows the signed-in person's 3D body build for the whole site: it picks up a build that is already
 * running when any page opens, checks on it every few seconds, and says when it is done (a message on the
 * page, the tab title, and a desktop notification if allowed). The server is the source of truth.
 */
export function AvatarBuildProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const [status, setStatus] = useState<Status>("idle");
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [lastBuild, setLastBuild] = useState<AvatarBuild | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const following = useRef(false);
  // Each time we start following, the old loop's id goes out of date, so two loops can never run at once
  // (React runs effects twice in development, and a build can be started while a check is in flight).
  const loop = useRef(0);
  // True once we know a build is running, so its finish is always announced (even to the first check).
  const known = useRef(false);

  const stop = useCallback(() => {
    following.current = false;
    loop.current++;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  /** One check; schedules the next while the build is still running. `announce`: a finish is news. */
  const check = useCallback(
    async (announce: boolean, id: number) => {
      try {
        const res = await fetch("/api/avatar-reconstruct", { cache: "no-store" });
        const data = (await res.json().catch(() => ({}))) as AvatarBuild & { error?: string };
        if (id !== loop.current) return; // a newer loop has taken over
        if (data.avatarStatus === "building") {
          known.current = true;
          setStatus("building");
          setStartedAt((s) => data.startedAt ?? s ?? Date.now());
          if (following.current) timer.current = setTimeout(() => void check(true, id), POLL_MS);
          return;
        }
        stop();
        const news = announce || known.current;
        known.current = false;
        if (data.avatarStatus === "ready") {
          if (!news) return setStatus("idle"); // nothing was running: not news
          setLastBuild(data);
          setVersion((v) => v + 1);
          setStatus("ready");
          markTabDone();
          notify("Your 3D body is ready", "Open your profile to see it, then try clothes on.");
        } else if (data.avatarStatus === "error" || (!res.ok && res.status === 422)) {
          if (!news) return setStatus("idle");
          setError(data.error ?? "We couldn't build your 3D body from these photos.");
          setStatus("error");
          notify("Your 3D body could not be built", data.error ?? "Open your profile to try again.");
        } else {
          setStatus("idle"); // the 3D service could not be reached and nothing was running
        }
      } catch {
        // The site itself could not be reached for a moment: keep following a build we know about.
        if (following.current && id === loop.current) timer.current = setTimeout(() => void check(true, id), POLL_MS * 2);
      }
    },
    [stop],
  );

  const begin = useCallback(
    (at?: number | null) => {
      if (following.current && loop.current > 0 && status === "building") return; // already following a build
      stop();
      following.current = true;
      known.current = true;
      const id = loop.current;
      setError(null);
      setStatus("building");
      setStartedAt(at ?? Date.now());
      // A desktop notification needs permission: ask once, when a build starts.
      try {
        if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission();
      } catch {
        /* needs a click in some browsers: the message offers a button for that */
      }
      void check(true, id);
    },
    [check, stop, status],
  );

  const retry = useCallback(async () => {
    stop();
    setError(null);
    try {
      const res = await fetch("/api/avatar-reconstruct", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as AvatarBuild & { error?: string };
      if (data.avatarStatus === "building") return begin(data.startedAt ?? null);
      if (data.avatarStatus === "ready") {
        setLastBuild(data);
        setVersion((v) => v + 1);
        return setStatus("ready");
      }
      setError(data.error ?? "We couldn't start the build. Please try again.");
      setStatus("error");
    } catch {
      setError("We couldn't reach the server. Please try again.");
      setStatus("error");
    }
  }, [begin, stop]);

  // When a page opens for a signed-in person, pick up a build that is already running.
  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      stop();
      setStatus("idle");
      return;
    }
    stop();
    following.current = true;
    void check(false, loop.current);
    return stop;
  }, [isAuthenticated, isLoading, check, stop]);

  const value = useMemo<AvatarBuildContext>(
    () => ({ status, startedAt, error, version, lastBuild, begin, retry, dismiss: () => setStatus("idle") }),
    [status, startedAt, error, version, lastBuild, begin, retry],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAvatarBuild(): AvatarBuildContext {
  return useContext(Ctx);
}
