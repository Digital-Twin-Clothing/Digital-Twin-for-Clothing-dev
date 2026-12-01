"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";

export function ProfileDataControls({ hasAvatarData }: { hasAvatarData: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"photos" | "account" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleDeleteAvatar = async () => {
    if (!window.confirm("Delete your uploaded photos, generated 3D twin, and cached try-on fits?")) {
      return;
    }
    setBusy("photos");
    setError(null);
    try {
      const res = await fetch("/api/avatar-photos", { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not delete avatar data");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete avatar data");
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteAccount = async () => {
    if (!window.confirm("Permanently delete your account, uploaded photos, and 3D avatar? This cannot be undone.")) {
      return;
    }
    setBusy("account");
    setError(null);
    try {
      const res = await fetch("/api/account", { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not delete account");
      await signOut({ callbackUrl: "/" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete account");
      setBusy(null);
    }
  };

  return (
    <section className="mt-12 rounded-2xl border border-line bg-card p-6 md:p-8">
      <h2 className="font-serif text-2xl text-ink">Privacy &amp; Data</h2>
      <p className="mt-1 text-sm text-mute">
        Your 4 photos and reconstructed 3D mesh stay private to your account. You can wipe them or delete your entire account at any time.
      </p>

      {error && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      <div className="mt-5 flex flex-wrap gap-3">
        {hasAvatarData && (
          <button
            type="button"
            onClick={handleDeleteAvatar}
            disabled={busy !== null}
            className="cursor-pointer rounded-full border border-line bg-bg px-5 py-2 text-sm text-ink transition-colors hover:border-ink disabled:opacity-50"
          >
            {busy === "photos" ? "Deleting avatar..." : "Delete photos & 3D avatar"}
          </button>
        )}
        <button
          type="button"
          onClick={handleDeleteAccount}
          disabled={busy !== null}
          className="cursor-pointer rounded-full border border-red-300 bg-bg px-5 py-2 text-sm text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50"
        >
          {busy === "account" ? "Deleting account..." : "Delete my account & all data"}
        </button>
      </div>
    </section>
  );
}
