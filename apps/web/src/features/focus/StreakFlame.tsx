/**
 * StreakFlame — flame with the current streak, today's minutes against the
 * threshold, and the exact streak rule. The server counts streak days; this
 * component only displays what the API returns.
 */
import { useLanguage } from "../../lib/i18n";
import type { StreakInfo } from "./types";

export function StreakFlame({ streak }: { streak: StreakInfo | null }) {
  const { t } = useLanguage();

  if (!streak) {
    return (
      <section
        aria-label={t("focus.streakTitle")}
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900"
      >
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          {t("focus.streakTitle")}
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t("focus.errorLoad")}</p>
      </section>
    );
  }

  const progress = Math.min(1, streak.todayMinutes / Math.max(1, streak.thresholdMinutes));
  const ruleText = t("focus.streakRule").replace("{threshold}", String(streak.thresholdMinutes));

  return (
    <section
      aria-label={t("focus.streakTitle")}
      className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900"
    >
      <h2 className="text-lg font-bold text-slate-900 dark:text-white">{t("focus.streakTitle")}</h2>
      <div className="mt-3 flex items-center gap-3">
        <span
          className="flame-pulse inline-flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-900/40"
          aria-hidden="true"
        >
          <svg
            width="30"
            height="30"
            viewBox="0 0 24 24"
            fill="#f59e0b"
            aria-hidden="true"
            className="flame-flicker"
          >
            <path d="M12 2c1.2 3.2-.6 5.2-1.8 6.6C9 10 8 11.4 8 13.5A4.5 4.5 0 0 0 12.5 18 4.6 4.6 0 0 0 17 13.4c0-1.5-.7-2.7-1.5-3.9-.2 1-.8 1.8-1.7 2.2.5-2.7-.3-6.4-1.8-9.7Z" />
          </svg>
        </span>
        <div>
          <p
            className="text-3xl font-extrabold text-slate-900 dark:text-white"
            aria-label={`${t("focus.currentStreak")}: ${streak.currentStreak} ${t("focus.days")}`}
          >
            {streak.currentStreak}
            <span className="ml-2 text-base font-semibold text-slate-500 dark:text-slate-400">
              {t("focus.days")}
            </span>
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {t("focus.longestStreak").replace("{count}", String(streak.longestStreak))}
          </p>
        </div>
      </div>

      <div className="mt-4">
        <div className="flex items-center justify-between text-sm">
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            {t("focus.todayMinutes")}
          </span>
          <span className="font-bold tabular-nums text-slate-900 dark:text-white">
            {t("focus.todayProgress")
              .replace("{minutes}", String(streak.todayMinutes))
              .replace("{threshold}", String(streak.thresholdMinutes))}
          </span>
        </div>
        <div
          className="mt-2 h-3 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
          role="progressbar"
          aria-valuenow={streak.todayMinutes}
          aria-valuemin={0}
          aria-valuemax={streak.thresholdMinutes}
          aria-label={t("focus.todayMinutes")}
        >
          <div
            className="h-full rounded-full bg-amber-500 transition-[width] duration-300"
            style={{ width: `${Math.round(progress * 100)}%` }}
          />
        </div>
        <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200" role="status">
          {streak.countedToday ? t("focus.countedToday") : t("focus.notCountedToday")}
        </p>
      </div>

      <p className="mt-4 text-sm text-slate-600 dark:text-slate-300">{ruleText}</p>
    </section>
  );
}
