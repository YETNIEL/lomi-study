/**
 * Games API client. Mirrors the other feature clients: same-origin base
 * from config.apiBase, credentials "include", x-csrf-token when present.
 *
 * Contract: the landed shared types in packages/shared/src/games.ts
 * (the API routes themselves have not landed yet). Game kinds are the
 * shared enum (MEMORY_MATCH, WORD_SCRAMBLE, SPEED_QUIZ, ARCADE — the
 * catch game submits as ARCADE). Submitting a score requires
 * durationSeconds (int >= 1); the server validates the score against
 * per-game caps and answers 422 for implausible scores. The
 * leaderboard response is { game, rows } with rows carrying rank,
 * displayName, best score and an anonymous flag.
 */
import { ApiError } from "../../lib/api";
import { config } from "../../config";
import type { GameKind, GameLeaderboardRow, GameScorePublic } from "@lomi-study/shared";

export type { GameKind, GameLeaderboardRow, GameScorePublic };

/** The four games shipped on the web, mapped to the shared game kinds. */
export const GAME_IDS: GameKind[] = ["MEMORY_MATCH", "WORD_SCRAMBLE", "SPEED_QUIZ", "ARCADE"];

/** Game kinds the web ships (HANGMAN exists in shared but is not shipped). */
export type ShippedGameKind = Exclude<GameKind, "HANGMAN">;

export interface GameScoreInput {
  game: GameKind;
  score: number;
  /** Play duration in whole seconds (required by the server, >= 1). */
  durationSeconds: number;
  deckId?: string;
  quizId?: string;
  clientTimestamp?: string;
}

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1] ?? "") : null;
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (method !== "GET" && method !== "HEAD") {
    const csrf = readCookie("lomi_csrf");
    if (csrf) {
      headers["x-csrf-token"] = csrf;
    }
  }
  const response = await fetch(`${config.apiBase}${path}`, {
    method,
    headers,
    credentials: "include",
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  const data: unknown = text.length > 0 ? (JSON.parse(text) as unknown) : null;
  if (!response.ok) {
    const message =
      data !== null &&
      typeof data === "object" &&
      "message" in data &&
      typeof data.message === "string"
        ? data.message
        : `Request failed with status ${response.status}`;
    throw new ApiError(response.status, message, data);
  }
  return data as T;
}

export async function submitGameScore(input: GameScoreInput): Promise<GameScorePublic> {
  const data = await request<GameScorePublic | { score: GameScorePublic }>("/games/scores", {
    method: "POST",
    body: input,
  });
  const record = data as { score?: GameScorePublic };
  return record.score ?? (data as GameScorePublic);
}

export async function fetchMyScores(game?: GameKind): Promise<GameScorePublic[]> {
  const query = game ? `?game=${encodeURIComponent(game)}` : "";
  const data = await request<GameScorePublic[] | { scores: GameScorePublic[] }>(
    `/games/scores/me${query}`,
  );
  if (Array.isArray(data)) return data;
  return (data as { scores?: GameScorePublic[] }).scores ?? [];
}

export async function fetchGameLeaderboard(game: GameKind): Promise<GameLeaderboardRow[]> {
  const data = await request<
    GameLeaderboardRow[] | { rows: GameLeaderboardRow[]; leaderboard?: GameLeaderboardRow[] }
  >(`/games/leaderboard?game=${encodeURIComponent(game)}`);
  if (Array.isArray(data)) return data;
  const record = data as { rows?: GameLeaderboardRow[]; leaderboard?: GameLeaderboardRow[] };
  return record.rows ?? record.leaderboard ?? [];
}
