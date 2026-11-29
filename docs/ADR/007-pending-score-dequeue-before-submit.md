# ADR 007 — Pending-score dequeue-before-submit

- Status: Accepted (Phase 5, 2026-11-29)
- Deciders: Nebiyu Biniyam Solomon (project owner); Phase 5 worker

## Context

Offline game scores queue in `localStorage`
(`lomi-study-game-pending`) and are flushed by `GamesPage` on mount
and on the browser `online` event. The first implementation removed
an entry from the queue only _after_ a successful submit. Two flushes
can run concurrently — React StrictMode double-mounts the effect, and
an `online` event can race the mount flush — and both snapshot the
same queue. The result was observed live: 3 identical rows for one
offline win.

## Decision

Dequeue **before** submitting. `syncPendingScores`
(`apps/web/src/features/games/bestScores.ts`) removes each entry from
the queue first, then submits it:

- Success → mark the game synced.
- 4xx rejection → record the entry as rejected (never retried, never
  silently dropped; the local score is kept and the reason is shown).
- Network/server failure → re-queue the entry for the next attempt,
  so nothing is lost.

The server is idempotent too (ADR 005: `GameScore
@@unique([userId, game, clientTimestamp])` returns the stored row on
a retry), so dequeue-before-submit and server idempotency are two
independent defences against the same duplicate.

## Rationale

- **Dequeue-before-submit makes the concurrent-flush race harmless:**
  the second flush snapshots a queue that no longer contains the
  entry, so it cannot submit it again.
- **Re-queue on failure preserves the score:** the only window where
  an entry is neither queued nor submitted is the in-flight request,
  and a failure there puts it back. A crash in exactly that window
  could lose one score — accepted, because the local best score is
  stored separately (`lomi-study-game-best`) and the server-side
  idempotency key means a re-played submission would not duplicate.
- **4xx is terminal by design:** a rejected score (e.g. above the
  per-game cap) will never succeed on retry, so retrying it would
  loop forever; recording it as rejected is the honest outcome.

## Consequences

- The pending queue is keyed by `(game, createdAt)` for the
  dequeue filter; two plays of the same game in the same millisecond
  would collide — negligible in practice (one play per game per
  session), and the server idempotency key would still dedupe them
  only if they shared a `clientTimestamp`.
- Flush triggers are mount + `online` only. A score queued while the
  Games page is never opened again stays pending until the page is
  next visited — recorded in the code comment on `GamesPage`.
