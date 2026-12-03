import type { ReactNode } from "react";

/** The few styles the profile page shares, so every section looks like it belongs to the same page. */
export const LABEL = "text-xs font-semibold uppercase tracking-[0.14em] text-mute";
export const PILL =
  "rounded-full border border-line bg-card px-4 py-2 text-xs font-medium text-ink transition-colors hover:border-ink disabled:opacity-50";

/** A section heading, with an optional action on the right. */
export function SectionHead({ title, note, action }: { title: string; note?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div>
        <h2 className={LABEL}>{title}</h2>
        {note && <p className="mt-1.5 text-sm text-mute">{note}</p>}
      </div>
      {action}
    </div>
  );
}

/** One "label … value" line with a hairline under it. */
export function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-b border-line/70 py-3 text-sm last:border-b-0">
      <dt className="text-mute">{label}</dt>
      <dd className="text-right font-medium tabular-nums text-ink">{value}</dd>
    </div>
  );
}
