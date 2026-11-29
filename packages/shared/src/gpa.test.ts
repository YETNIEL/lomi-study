import { describe, expect, it } from "vitest";
import { GRADING_SCALES, computeGpa, gradePointsFor, solveTargetGpa } from "./gpa.js";

describe("gradePointsFor", () => {
  it("maps A..F on the placeholder scale, case-insensitively", () => {
    expect(gradePointsFor("A", "aastu-placeholder")).toBe(4.0);
    expect(gradePointsFor("b", "aastu-placeholder")).toBe(3.0);
    expect(gradePointsFor("C", "aastu-placeholder")).toBe(2.0);
    expect(gradePointsFor("d", "aastu-placeholder")).toBe(1.0);
    expect(gradePointsFor("F", "aastu-placeholder")).toBe(0);
  });

  it("returns null for plus/minus grades, null grades and unknown scales", () => {
    expect(gradePointsFor("A-", "aastu-placeholder")).toBeNull();
    expect(gradePointsFor("B+", "aastu-placeholder")).toBeNull();
    expect(gradePointsFor(null, "aastu-placeholder")).toBeNull();
    expect(gradePointsFor("A", "no-such-scale")).toBeNull();
  });

  it("labels the placeholder scale UNVERIFIED", () => {
    expect(GRADING_SCALES["aastu-placeholder"]?.label).toContain("UNVERIFIED");
  });
});

describe("computeGpa", () => {
  it("computes the weighted GPA: A×3 + B×4 + C×2 = 28/9 = 3.11", () => {
    const result = computeGpa([
      { creditHours: 3, grade: "A" },
      { creditHours: 4, grade: "B" },
      { creditHours: 2, grade: "C" },
    ]);
    expect(result.gpa).toBe(3.11);
    expect(result.totalCredits).toBe(9);
    expect(result.excludedCount).toBe(0);
    expect(result.formula).toBe("GPA = Σ(grade points × credit hours) / Σ(credit hours)");
  });

  it("excludes ungraded and unrecognised grades from numerator and denominator", () => {
    const result = computeGpa([
      { creditHours: 3, grade: "A" },
      { creditHours: 4, grade: null },
      { creditHours: 2, grade: "A-" },
    ]);
    expect(result.gpa).toBe(4);
    expect(result.totalCredits).toBe(3);
    expect(result.excludedCount).toBe(2);
  });

  it("returns null GPA when nothing is graded", () => {
    expect(computeGpa([{ creditHours: 3, grade: null }]).gpa).toBeNull();
    expect(computeGpa([]).gpa).toBeNull();
  });
});

describe("solveTargetGpa", () => {
  it("reports infeasible when the required average exceeds 4.0", () => {
    // (3.5*45 - 3.0*30)/15 = 4.5
    const result = solveTargetGpa(3.0, 30, 3.5, 15);
    expect(result.requiredAveragePoints).toBeNull();
    expect(result.feasible).toBe(false);
    expect(result.explanation).toContain("not reachable");
  });

  it("solves a feasible target", () => {
    // (3.5*45 - 3.0*30)/15... feasible case: current 3.0, 30cr, target 3.2, 30cr remaining
    // (3.2*60 - 3.0*30)/30 = (192-90)/30 = 3.4
    const result = solveTargetGpa(3.0, 30, 3.2, 30);
    expect(result.requiredAveragePoints).toBe(3.4);
    expect(result.feasible).toBe(true);
  });

  it("returns null when there are no remaining credits", () => {
    const result = solveTargetGpa(3.0, 30, 3.5, 0);
    expect(result.requiredAveragePoints).toBeNull();
    expect(result.feasible).toBe(false);
  });
});
