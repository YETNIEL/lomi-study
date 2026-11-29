import { describe, expect, it } from "vitest";
import { reviewSm2 } from "./sm2";

describe("reviewSm2", () => {
  it("a failed recall (quality < 3) resets repetitions and sets a 1-day interval", () => {
    const result = reviewSm2({ easeFactor: 2.5, intervalDays: 6, repetitions: 2 }, 0);
    expect(result.repetitions).toBe(0);
    expect(result.intervalDays).toBe(1);
    expect(result.easeFactor).toBeGreaterThanOrEqual(1.3);
  });

  it("the first pass sets a 1-day interval, the second pass 6 days", () => {
    const first = reviewSm2({ easeFactor: 2.5, intervalDays: 0, repetitions: 0 }, 4);
    expect(first.repetitions).toBe(1);
    expect(first.intervalDays).toBe(1);
    const second = reviewSm2(first, 4);
    expect(second.repetitions).toBe(2);
    expect(second.intervalDays).toBe(6);
  });

  it("later passes multiply the interval by the ease factor in force before the review (6 × 2.5 = 15)", () => {
    const result = reviewSm2({ easeFactor: 2.5, intervalDays: 6, repetitions: 2 }, 5);
    expect(result.repetitions).toBe(3);
    expect(result.intervalDays).toBe(15);
  });

  it("the ease factor never drops below 1.3", () => {
    const result = reviewSm2({ easeFactor: 1.3, intervalDays: 1, repetitions: 0 }, 0);
    expect(result.easeFactor).toBe(1.3);
  });
});
