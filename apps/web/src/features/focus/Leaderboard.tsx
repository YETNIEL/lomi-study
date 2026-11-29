/**
 * Leaderboard — weekly / all-time tabs, group filter, ranked rows.
 * Only real API data is shown; anonymous rows render "Anonymous" and never
 * link to a profile. The top three ranks get distinct styling; there is no
 * fabricated rank-movement data.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { SkeletonList } from "../../components/Skeleton";
import { useLanguage } from "../../lib/i18n";
import { fetchLeaderboard } from "./focusApi";
import type { FocusGroup } from "./types";

const RANK_STYLES = [
  "bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200 dark:bg-amber-900/50 dark:text-amber-100",
  "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100",
  "bg-orange-100 dark:bg-orange-900/40 text-orange-900 dark:text-orange-200 dark:bg-orange-900/50 dark:text-orange-100",
];

export function Leaderboard({ groups }: { groups: FocusGroup[] }) {
  const { t } = useLanguage();
  const [period, setPeriod] = useState<"weekly" | "all_time">("weekly");
  const [groupId, setGroupId] = useState("");

  const query = useQuery({
    queryKey: ["focus-leaderboard", period, groupId],
    queryFn: () => fetchLeaderboard(period, groupId === "" ? undefined : groupId),
  });

  const rows = query.data?.rows ?? [];
  const tabClass = (active: boolean) =>
    `min-h-[44px] rounded-lg px-4 py-2 text-sm font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
      active
        ? "bg-slate-900 text-white "
        : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700 dark:bg-slate-800 dark:text-slate-200"
    }`;

  return (
    <section
      aria-label={t("focus.leaderboardTitle")}
      className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900"
    >
      <h2 className="text-lg font-bold text-slate-900 dark:text-white">
        {t("focus.leaderboardTitle")}
      </h2>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="flex gap-2" role="tablist" aria-label={t("focus.leaderboardTitle")}>
          <button
            type="button"
            role="tab"
            aria-selected={period === "weekly"}
            className={tabClass(period === "weekly")}
            onClick={() => setPeriod("weekly")}
          >
            {t("focus.weekly")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={period === "all_time"}
            className={tabClass(period === "all_time")}
            onClick={() => setPeriod("all_time")}
          >
            {t("focus.allTime")}
          </button>
        </div>
        <label className="ml-auto flex min-h-[44px] items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
          <span className="sr-only">{t("focus.groupFilter")}</span>
          <select
            value={groupId}
            onChange={(event) => setGroupId(event.target.value)}
            className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white"
            aria-label={t("focus.groupFilter")}
          >
            <option value="">{t("focus.allGroups")}</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {query.isLoading ? (
        <div className="mt-4">
          <SkeletonList rows={3} label={t("common.loading")} />
        </div>
      ) : query.isError ? (
        <p className="mt-4 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
          {t("focus.errorLoad")}
        </p>
      ) : rows.length === 0 ? (
        <div className="mt-4">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            {t("focus.noLeaderboard")}
          </p>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {t("focus.noLeaderboardHint")}
          </p>
        </div>
      ) : (
        <ol className="mt-4 space-y-2">
          {rows.map((row) => (
            <li
              key={`${row.rank}-${row.anonymous ? "anon" : (row.userId ?? row.displayName)}`}
              className="rank-row flex min-h-[44px] items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700"
            >
              <span
                aria-label={`${t("focus.rank")} ${row.rank}`}
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${
                  RANK_STYLES[row.rank - 1] ??
                  "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                }`}
              >
                {row.rank}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900 dark:text-white">
                {row.anonymous ? t("focus.anonymous") : row.displayName}
              </span>
              <span className="text-sm tabular-nums text-slate-600 dark:text-slate-300">
                {t("focus.focusedMinutesValue").replace("{minutes}", String(row.focusedMinutes))}
              </span>
              <span className="hidden text-sm text-slate-500 sm:inline dark:text-slate-400">
                {t("focus.streakValue").replace("{count}", String(row.streak))}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
