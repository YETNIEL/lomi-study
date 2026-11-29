/**
 * GPA service (Phase 3).
 *
 * The grading scale is a GENERIC 4.0 placeholder, labelled UNVERIFIED
 * everywhere (shared GRADING_SCALES, API responses, docs/RULES.md §12).
 * It is NOT AASTU's official scale. Only the "aastu-placeholder" key is
 * accepted; any other gradingScaleKey is rejected with 422.
 */
import { ApiError, notFound } from "../errors.js";
import {
  GRADING_SCALES,
  computeGpa,
  solveTargetGpa,
  type GpaCalculationResult,
  type GpaCoursePublic,
  type GpaProfilePublic,
  type TargetGpaResult,
} from "@lomi-study/shared";
import type { Course, GpaProfile, PrismaClient } from "@prisma/client";
import { Prisma } from "@prisma/client";

export const GPA_SCALE_KEY = "aastu-placeholder";

export function gradingScaleLabel(scaleKey: string): string {
  const scale = GRADING_SCALES[scaleKey];
  if (!scale) throw new ApiError(422, "UNSUPPORTED_GRADING_SCALE", "Unknown grading scale.");
  return scale.label;
}

export function toGpaProfilePublic(profile: GpaProfile): GpaProfilePublic {
  return {
    id: profile.id,
    userId: profile.userId,
    gradingScaleKey: profile.gradingScaleKey,
    gradingScaleLabel: gradingScaleLabel(profile.gradingScaleKey),
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
  };
}

export function toGpaCoursePublic(course: Course): GpaCoursePublic {
  return {
    id: course.id,
    name: course.name,
    code: course.code,
    creditHours: course.creditHours,
    grade: course.grade,
    semester: course.semester,
    isPlanned: course.isPlanned,
    clientId: course.clientId,
    createdAt: course.createdAt.toISOString(),
    updatedAt: course.updatedAt.toISOString(),
  };
}

/** Get the caller's profile, creating it (placeholder scale) on first read. */
export async function getOrCreateProfile(db: PrismaClient, userId: string): Promise<GpaProfile> {
  // Upsert, not find-then-create: the GPA page fires profile + courses in
  // parallel (and StrictMode double-invokes), so two creates can race.
  // Note Prisma's upsert is itself a read-then-write, so under real
  // concurrency two upserts can still collide with P2002 on userId — the
  // loser's INSERT only fails once the winner has committed, so the row
  // is visible by the time we catch, and a re-read returns it.
  try {
    return await db.gpaProfile.upsert({
      where: { userId },
      create: { userId, gradingScaleKey: GPA_SCALE_KEY },
      update: {},
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await db.gpaProfile.findUnique({ where: { userId } });
      if (existing) return existing;
    }
    throw error;
  }
}

export async function updateProfile(
  db: PrismaClient,
  userId: string,
  gradingScaleKey: string,
): Promise<GpaProfile> {
  if (gradingScaleKey !== GPA_SCALE_KEY) {
    throw new ApiError(
      422,
      "UNSUPPORTED_GRADING_SCALE",
      `Grading scale "${gradingScaleKey}" is not supported. Only "${GPA_SCALE_KEY}" ` +
        "(UNVERIFIED placeholder — confirm with the registrar) is accepted for now.",
    );
  }
  const profile = await getOrCreateProfile(db, userId);
  return db.gpaProfile.update({
    where: { id: profile.id },
    data: { gradingScaleKey },
  });
}

export async function listCourses(
  db: PrismaClient,
  userId: string,
  semester?: string,
): Promise<Course[]> {
  const profile = await getOrCreateProfile(db, userId);
  return db.course.findMany({
    where: { profileId: profile.id, ...(semester ? { semester } : {}) },
    orderBy: [{ semester: "asc" }, { createdAt: "asc" }],
  });
}

export interface CourseInput {
  name: string;
  code?: string;
  creditHours: number;
  grade?: string;
  semester: string;
  isPlanned: boolean;
  clientId?: string;
}

export async function createCourse(
  db: PrismaClient,
  userId: string,
  input: CourseInput,
): Promise<Course> {
  const profile = await getOrCreateProfile(db, userId);
  return db.course.create({
    data: {
      profileId: profile.id,
      name: input.name,
      code: input.code ?? null,
      creditHours: input.creditHours,
      grade: input.grade ?? null,
      semester: input.semester,
      isPlanned: input.isPlanned,
      clientId: input.clientId ?? null,
    },
  });
}

async function getOwnedCourse(db: PrismaClient, userId: string, courseId: string): Promise<Course> {
  const profile = await db.gpaProfile.findUnique({ where: { userId } });
  const course = profile
    ? await db.course.findFirst({ where: { id: courseId, profileId: profile.id } })
    : null;
  // 404 for other users' courses too: never reveal that the id exists.
  if (!course) throw notFound(`No course with id "${courseId}".`);
  return course;
}

export async function updateCourse(
  db: PrismaClient,
  userId: string,
  courseId: string,
  input: CourseInput,
): Promise<Course> {
  const course = await getOwnedCourse(db, userId, courseId);
  return db.course.update({
    where: { id: course.id },
    data: {
      name: input.name,
      code: input.code ?? null,
      creditHours: input.creditHours,
      grade: input.grade ?? null,
      semester: input.semester,
      isPlanned: input.isPlanned,
      ...(input.clientId !== undefined ? { clientId: input.clientId } : {}),
    },
  });
}

export async function deleteCourse(
  db: PrismaClient,
  userId: string,
  courseId: string,
): Promise<void> {
  const course = await getOwnedCourse(db, userId, courseId);
  await db.$transaction(async (tx) => {
    await tx.course.delete({ where: { id: course.id } });
    if (course.clientId) {
      await tx.syncTombstone.upsert({
        where: {
          userId_entityType_clientId: {
            userId,
            entityType: "course",
            clientId: course.clientId,
          },
        },
        create: { userId, entityType: "course", clientId: course.clientId },
        update: { deletedAt: new Date() },
      });
    }
  });
}

/** Pure calculation over supplied courses (no DB write). */
export function calculateGpa(
  courses: Array<{
    creditHours: number;
    grade?: string | null;
    isPlanned?: boolean;
  }>,
  scaleKey: string,
  includePlanned = true,
): GpaCalculationResult {
  const label = gradingScaleLabel(scaleKey);
  const selected = includePlanned ? courses : courses.filter((c) => !c.isPlanned);
  const result = computeGpa(
    selected.map((c) => ({ creditHours: c.creditHours, grade: c.grade ?? null })),
    scaleKey,
  );
  return {
    gpa: result.gpa,
    totalCredits: result.totalCredits,
    excludedCount: result.excludedCount,
    formula: result.formula,
    gradingScaleLabel: label,
  };
}

/** Calculate over the caller's stored courses (optionally excluding planned ones). */
export async function calculateStoredGpa(
  db: PrismaClient,
  userId: string,
  includePlanned: boolean,
): Promise<GpaCalculationResult> {
  const profile = await getOrCreateProfile(db, userId);
  const courses = await db.course.findMany({ where: { profileId: profile.id } });
  const selected = includePlanned ? courses : courses.filter((c) => !c.isPlanned);
  return calculateGpa(
    selected.map((c) => ({ creditHours: c.creditHours, grade: c.grade })),
    profile.gradingScaleKey,
    true,
  );
}

export function solveTarget(
  currentGpa: number,
  earnedCredits: number,
  targetGpa: number,
  remainingCredits: number,
): TargetGpaResult {
  return solveTargetGpa(currentGpa, earnedCredits, targetGpa, remainingCredits);
}
