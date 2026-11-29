/**
 * Focus Suite — types and pure helpers.
 *
 * All API-facing types come from @lomi-study/shared (the single source of
 * truth, defined by the API half of Phase 2). This module only adds
 * web-side conveniences: display status (a paused session is ACTIVE with
 * pausedAt set on the server), the default settings built from the shared
 * constants, and the pure timer/cycle helpers.
 */
import {
  DEFAULT_CYCLES_BEFORE_LONG_BREAK,
  DEFAULT_FOCUS_MINUTES,
  DEFAULT_LONG_BREAK_MINUTES,
  DEFAULT_SHORT_BREAK_MINUTES,
  DEFAULT_STREAK_THRESHOLD_MINUTES,
} from "@lomi-study/shared";
import type {
  FocusGroupPublic,
  FocusKind,
  FocusSessionPublic,
  FocusSessionStatus,
  FocusSettings as SharedFocusSettings,
  LeaderboardResponse as SharedLeaderboardResponse,
  LeaderboardRow as SharedLeaderboardRow,
  StreakDayInfo,
  StreakInfo as SharedStreakInfo,
} from "@lomi-study/shared";

export type SessionKind = FocusKind;
export type SessionStatus = FocusSessionStatus | "PAUSED";
export type FocusSession = FocusSessionPublic;
export type StreakDay = StreakDayInfo;
export type StreakInfo = SharedStreakInfo;
export type LeaderboardRow = SharedLeaderboardRow;
export type LeaderboardResponse = SharedLeaderboardResponse;
export type FocusSettings = SharedFocusSettings;
export type MyFocusSessionsResponse = import("@lomi-study/shared").MyFocusSessionsResponse;
export type MyFocusGroupsResponse = import("@lomi-study/shared").MyFocusGroupsResponse;
/**
 * The live API returns no top-level isHost on groups; callers derive it
 * from createdById (see FocusPage). The optional field exists so test
 * fixtures and callers can carry a derived value.
 */
export type FocusGroup = FocusGroupPublic & { isHost?: boolean };

/** Display status: a paused session is ACTIVE with pausedAt set server-side. */
export function effectiveStatus(session: FocusSessionPublic): SessionStatus {
  if (session.status === "ACTIVE" && session.pausedAt !== null) return "PAUSED";
  return session.status;
}

export const DEFAULT_SETTINGS: FocusSettings = {
  focusMinutes: DEFAULT_FOCUS_MINUTES,
  shortBreakMinutes: DEFAULT_SHORT_BREAK_MINUTES,
  longBreakMinutes: DEFAULT_LONG_BREAK_MINUTES,
  cyclesBeforeLongBreak: DEFAULT_CYCLES_BEFORE_LONG_BREAK,
  streakThresholdMinutes: DEFAULT_STREAK_THRESHOLD_MINUTES,
};

/** Remaining time from the wall clock. Never counts ticks. */
export function remainingMs(endAt: number, now: number): number {
  return Math.max(0, endAt - now);
}

/** Format remaining milliseconds as M:SS. */
export function formatRemaining(ms: number): string {
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/**
 * Cycle logic: after a FOCUS session completes, the next break is a long
 * break exactly when the completed-focus count is a multiple of
 * cyclesBeforeLongBreak; otherwise it is a short break. After any break
 * the next session is always FOCUS.
 */
export function nextKindAfterFocus(
  cyclesCompleted: number,
  cyclesBeforeLongBreak: number,
): SessionKind {
  return cyclesCompleted % cyclesBeforeLongBreak === 0 ? "LONG_BREAK" : "SHORT_BREAK";
}

export function nextKindAfterBreak(): SessionKind {
  return "FOCUS";
}

/** Planned minutes for a kind, from the current settings. */
export function plannedMinutesFor(kind: SessionKind, settings: FocusSettings): number {
  if (kind === "SHORT_BREAK") return settings.shortBreakMinutes;
  if (kind === "LONG_BREAK") return settings.longBreakMinutes;
  return settings.focusMinutes;
}

export interface SettingsValidation {
  valid: boolean;
  errors: Partial<Record<keyof FocusSettings, string>>;
}

/** Client-side validation for the settings form. Returns an i18n key per bad field. */
export function validateSettings(input: FocusSettings): SettingsValidation {
  const errors: Partial<Record<keyof FocusSettings, string>> = {};
  if (!Number.isInteger(input.focusMinutes) || input.focusMinutes < 1 || input.focusMinutes > 240) {
    errors.focusMinutes = "focus.invalidFocus";
  }
  if (
    !Number.isInteger(input.shortBreakMinutes) ||
    input.shortBreakMinutes < 1 ||
    input.shortBreakMinutes > 60
  ) {
    errors.shortBreakMinutes = "focus.invalidShortBreak";
  }
  if (
    !Number.isInteger(input.longBreakMinutes) ||
    input.longBreakMinutes < 1 ||
    input.longBreakMinutes > 60
  ) {
    errors.longBreakMinutes = "focus.invalidLongBreak";
  }
  if (
    !Number.isInteger(input.cyclesBeforeLongBreak) ||
    input.cyclesBeforeLongBreak < 2 ||
    input.cyclesBeforeLongBreak > 8
  ) {
    errors.cyclesBeforeLongBreak = "focus.invalidCycles";
  }
  if (
    !Number.isInteger(input.streakThresholdMinutes) ||
    input.streakThresholdMinutes < 1 ||
    input.streakThresholdMinutes > 240
  ) {
    errors.streakThresholdMinutes = "focus.invalidThreshold";
  }
  return { valid: Object.keys(errors).length === 0, errors };
}
