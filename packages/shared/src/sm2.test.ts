import { describe, expect, it } from "vitest";
import { sm2Review } from "./sm2.js";

describe("sm2Review", () => {
  it("follows the canonical sequence for three perfect reviews", () => {
    const first = sm2Review(5, 2.5, 0, 0);
    expect(first).toEqual({ easeFactor: 2.6, intervalDays: 1, repetitions: 1, dueInDays: 1 });
    const second = sm2Review(5, first.easeFactor, first.intervalDays, first.repetitions);
    expect(second).toEqual({ easeFactor: 2.7, intervalDays: 6, repetitions: 2, dueInDays: 6 });
    const third = sm2Review(5, second.easeFactor, second.intervalDays, second.repetitions);
    expect(third).toEqual({ easeFactor: 2.8, intervalDays: 16, repetitions: 3, dueInDays: 16 });
  });

  it("resets repetitions and interval on a low quality", () => {
    const result = sm2Review(2, 2.7, 6, 2);
    expect(result.repetitions).toBe(0);
    expect(result.intervalDays).toBe(1);
    expect(result.easeFactor).toBeLessThan(2.7);
  });

  it("never drops the ease factor below 1.3", () => {
    let state = { easeFactor: 2.5, intervalDays: 0, repetitions: 0 };
    for (let i = 0; i < 10; i += 1) {
      const next = sm2Review(0, state.easeFactor, state.intervalDays, state.repetitions);
      state = next;
      expect(next.easeFactor).toBeGreaterThanOrEqual(1.3);
    }
    expect(state.easeFactor).toBe(1.3);
  });

  it("rejects out-of-range inputs", () => {
    expect(() => sm2Review(6, 2.5, 0, 0)).toThrow();
    expect(() => sm2Review(-1, 2.5, 0, 0)).toThrow();
    expect(() => sm2Review(2.5, 2.5, 0, 0)).toThrow();
    expect(() => sm2Review(5, 1.2, 0, 0)).toThrow();
  });
});
