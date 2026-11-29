/**
 * Ethiopian calendar conversion — web adapter over @lomi-study/shared.
 *
 * The conversion maths lives in one place only (packages/shared/src/
 * ethiopian.ts, fixed-day method, verified anchors: 11 Sep 2026 = 1
 * Meskerem 2019, 10 Sep 2026 = 5 Pagume 2018). This module keeps the
 * web's local-date API: gregorianToEthiopian reads the LOCAL calendar
 * date (what the user sees), so it converts via a UTC date built from
 * the local components before delegating to the shared function.
 */
import {
  ETHIOPIAN_MONTHS_EN,
  ethiopianFromGregorian,
  ethiopianMonthNameEn,
  gregorianFromEthiopian,
} from "@lomi-study/shared";

export const ETHIOPIAN_MONTHS = ETHIOPIAN_MONTHS_EN;

export interface EthiopianDate {
  year: number;
  month: number; // 1-13
  day: number;
  monthName: string;
}

function withMonthName(eth: { year: number; month: number; day: number }): EthiopianDate {
  return { ...eth, monthName: ethiopianMonthNameEn(eth.month) };
}

/** Convert a Gregorian date (local calendar date, time ignored) to Ethiopian. */
export function gregorianToEthiopian(date: Date): EthiopianDate {
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  return withMonthName(ethiopianFromGregorian(utc));
}

/** Convert an Ethiopian date back to a Gregorian Date (midnight UTC). */
export function ethiopianToGregorian(eth: { year: number; month: number; day: number }): Date {
  return gregorianFromEthiopian(eth.year, eth.month, eth.day);
}

export function formatEthiopian(eth: EthiopianDate): string {
  return `${eth.day} ${eth.monthName} ${eth.year}`;
}

export function formatGregorian(date: Date): string {
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function isGregorianLeap(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function daysInGregorianMonth(year: number, month: number): number {
  // month is 0-based here.
  if (month === 1) return isGregorianLeap(year) ? 29 : 28;
  return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month] ?? 30;
}
