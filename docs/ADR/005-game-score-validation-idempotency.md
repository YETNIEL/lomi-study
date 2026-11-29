# ADR 005 — Server-side game-score validation + idempotency on (userId, game, clientTimestamp)

- Status: Accepted (Phase 5, 2026-11-29)
- Deciders: Nebiyu Biniyam Solomon (project owner); Phase 5 worker

## Context

Game scores are produced on the client (offline games run entirely in
the browser) and synced later, possibly after retries and from
concurrent flushes. A client could submit any score it likes, and a
retry after an aborted POST could store the same win twice. The score
endpoint therefore needs both validation and deduplication, and the
client cannot be trusted for either.

## Decision

1. **Validate server-side, always.** `POST /games/scores` re-validates
   every submission with the shared pure helper `validateGameScore`
   (unknown game → 400; score above the per-game cap, implausible
   duration, or a client timestamp outside [now − 24 h, now + 60 s]
   → 422). Per-game bounds live in `GAME_SCORE_BOUNDS`
   (`packages/shared/src/games.ts`); the web may pre-validate
   identically, but the API is the authority. At most 20 submissions
   per user per rolling hour (21st is 429). A `deckId`/`quizId`
   reference must exist and belong to the caller (another user's is
   404, never 403).
2. **Idempotency key in the database.** `GameScore` carries
   `@@unique([userId, game, clientTimestamp])` (migration
   `20261129010000_phase5_score_idempotency`). A retry whose unique
   insert fails is caught and returns the stored row instead of a
   duplicate — this covers the case where the first POST committed
   but the response never reached the client (e.g. a navigation
   aborted it). Rows with no client timestamp are never deduped
   (NULLs are distinct in the unique index).
3. **Scores grant zero focus credit.** Submitting a score never writes
   `FocusSession`, `StreakDay` or `LeaderboardEntry` (asserted by the
   Phase 5 integration test).

## Rationale

- **Validation must be server-side** because the score is computed on
  an untrusted client. The caps are plausibility bounds, not exact
  maxima of a scoring formula (e.g. SPEED_QUIZ is 10 questions × 100
  points; ARCADE is open-ended, hence the higher cap) — they catch
  fabricated scores, not every inflated one. This is stated honestly
  in the code and in `docs/RULES.md` §20.
- **The unique index is the dedup key, not a timestamp check.**
  Client clocks are untrusted, but the (user, game, client-timestamp)
  triple is stable across retries of the same play, and the database
  — not application logic — enforces it, so two concurrent retries
  cannot both commit.
- **Returning the stored row on conflict** (rather than 409) makes
  retries safe for the client: a retried submission is a success
  with the original row, not an error the UI must explain.

## Consequences

- A client that omits `clientTimestamp` gets no dedup protection; the
  web always sends one for synced scores.
- The bounds are per-game constants; if a game's scoring changes, the
  bounds in `packages/shared/src/games.ts` must change with it, or
  honest scores will 422.
- The game leaderboard ranks each user's best score per game and
  reuses the Phase 2 leaderboard privacy model (opt-in only,
  anonymous users appear as `"Anonymous"` with no `userId`).
