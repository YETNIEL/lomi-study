/**
 * Offline games (Phase 5) — game-score submission and leaderboard.
 *
 * Rules (docs/RULES.md §20):
 * - Scores are validated server-side with the shared `validateGameScore`
 *   helper: unknown game -> 400, score above the per-game max -> 422,
 *   implausible duration or client timestamp -> 422. At most
 *   GAME_SCORE_RATE_LIMIT_PER_HOUR (20) submissions per user per rolling
 *   hour (21st is 429).
 * - A `deckId`/`quizId` reference, when given, must exist and belong to
 *   the caller (another user's deck/quiz is 404, never 403).
 * - Game scores grant ZERO focus minutes and ZERO streak credit: this
 *   service never writes FocusSession, StreakDay or LeaderboardEntry.
 *   The integration test asserts a submission leaves the caller's
 *   streak and focus leaderboard untouched.
 * - The game leaderboard reuses the Phase 2 privacy model (RULES.md
 *   §10): only `leaderboardOptIn` users appear; anonymous users appear
 *   as "Anonymous" with NO `userId`. Ranking is by each user's BEST
 *   (highest) score for the game, earliest achievement breaking ties.
 */
import {
  GAME_SCORE_RATE_LIMIT_PER_HOUR,
  validateGameScore,
  type GameKind,
  type GameLeaderboardResponse,
  type GameLeaderboardRow,
  type GameScorePublic,
  type MyGameScoresResponse,
} from "@lomi-study/shared";
import type { GameScore, PrismaClient } from "@prisma/client";
import { ApiError, isUniqueViolation, notFound } from "../errors.js";
import { writeAuditLog } from "./audit.js";

const HOUR_MS = 60 * 60 * 1000;
const LEADERBOARD_SCAN_LIMIT = 500;
const LEADERBOARD_TOP_N = 50;

export function toGameScorePublic(score: GameScore): GameScorePublic {
  return {
    id: score.id,
    userId: score.userId,
    game: score.game as GameKind,
    score: score.score,
    deckId: score.deckId,
    quizId: score.quizId,
    durationSeconds: score.durationSeconds,
    clientTimestamp: score.clientTimestamp?.toISOString() ?? null,
    createdAt: score.createdAt.toISOString(),
  };
}

export interface SubmitGameScoreInput {
  game: GameKind;
  score: number;
  deckId?: string;
  quizId?: string;
  durationSeconds: number;
  clientTimestamp?: string;
}

export async function submitGameScore(
  db: PrismaClient,
  userId: string,
  input: SubmitGameScoreInput,
  now: Date = new Date(),
): Promise<GameScorePublic> {
  const validation = validateGameScore(input, now);
  if (!validation.valid) {
    throw new ApiError(
      validation.status,
      validation.status === 400 ? "VALIDATION_ERROR" : "UNPROCESSABLE",
      validation.message,
    );
  }
  if (input.deckId !== undefined) {
    const deck = await db.deck.findUnique({ where: { id: input.deckId } });
    if (!deck || deck.userId !== userId) {
      throw notFound(`No deck with id "${input.deckId}".`);
    }
  }
  if (input.quizId !== undefined) {
    const quiz = await db.quiz.findUnique({ where: { id: input.quizId } });
    if (!quiz || quiz.userId !== userId) {
      throw notFound(`No quiz with id "${input.quizId}".`);
    }
  }
  const hourAgo = new Date(now.getTime() - HOUR_MS);
  const submittedLastHour = await db.gameScore.count({
    where: { userId, createdAt: { gte: hourAgo } },
  });
  if (submittedLastHour >= GAME_SCORE_RATE_LIMIT_PER_HOUR) {
    throw new ApiError(
      429,
      "RATE_LIMITED",
      `Too many game scores submitted in the last hour (max ${GAME_SCORE_RATE_LIMIT_PER_HOUR}).`,
    );
  }
  const created = await db
    .$transaction(async (tx) => {
      const score = await tx.gameScore.create({
        data: {
          userId,
          game: input.game,
          score: input.score,
          deckId: input.deckId ?? null,
          quizId: input.quizId ?? null,
          durationSeconds: input.durationSeconds,
          clientTimestamp: input.clientTimestamp ? new Date(input.clientTimestamp) : null,
        },
      });
      await writeAuditLog(tx, {
        actorId: userId,
        action: "games.score_submit",
        entityType: "GameScore",
        entityId: score.id,
        detail: { game: input.game, score: input.score },
      });
      return score;
    })
    .catch(async (error: unknown) => {
      // Idempotent replay: the same user + game + client timestamp is
      // the same submission (@@unique on GameScore). A retry that lands
      // after the first submit already committed — e.g. the first POST
      // was aborted by a navigation after the server stored it — returns
      // the stored row instead of a duplicate.
      if (!isUniqueViolation(error) || input.clientTimestamp === undefined) throw error;
      const existing = await db.gameScore.findFirst({
        where: {
          userId,
          game: input.game,
          clientTimestamp: new Date(input.clientTimestamp),
        },
      });
      if (!existing) throw error;
      return existing;
    });
  // Deliberately no focus/streak/leaderboard writes here (RULES.md §20).
  return toGameScorePublic(created);
}

export async function listMyGameScores(
  db: PrismaClient,
  userId: string,
  query: { game?: GameKind; limit: number; offset: number },
): Promise<MyGameScoresResponse> {
  const where = { userId, ...(query.game ? { game: query.game } : {}) };
  const [total, rows] = await Promise.all([
    db.gameScore.count({ where }),
    db.gameScore.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      take: query.limit,
      skip: query.offset,
    }),
  ]);
  return { scores: rows.map(toGameScorePublic), total };
}

export async function getGameLeaderboard(
  db: PrismaClient,
  game: GameKind,
): Promise<GameLeaderboardResponse> {
  // Best score per user: scan the top scores (highest first, earliest
  // first on ties) and keep each user's first — i.e. best — row.
  const top = await db.gameScore.findMany({
    where: { game },
    orderBy: [{ score: "desc" }, { createdAt: "asc" }],
    take: LEADERBOARD_SCAN_LIMIT,
  });
  const bestByUser = new Map<string, GameScore>();
  for (const score of top) {
    if (!bestByUser.has(score.userId)) bestByUser.set(score.userId, score);
  }
  const best = [...bestByUser.values()].slice(0, LEADERBOARD_TOP_N);
  const users = await db.user.findMany({
    where: { id: { in: best.map((score) => score.userId) } },
    select: {
      id: true,
      displayName: true,
      name: true,
      leaderboardOptIn: true,
      leaderboardAnonymous: true,
    },
  });
  const userById = new Map(users.map((user) => [user.id, user]));
  const rows: GameLeaderboardRow[] = [];
  for (const score of best) {
    const user = userById.get(score.userId);
    // Only opted-in users appear; the live user record is the source of
    // truth for opt-in and anonymity (same model as RULES.md §10).
    if (!user || !user.leaderboardOptIn) continue;
    const anonymous = user.leaderboardAnonymous;
    rows.push({
      rank: rows.length + 1,
      displayName: anonymous ? "Anonymous" : (user.displayName ?? user.name ?? "Student"),
      score: score.score,
      anonymous,
      ...(anonymous ? {} : { userId: score.userId }),
      achievedAt: score.createdAt.toISOString(),
    });
  }
  return { game, rows };
}
