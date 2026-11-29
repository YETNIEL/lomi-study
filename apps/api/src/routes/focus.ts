/**
 * Focus Suite routes (Phase 2), mounted under /api/v1/focus.
 *
 * Every route requires auth (a session cookie) except none here — the
 * leaderboard is opt-in only and is not public. All inputs are validated
 * with the shared Zod schemas; the service layer enforces the anti-cheat
 * rules in docs/RULES.md §11 (one ACTIVE session, server timestamps,
 * plausibility caps, start rate limit).
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  completeFocusSessionSchema,
  createFocusGroupSchema,
  focusSettingsSchema,
  joinFocusGroupSchema,
  startFocusSessionSchema,
  updateLeaderboardProfileSchema,
  type LeaderboardPeriod,
} from "@lomi-study/shared";
import { unauthenticated } from "../errors.js";
import { requireAdmin, requireAuth } from "../plugins/auth.js";
import { parseBody, parseParams, parseQuery } from "./helpers.js";
import {
  abandonSession,
  completeSession,
  createFocusGroup,
  getFocusSettings,
  getLeaderboard,
  getStreak,
  joinFocusGroup,
  leaveFocusGroup,
  listMyGroups,
  listMySessions,
  pauseSession,
  recomputeAllLeaderboards,
  resumeSession,
  startSession,
  updateFocusSettings,
  updateLeaderboardProfile,
} from "../services/focus.js";

const idParamsSchema = z.object({ id: z.string().trim().min(1).max(64) });

const mySessionsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const leaderboardQuerySchema = z.object({
  period: z.enum(["weekly", "all_time"]).default("weekly"),
  groupId: z.string().trim().min(1).max(64).optional(),
});

function requireUserId(request: { user?: { id: string } }): string {
  const userId = request.user?.id;
  if (!userId) throw unauthenticated();
  return userId;
}

export async function focusRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.post("/focus/sessions/start", { preHandler: [requireAuth] }, async (request, reply) => {
    const input = parseBody(startFocusSessionSchema, request.body ?? {});
    const session = await startSession(fastify.db, requireUserId(request), input);
    reply.status(201);
    return session;
  });

  fastify.post("/focus/sessions/:id/complete", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    const input = parseBody(completeFocusSessionSchema, request.body ?? {});
    return completeSession(fastify.db, requireUserId(request), params.id, input);
  });

  fastify.post("/focus/sessions/:id/pause", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    return pauseSession(fastify.db, requireUserId(request), params.id);
  });

  fastify.post("/focus/sessions/:id/resume", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    return resumeSession(fastify.db, requireUserId(request), params.id);
  });

  fastify.post("/focus/sessions/:id/abandon", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    return abandonSession(fastify.db, requireUserId(request), params.id);
  });

  fastify.get("/focus/sessions/me", { preHandler: [requireAuth] }, async (request) => {
    const query = parseQuery(mySessionsQuerySchema, request.query);
    return listMySessions(fastify.db, requireUserId(request), query.limit);
  });

  fastify.get("/focus/streak/me", { preHandler: [requireAuth] }, async (request) => {
    return getStreak(fastify.db, requireUserId(request));
  });

  fastify.get("/focus/leaderboard", { preHandler: [requireAuth] }, async (request) => {
    const query = parseQuery(leaderboardQuerySchema, request.query);
    const period: LeaderboardPeriod = query.period === "all_time" ? "ALL_TIME" : "WEEKLY";
    return getLeaderboard(fastify.db, requireUserId(request), period, query.groupId);
  });

  fastify.get("/focus/settings", { preHandler: [requireAuth] }, async (request) => {
    return getFocusSettings(fastify.db, requireUserId(request));
  });

  fastify.put("/focus/settings", { preHandler: [requireAuth] }, async (request) => {
    const input = parseBody(focusSettingsSchema, request.body ?? {});
    return updateFocusSettings(fastify.db, requireUserId(request), input);
  });

  fastify.put("/focus/profile", { preHandler: [requireAuth] }, async (request) => {
    const input = parseBody(updateLeaderboardProfileSchema, request.body ?? {});
    return updateLeaderboardProfile(fastify.db, requireUserId(request), input);
  });

  fastify.post("/focus/groups", { preHandler: [requireAuth] }, async (request, reply) => {
    const input = parseBody(createFocusGroupSchema, request.body ?? {});
    const group = await createFocusGroup(fastify.db, requireUserId(request), input);
    reply.status(201);
    return group;
  });

  fastify.post("/focus/groups/join", { preHandler: [requireAuth] }, async (request) => {
    const input = parseBody(joinFocusGroupSchema, request.body ?? {});
    return joinFocusGroup(fastify.db, requireUserId(request), input.inviteCode);
  });

  fastify.post("/focus/groups/:id/leave", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    return leaveFocusGroup(fastify.db, requireUserId(request), params.id);
  });

  fastify.get("/focus/groups/me", { preHandler: [requireAuth] }, async (request) => {
    return listMyGroups(fastify.db, requireUserId(request));
  });

  fastify.post("/focus/leaderboard/recompute", { preHandler: [requireAdmin] }, async (request) => {
    return recomputeAllLeaderboards(fastify.db, requireUserId(request));
  });
}
