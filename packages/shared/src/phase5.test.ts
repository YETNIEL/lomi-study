/**
 * Phase 5 shared unit tests: room-timer derivation and game-score
 * validation (pure helpers in rooms.ts / games.ts).
 */
import { describe, expect, it } from "vitest";
import {
  GAME_SCORE_BOUNDS,
  createRoomSchema,
  deriveRoomTimerState,
  sendRoomMessageSchema,
  validateGameScore,
  type RoomTimerStored,
} from "./index.js";

describe("deriveRoomTimerState", () => {
  const base: RoomTimerStored = {
    state: "FOCUS",
    durationMinutes: 25,
    cycle: 1,
    endsAt: new Date("2026-11-29T10:25:00.000Z"),
    pausedAt: null,
  };

  it("derives remaining seconds from endsAt", () => {
    const derived = deriveRoomTimerState(base, new Date("2026-11-29T10:00:00.000Z"));
    expect(derived).toEqual({ state: "FOCUS", remainingSeconds: 1500, paused: false });
  });

  it("freezes remaining time while paused", () => {
    const paused: RoomTimerStored = { ...base, pausedAt: new Date("2026-11-29T10:10:00.000Z") };
    // 15 minutes remain at the pause moment, whatever "now" is afterwards.
    expect(deriveRoomTimerState(paused, new Date("2026-11-29T10:20:00.000Z"))).toEqual({
      state: "FOCUS",
      remainingSeconds: 900,
      paused: true,
    });
  });

  it("reads as IDLE with 0 remaining once endsAt has passed", () => {
    expect(deriveRoomTimerState(base, new Date("2026-11-29T10:25:00.000Z"))).toEqual({
      state: "IDLE",
      remainingSeconds: 0,
      paused: false,
    });
    expect(deriveRoomTimerState(base, new Date("2026-11-29T11:00:00.000Z"))).toEqual({
      state: "IDLE",
      remainingSeconds: 0,
      paused: false,
    });
  });

  it("reads an IDLE timer as IDLE with null remaining", () => {
    const idle: RoomTimerStored = {
      state: "IDLE",
      durationMinutes: null,
      cycle: 0,
      endsAt: null,
      pausedAt: null,
    };
    expect(deriveRoomTimerState(idle)).toEqual({
      state: "IDLE",
      remainingSeconds: null,
      paused: false,
    });
  });

  it("two reads at the same instant agree (two-client sync)", () => {
    const now = new Date("2026-11-29T10:05:30.000Z");
    expect(deriveRoomTimerState(base, now)).toEqual(deriveRoomTimerState(base, now));
  });
});

describe("validateGameScore", () => {
  const now = new Date("2026-11-29T10:00:00.000Z");

  it("accepts a score inside the per-game bounds", () => {
    expect(
      validateGameScore({ game: "MEMORY_MATCH", score: 800, durationSeconds: 300 }, now),
    ).toEqual({ valid: true });
  });

  it("accepts a score exactly at the per-game max", () => {
    for (const game of Object.keys(GAME_SCORE_BOUNDS) as Array<keyof typeof GAME_SCORE_BOUNDS>) {
      const bounds = GAME_SCORE_BOUNDS[game];
      expect(validateGameScore({ game, score: bounds.maxScore, durationSeconds: 60 }, now)).toEqual(
        { valid: true },
      );
    }
  });

  it("rejects an over-max score with 422", () => {
    const result = validateGameScore(
      { game: "SPEED_QUIZ", score: 1001, durationSeconds: 300 },
      now,
    );
    expect(result).toEqual({
      valid: false,
      status: 422,
      message: expect.stringContaining("1000"),
    });
  });

  it("rejects an implausible duration with 422", () => {
    expect(
      validateGameScore({ game: "HANGMAN", score: 10, durationSeconds: 0 }, now),
    ).toMatchObject({ valid: false, status: 422 });
    expect(
      validateGameScore({ game: "HANGMAN", score: 10, durationSeconds: 1801 }, now),
    ).toMatchObject({ valid: false, status: 422 });
  });

  it("rejects an unknown game with 400", () => {
    expect(
      validateGameScore(
        // Deliberately invalid game, as a client might send it.
        { game: "CHESS", score: 10, durationSeconds: 60 } as never,
        now,
      ),
    ).toMatchObject({ valid: false, status: 400 });
  });

  it("rejects a future or stale client timestamp with 422", () => {
    expect(
      validateGameScore(
        {
          game: "ARCADE",
          score: 10,
          durationSeconds: 60,
          clientTimestamp: new Date(now.getTime() + 61_000).toISOString(),
        },
        now,
      ),
    ).toMatchObject({ valid: false, status: 422 });
    expect(
      validateGameScore(
        {
          game: "ARCADE",
          score: 10,
          durationSeconds: 60,
          clientTimestamp: new Date(now.getTime() - 25 * 60 * 60 * 1000).toISOString(),
        },
        now,
      ),
    ).toMatchObject({ valid: false, status: 422 });
  });
});

describe("room schemas", () => {
  it("rejects an empty room name; the 500-char message limit is a service 422, not a schema 400", () => {
    expect(createRoomSchema.safeParse({ name: "  " }).success).toBe(false);
    // The schema accepts 501 chars so the route can reach the service,
    // which answers 422 ROOM_MESSAGE_TOO_LONG (see the API test).
    expect(sendRoomMessageSchema.safeParse({ body: "x".repeat(501) }).success).toBe(true);
    // The 500-char business limit is enforced by the API service with 422;
    // the schema only caps the raw body so the server can answer that 422.
    expect(sendRoomMessageSchema.safeParse({ body: "x".repeat(10_001) }).success).toBe(false);
  });
});
