# ADR 006 — Room timer derived from endsAt

- Status: Accepted (Phase 5, 2026-11-29)
- Deciders: Nebiyu Biniyam Solomon (project owner); Phase 5 worker

## Context

A group study room has one shared timer (focus/break cycles) that
every member's client must display identically. The naive design is
to store a `remainingSeconds` counter and decrement it (a ticking
server job, or trusting each client to count down locally). Both
drift: clients disagree, a restart loses the count, and a paused
timer needs special handling.

## Decision

Store timestamps, derive the state. `RoomTimer` stores `state`,
`startedAt`, `endsAt`, `pausedAt`, `durationMinutes`, `cycle`. The
effective state is computed on every read by the shared pure helper
`deriveRoomTimerState` (`packages/shared/src/rooms.ts`):

- Stored IDLE (or `endsAt` null) → IDLE, `remainingSeconds: null`.
- Paused (`pausedAt` set) → remaining frozen at
  `endsAt − pausedAt`, `paused: true`.
- Running → `remainingSeconds = endsAt − now`, floored at 0.
- Expired (`endsAt` passed) → IDLE with 0 seconds remaining.

Pausing freezes the remaining time at `pausedAt`; resuming shifts
`endsAt` by the paused stretch, so the remaining time is preserved.
This is the same model as the Phase 2 Pomodoro
(`docs/RULES.md` §11).

## Rationale

- **Two clients reading at the same moment always agree.** They read
  the same `endsAt`; their remaining times differ by at most the
  clock skew between the reads (within 1 second; exactly equal while
  paused). No ticking job and no client-side countdown is needed.
- **Restarts are harmless.** The timer's state is in the database, not
  in a process timer; after an API restart the same `endsAt` still
  derives the same remaining time.
- **The helper is shared and pure**, so the web and the API derive
  identically, and the derivation is unit-tested in
  `packages/shared` (`phase5.test.ts`).

## Consequences

- The stored `state` column is the _kind_ of timer (IDLE/FOCUS/BREAK),
  not the live truth: an expired FOCUS timer still stores
  `state = FOCUS` with a past `endsAt`, and only the derivation
  reports IDLE. Readers must use `deriveRoomTimerState` (or the
  API's derived `RoomTimerPublic`), never the raw row.
- Timer transitions (start/pause/resume/stop) are host-only and use
  409 for illegal transitions (start while running, pause while idle,
  resume while not paused).
- `durationMinutes` is 1–240 and `cycle` is 1–8 (validated).
