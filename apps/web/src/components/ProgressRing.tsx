/**
 * ProgressRing — a shared SVG progress ring (transform/opacity only;
 * the arc moves via stroke-dashoffset, which is a paint property the
 * browser composites cheaply and which the reduced-motion rule freezes).
 *
 * Used by the focus timer (via PomodoroTimer) and the GPA target solver.
 */
export function ProgressRing({
  size = 120,
  stroke = 10,
  progress,
  label,
  children,
  trackClassName = "stroke-slate-200 dark:stroke-slate-700",
  arcClassName = "stroke-slate-900 dark:stroke-white",
}: {
  size?: number;
  stroke?: number;
  /** 0..1, clamped. */
  progress: number;
  /** Accessible label for the ring (also rendered as role="progressbar"). */
  label: string;
  children?: React.ReactNode;
  trackClassName?: string;
  arcClassName?: string;
}) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(1, Math.max(0, progress));
  const center = size / 2;
  return (
    <div
      className="relative inline-flex items-center justify-center"
      role="progressbar"
      aria-valuenow={Math.round(clamped * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          className={trackClassName}
        />
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped)}
          transform={`rotate(-90 ${center} ${center})`}
          className={`progress-ring-arc ${arcClassName}`}
        />
      </svg>
      {children ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
      ) : null}
    </div>
  );
}
