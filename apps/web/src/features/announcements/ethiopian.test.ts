import { describe, expect, it } from "vitest";
import { ethiopianToGregorian, formatEthiopian, gregorianToEthiopian } from "./ethiopian";

describe("gregorianToEthiopian", () => {
  it("converts the anchor date: 11 Sep 2026 is 1 Meskerem 2019", () => {
    const eth = gregorianToEthiopian(new Date(2026, 8, 11));
    expect(eth).toEqual({ year: 2019, month: 1, day: 1, monthName: "Meskerem" });
    expect(formatEthiopian(eth)).toBe("1 Meskerem 2019");
  });

  it("converts the day before the anchor: 10 Sep 2026 is 5 Pagume 2018", () => {
    const eth = gregorianToEthiopian(new Date(2026, 8, 10));
    expect(eth).toEqual({ year: 2018, month: 13, day: 5, monthName: "Pagume" });
  });

  it("walks across months: 1 Jan 2027 is 23 Tahsas 2019", () => {
    const eth = gregorianToEthiopian(new Date(2027, 0, 1));
    expect(eth).toEqual({ year: 2019, month: 4, day: 23, monthName: "Tahsas" });
  });

  it("handles the Ethiopian leap year: 11 Sep 2027 is 6 Pagume 2019, New Year 2020 is 12 Sep 2027", () => {
    const lastDay = gregorianToEthiopian(new Date(2027, 8, 11));
    expect(lastDay).toEqual({ year: 2019, month: 13, day: 6, monthName: "Pagume" });
    const newYear = gregorianToEthiopian(new Date(2027, 8, 12));
    expect(newYear).toEqual({ year: 2020, month: 1, day: 1, monthName: "Meskerem" });
  });
});

describe("ethiopianToGregorian round-trip", () => {
  it("returns the anchor Gregorian date for 1 Meskerem 2019", () => {
    const date = ethiopianToGregorian({ year: 2019, month: 1, day: 1 });
    expect(date.getUTCFullYear()).toBe(2026);
    expect(date.getUTCMonth()).toBe(8);
    expect(date.getUTCDate()).toBe(11);
  });

  it("round-trips a date after the anchor", () => {
    const eth = gregorianToEthiopian(new Date(2027, 2, 15));
    const back = ethiopianToGregorian(eth);
    expect(back.getUTCFullYear()).toBe(2027);
    expect(back.getUTCMonth()).toBe(2);
    expect(back.getUTCDate()).toBe(15);
  });
});
