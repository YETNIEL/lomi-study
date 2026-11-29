/**
 * Offline games (Phase 5) — shared types, per-game score bounds and the
 * server-side score validation helper.
 *
 * Game scores grant ZERO focus minutes and ZERO streak credit
 * (docs/RULES.md §20): submitting a score never touches FocusSession,
 * StreakDay or LeaderboardEntry. The helper below is pure and lives in
 * shared so the web app can pre-validate identically before submitting;
 * the API service re-validates every submission server-side and is the
 * authority.
 */
import { z } from "zod";

export const GAME_KINDS = [
  "MEMORY_MATCH",
  "WORD_SCRAMBLE",
  "HANGMAN",
  "SPEED_QUIZ",
  "ARCADE",
] as const;

export type GameKind = (typeof GAME_KINDS)[number];

export interface GameScoreBounds {
  /** Highest score the game can legitimately produce. Above it -> 422. */
  maxScore: number;
  /** Longest plausible play duration, in seconds. Above it -> 422. */
  maxDurationSeconds: number;
}

/**
 * Per-game score bounds. These are plausibility caps, not exact maxima of
 * a scoring formula: a score above the cap cannot be produced by honest
 * play of that game as shipped (e.g. SPEED_QUIZ is 10 questions x 100
 * points; ARCADE is an open-ended arcade loop, hence the higher cap).
 */
export const GAME_SCORE_BOUNDS: Record<GameKind, GameScoreBounds> = {
  MEMORY_MATCH: { maxScore: 1200, maxDurationSeconds: 1800 },
  WORD_SCRAMBLE: { maxScore: 1000, maxDurationSeconds: 1800 },
  HANGMAN: { maxScore: 600, maxDurationSeconds: 1800 },
  SPEED_QUIZ: { maxScore: 1000, maxDurationSeconds: 3600 },
  ARCADE: { maxScore: 10000, maxDurationSeconds: 3600 },
};

/** Maximum game-score submissions per user per rolling hour. */
export const GAME_SCORE_RATE_LIMIT_PER_HOUR = 20;

/** Clock skew tolerated for a client-supplied timestamp, in milliseconds. */
export const GAME_CLIENT_TIMESTAMP_SKEW_MS = 60 * 1000;

/** A client timestamp older than this is implausible (stale replay). */
export const GAME_CLIENT_TIMESTAMP_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface GameScorePublic {
  id: string;
  userId: string;
  game: GameKind;
  score: number;
  deckId: string | null;
  quizId: string | null;
  durationSeconds: number;
  clientTimestamp: string | null;
  createdAt: string;
}

export interface MyGameScoresResponse {
  scores: GameScorePublic[];
  total: number;
}

export interface GameLeaderboardRow {
  rank: number;
  displayName: string;
  /** The user's best (highest) score for this game. */
  score: number;
  anonymous: boolean;
  /** Present only for non-anonymous rows; never exposed for anonymous rows. */
  userId?: string;
  /** When the best score was achieved. */
  achievedAt: string;
}

export interface GameLeaderboardResponse {
  game: GameKind;
  rows: GameLeaderboardRow[];
}

export interface GameScoreInput {
  game: GameKind;
  score: number;
  deckId?: string;
  quizId?: string;
  durationSeconds: number;
  clientTimestamp?: string;
}

export type GameScoreValidationResult =
  { valid: true } | { valid: false; status: 400 | 422; message: string };

/**
 * Server-side score validation (pure). Checks, in order: known game
 * (400), integer non-negative score within the per-game cap (422),
 * duration within the plausible range (422), client timestamp within
 * [now - 24h, now + 60s] when supplied (422). The API service calls this
 * before storing anything; the web app may call it for pre-validation.
 */
export function validateGameScore(
  input: GameScoreInput,
  now: Date = new Date(),
): GameScoreValidationResult {
  const bounds = (GAME_SCORE_BOUNDS as Record<string, GameScoreBounds | undefined>)[input.game];
  if (!bounds) {
    return { valid: false, status: 400, message: `Unknown game "${String(input.game)}".` };
  }
  if (!Number.isInteger(input.score) || input.score < 0) {
    return { valid: false, status: 422, message: "Score must be a non-negative integer." };
  }
  if (input.score > bounds.maxScore) {
    return {
      valid: false,
      status: 422,
      message: `Score ${input.score} exceeds the maximum of ${bounds.maxScore} for ${input.game}.`,
    };
  }
  if (!Number.isInteger(input.durationSeconds) || input.durationSeconds < 1) {
    return { valid: false, status: 422, message: "durationSeconds must be at least 1." };
  }
  if (input.durationSeconds > bounds.maxDurationSeconds) {
    return {
      valid: false,
      status: 422,
      message: `durationSeconds ${input.durationSeconds} exceeds the plausible maximum of ${bounds.maxDurationSeconds} for ${input.game}.`,
    };
  }
  if (input.clientTimestamp !== undefined) {
    const clientTime = new Date(input.clientTimestamp);
    if (Number.isNaN(clientTime.getTime())) {
      return { valid: false, status: 422, message: "clientTimestamp is not a valid date." };
    }
    if (clientTime.getTime() > now.getTime() + GAME_CLIENT_TIMESTAMP_SKEW_MS) {
      return { valid: false, status: 422, message: "clientTimestamp is in the future." };
    }
    if (clientTime.getTime() < now.getTime() - GAME_CLIENT_TIMESTAMP_MAX_AGE_MS) {
      return { valid: false, status: 422, message: "clientTimestamp is more than 24 hours old." };
    }
  }
  return { valid: true };
}

// ---------------------------------------------------------------------------
// Zod contracts (request validation; the api imports these in routes)
// ---------------------------------------------------------------------------

export const submitGameScoreSchema = z.object({
  game: z.enum(GAME_KINDS),
  score: z.number().int().min(0),
  deckId: z.string().trim().min(1).max(64).optional(),
  quizId: z.string().trim().min(1).max(64).optional(),
  durationSeconds: z.number().int().min(1),
  clientTimestamp: z.string().datetime({ offset: true }).optional(),
});

export type SubmitGameScoreInput = z.infer<typeof submitGameScoreSchema>;

export const myGameScoresQuerySchema = z.object({
  game: z.enum(GAME_KINDS).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export type MyGameScoresQuery = z.infer<typeof myGameScoresQuerySchema>;

export const gameLeaderboardQuerySchema = z.object({
  game: z.enum(GAME_KINDS),
});

export type GameLeaderboardQuery = z.infer<typeof gameLeaderboardQuerySchema>;
