/**
 * Game-score routes (Phase 5), mounted under /api/v1/games.
 *
 * Every route requires auth (a session cookie). Scores are validated
 * server-side (docs/RULES.md §20): unknown game -> 400, score above the
 * per-game max -> 422, implausible duration -> 422, more than 20
 * submissions per user per hour -> 429. Game scores grant ZERO focus
 * minutes and ZERO streak credit.
 */
import type { FastifyInstance } from "fastify";
import {
  gameLeaderboardQuerySchema,
  myGameScoresQuerySchema,
  submitGameScoreSchema,
} from "@lomi-study/shared";
import { unauthenticated } from "../errors.js";
import { requireAuth } from "../plugins/auth.js";
import { parseBody, parseQuery } from "./helpers.js";
import { getGameLeaderboard, listMyGameScores, submitGameScore } from "../services/games.js";

function requireUserId(request: { user?: { id: string } }): string {
  const userId = request.user?.id;
  if (!userId) throw unauthenticated();
  return userId;
}

export async function gameRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.post("/games/scores", { preHandler: [requireAuth] }, async (request, reply) => {
    const input = parseBody(submitGameScoreSchema, request.body ?? {});
    const score = await submitGameScore(fastify.db, requireUserId(request), input);
    reply.status(201);
    return score;
  });

  fastify.get("/games/scores/me", { preHandler: [requireAuth] }, async (request) => {
    const query = parseQuery(myGameScoresQuerySchema, request.query);
    return listMyGameScores(fastify.db, requireUserId(request), query);
  });

  fastify.get("/games/leaderboard", { preHandler: [requireAuth] }, async (request) => {
    const query = parseQuery(gameLeaderboardQuerySchema, request.query);
    return getGameLeaderboard(fastify.db, query.game);
  });
}
