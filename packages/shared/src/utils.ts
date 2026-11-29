/**
 * Pure helpers shared by the api and web apps.
 */

/**
 * Format a certificate number as `EVENT-CODE-SEQ`, with the sequence
 * zero-padded to 6 digits, e.g. formatCertificateNumber("AASTU-FW26", "CO", 1)
 * returns "AASTU-FW26-CO-000001".
 *
 * The original prototype used 3 digits; Phase 1 uses 6 so a category can
 * hold up to 999,999 certificates without changing the format.
 */
export function formatCertificateNumber(event: string, code: string, sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new Error(`Certificate sequence must be a positive integer, got ${sequence}.`);
  }
  if (sequence > 999999) {
    throw new Error(`Certificate sequence ${sequence} exceeds the 6-digit format.`);
  }
  return `${event}-${code}-${String(sequence).padStart(6, "0")}`;
}

/**
 * Build the public verification URL for a certificate, e.g.
 * buildVerifyUrl("https://lomi-study.example.com", "abc123") returns
 * "https://lomi-study.example.com/verify/abc123".
 * A trailing slash on appUrl is stripped so the URL never has a double slash.
 */
export function buildVerifyUrl(appUrl: string, token: string): string {
  const base = appUrl.replace(/\/+$/, "");
  return `${base}/verify/${encodeURIComponent(token)}`;
}

// ---------------------------------------------------------------------------
// Focus Suite (Phase 2) — Ethiopia (Africa/Addis_Ababa, UTC+3) day helpers
// ---------------------------------------------------------------------------

import {
  DEFAULT_CYCLES_BEFORE_LONG_BREAK,
  DEFAULT_FOCUS_MINUTES,
  DEFAULT_LONG_BREAK_MINUTES,
  DEFAULT_SHORT_BREAK_MINUTES,
  DEFAULT_STREAK_THRESHOLD_MINUTES,
} from "./constants.js";
import type { FocusSettings } from "./types.js";

const EAT_TIME_ZONE = "Africa/Addis_Ababa";
const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const eatDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: EAT_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * The Africa/Addis_Ababa calendar date of `date` as "YYYY-MM-DD".
 * Pure function, no dependencies. EAT is UTC+3 year-round (no DST), so
 * 2026-11-28T21:00:00Z is already 2026-11-29 in Addis Ababa, while
 * 2026-11-28T20:59:59Z is still 2026-11-28.
 */
export function eatDayKey(date: Date): string {
  return eatDateFormatter.format(date);
}

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parse a "YYYY-MM-DD" key into its year/month/day parts; throws on bad input. */
export function parseEatDayKey(dateKey: string): { year: number; month: number; day: number } {
  const match = DATE_KEY_PATTERN.exec(dateKey);
  if (!match?.[1] || !match[2] || !match[3]) {
    throw new Error(`Invalid EAT day key "${dateKey}"; expected "YYYY-MM-DD".`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new Error(`Invalid EAT day key "${dateKey}".`);
  }
  return { year, month, day };
}

/**
 * The UTC instant range covering one EAT calendar day: EAT midnight is
 * 21:00 UTC the previous day, so the range is [date 21:00Z prev day,
 * date+1 21:00Z). `endUtc` is exclusive.
 */
export function eatDayRange(dateKey: string): { startUtc: Date; endUtc: Date } {
  const { year, month, day } = parseEatDayKey(dateKey);
  const startUtc = new Date(Date.UTC(year, month - 1, day) - EAT_OFFSET_MS);
  return { startUtc, endUtc: new Date(startUtc.getTime() + DAY_MS) };
}

/**
 * The ISO week key ("YYYY-Www") of the EAT calendar date of `date`, e.g.
 * "2026-W48". The week belongs to the year containing its Thursday.
 */
export function eatIsoWeekKey(date: Date): string {
  const { year, month, day } = parseEatDayKey(eatDayKey(date));
  const utcDay = new Date(Date.UTC(year, month - 1, day));
  // Shift to the Thursday of this ISO week (Mon=1..Sun=7).
  const dayOfWeek = utcDay.getUTCDay() === 0 ? 7 : utcDay.getUTCDay();
  utcDay.setUTCDate(utcDay.getUTCDate() + 4 - dayOfWeek);
  const isoYear = utcDay.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const week = Math.ceil(((utcDay.getTime() - yearStart.getTime()) / DAY_MS + 1) / 7);
  return `${isoYear}-W${String(week).padStart(2, "0")}`;
}

/** The current EAT ISO week key, for the weekly leaderboard period. */
export function currentEatIsoWeekKey(now: Date = new Date()): string {
  return eatIsoWeekKey(now);
}

/**
 * Resolve a stored `focusSettings` JSON value (or null/undefined) into a
 * complete FocusSettings object, filling any missing or invalid field with
 * its default. Never throws on malformed stored data.
 */
export function resolveFocusSettings(stored: unknown): FocusSettings {
  const record =
    typeof stored === "object" && stored !== null ? (stored as Record<string, unknown>) : {};
  const intOrDefault = (value: unknown, fallback: number): number =>
    typeof value === "number" && Number.isInteger(value) && value > 0 ? value : fallback;
  return {
    focusMinutes: intOrDefault(record.focusMinutes, DEFAULT_FOCUS_MINUTES),
    shortBreakMinutes: intOrDefault(record.shortBreakMinutes, DEFAULT_SHORT_BREAK_MINUTES),
    longBreakMinutes: intOrDefault(record.longBreakMinutes, DEFAULT_LONG_BREAK_MINUTES),
    cyclesBeforeLongBreak: intOrDefault(
      record.cyclesBeforeLongBreak,
      DEFAULT_CYCLES_BEFORE_LONG_BREAK,
    ),
    streakThresholdMinutes: intOrDefault(
      record.streakThresholdMinutes,
      DEFAULT_STREAK_THRESHOLD_MINUTES,
    ),
  };
}

/** A "YYYY-MM-DD" EAT day key as a UTC-midnight Date (for @db.Date columns). */
export function eatDayKeyToUtcDate(dateKey: string): Date {
  const { year, month, day } = parseEatDayKey(dateKey);
  return new Date(Date.UTC(year, month - 1, day));
}
