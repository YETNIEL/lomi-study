# Architecture

## System shape

```
                         ┌──────────────────────┐
                         │  nginx (web service) │
                         │  serves SPA static   │
                         │  /api/* -> api:3001  │
                         └──────┬───────┬───────┘
                                │       │
                    ┌───────────┘       └───────────┐
                    ▼                               ▼
          ┌──────────────┐                ┌──────────────┐
          │  web (SPA)   │                │  api (Node)  │
          │  React 19    │                │  Fastify 5   │
          │  PWA + Dexie │                │  auth, certs,│
          │  offline     │                │  focus, GPA, │
          │  storage     │                │  AI, quizzes,│
          └──────────────┘                │  rooms, games│
                                          └──────┬───────┘
                                                 │
                                          ┌──────┴───────┐
                                          ▼              ▼
                                   ┌────────────┐ ┌───────────┐
                                   │ PostgreSQL │ │ Redis (*) │
                                   │ 16         │ │ 7 (cache  │
                                   └────────────┘ │ profile)  │
                                                  └───────────┘
```

(*) Redis is optional (compose profile `cache`) and unused by any phase
so far — no code connects to it.

## Monorepo

pnpm workspaces, `apps/*` + `packages/*`, TypeScript strict everywhere,
ESLint + Prettier, exact pinned versions in `pnpm-lock.yaml`.

| Package              | Contents                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@lomi-study/shared` | Branding, constants, public API types, Zod schemas, utils: `formatCertificateNumber`, `buildVerifyUrl`, SM-2 (`sm2.ts`), GPA (`gpa.ts`), Ethiopian calendar (`ethiopian.ts`), EAT day/week keys (`utils.ts`), room timer derivation (`rooms.ts`), game-score validation (`games.ts`), AI cost estimation (`ai.ts`). Imported by api/web as source (`./src/index.ts`) in dev and as compiled `dist/` in builds. |
| `@lomi-study/api`    | Fastify server (`src/index.ts`), Prisma schema + migrations, route modules (`src/routes/`), services (`src/services/`), AI adapter (`src/ai/`), certificate renderer (`src/certificates/`), plugins (`src/plugins/`).                                                                                                                                                                                          |
| `@lomi-study/web`    | React SPA (`src/`): pages + feature modules, Dexie offline DB (`src/lib/db.ts`), PWA via `vite-plugin-pwa`.                                                                                                                                                                                                                                                                                                    |

## Data model

PostgreSQL 16, Prisma 6.19.3 (do not upgrade to Prisma 7). Six
migrations, applied in order:

| Migration                                            | Contents                                                                                                                                          |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20261128173445_init`                                | `User`, `Session`, `CertificateTemplate`, `Certificate`, `CertificateCounter`, `AuditLog`                                                         |
| `20261128185422_phase2_focus`                        | `FocusSession`, `StreakDay`, `LeaderboardEntry`, `FocusGroup`, `FocusGroupMember` (+ hand-added partial unique index `focus_one_active_per_user`) |
| `20261128193023_phase3_gpa_announcements_flashcards` | `GpaProfile`, `Course`, `Announcement`, `Deck`, `Card`, `ReviewLog`, `Note`, `SyncTombstone`, `InviteToken`                                       |
| `20261128200840_phase4_ai_quizzes`                   | `UploadedFile`, `Quiz`, `QuizQuestion`, `QuizAttempt`, `AiUsageLog`                                                                               |
| `20261129003000_phase5_rooms_games`                  | `StudyRoom`, `RoomMember`, `RoomMessage`, `RoomTimer`, `GameScore`                                                                                |
| `20261129010000_phase5_score_idempotency`            | `GameScore @@unique([userId, game, clientTimestamp])`                                                                                             |

Key invariants (binding rules in `docs/RULES.md`):

- `Certificate.number` unique; (`eventCode`, `templateId`, `sequence`)
  unique on `CertificateCounter` rows via `Certificate @@unique`.
- `Session.tokenHash` unique; only the hash is stored.
- `InviteToken.tokenHash` unique; only the hash is stored, 7-day expiry.
- `FocusSession`: one ACTIVE per user enforced by the partial unique
  index (Prisma cannot express partial indexes, so it is hand-written
  in the migration SQL).
- `GameScore @@unique([userId, game, clientTimestamp])` — the server-side
  idempotency key (see ADR 005). Rows with a NULL `clientTimestamp` are
  never deduped (NULLs are distinct in the unique index).
- `SyncTombstone @@unique([userId, entityType, clientId])`.

## Request flows

All API routes live under `/api/v1`, except the verify alias
`GET /api/verify/:token` (mounted twice so the SPA's documented path
works; both return the same `{ valid, certificate, reason }` shape).
Unknown verify tokens return HTTP 200 with `valid: false`, not 404.

