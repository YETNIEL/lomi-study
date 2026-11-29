/**
 * Score panel shown under every game: current score, personal best,
 * honest sync status, and the standing rule that games never add
 * focus minutes.
 */
import { useLanguage } from "../../lib/i18n";
import type { GameSyncStatus } from "./bestScores";

export function ScorePanel({
  score,
  best,
  syncStatus,
  syncReason,
}: {
  score: number | null;
  best: number | null;
  syncStatus: GameSyncStatus;
  syncReason?: string;
}) {
  const { t } = useLanguage();
  return (
    <div
      className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4"
      aria-live="polite"
    >
      <div className="flex flex-wrap gap-4 text-sm">
        <span>
          <strong>{t("games.score")}:</strong> {score ?? "—"}
        </span>
        <span>
          <strong>{t("games.bestScore")}:</strong> {best ?? "—"}
        </span>
      </div>
      <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
        {syncStatus === "synced"
          ? t("games.syncSynced")
          : syncStatus === "pending"
            ? t("games.syncPending")
            : syncStatus === "rejected"
              ? `${t("games.syncRejected")}${syncReason ? ` (${syncReason})` : ""}`
              : syncStatus === "error"
                ? t("games.syncError")
                : ""}
      </p>
      <p className="mt-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
        {t("games.noFocusMinutes")}
      </p>
    </div>
  );
}
