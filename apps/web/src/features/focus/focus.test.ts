/**
 * Focus Suite pure-logic tests: wall-clock timer math, cycle logic,
 * pause/resume deadline arithmetic and settings validation.
 */
import { describe, expect, it } from "vitest";
import {
  formatRemaining,
  nextKindAfterBreak,
  nextKindAfterFocus,
  plannedMinutesFor,
  remainingMs,
  validateSettings,
  DEFAULT_SETTINGS,
} from "./types";

describe("remainingMs (wall-clock timer math, no tick counting)", () => {
  it("returns endAt minus now", () => {
    expect(remainingMs(1_000_000, 999_000)).toBe(1_000);
  });

  it("clamps at zero once the deadline has passed", () => {
    expect(remainingMs(1_000, 2_000)).toBe(0);
  });

  it("a simulated 25-minute background gap lands exactly on zero", () => {
    const start = 1_700_000_000_000;
    const endAt = start + 25 * 60_000;
    // No ticks were processed in between; the wall clock alone decides.
    expect(remainingMs(endAt, start + 24 * 60_000)).toBe(60_000);
    expect(remainingMs(endAt, start + 25 * 60_000)).toBe(0);
    expect(remainingMs(endAt, start + 40 * 60_000)).toBe(0);
  });
});

describe("formatRemaining", () => {
  it("formats minutes and zero-padded seconds", () => {
    expect(formatRemaining(25 * 60_000)).toBe("25:00");
    expect(formatRemaining(90_000)).toBe("1:30");
    expect(formatRemaining(5_000)).toBe("0:05");
    expect(formatRemaining(0)).toBe("0:00");
  });
});

describe("cycle logic", () => {
  it("after 4 focus sessions the next break is LONG_BREAK", () => {
    expect(nextKindAfterFocus(1, 4)).toBe("SHORT_BREAK");
    expect(nextKindAfterFocus(2, 4)).toBe("SHORT_BREAK");
    expect(nextKindAfterFocus(3, 4)).toBe("SHORT_BREAK");
    expect(nextKindAfterFocus(4, 4)).toBe("LONG_BREAK");
    expect(nextKindAfterFocus(8, 4)).toBe("LONG_BREAK");
  });

  it("after a break the next session is always FOCUS", () => {
    expect(nextKindAfterBreak()).toBe("FOCUS");
  });

  it("respects a custom cyclesBeforeLongBreak", () => {
    expect(nextKindAfterFocus(2, 2)).toBe("LONG_BREAK");
    expect(nextKindAfterFocus(1, 2)).toBe("SHORT_BREAK");
    expect(nextKindAfterFocus(3, 3)).toBe("LONG_BREAK");
    expect(nextKindAfterFocus(2, 3)).toBe("SHORT_BREAK");
  });

  it("planned minutes come from settings per kind", () => {
    expect(plannedMinutesFor("FOCUS", DEFAULT_SETTINGS)).toBe(25);
    expect(plannedMinutesFor("SHORT_BREAK", DEFAULT_SETTINGS)).toBe(5);
    expect(plannedMinutesFor("LONG_BREAK", DEFAULT_SETTINGS)).toBe(15);
  });
});

describe("pause/resume deadline arithmetic", () => {
  it("pausing freezes the remainder and resuming builds a fresh endAt from it", () => {
    const endAt = 25 * 60_000; // session started at t=0, 25 minutes planned
    const pauseAt = 60_000; // 60 s into the session
    const frozen = remainingMs(endAt, pauseAt);
    expect(frozen).toBe(25 * 60_000 - 60_000);
    // 10 minutes pass while paused; the frozen remainder must not shrink.
    const resumeAt = pauseAt + 10 * 60_000;
    expect(remainingMs(endAt, resumeAt)).toBeLessThan(frozen);
    const newEndAt = resumeAt + frozen;
    expect(remainingMs(newEndAt, resumeAt)).toBe(frozen);
    expect(remainingMs(newEndAt, resumeAt + frozen)).toBe(0);
  });
});

describe("validateSettings", () => {
  it("accepts the defaults", () => {
    expect(validateSettings(DEFAULT_SETTINGS).valid).toBe(true);
  });

  it("rejects out-of-range values with one error per bad field", () => {
    const result = validateSettings({
      focusMinutes: 0,
      shortBreakMinutes: 61,
      longBreakMinutes: 15,
      cyclesBeforeLongBreak: 9,
      streakThresholdMinutes: 241,
    });
    expect(result.valid).toBe(false);
    expect(result.errors.focusMinutes).toBe("focus.invalidFocus");
    expect(result.errors.shortBreakMinutes).toBe("focus.invalidShortBreak");
    expect(result.errors.longBreakMinutes).toBeUndefined();
    expect(result.errors.cyclesBeforeLongBreak).toBe("focus.invalidCycles");
    expect(result.errors.streakThresholdMinutes).toBe("focus.invalidThreshold");
  });

  it("rejects non-integers", () => {
    const result = validateSettings({ ...DEFAULT_SETTINGS, focusMinutes: 25.5 });
    expect(result.valid).toBe(false);
  });
});
