import { describe, expect, it } from "vitest";
import {
  buildVerifyUrl,
  eatDayKey,
  eatDayRange,
  eatIsoWeekKey,
  formatCertificateNumber,
  resolveFocusSettings,
} from "./utils.js";

describe("formatCertificateNumber", () => {
  it("zero-pads the sequence to 6 digits", () => {
    expect(formatCertificateNumber("AASTU-FW26", "CO", 1)).toBe("AASTU-FW26-CO-000001");
    expect(formatCertificateNumber("AASTU-FW26", "SU", 42)).toBe("AASTU-FW26-SU-000042");
    expect(formatCertificateNumber("AASTU-FW26", "VO", 999999)).toBe("AASTU-FW26-VO-999999");
  });

  it("rejects non-positive, non-integer and over-large sequences", () => {
    expect(() => formatCertificateNumber("AASTU-FW26", "CO", 0)).toThrow();
    expect(() => formatCertificateNumber("AASTU-FW26", "CO", -3)).toThrow();
    expect(() => formatCertificateNumber("AASTU-FW26", "CO", 1.5)).toThrow();
    expect(() => formatCertificateNumber("AASTU-FW26", "CO", 1000000)).toThrow();
  });
});

describe("buildVerifyUrl", () => {
  it("appends /verify/<token> to the app URL", () => {
    expect(buildVerifyUrl("https://lomi.example.com", "abc123")).toBe(
      "https://lomi.example.com/verify/abc123",
    );
  });

  it("strips trailing slashes from the app URL", () => {
    expect(buildVerifyUrl("https://lomi.example.com///", "abc123")).toBe(
      "https://lomi.example.com/verify/abc123",
    );
  });

  it("URL-encodes the token", () => {
    expect(buildVerifyUrl("https://lomi.example.com", "a/b c")).toBe(
      "https://lomi.example.com/verify/a%2Fb%20c",
    );
  });
});

describe("eatDayKey", () => {
  it("returns the Africa/Addis_Ababa calendar date (UTC+3)", () => {
    // 21:00 UTC is already the next day in Addis Ababa.
    expect(eatDayKey(new Date("2026-11-28T21:00:00Z"))).toBe("2026-11-29");
    expect(eatDayKey(new Date("2026-11-28T20:59:59Z"))).toBe("2026-11-28");
    expect(eatDayKey(new Date("2026-11-28T00:00:00Z"))).toBe("2026-11-28");
  });
});

describe("eatDayRange", () => {
  it("covers one EAT day in UTC (21:00Z to 21:00Z next day)", () => {
    const range = eatDayRange("2026-11-29");
    expect(range.startUtc.toISOString()).toBe("2026-11-28T21:00:00.000Z");
    expect(range.endUtc.toISOString()).toBe("2026-11-29T21:00:00.000Z");
  });

  it("rejects malformed day keys", () => {
    expect(() => eatDayRange("2026-13-01")).toThrow();
    expect(() => eatDayRange("28-11-2026")).toThrow();
  });
});

describe("eatIsoWeekKey", () => {
  it("returns the ISO week of the EAT date", () => {
    // 2026-11-29 (EAT) is a Sunday in ISO week 48 of 2026.
    expect(eatIsoWeekKey(new Date("2026-11-28T21:00:00Z"))).toBe("2026-W48");
    // 2026-01-01 (Thursday) is in week 1 of 2026.
    expect(eatIsoWeekKey(new Date("2026-01-01T00:00:00Z"))).toBe("2026-W01");
  });
});

describe("resolveFocusSettings", () => {
  it("fills missing fields with defaults and keeps valid ones", () => {
    expect(resolveFocusSettings(null)).toEqual({
      focusMinutes: 25,
      shortBreakMinutes: 5,
      longBreakMinutes: 15,
      cyclesBeforeLongBreak: 4,
      streakThresholdMinutes: 25,
    });
    expect(resolveFocusSettings({ focusMinutes: 50 })).toEqual({
      focusMinutes: 50,
      shortBreakMinutes: 5,
      longBreakMinutes: 15,
      cyclesBeforeLongBreak: 4,
      streakThresholdMinutes: 25,
    });
  });

  it("ignores non-integer or non-positive stored values", () => {
    expect(resolveFocusSettings({ focusMinutes: "50", streakThresholdMinutes: -3 })).toEqual({
      focusMinutes: 25,
      shortBreakMinutes: 5,
      longBreakMinutes: 15,
      cyclesBeforeLongBreak: 4,
      streakThresholdMinutes: 25,
    });
  });
});
