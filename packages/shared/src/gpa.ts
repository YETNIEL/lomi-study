/**
 * GPA helpers (Phase 3).
 *
 * The only grading scale shipped is a GENERIC 4.0 placeholder, labelled
 * UNVERIFIED everywhere it appears (here, in API responses and in
 * docs/RULES.md §12). It is NOT AASTU's official scale and must never be
 * presented as such. Confirm the real scale with the registrar before any
 * other scale key is accepted.
 */

import type { TargetGpaResult } from "./types.js";

export type { TargetGpaResult };

export interface GradingScale {
  key: string;
  label: string;
  points: Readonly<Record<string, number>>;
}

export const GRADING_SCALES: Readonly<Record<string, GradingScale>> = {
  "aastu-placeholder": {
    key: "aastu-placeholder",
    label: "AASTU grading scale — UNVERIFIED, confirm with the registrar",
    points: { A: 4.0, B: 3.0, C: 2.0, D: 1.0, F: 0 },
  },
} as const;

export const GPA_FORMULA = "GPA = Σ(grade points × credit hours) / Σ(credit hours)";

/**
 * Grade points for one letter grade on one scale, or null when the grade
 * or the scale is not supported. Accepts "A".."F" case-insensitively
 * (with surrounding whitespace trimmed). Plus/minus grades such as
 * "A-" or "B+" are NOT supported by the placeholder scale and return null.
 */
export function gradePointsFor(grade: string | null | undefined, scaleKey: string): number | null {
  if (grade === null || grade === undefined) return null;
  const scale = GRADING_SCALES[scaleKey];
  if (!scale) return null;
  const normalised = grade.trim().toUpperCase();
  const points = scale.points[normalised];
  return typeof points === "number" ? points : null;
}

export interface GpaCourseInput {
  creditHours: number;
  grade: string | null | undefined;
}

export interface GpaResult {
  gpa: number | null;
  totalCredits: number;
  excludedCount: number;
  formula: string;
}

/**
 * Weighted GPA over graded courses. A course with a null grade, or a grade
 * the scale does not recognise, is excluded from BOTH the numerator and
 * the denominator and counted in `excludedCount`. Returns `gpa: null`
 * when no course contributes credits. The result is rounded to two
 * decimal places.
 */
export function computeGpa(courses: GpaCourseInput[], scaleKey = "aastu-placeholder"): GpaResult {
  let weightedSum = 0;
  let totalCredits = 0;
  let excludedCount = 0;
  for (const course of courses) {
    const points = gradePointsFor(course.grade, scaleKey);
    if (points === null || !(course.creditHours > 0)) {
      excludedCount += 1;
      continue;
    }
    weightedSum += points * course.creditHours;
    totalCredits += course.creditHours;
  }
  if (totalCredits === 0) {
    return { gpa: null, totalCredits: 0, excludedCount, formula: GPA_FORMULA };
  }
  return {
    gpa: Math.round((weightedSum / totalCredits) * 100) / 100,
    totalCredits,
    excludedCount,
    formula: GPA_FORMULA,
  };
}

/**
 * The average grade points per remaining credit hour needed to reach
 * `targetGpa`, given `currentGpa` over `earnedCredits`:
 *   required = (target × (earned + remaining) − current × earned) / remaining
 * Feasible iff 0 <= required <= 4.0. Returns `requiredAveragePoints: null`
 * when there are no remaining credits or the target is unreachable.
 * A negative required average means the target is already secured even
 * with zero further points, so it is reported as 0 and feasible.
 */
export function solveTargetGpa(
  currentGpa: number,
  earnedCredits: number,
  targetGpa: number,
  remainingCredits: number,
): TargetGpaResult {
  if (!(remainingCredits > 0)) {
    return {
      requiredAveragePoints: null,
      feasible: false,
      explanation: "There are no remaining credits, so the GPA cannot change.",
    };
  }
  const required =
    (targetGpa * (earnedCredits + remainingCredits) - currentGpa * earnedCredits) /
    remainingCredits;
  if (required > 4.0) {
    return {
      requiredAveragePoints: null,
      feasible: false,
      explanation:
        `Reaching a GPA of ${targetGpa.toFixed(2)} would need an average of ` +
        `${required.toFixed(2)} grade points per remaining credit hour, which is ` +
        `above the maximum of 4.00, so the target is not reachable.`,
    };
  }
  if (required <= 0) {
    return {
      requiredAveragePoints: 0,
      feasible: true,
      explanation:
        `Your current GPA of ${currentGpa.toFixed(2)} already secures a GPA of ` +
        `${targetGpa.toFixed(2)} even with no further grade points.`,
    };
  }
  const rounded = Math.round(required * 100) / 100;
  return {
    requiredAveragePoints: rounded,
    feasible: true,
    explanation:
      `You need an average of ${rounded.toFixed(2)} grade points per credit hour ` +
      `over your remaining ${remainingCredits} credits to reach a GPA of ${targetGpa.toFixed(2)}.`,
  };
}
