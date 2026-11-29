/**
 * SM-2 spaced-repetition maths — web adapter over @lomi-study/shared.
 *
 * The algorithm lives in one place only (packages/shared/src/sm2.ts,
 * exactly as publicly documented by SuperMemo; see docs/RULES.md §13).
 * This module keeps the web's reviewSm2 signature (state object in,
 * nextDueAt out) and clamps the quality into 0..5 before delegating;
 * the server is authoritative on POST /api/v1/cards/:id/review, this is
 * only the client-side preview of what the server computes.
 */
import { sm2Review } from "@lomi-study/shared";

export interface Sm2State {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
}

export interface Sm2Result extends Sm2State {
  nextDueAt: string;
}

export function reviewSm2(state: Sm2State, quality: number, now = new Date()): Sm2Result {
  const q = Math.max(0, Math.min(5, Math.round(quality)));
  const result = sm2Review(q, state.easeFactor, state.intervalDays, state.repetitions);
  const nextDueAt = new Date(now.getTime() + result.dueInDays * 86_400_000).toISOString();
  return { ...result, nextDueAt };
}

/** Button mapping shown in study mode: label + the SM-2 quality it sends. */
export const STUDY_GRADES = [
  { key: "again", quality: 0 },
  { key: "hard", quality: 2 },
  { key: "good", quality: 4 },
  { key: "easy", quality: 5 },
] as const;
