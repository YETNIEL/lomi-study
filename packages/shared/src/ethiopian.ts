/**
 * Ethiopian (Ge'ez) calendar conversion (Phase 3), pure functions, no
 * dependencies. Standard fixed-day (Rata Die) method, as in
 * Dershowitz & Reingold, "Calendrical Calculations": the Ethiopian epoch
 * is Rata Die day 2796 (1 Meskerem 1 EE = 29 August 8 CE Julian).
 *
 * Leap rule: an Ethiopian year is a leap year (Pagume has 6 days instead
 * of 5) when (year + 1) % 4 == 0 — equivalently year % 4 == 3. So 2019 EC
 * is a leap year (Pagume 6 days, ending 11 September 2027 Gregorian),
 * while 2018 EC is not (Pagume 5 days, ending 10 September 2026).
 *
 * Verified anchors: 11 September 2026 Gregorian = 1 Meskerem 2019 EC,
 * 10 September 2026 Gregorian = 5 Pagume 2018 EC, 11 September 2027
 * Gregorian = 6 Pagume 2019 EC, 12 September 2027 = 1 Meskerem 2020 EC.
 */

export const ETHIOPIAN_MONTHS_EN: readonly string[] = [
  "Meskerem",
  "Tikimt",
  "Hidar",
  "Tahsas",
  "Tir",
  "Yekatit",
  "Megabit",
  "Miyazya",
  "Ginbot",
  "Sene",
  "Hamle",
  "Nehasse",
  "Pagume",
] as const;

export const ETHIOPIAN_MONTHS_AM: readonly string[] = [
  "መስከረም",
  "ጥቅምት",
  "ኅዳር",
  "ታኅሣሥ",
  "ጥር",
  "የካቲት",
  "መጋቢት",
  "ሚያዝያ",
  "ግንቦት",
  "ሰኔ",
  "ሐምሌ",
  "ነሐሴ",
  "ጳጉሜ",
] as const;

export interface EthiopianDate {
  year: number;
  month: number;
  day: number;
}

/** Rata Die day number of the Ethiopian epoch (1 Meskerem 1 EE). */
const ETHIOPIAN_EPOCH = 2796;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Rata Die day 1 is 1 January 1 CE; 1 January 1970 is Rata Die 719163. */
const UNIX_EPOCH_RATA_DIE = 719163;

/** Rata Die day number of a proleptic Gregorian date (UTC, time ignored). */
function gregorianToFixed(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS) + UNIX_EPOCH_RATA_DIE;
}

/** Proleptic Gregorian date of a Rata Die day number (UTC midnight). */
function fixedToGregorian(fixed: number): Date {
  return new Date((fixed - UNIX_EPOCH_RATA_DIE) * DAY_MS);
}

/** True when the Ethiopian year has a 6-day Pagume. */
export function isEthiopianLeapYear(year: number): boolean {
  return (year + 1) % 4 === 0;
}

/** Number of days in an Ethiopian month (month 13 has 5 or 6). */
export function ethiopianDaysInMonth(year: number, month: number): number {
  if (month < 1 || month > 13) {
    throw new Error(`Ethiopian month must be 1..13, got ${month}.`);
  }
  if (month === 13) return isEthiopianLeapYear(year) ? 6 : 5;
  return 30;
}

/** Rata Die day number of 1 Meskerem of an Ethiopian year. */
function ethiopianNewYearFixed(year: number): number {
  return ETHIOPIAN_EPOCH + 365 * (year - 1) + Math.floor(year / 4);
}

export function ethiopianFromGregorian(date: Date): EthiopianDate {
  const fixed = gregorianToFixed(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  const year = Math.floor((4 * (fixed - ETHIOPIAN_EPOCH) + 1463) / 1461);
  const newYear = ethiopianNewYearFixed(year);
  const month = Math.floor((fixed - newYear) / 30) + 1;
  const day = fixed - newYear - 30 * (month - 1) + 1;
  return { year, month, day };
}

export function gregorianFromEthiopian(year: number, month: number, day: number): Date {
  if (!Number.isInteger(year) || year < 1) {
    throw new Error(`Ethiopian year must be a positive integer, got ${year}.`);
  }
  if (!Number.isInteger(month) || month < 1 || month > 13) {
    throw new Error(`Ethiopian month must be 1..13, got ${month}.`);
  }
  const maxDay = ethiopianDaysInMonth(year, month);
  if (!Number.isInteger(day) || day < 1 || day > maxDay) {
    throw new Error(`Ethiopian day must be 1..${maxDay} for ${year}-${month}, got ${day}.`);
  }
  const fixed = ethiopianNewYearFixed(year) + 30 * (month - 1) + (day - 1);
  return fixedToGregorian(fixed);
}

/** English month name for an Ethiopian month number (1..13). */
export function ethiopianMonthNameEn(month: number): string {
  const name = ETHIOPIAN_MONTHS_EN[month - 1];
  if (!name) throw new Error(`Ethiopian month must be 1..13, got ${month}.`);
  return name;
}

/** Amharic month name for an Ethiopian month number (1..13). */
export function ethiopianMonthNameAm(month: number): string {
  const name = ETHIOPIAN_MONTHS_AM[month - 1];
  if (!name) throw new Error(`Ethiopian month must be 1..13, got ${month}.`);
  return name;
}
