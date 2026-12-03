"use client";

import { useEffect, useState } from "react";
import { formatElapsed } from "./avatar-build";

/**
 * A running clock: how long a build has been going. The time is only read after the page has loaded in
 * the browser (the server's clock is a moment behind, which would not match the first paint).
 */
export function BuildElapsed({ since }: { since: number | null }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!since) return null;
  return <span className="tabular-nums">{now === null ? "–:––" : formatElapsed(now - since)}</span>;
}
