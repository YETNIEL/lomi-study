/**
 * GPA feature — local types matching the Phase 3 API contract.
 *
 * The grading-scale points are derived from the shared package
 * (packages/shared/src/gpa.ts), the single source of truth, so the
 * client can never drift from the server's placeholder scale. The
 * scale itself is UNVERIFIED — confirm with the registrar.
 */
import { GRADING_SCALES } from "@lomi-study/shared";

export type GradeLetter = "A" | "B" | "C" | "D" | "F";

export const GRADE_LETTERS: GradeLetter[] = ["A", "B", "C", "D", "F"];

/** Placeholder scale points — UNVERIFIED, confirm with the registrar. */
function loadGradePoints(): Record<GradeLetter, number> {
  const scale = GRADING_SCALES["aastu-placeholder"];
  if (!scale) {
    throw new Error("Missing grading scale: aastu-placeholder.");
  }
  const points = {} as Record<GradeLetter, number>;
  for (const letter of GRADE_LETTERS) {
    const value = scale.points[letter];
    if (typeof value !== "number") {
      throw new Error(`Missing grade points for ${letter} on the placeholder scale.`);
    }
    points[letter] = value;
  }
  return points;
}
export const GRADE_POINTS: Record<GradeLetter, number> = loadGradePoints();

export const GRADING_SCALE_KEY = "aastu-placeholder";

export interface GpaCoursePublic {
  id: string;
  name: string;
  code?: string;
  creditHours: number;
  grade?: GradeLetter;
  semester: string;
  isPlanned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GpaProfilePublic {
  id: string;
  gradingScaleKey: string;
  courses?: GpaCoursePublic[];
}

export interface GpaCalculateResult {
  gpa: number | null;
  totalCredits: number;
  excludedCount: number;
  formula: string;
}

export interface GpaTargetResult {
  requiredAveragePoints: number | null;
  feasible: boolean;
  explanation: string;
}

export interface GpaCourseInput {
  name: string;
  code?: string;
  creditHours: number;
  grade?: GradeLetter;
  semester: string;
  isPlanned: boolean;
}

/** A course as held locally in Dexie, with its sync state. */
export interface LocalGpaCourse extends GpaCoursePublic {
  pendingSync: boolean;
}
