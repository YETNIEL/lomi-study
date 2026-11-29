/**
 * SM-2 spaced-repetition review (Phase 3), implemented exactly as
 * publicly documented by SuperMemo (SM-2 algorithm).
 *
 *   EF' = EF + (0.1 − (5 − q) × (0.08 + (5 − q) × 0.02))
 *   EF is floored at 1.3.
 *   If q < 3: repetitions reset to 0 and the interval is 1 day.
 *   If q >= 3: repetitions increments by 1; the interval is 1 day when
 *   the (pre-review) repetition count was 0, 6 days when it was 1, and
 *   round(previous interval × EF before this review) otherwise.
 *
 * The interval for repetition 3 and later uses the ease factor from
 * BEFORE this review (the EF in force when the previous interval was
 * set), which is the reading that reproduces the canonical sequence
 * q=5, EF 2.5 → interval 1, EF 2.6 → interval 6, EF 2.7 → interval
 * round(6 × 2.7) = 16, EF 2.8. The full formula is documented in
 * docs/RULES.md §12.
 */

export interface Sm2Input {
  quality: number;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
}

export interface Sm2Result {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  dueInDays: number;
}

export function sm2Review(
  quality: number,
  easeFactor: number,
  intervalDays: number,
  repetitions: number,
): Sm2Result {
  if (!Number.isInteger(quality) || quality < 0 || quality > 5) {
    throw new Error(`SM-2 quality must be an integer from 0 to 5, got ${quality}.`);
  }
  if (!(easeFactor >= 1.3)) {
    throw new Error(`SM-2 ease factor must be at least 1.3, got ${easeFactor}.`);
  }
  if (!(intervalDays >= 0)) {
    throw new Error(`SM-2 interval must be at least 0 days, got ${intervalDays}.`);
  }
  if (!Number.isInteger(repetitions) || repetitions < 0) {
    throw new Error(`SM-2 repetitions must be a non-negative integer, got ${repetitions}.`);
  }
  const updatedEaseFactor = Math.max(
    1.3,
    easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)),
  );
  let nextRepetitions: number;
  let nextIntervalDays: number;
  if (quality < 3) {
    nextRepetitions = 0;
    nextIntervalDays = 1;
  } else if (repetitions === 0) {
    nextRepetitions = 1;
    nextIntervalDays = 1;
  } else if (repetitions === 1) {
    nextRepetitions = 2;
    nextIntervalDays = 6;
  } else {
    nextRepetitions = repetitions + 1;
    nextIntervalDays = Math.round(intervalDays * easeFactor);
  }
  return {
    easeFactor: Math.round(updatedEaseFactor * 100) / 100,
    intervalDays: nextIntervalDays,
    repetitions: nextRepetitions,
    dueInDays: nextIntervalDays,
  };
}
