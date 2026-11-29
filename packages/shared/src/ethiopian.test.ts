import { describe, expect, it } from "vitest";
import {
  ETHIOPIAN_MONTHS_AM,
  ETHIOPIAN_MONTHS_EN,
  ethiopianDaysInMonth,
  ethiopianFromGregorian,
  gregorianFromEthiopian,
  isEthiopianLeapYear,
} from "./ethiopian.js";

describe("ethiopianFromGregorian", () => {
  it("maps the Ethiopian New Year anchor: 11 Sep 2026 = 1 Meskerem 2019", () => {
    expect(ethiopianFromGregorian(new Date("2026-09-11T00:00:00Z"))).toEqual({
      year: 2019,
      month: 1,
      day: 1,
    });
  });

  it("maps the day before New Year: 10 Sep 2026 = 5 Pagume 2018 (2018 is not a leap year)", () => {
    expect(ethiopianFromGregorian(new Date("2026-09-10T00:00:00Z"))).toEqual({
      year: 2018,
      month: 13,
      day: 5,
    });
  });

  it("maps the end of leap year 2019: 11 Sep 2027 = 6 Pagume 2019, 12 Sep 2027 = 1 Meskerem 2020", () => {
    expect(ethiopianFromGregorian(new Date("2027-09-11T00:00:00Z"))).toEqual({
      year: 2019,
      month: 13,
      day: 6,
    });
    expect(ethiopianFromGregorian(new Date("2027-09-12T00:00:00Z"))).toEqual({
      year: 2020,
      month: 1,
      day: 1,
    });
  });
});

describe("isEthiopianLeapYear / ethiopianDaysInMonth", () => {
  it("treats years with (year+1) % 4 == 0 as leap years", () => {
    expect(isEthiopianLeapYear(2019)).toBe(true);
    expect(isEthiopianLeapYear(2015)).toBe(true);
    expect(isEthiopianLeapYear(2018)).toBe(false);
    expect(isEthiopianLeapYear(2020)).toBe(false);
  });

  it("gives Pagume 6 days in a leap year and 5 otherwise, 30 for other months", () => {
    expect(ethiopianDaysInMonth(2019, 13)).toBe(6);
    expect(ethiopianDaysInMonth(2018, 13)).toBe(5);
    expect(ethiopianDaysInMonth(2019, 1)).toBe(30);
  });
});

describe("gregorianFromEthiopian", () => {
  it("inverts the anchor dates", () => {
    expect(gregorianFromEthiopian(2019, 1, 1).toISOString()).toBe("2026-09-11T00:00:00.000Z");
    expect(gregorianFromEthiopian(2018, 13, 5).toISOString()).toBe("2026-09-10T00:00:00.000Z");
    expect(gregorianFromEthiopian(2019, 13, 6).toISOString()).toBe("2027-09-11T00:00:00.000Z");
  });

  it("rejects a 6th Pagume day in a non-leap year", () => {
    expect(() => gregorianFromEthiopian(2018, 13, 6)).toThrow();
    expect(() => gregorianFromEthiopian(2019, 14, 1)).toThrow();
  });

  it("round-trips 30 dates across the calendar", () => {
    const starts = [
      "2000-01-01",
      "2010-06-15",
      "2015-02-28",
      "2016-02-29",
      "2020-01-01",
      "2024-02-29",
      "2025-12-31",
      "2026-09-11",
      "2027-09-11",
      "2030-05-05",
    ];
    for (const start of starts) {
      const date = new Date(`${start}T00:00:00Z`);
      const eth = ethiopianFromGregorian(date);
      expect(gregorianFromEthiopian(eth.year, eth.month, eth.day).toISOString()).toBe(
        date.toISOString(),
      );
    }
    // Plus 20 more dates stepped through 2026, one every 18 days.
    for (let i = 0; i < 20; i += 1) {
      const date = new Date(Date.UTC(2026, 0, 1) + i * 18 * 24 * 60 * 60 * 1000);
      const eth = ethiopianFromGregorian(date);
      expect(gregorianFromEthiopian(eth.year, eth.month, eth.day).toISOString()).toBe(
        date.toISOString(),
      );
    }
  });
});

describe("month names", () => {
  it("lists all 13 months in English and Amharic", () => {
    expect(ETHIOPIAN_MONTHS_EN).toHaveLength(13);
    expect(ETHIOPIAN_MONTHS_EN[0]).toBe("Meskerem");
    expect(ETHIOPIAN_MONTHS_EN[12]).toBe("Pagume");
    expect(ETHIOPIAN_MONTHS_AM).toHaveLength(13);
    expect(ETHIOPIAN_MONTHS_AM[0]).toBe("መስከረም");
    expect(ETHIOPIAN_MONTHS_AM[12]).toBe("ጳጉሜ");
  });
});
