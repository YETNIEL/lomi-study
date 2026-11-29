/**
 * Skeleton — accessible loading placeholders for the main lists
 * (rooms, announcements, decks, leaderboard).
 *
 * A shimmer would need background-position animation (paint, not
 * transform/opacity), so the skeleton pulses opacity only — the same
 * visual cue at 60 fps. `aria-label` defaults to the shared
 * "Loading…" string; callers pass a more specific label where they
 * have one. The block is `aria-hidden` when it is purely decorative
 * next to a live status line; otherwise it carries role="status".
 */
export function Skeleton({
  className = "",
  label,
  decorative = false,
}: {
  className?: string;
  label?: string;
  decorative?: boolean;
}) {
  return (
    <div
      className={`skeleton rounded-lg bg-slate-200 dark:bg-slate-700 ${className}`}
      aria-hidden={decorative ? true : undefined}
      role={decorative ? undefined : "status"}
      aria-label={decorative ? undefined : (label ?? "Loading…")}
    />
  );
}

/** A few stacked skeleton rows shaped like a list, for list loading states. */
export function SkeletonList({
  rows = 3,
  rowClassName = "h-12",
  label,
}: {
  rows?: number;
  rowClassName?: string;
  label?: string;
}) {
  return (
    <div className="space-y-2" aria-label={label ?? "Loading…"}>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className={rowClassName} decorative />
      ))}
    </div>
  );
}
