import { describe, expect, it } from "vitest";
import { computeGpa, groupBySemester, solveTarget, validateTargetInput } from "./gpaMath";
import type { GpaCoursePublic } from "./types";

function course(partial: Partial<GpaCoursePublic> & { name: string }): GpaCoursePublic {
  const { name, ...rest } = partial;
  return {
    id: name,
    name,
    creditHours: 3,
    semester: "2026/27 S1",
    isPlanned: false,
    createdAt: "2026-11-28T00:00:00.000Z",
    updatedAt: "2026-11-28T00:00:00.000Z",
    ...rest,
  };
}

describe("computeGpa", () => {
  it("weights grade points by credit hours", () => {
    const summary = computeGpa([
      course({ name: "A-course", grade: "A", creditHours: 3 }),
      course({ name: "B-course", grade: "B", creditHours: 3 }),
    ]);
    expect(summary.gpa).toBeCloseTo(3.5);
    expect(summary.totalCredits).toBe(6);
    expect(summary.excludedCount).toBe(0);
  });

  it("excludes ungraded courses and counts them", () => {
    const summary = computeGpa([
      course({ name: "Graded", grade: "A", creditHours: 3 }),
      course({ name: "Ungraded", grade: undefined, creditHours: 3 }),
    ]);
    expect(summary.gpa).toBeCloseTo(4);
    expect(summary.totalCredits).toBe(3);
    expect(summary.excludedCount).toBe(1);
  });

  it("returns null GPA with no graded courses", () => {
    expect(computeGpa([]).gpa).toBeNull();
    expect(computeGpa([course({ name: "Ungraded", grade: undefined })]).gpa).toBeNull();
  });

  it("what-if toggling planned courses changes the displayed GPA", () => {
    const all = [
      course({ name: "Discrete", grade: "A", creditHours: 3 }),
      course({ name: "Programming", grade: "B", creditHours: 3 }),
      course({ name: "History", grade: "A", creditHours: 3, isPlanned: true }),
    ];
    const withoutPlanned = computeGpa(all.filter((c) => !c.isPlanned));
    const withPlanned = computeGpa(all);
    expect(withoutPlanned.gpa).toBeCloseTo(3.5);
    expect(withPlanned.gpa).toBeCloseTo(11 / 3);
    expect(withPlanned.gpa).not.toBeCloseTo(withoutPlanned.gpa ?? 0);
  });
});

describe("groupBySemester", () => {
  it("groups courses and shows a per-semester GPA", () => {
    const groups = groupBySemester([
      course({ name: "One", grade: "A", semester: "S1" }),
      course({ name: "Two", grade: "C", semester: "S2" }),
      course({ name: "Three", grade: "B", semester: "S1" }),
    ]);
    expect(groups.map((g) => g.semester)).toEqual(["S1", "S2"]);
    expect(computeGpa(groups[0]?.courses ?? []).gpa).toBeCloseTo(3.5);
    expect(computeGpa(groups[1]?.courses ?? []).gpa).toBeCloseTo(2);
  });
});

describe("solveTarget", () => {
  it("computes the required average and the achieving letter grades", () => {
    const result = solveTarget({
      currentGpa: 3.0,
      earnedCredits: 30,
      targetGpa: 3.5,
      remainingCredits: 30,
    });
    expect(result.requiredAveragePoints).toBeCloseTo(4.0);
    expect(result.feasible).toBe(true);
    expect(result.achievingGrades).toEqual(["A"]);
  });

  it("reports infeasible targets with no achieving grades", () => {
    const result = solveTarget({
      currentGpa: 2.0,
      earnedCredits: 60,
      targetGpa: 3.9,
      remainingCredits: 10,
    });
    expect(result.feasible).toBe(false);
    expect(result.achievingGrades).toEqual([]);
    expect(result.requiredAveragePoints).toBeGreaterThan(4);
  });

  it("returns null when there are no remaining credits", () => {
    const result = solveTarget({
      currentGpa: 3.0,
      earnedCredits: 30,
      targetGpa: 3.5,
      remainingCredits: 0,
    });
    expect(result.requiredAveragePoints).toBeNull();
    expect(result.feasible).toBe(false);
  });
});

describe("validateTargetInput", () => {
  it("rejects GPAs outside 0–4 and non-positive remaining credits", () => {
    expect(
      validateTargetInput({ currentGpa: 5, earnedCredits: 10, targetGpa: 3, remainingCredits: 10 }),
    ).toBe("currentGpa");
    expect(
      validateTargetInput({ currentGpa: 3, earnedCredits: 10, targetGpa: 3, remainingCredits: 0 }),
    ).toBe("remainingCredits");
    expect(
      validateTargetInput({ currentGpa: 3, earnedCredits: -1, targetGpa: 3, remainingCredits: 10 }),
    ).toBe("earnedCredits");
    expect(
      validateTargetInput({ currentGpa: 3, earnedCredits: 10, targetGpa: 3, remainingCredits: 10 }),
    ).toBeNull();
  });
});
