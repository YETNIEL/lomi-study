/**
 * Client-side GPA maths.
 *
 * The authoritative calculation lives on the server
 * (POST /api/v1/gpa/calculate), but the what-if toggle and the target
 * solver need instant local answers. The weighted-GPA formula and the
 * placeholder scale come from @lomi-study/shared (the single source of
 * truth, same code the server runs), so the client preview can never
 * drift from the server. Only the target solver's presentation differs
 * deliberately: it keeps the RAW required average even when the target
 * is infeasible (the UI shows "you would need 15.30 points"), while
 * the shared solveTargetGpa returns null in that case.
 */
import {
  GPA_FORMULA as SHARED_GPA_FORMULA,
  computeGpa as sharedComputeGpa,
  gradePointsFor,
} from "@lomi-study/shared";
import { GRADE_POINTS, type GradeLetter, type GpaCoursePublic } from "./types";

export const GPA_FORMULA = SHARED_GPA_FORMULA;

export interface GpaSummary {
  gpa: number | null;
  totalCredits: number;
  excludedCount: number;
}

export function gradePoints(grade: GradeLetter): number {
  return gradePointsFor(grade, "aastu-placeholder") ?? GRADE_POINTS[grade];
}

/** GPA over the given courses. Ungraded courses are excluded and counted. */
export function computeGpa(
  courses: Array<Pick<GpaCoursePublic, "creditHours" | "grade">>,
): GpaSummary {
  const { gpa, totalCredits, excludedCount } = sharedComputeGpa(
    courses.map((c) => ({ creditHours: c.creditHours, grade: c.grade ?? null })),
  );
  return { gpa, totalCredits, excludedCount };
}

/** Group courses by semester, preserving first-seen order. */
export function groupBySemester(
  courses: GpaCoursePublic[],
): Array<{ semester: string; courses: GpaCoursePublic[] }> {
  const groups = new Map<string, GpaCoursePublic[]>();
  for (const course of courses) {
    const list = groups.get(course.semester) ?? [];
    list.push(course);
    groups.set(course.semester, list);
  }
  return [...groups.entries()].map(([semester, list]) => ({ semester, courses: list }));
}

export interface TargetSolverInput {
  currentGpa: number;
  earnedCredits: number;
  targetGpa: number;
  remainingCredits: number;
}

export interface TargetSolverResult {
  requiredAveragePoints: number | null;
  feasible: boolean;
  /** Letter grades on the placeholder scale that meet the requirement. */
  achievingGrades: GradeLetter[];
}

/**
 * Required average grade points over the remaining credits to reach the
 * target GPA: required = (target × (earned + remaining) − current × earned)
 * / remaining. Feasible when 0 ≤ required ≤ 4.0. Unlike the shared
 * solver, the raw required value is kept when infeasible so the UI can
 * show how far off the target is.
 */
export function solveTarget(input: TargetSolverInput): TargetSolverResult {
  const { currentGpa, earnedCredits, targetGpa, remainingCredits } = input;
  if (remainingCredits <= 0) {
    return { requiredAveragePoints: null, feasible: false, achievingGrades: [] };
  }
  const required =
    (targetGpa * (earnedCredits + remainingCredits) - currentGpa * earnedCredits) /
    remainingCredits;
  const feasible = required >= 0 && required <= 4.0;
  const achievingGrades: GradeLetter[] = (Object.keys(GRADE_POINTS) as GradeLetter[]).filter(
    (letter) => GRADE_POINTS[letter] >= required,
  );
  return {
    requiredAveragePoints: Number.isFinite(required) ? required : null,
    feasible,
    achievingGrades: feasible ? achievingGrades : [],
  };
}

export function validateTargetInput(input: TargetSolverInput): string | null {
  if (input.currentGpa < 0 || input.currentGpa > 4) return "currentGpa";
  if (input.targetGpa < 0 || input.targetGpa > 4) return "targetGpa";
  if (input.earnedCredits < 0) return "earnedCredits";
  if (input.remainingCredits <= 0) return "remainingCredits";
  return null;
}