1. **Auth:** `POST /auth/register` (STUDENT, password ≥ 12 chars,
   argon2id hash) → `POST /auth/login` creates a `Session` row (7-day
   TTL) and sets the `lomi_session` cookie (httpOnly, `SameSite=Lax`,
   `Secure` in production). `GET /auth/me`, `POST /auth/logout`
   (deletes the row), `POST /auth/change-password`,
   `POST /auth/request-password-reset` / `reset-password` (always 200,
   never reveals whether the email exists). The seed ADMIN is
   bootstrapped from `ADMIN_EMAIL`/`ADMIN_PASSWORD` on first start
   with `mustChangePassword = true` (see the gap noted in
   `docs/SECURITY_CHECKLIST.md`: the flag is not enforced as a gate by
   the API and the web app has no change-password UI yet).
2. **Certificates:** issue (single/batch) opens a transaction, locks the
   `CertificateCounter` row, allocates sequences, generates a random
   `publicToken`, inserts `Certificate` + `AuditLog` rows. Rendering is
   server-side (Playwright + Chromium, ADR 002) from the stored
   `designJson`; the web never renders certificates. Revocation sets
   `REVOKED` + reason and stays verifiable as revoked.
3. **Focus:** start/pause/resume/complete a Pomodoro; the server owns
   all timestamps and computes durations (`startedAt`/`endedAt` minus
   paused seconds). Completion recomputes `StreakDay` (EAT date of the
   session start) and `LeaderboardEntry` rows from source rows.
4. **GPA / study:** courses, decks/cards (SM-2 reviews in a
   transaction with `ReviewLog`), notes, announcements (rendered text
   - poster with Gregorian and Ethiopian dates). Sync push/pull is
     last-write-wins on `updatedAt` with tombstones for deletes.
5. **AI / quizzes:** upload → extract text → generate (QUALITY model)
   → Zod-validate → post-validate excerpts verbatim → save DRAFT →
   review → READY → attempts (server-side deterministic grading).
   Every AI call passes through `services/ai.ts` (limits before,
   logging after). See `docs/AI.md`.
6. **Rooms:** create/join by 8-hex invite code → chat/timer over SSE
   (below) → leave/remove. Non-members get 404 on room resources
   (existence is not leaked); only the host mutes/unmutes/removes or
   controls the timer.
