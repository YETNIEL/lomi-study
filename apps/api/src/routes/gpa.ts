/**
 * GPA routes (Phase 3), mounted under /api/v1/gpa. All require auth.
 * The grading scale is the UNVERIFIED placeholder (docs/RULES.md §12);
 * PUT /gpa/profile rejects any other scale key with 422.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  gpaCalculateSchema,
  gpaCourseSchema,
  gpaProfileSchema,
  targetGpaSchema,
} from "@lomi-study/shared";
import { unauthenticated } from "../errors.js";
import { requireAuth } from "../plugins/auth.js";
import { writeAuditLog } from "../services/audit.js";
import {
  calculateGpa,
  calculateStoredGpa,
  createCourse,
  deleteCourse,
  getOrCreateProfile,
  listCourses,
  solveTarget,
  toGpaCoursePublic,
  toGpaProfilePublic,
  updateCourse,
  updateProfile,
} from "../services/gpa.js";
import { parseBody, parseParams, parseQuery } from "./helpers.js";

const idParamsSchema = z.object({ id: z.string().trim().min(1).max(64) });

const coursesQuerySchema = z.object({
  semester: z.string().trim().min(1).max(40).optional(),
});

function requireUserId(request: { user?: { id: string } }): string {
  const userId = request.user?.id;
  if (!userId) throw unauthenticated();
  return userId;
}

export async function gpaRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get("/gpa/profile", { preHandler: [requireAuth] }, async (request) => {
    const profile = await getOrCreateProfile(fastify.db, requireUserId(request));
    return toGpaProfilePublic(profile);
  });

  fastify.put("/gpa/profile", { preHandler: [requireAuth] }, async (request) => {
    const input = parseBody(gpaProfileSchema, request.body);
    const profile = await updateProfile(fastify.db, requireUserId(request), input.gradingScaleKey);
    await writeAuditLog(fastify.db, {
      actorId: request.user?.id ?? null,
      action: "gpa.profile_update",
      entityType: "GpaProfile",
      entityId: profile.id,
      detail: { gradingScaleKey: profile.gradingScaleKey },
    });
    return toGpaProfilePublic(profile);
  });

  fastify.get("/gpa/courses", { preHandler: [requireAuth] }, async (request) => {
    const query = parseQuery(coursesQuerySchema, request.query);
    const courses = await listCourses(fastify.db, requireUserId(request), query.semester);
    return { courses: courses.map(toGpaCoursePublic), total: courses.length };
  });

  fastify.post("/gpa/courses", { preHandler: [requireAuth] }, async (request, reply) => {
    const input = parseBody(gpaCourseSchema, request.body);
    const course = await createCourse(fastify.db, requireUserId(request), {
      name: input.name,
      code: input.code,
      creditHours: input.creditHours,
      grade: input.grade,
      semester: input.semester,
      isPlanned: input.isPlanned,
      clientId: input.clientId,
    });
    await writeAuditLog(fastify.db, {
      actorId: request.user?.id ?? null,
      action: "gpa.course_create",
      entityType: "Course",
      entityId: course.id,
      detail: { name: course.name, semester: course.semester },
    });
    reply.status(201);
    return toGpaCoursePublic(course);
  });

  fastify.put("/gpa/courses/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    const input = parseBody(gpaCourseSchema, request.body);
    const course = await updateCourse(fastify.db, requireUserId(request), params.id, {
      name: input.name,
      code: input.code,
      creditHours: input.creditHours,
      grade: input.grade,
      semester: input.semester,
      isPlanned: input.isPlanned,
      clientId: input.clientId,
    });
    return toGpaCoursePublic(course);
  });

  fastify.delete("/gpa/courses/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    await deleteCourse(fastify.db, requireUserId(request), params.id);
    return { ok: true };
  });

  fastify.post("/gpa/calculate", { preHandler: [requireAuth] }, async (request) => {
    const input = parseBody(gpaCalculateSchema, request.body);
    // Pure math over the supplied courses; no DB write. When the caller
    // supplies no courses, calculate over their stored courses instead
    // (includePlanned then filters planned courses).
    if (input.courses.length === 0) {
      return calculateStoredGpa(fastify.db, requireUserId(request), input.includePlanned ?? true);
    }
    const profile = await getOrCreateProfile(fastify.db, requireUserId(request));
    return calculateGpa(input.courses, profile.gradingScaleKey, input.includePlanned ?? true);
  });

  fastify.post("/gpa/target", { preHandler: [requireAuth] }, async (request) => {
    const input = parseBody(targetGpaSchema, request.body);
    return solveTarget(
      input.currentGpa,
      input.earnedCredits,
      input.targetGpa,
      input.remainingCredits,
    );
  });
}
