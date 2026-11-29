/**
 * FocusPage — the Focus Suite page: Pomodoro timer, streak, leaderboard,
 * session history, settings, profile and groups.
 *
 * Requires login: focus routes are authenticated, so signed-out visitors
 * see a sign-in prompt instead of the suite.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Confetti } from "../../components/Confetti";
import { SkeletonList } from "../../components/Skeleton";
import { useAuth } from "../auth/AuthContext";
import { useLanguage } from "../../lib/i18n";
import { Leaderboard } from "./Leaderboard";
import { PomodoroTimer } from "./PomodoroTimer";
import { SessionHistory } from "./SessionHistory";
import { FocusSettingsPanel } from "./FocusSettingsPanel";
import { StreakFlame } from "./StreakFlame";
import { fetchSettings, fetchStreak, listMyGroups, listMySessions } from "./focusApi";
import { usePomodoro } from "./usePomodoro";
import { DEFAULT_SETTINGS } from "./types";
import "./focus.css";

export function FocusPage() {
  const { t } = useLanguage();
  const { user, isLoading: authLoading } = useAuth();
  const queryClient = useQueryClient();

  const settingsQuery = useQuery({
    queryKey: ["focus-settings"],
    queryFn: fetchSettings,
    enabled: user !== null,
  });
  const settings = settingsQuery.data ?? DEFAULT_SETTINGS;

  const streakQuery = useQuery({
    queryKey: ["focus-streak"],
    queryFn: fetchStreak,
    enabled: user !== null,
  });

  const sessionsQuery = useQuery({
    queryKey: ["focus-sessions"],
    queryFn: () => listMySessions(20),
    enabled: user !== null,
  });

  const groupsQuery = useQuery({
    queryKey: ["focus-groups"],
    queryFn: listMyGroups,
    enabled: user !== null,
  });
  // The live API omits top-level isHost; derive it from createdById.
  const groups = (groupsQuery.data ?? []).map((group) => ({
    ...group,
    isHost: group.isHost ?? (user !== null && group.createdById === user.id),
  }));

  const pomodoro = usePomodoro({
    cyclesBeforeLongBreak: settings.cyclesBeforeLongBreak,
    onSessionCompleted: () => {
      void queryClient.invalidateQueries({ queryKey: ["focus-streak"] });
      void queryClient.invalidateQueries({ queryKey: ["focus-sessions"] });
      void queryClient.invalidateQueries({ queryKey: ["focus-leaderboard"] });
      // Goal completed: celebrate once (CSS/JS confetti, no assets).
      // Reduced-motion users see none of it (index.css hides the layer).
      setCelebrate(true);
    },
  });

  // Confetti lasts one burst (~4 s), then unmounts.
  const [celebrate, setCelebrate] = useState(false);
  useEffect(() => {
    if (!celebrate) return;
    const timer = setTimeout(() => setCelebrate(false), 4000);
    return () => clearTimeout(timer);
  }, [celebrate]);

  if (authLoading) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-10">
        <SkeletonList rows={4} label={t("common.loading")} />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10 text-center">
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
          {t("focus.title")}
        </h1>
        <p className="mt-2 text-slate-600 dark:text-slate-300">{t("focus.loginRequired")}</p>
        <Link
          to="/login"
          className="mt-4 inline-flex min-h-[44px] items-center rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-bold text-white"
        >
          {t("nav.login")}
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8">
      <Confetti show={celebrate} />
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t("focus.title")}</h1>
      <p className="mt-1 text-slate-600 dark:text-slate-300">{t("focus.subtitle")}</p>

      {settingsQuery.isError ? (
        <p
          className="mt-4 rounded-lg bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
          role="status"
        >
          {t("focus.settingsOffline")}
        </p>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <PomodoroTimer pomodoro={pomodoro} settings={settings} />
        <div className="space-y-6">
          <StreakFlame streak={streakQuery.data ?? null} />
          <Leaderboard groups={groups} />
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <SessionHistory sessions={sessionsQuery.data ?? []} />
        <FocusSettingsPanel settings={settings} groups={groups} />
      </div>
    </div>
  );
}
