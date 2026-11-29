/**
 * SessionHistory — the last 20 focus sessions: kind, task label, minutes,
 * date and status.
 */
import { useLanguage } from "../../lib/i18n";
import { effectiveStatus } from "./types";
import type { FocusSession, SessionKind } from "./types";

function kindKey(kind: SessionKind): string {
  if (kind === "SHORT_BREAK") return "focus.kindShortBreak";
  if (kind === "LONG_BREAK") return "focus.kindLongBreak";
  return "focus.kindFocus";
}

export function SessionHistory({ sessions }: { sessions: FocusSession[] }) {
  const { t, locale } = useLanguage();

  return (
    <section
      aria-label={t("focus.historyTitle")}
      className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900"
    >
      <h2 className="text-lg font-bold text-slate-900 dark:text-white">
        {t("focus.historyTitle")}
      </h2>
      {sessions.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t("focus.noHistory")}</p>
      ) : (
        <ol className="mt-4 space-y-2">
          {sessions.map((session) => {
            const minutes = session.focusedMinutes ?? session.plannedMinutes;
            const date = new Date(session.startedAt);
            return (
              <li
                key={session.id}
                className="flex min-h-[44px] flex-wrap items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700"
              >
                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                  {t(kindKey(session.kind))}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm text-slate-600 dark:text-slate-300">
                  {session.taskLabel ?? t("focus.unnamedTask")}
                </span>
                <span className="text-sm tabular-nums text-slate-600 dark:text-slate-300">
                  {t("focus.historyMinutes").replace("{minutes}", String(minutes))}
                </span>
                <span className="text-sm text-slate-500 dark:text-slate-400">
                  {date.toLocaleDateString(locale === "am" ? "am-ET" : "en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  {effectiveStatus(session) === "COMPLETED"
                    ? t("focus.completed")
                    : effectiveStatus(session) === "ABANDONED"
                      ? t("focus.abandoned")
                      : effectiveStatus(session) === "PAUSED"
                        ? t("focus.paused")
                        : t("focus.active")}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
