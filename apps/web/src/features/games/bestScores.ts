/**
 * Local best scores + server sync for games.
 *
 * Games are fully offline: the best score is always saved on this
 * device first (localStorage), then synced to POST /games/scores when
 * online. Sync outcomes are shown honestly in the UI:
 * - "pending": saved locally, waiting for a connection.
 * - "synced": the server accepted the score.
 * - "rejected": the server answered 422 (or another 4xx) — the local
 *   score is KEPT and the rejection is recorded, never silently dropped.
 * - "error": a network/server failure — the score stays queued to retry.
 *
 * The submission follows the landed shared contract
 * (packages/shared/src/games.ts): game kind, score, durationSeconds
 * (required, >= 1), optional deckId/quizId, and a client timestamp.
 * Nothing here is a placeholder: every entry in the pending queue is
 * retried on the next sync attempt, and rejected scores are listed
 * with their reason so the user can see what happened.
 */
import { validateGameScore } from "@lomi-study/shared";
import { ApiError } from "../../lib/api";
import {
  submitGameScore,
  type GameKind,
  type GameScoreInput,
  type ShippedGameKind,
} from "./gamesApi";

const BEST_KEY = "lomi-study-game-best";
const PENDING_KEY = "lomi-study-game-pending";
const REJECTED_KEY = "lomi-study-game-rejected";
const SYNCED_KEY = "lomi-study-game-synced";

export type GameSyncStatus = "synced" | "pending" | "rejected" | "error" | "none";

export interface PendingGameScore extends GameScoreInput {
  createdAt: string;
}

export interface RejectedGameScore extends PendingGameScore {
  reason: string;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full / unavailable — the in-memory game still shows the score.
  }
}

export function getBestScore(game: GameKind): number | null {
  const best = readJson<Record<string, number>>(BEST_KEY, {});
  return typeof best[game] === "number" ? (best[game] as number) : null;
}

/** Best scores for the four games shipped on the web (HANGMAN exists in shared but is not shipped). */
export function getAllBestScores(): Record<ShippedGameKind, number | null> {
  const best = readJson<Record<string, number>>(BEST_KEY, {});
  return {
    MEMORY_MATCH: best.MEMORY_MATCH ?? null,
    WORD_SCRAMBLE: best.WORD_SCRAMBLE ?? null,
    SPEED_QUIZ: best.SPEED_QUIZ ?? null,
    ARCADE: best.ARCADE ?? null,
  };
}

/** Save a score locally; returns whether it is a new personal best. */
export function saveBestScoreLocally(game: GameKind, score: number): boolean {
  const best = readJson<Record<string, number>>(BEST_KEY, {});
  const previous = best[game];
  if (previous !== undefined && previous >= score) return false;
  best[game] = score;
  writeJson(BEST_KEY, best);
  return true;
}

export function getPendingScores(): PendingGameScore[] {
  return readJson<PendingGameScore[]>(PENDING_KEY, []);
}

export function getRejectedScores(): RejectedGameScore[] {
  return readJson<RejectedGameScore[]>(REJECTED_KEY, []);
}

function queuePending(entry: PendingGameScore): void {
  const pending = getPendingScores();
  pending.push(entry);
  writeJson(PENDING_KEY, pending);
}

function markSynced(game: GameKind): void {
  const synced = readJson<Record<string, string>>(SYNCED_KEY, {});
  synced[game] = new Date().toISOString();
  writeJson(SYNCED_KEY, synced);
  writeJson(
    PENDING_KEY,
    getPendingScores().filter((entry) => entry.game !== game),
  );
}

function markRejected(entry: PendingGameScore, reason: string): void {
  const rejected = getRejectedScores();
  rejected.push({ ...entry, reason });
  writeJson(REJECTED_KEY, rejected);
  writeJson(
    PENDING_KEY,
    getPendingScores().filter(
      (pending) => !(pending.game === entry.game && pending.createdAt === entry.createdAt),
    ),
  );
}

export interface RecordGameScoreOptions {
  /** Play duration in whole seconds; clamped to >= 1 (the server requires it). */
  durationSeconds: number;
  deckId?: string;
  quizId?: string;
}

/**
 * Record a finished game's score: save the local best, queue it for
 * sync, and try to sync immediately. Returns the sync outcome — the
 * caller shows it honestly. A 422 (server validation) is a rejection:
 * the local best stays, the rejection is recorded, and the entry
 * leaves the pending queue so it is not retried forever.
 */
export async function recordGameScore(
  game: GameKind,
  score: number,
  options: RecordGameScoreOptions,
): Promise<{ isNewBest: boolean; status: GameSyncStatus; reason?: string }> {
  const isNewBest = saveBestScoreLocally(game, score);
  const entry: PendingGameScore = {
    game,
    score,
    durationSeconds: Math.max(1, Math.floor(options.durationSeconds)),
    deckId: options.deckId,
    quizId: options.quizId,
    clientTimestamp: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };
  // Pre-validate with the same helper the server uses: a score the
  // server can never accept is recorded as rejected now, not queued
  // to be rejected on every future sync attempt.
  const validation = validateGameScore(entry);
  if (!validation.valid) {
    markRejected(entry, validation.message);
    return { isNewBest, status: "rejected", reason: validation.message };
  }
  if (!navigator.onLine) {
    queuePending(entry);
    return { isNewBest, status: "pending" };
  }
  try {
    await submitGameScore(entry);
    markSynced(game);
    return { isNewBest, status: "synced" };
  } catch (error) {
    if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
      markRejected(entry, error.message);
      return { isNewBest, status: "rejected", reason: error.message };
    }
    queuePending(entry);
    return { isNewBest, status: "error" };
  }
}

/** Retry every pending score against the server. */
export async function syncPendingScores(): Promise<{
  synced: number;
  rejected: number;
  stillPending: number;
}> {
  const pending = getPendingScores();
  let synced = 0;
  let rejected = 0;
  for (const entry of pending) {
    // Dequeue BEFORE submitting: a concurrent flush (React StrictMode
    // double-mounting the GamesPage effect, or an "online" event racing
    // the mount flush) snapshots the same queue, and without this the
    // same entry would be submitted twice — observed live as 3
    // identical rows for one offline win. A network/server failure
    // re-queues the entry below, so nothing is lost.
    writeJson(
      PENDING_KEY,
      getPendingScores().filter(
        (queued) => !(queued.game === entry.game && queued.createdAt === entry.createdAt),
      ),
    );
    try {
      await submitGameScore(entry);
      markSynced(entry.game);
      synced += 1;
    } catch (error) {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
        markRejected(entry, error.message);
        rejected += 1;
      } else {
        // Network/server errors: leave the entry queued for the next attempt.
        queuePending(entry);
      }
    }
  }
  return { synced, rejected, stillPending: getPendingScores().length };
}

/** Current sync state for one game's latest local best. */
export function getGameSyncStatus(game: GameKind): GameSyncStatus {
  if (getRejectedScores().some((entry) => entry.game === game)) return "rejected";
  if (getPendingScores().some((entry) => entry.game === game)) return "pending";
  const synced = readJson<Record<string, string>>(SYNCED_KEY, {});
  if (synced[game] !== undefined) return "synced";
  return getBestScore(game) === null ? "none" : "pending";
}