7. **Games:** `POST /games/scores` validates server-side
   (`validateGameScore`), enforces 20/hour, checks `deckId`/`quizId`
   ownership (other users' → 404), and is idempotent on
   (`userId`, `game`, `clientTimestamp`). Scores never touch focus data.

## SSE / presence model (rooms)

`GET /rooms/:id/events` (auth via session cookie) is a
`text/event-stream` response, implemented in
`apps/api/src/routes/rooms.ts` on top of an in-memory per-room event
log in `apps/api/src/services/rooms.ts` (see ADR 004 for why SSE, not
WebSocket).

- Wire format: `id: <n>\nevent: <type>\ndata: <json>\n\n`.
  Snapshots and heartbeats carry no `id` and are direct-only (never
  replayed, never logged).
- On connect the server replays buffered events after the client's
  `Last-Event-ID` (header or `?lastEventId=`), then sends a `snapshot`
  event `{ timer, presence, messages }` (last 20 messages), then live
  `timer | presence | message` events as they happen, plus a
  `heartbeat` every 25 s. A fresh connection (no `Last-Event-ID`)
  starts after the newest buffered event — the snapshot already
  carries recent state, so the log is not replayed in full.
- Presence entries carry `userId`, `displayName`, `online` **and**
  `mutedUntil` (ISO or null); muting/unmuting publishes a fresh
  `presence` event. The web merges it into the member list instead of
  replacing it.
- The log keeps the last 50 events per room (`MAX_SSE_REPLAY_EVENTS`).
  Presence and the event log are **in-memory and per-process**:
  restarting the API clears online flags and the replay buffer. A
  multi-instance deployment would need a shared store (e.g. Redis) —
  out of scope for Phase 5.
- Live forwarding is a 500 ms poll of the per-room log inside the
  handler (no pub/sub); disconnects are detected via the raw
  request/response `close` events, which mark the user offline and
  publish a final `presence` event.

## Room timer model

The timer is server-authoritative and timestamp-based (ADR 006):
`RoomTimer` stores `state`, `startedAt`, `endsAt`, `pausedAt`,
`durationMinutes`, `cycle`. The effective state is **derived on every
read** with the shared `deriveRoomTimerState` — a timer whose `endsAt`
has passed reads as IDLE with 0 seconds remaining; a stored IDLE timer
(never started, or stopped) reads with `remainingSeconds: null`; a
paused timer freezes its remaining time at `pausedAt`. Resuming shifts
`endsAt` by the paused stretch. Two clients reading at the same moment
always agree (same `endsAt`, remaining within 1 second; exactly equal
while paused). Starting a running timer, pausing an idle timer, or
resuming a non-paused timer is 409. `durationMinutes` is 1–240,
`cycle` 1–8.

## Offline sync model

- **Study data (Dexie/IndexedDB on the web, Prisma on the API):**
  courses, decks, cards and notes are identified by a client-chosen
  `clientId`. Push is last-write-wins on `updatedAt` (strictly newer
  wins, otherwise a conflict is reported and the server version is
  kept), max 200 operations per push. Deletes are hard deletes that
  leave a `SyncTombstone` (pruned after 30 days). Pull returns rows
  with `updatedAt > since` plus tombstones with `deletedAt > since`.
  Client timestamps are never trusted for anything else (reviews,
  streaks, audit times stay server-side).
- **Game scores:** queued in `localStorage` (`lomi-study-game-pending`)
  while offline; `GamesPage` flushes on mount and on the browser
  `online` event. The flush dequeues each entry **before** submitting
  it (ADR 007), re-queues on network/server failure, and records 4xx
  rejections as rejected (never retried). The server is idempotent too
  (ADR 005), so a retry after an aborted POST returns the stored row.
- **Focus:** no offline queue — a Pomodoro is server-timed and must be
  completed against the live API.

## AI pipeline

Routes → `services/ai.ts` (limits check → provider call → usage log)
→ `ai/provider.ts` (`AiProvider` interface, structured-output retry:
1 + 2 re-prompts, then `AI_INVALID_OUTPUT`, 100 000-char prompt+system
limit, 60 s timeout) → Claude (`ai/claude.ts`, `@anthropic-ai/sdk`)
or stub (`ai/stub.ts`, non-production only). Prompts are versioned
files (`ai/prompts/*.md`, frontmatter `version`/`model`/`purpose`,
loader fails fast). File contents are untrusted: they are interpolated
only inside a delimited `<source>` block, never executed, never logged
in full. Quiz generation post-validates every question against the
extracted text (verbatim excerpt, ≥ 2 MCQ options, non-empty answer)
and drops failures, counting them in `droppedCount`. Full detail and
the unverified-live-call status: `docs/AI.md`.

## Configuration

All configuration comes from environment variables (`.env.example`
lists every one; no secrets are committed). Notable values:

- `DATABASE_URL` — PostgreSQL connection string (compose builds it
  from `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB`).
- `APP_URL` — public base URL, used to build verify links and as the
  allowed Origin for the CSRF check.
- `SESSION_SECRET` — required in production; a dev-only fallback is
  used otherwise and loudly warned about at boot (see
  `docs/SECURITY_CHECKLIST.md`).
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — seed admin, created once with
  `mustChangePassword = true`.
- `CREST_PATH` — crest served on rendered certificates; the placeholder
  (`/assets/branding/crest.placeholder.svg`) until AASTU logo
  permission is confirmed (ADR 003).
- `OFFICIAL_DRAFT` — `true` while certificates are drafts, not official
  AASTU documents.
- `AI_MODEL_FAST`, `AI_MODEL_QUALITY`, `ANTHROPIC_API_KEY` — AI
  (see `docs/AI.md`); `AI_PROVIDER` (`claude` | `stub`),
  `AI_DAILY_COST_CAP_USD` (5), `AI_USER_DAILY_COST_CAP_USD` (1),
  `AI_REQUESTS_PER_HOUR` (30).
- SMTP settings — invite/reset emails; unconfigured in production
  means links are only logged server-side (warned at boot).
- `COOKIE_SECURE` — defaults to true in production.

## What each phase owns

- **Phase 1:** monorepo, shared contracts, schema, migration, seed
  data, artwork extraction, infra, docs, CI.
- **Phase 2:** HTTP server, auth, issuing (single + batch),
  verification, revocation, seed runner, server-side rendering, focus
  suite (Pomodoro, streaks, leaderboard, groups).
- **Phase 3:** `ISSUER` role + invites, GPA, announcements,
  flashcards/notes (SM-2), offline sync.
- **Phase 4:** AI adapter (Claude + stub), file upload/extraction,
  grounded quiz generation, attempts + grading, missed-to-flashcards,
  AI announcement drafts.
- **Phase 5:** group study rooms (SSE, shared timer, chat, reports,
  shared decks/notes) and offline games (score validation +
  idempotency, game leaderboards).
- **Phase 6:** docs completion, VPS deploy guide, ADRs 004–007,
  security checklist, changelog. No new features, no schema change.
