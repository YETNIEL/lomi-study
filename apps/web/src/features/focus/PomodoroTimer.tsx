/**
 * PomodoroTimer — large time display, SVG progress ring, timer controls,
 * task label, cycle dots and session-kind label.
 */
import { useEffect, useRef, useState } from "react";
import { ProgressRing } from "../../components/ProgressRing";
import { useLanguage } from "../../lib/i18n";
import { isMuted, requestNotificationPermission, setMuted } from "./sound";
import type { UsePomodoroResult } from "./usePomodoro";
import { formatRemaining } from "./types";
import type { FocusSettings, SessionKind } from "./types";
import { plannedMinutesFor } from "./types";

function kindKey(kind: SessionKind): string {
  if (kind === "SHORT_BREAK") return "focus.kindShortBreak";
  if (kind === "LONG_BREAK") return "focus.kindLongBreak";
  return "focus.kindFocus";
}

export function PomodoroTimer({
  pomodoro,
  settings,
}: {
  pomodoro: UsePomodoroResult;
  settings: FocusSettings;
}) {
  const { t } = useLanguage();
  const [taskLabel, setTaskLabel] = useState("");
  const [muted, setMutedState] = useState(isMuted);
  const [notificationState, setNotificationState] = useState(
    typeof Notification !== "undefined" ? Notification.permission : "denied",
  );
  const [liveText, setLiveText] = useState("");
  const lastAnnounceRef = useRef("");

  const { phase, remainingMs: remaining, plannedMs, kind, cyclesCompleted } = pomodoro;

  // Throttled aria-live updates: announce at most once per 5 seconds, and
  // on phase changes — never on every 250 ms tick.
  useEffect(() => {
    const bucket = Math.floor(remaining / 5000);
    const key = `${phase}:${bucket}`;
    if (key !== lastAnnounceRef.current) {
      lastAnnounceRef.current = key;
      setLiveText(phase === "idle" ? t("focus.ready") : formatRemaining(remaining));
    }
  }, [phase, remaining, t]);

  const displayMs = phase === "idle" ? plannedMinutesFor(kind, settings) * 60_000 : remaining;
  const displayPlannedMs = phase === "idle" ? displayMs : plannedMs;
  const progress = displayPlannedMs > 0 ? displayMs / displayPlannedMs : 1;

  const dots = Array.from({ length: pomodoro.cyclesBeforeLongBreak }, (_, index) => index);

  const handleStart = () => {
    void pomodoro.start(kind, plannedMinutesFor(kind, settings), taskLabel);
  };

  const handleEnableNotifications = () => {
    void requestNotificationPermission().then((permission) => {
      setNotificationState(permission);
    });
  };

  const handleMuteToggle = () => {
    const next = !muted;
    setMuted(next);
    setMutedState(next);
  };

  const controlClass =
    "min-h-[44px] rounded-lg px-5 py-2.5 text-sm font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 disabled:opacity-50";

  return (
    <section
      aria-label={t("focus.timerTitle")}
      className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          {t("focus.timerTitle")}
        </h2>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
          {t(kindKey(kind))}
        </span>
      </div>

      <div className="mt-4 flex flex-col items-center">
        <div role="timer" aria-label={`${t(kindKey(kind))}: ${formatRemaining(displayMs)}`}>
          <ProgressRing
            size={260}
            stroke={12}
            progress={progress}
            label={`${t(kindKey(kind))}: ${formatRemaining(displayMs)}`}
          >
            <span className="text-5xl font-extrabold tabular-nums text-slate-900 dark:text-white">
              {formatRemaining(displayMs)}
            </span>
            <span className="mt-1 text-sm font-semibold text-slate-500 dark:text-slate-400">
              {t(kindKey(kind))}
            </span>
          </ProgressRing>
        </div>
        {/* Throttled live region: screen readers hear the time at most every 5 s. */}
        <p className="sr-only" aria-live="polite">
          {liveText}
        </p>
      </div>

      <div className="mt-4">
        <label
          htmlFor="focus-task-label"
          className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
        >
          {t("focus.taskLabel")}
        </label>
        <input
          id="focus-task-label"
          type="text"
          value={taskLabel}
          onChange={(event) => setTaskLabel(event.target.value)}
          placeholder={t("focus.taskLabelPlaceholder")}
          disabled={phase !== "idle"}
          className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-white dark:disabled:bg-slate-800"
        />
      </div>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={t("focus.timerControls")}>
        {phase === "idle" ? (
          <button
            type="button"
            onClick={handleStart}
            className={`${controlClass} bg-slate-900 text-white dark:bg-white dark:text-slate-900 hover:bg-slate-700`}
            aria-label={t("focus.start")}
          >
            {t("focus.start")}
          </button>
        ) : null}
        {phase === "running" ? (
          <button
            type="button"
            onClick={() => void pomodoro.pause()}
            className={`${controlClass} bg-slate-900 text-white dark:bg-white dark:text-slate-900 hover:bg-slate-700`}
            aria-label={t("focus.pause")}
          >
            {t("focus.pause")}
          </button>
        ) : null}
        {phase === "paused" ? (
          <button
            type="button"
            onClick={() => void pomodoro.resume()}
            className={`${controlClass} bg-slate-900 text-white dark:bg-white dark:text-slate-900 hover:bg-slate-700`}
            aria-label={t("focus.resume")}
          >
            {t("focus.resume")}
          </button>
        ) : null}
        {phase !== "idle" ? (
          <button
            type="button"
            onClick={() => void pomodoro.abandon()}
            className={`${controlClass} border border-slate-300 bg-white text-slate-800 hover:border-slate-400 dark:border-slate-600 dark:bg-slate-800 dark:text-white`}
            aria-label={t("focus.abandon")}
          >
            {t("focus.abandon")}
          </button>
        ) : null}
      </div>

      <div className="mt-5">
        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
          {t("focus.cycleProgress")}
        </p>
        <div
          className="mt-2 flex items-center gap-2"
          aria-label={`${t("focus.cycleProgress")}: ${cyclesCompleted} / ${pomodoro.cyclesBeforeLongBreak}`}
        >
          {dots.map((index) => (
            <span
              key={index}
              aria-hidden="true"
              className={`h-3.5 w-3.5 rounded-full ${
                index < cyclesCompleted ? "bg-amber-500" : "bg-slate-300 dark:bg-slate-600"
              }`}
            />
          ))}
          <span className="ml-1 text-sm font-semibold text-slate-700 dark:text-slate-200">
            {cyclesCompleted === pomodoro.cyclesBeforeLongBreak - 1
              ? t("focus.longBreakNext")
              : t("focus.cyclesDone")
                  .replace("{done}", String(cyclesCompleted))
                  .replace("{total}", String(pomodoro.cyclesBeforeLongBreak))}
          </span>
        </div>
      </div>

      {pomodoro.pendingSync ? (
        <p
          className="mt-4 rounded-lg bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
          role="status"
        >
          {t("focus.pendingSync")}
        </p>
      ) : null}
      {pomodoro.noticeKey ? (
        <p
          className="mt-4 rounded-lg bg-emerald-100 px-3 py-2 text-sm font-semibold text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200"
          role="status"
        >
          {t(pomodoro.noticeKey)}
          <button
            type="button"
            onClick={pomodoro.dismissNotice}
            className="ml-3 underline"
            aria-label={t("common.dismiss")}
          >
            {t("common.dismiss")}
          </button>
        </p>
      ) : null}
      {pomodoro.errorKey ? (
        <p
          className="mt-4 rounded-lg bg-red-100 px-3 py-2 text-sm font-semibold text-red-900 dark:bg-red-900/40 dark:text-red-200"
          role="alert"
        >
          {t(pomodoro.errorKey)}
        </p>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-200 pt-4 dark:border-slate-700">
        {notificationState === "granted" ? (
          <span className="inline-flex min-h-[44px] items-center rounded-lg bg-emerald-100 px-3 py-2 text-sm font-semibold text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200">
            {t("focus.notificationsEnabled")}
          </span>
        ) : notificationState === "denied" ? (
          <span className="inline-flex min-h-[44px] items-center rounded-lg bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            {t("focus.notificationsBlocked")}
          </span>
        ) : (
          <button
            type="button"
            onClick={handleEnableNotifications}
            className={`${controlClass} border border-slate-300 bg-white text-slate-800 hover:border-slate-400 dark:border-slate-600 dark:bg-slate-800 dark:text-white`}
          >
            {t("focus.enableNotifications")}
          </button>
        )}
        <button
          type="button"
          onClick={handleMuteToggle}
          aria-pressed={muted}
          className={`${controlClass} border border-slate-300 bg-white text-slate-800 hover:border-slate-400 dark:border-slate-600 dark:bg-slate-800 dark:text-white`}
        >
          {muted ? t("focus.unmute") : t("focus.mute")}
        </button>
      </div>
    </section>
  );
}
