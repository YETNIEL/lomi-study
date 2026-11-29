# Changelog

All notable changes to lomi-study, in reverse chronological order.
Versioning is `0.x.y` until the first deployed release.

## 0.7.0 — 2026-11-29 (Vercel Hobby deployment adaptation)

- The repo now deploys on Vercel Hobby (no card) as ONE project —
  static Vite frontend + a serverless Fastify API on the same origin —
  against the Neon free Postgres. See `docs/DEPLOY_VERCEL.md` for the
  env-var table, the dashboard steps, the verified limits, and what is
  degraded on this tier. **Not deployed yet:** no Vercel login exists in
  this VM, so the dashboard deploy and every Vercel-side check are
  still to be done by the owner.
- `api/index.ts` (new): serverless entry point — lazily builds the
  Fastify app once per function container, connects Prisma, bootstraps
  the seed admin idempotently (a transient DB failure there is logged,
  not fatal), and forwards the platform's `(req, res)` to the app's
  HTTP server. No route, auth, or behaviour change.
- `vercel.json` (new): corepack → pnpm 10.34.9 install (frozen
  lockfile); build = shared → `prisma generate` → API build →
  `prisma migrate deploy` + seed against `DIRECT_DATABASE_URL` →
  web build; output `apps/web/dist`; rewrites `/api/:path*` →
  `/api/index` then SPA fallback to `/index.html`; function
  `maxDuration: 300`, `regions: ["fra1"]`.
- `apps/api/src/index.ts`: `ensureSeedAdmin` is now exported (one-word
  change, no behaviour change). `apps/api/src/services/files.ts`:
  `UPLOAD_DIR` is overridable from the environment (default unchanged;
  `/tmp/lomi-study-uploads` on Vercel). `apps/api/prisma/schema.prisma`:
  `binaryTargets = ["native", "rhel-openssl-3.0.x"]` so the generated
  client runs on Vercel's Amazon Linux runtime.
- Honest limits (verified against Vercel's docs and the code): Hobby
  max duration 300 s — a live SSE room stream is cut there and the
  client reconnects with backoff and re-syncs from the snapshot (the
  timer, derived from `endsAt`, survives); presence is per-instance
  in-memory and can disagree across instances. Request bodies cap at
  4.5 MB (the app's 20 MB upload limit is never reached). No Chromium
  (PNG/PDF export stays `503 RENDER_UNAVAILABLE`), AI off without a
  key, no SMTP, cold starts.
- Verification (2026-11-29, local dev DB): typecheck, lint, format,
  production builds (shared, API, web) all pass; shared 64/64, web
  166/166, API 77/79 — the 2 failures are the Chromium render tests
  returning the designed 503 because no Chromium can launch in this VM
  (environment, not this change); serverless simulation 11/11
  (health, health/db, register/login/me, unknown-token verify 200,
  cold-start seed-admin login, upload into `UPLOAD_DIR`, room create,
  live SSE snapshot) by delegating real HTTP requests to the exported
  handler. Not verified: the real Vercel build, rewrites, function
  bundling, or any Vercel→Neon connection.

## 0.6.0 — 2026-11-29 (Phase 6 release: docs, deploy, security)

- Docs completed and audited against the code: README rewritten (was
  still describing the Phase 1 foundation), ARCHITECTURE rewritten for
  Phases 2–5, RULES audited §1–§20 with three corrections (verify is
  mounted at both `/api/v1/verify/:token` and `/api/verify/:token` and
  unknown tokens return HTTP 200; the forced-password-change flag is
  not enforced as a gate — see the §6 note; an expired room timer reads
  IDLE with 0 s remaining while a stored IDLE timer reads `null`;
  re-muting an already muted member overwrites `mutedUntil`, it is not
  an error), AI.md updated with the Phase 6 re-check.
- DEPLOY.md rewritten for VPS-only Docker Compose: complete `.env`
  table, exact copy-paste steps, health checks at the correct paths
  (`/api/v1/health`, `/api/v1/health/db`), first-login + test-certificate
  - QR-scan verification, TLS requirement, backups, updates,
    troubleshooting. Lists precisely what is still needed from the owner
    to go live (VPS host/IP, SSH user, key/password method, domain if
    any, optional Anthropic key) — none of it has been provided and none
    was invented. `docker compose config` remains **unverified** (no
    Docker in this VM); the first VPS build is the real test.
- ADRs 004–007: SSE (not WebSocket) for rooms; server-side game-score
  validation + idempotency on (`userId`, `game`, `clientTimestamp`);
  room timer derived from `endsAt`; pending-score dequeue-before-submit.
- New `docs/SECURITY_CHECKLIST.md`: OWASP ASVS baseline walked against
  the actual code. Honest gaps recorded before launch: no TLS in the
  stack; forced password change not enforced by the API (a blocking
  web screen was in-progress uncommitted sibling work at audit time,
  client-side only);
  password change does not invalidate other sessions; `/health/db`
  leaks DB error text; dev fallback session secret committed in source;
  `pnpm audit` not run; no account deletion/export; no
  email-verification gate on use.
- Verification: shared 64/64, API 77/77, web 151/151; typecheck, lint,
  format and `pnpm build` all green (see the Phase 6 report).
- No code changes, no schema change, no new features in Phase 6.

## 0.5.0 — 2026-11-28 (Phase 5 group study rooms + offline games)

- Group study rooms (`StudyRoom`, `RoomMember`, `RoomMessage`,
  `RoomTimer`): 8-hex invite codes, case-insensitive join (joining
  twice is 409), HOST/MEMBER roles, host-only mute/unmute/remove and
  timer control, host cannot leave while members remain, room deleted
  when the last member leaves. Chat: 500 chars max (422), 10/min/user/
  room, muted members get 403. Reports flag messages and write an
  audit row. Shared decks/notes listing (`GET /rooms/:id/decks`) by
  reference only.
- SSE live sync (`GET /rooms/:id/events`): replay after `Last-Event-ID`,
  snapshot (timer + presence + last 20 messages), live `timer |
presence | message` events, 25 s heartbeat; presence entries carry
  `mutedUntil`; last-50-events in-memory buffer, per-process (restart
  clears it). Shared timer derived from `endsAt` via
  `deriveRoomTimerState` (shared, unit-tested).
- Offline games (Memory Match, Word Scramble, Hangman, Speed Quiz,
  Arcade): server-validated scores (`validateGameScore`, per-game caps),
  20/hour, idempotent on (`userId`, `game`, `clientTimestamp`) via
  `@@unique` (migration `20261129010000_phase5_score_idempotency`),
  game leaderboards reusing the Phase 2 privacy model. Scores grant
  zero focus/streak credit (integration-tested). Web flushes the
  localStorage pending queue on mount and on `online`, dequeuing
  before submitting (the 3-identical-rows duplicate is fixed).
- Tests: API 77/77 (12 files, incl. the Phase 5 integration suite),
  shared 64/64, web 151/151.

## 0.4.0 — 2026-11-28 (Phase 4 real AI backend + quizzes from files)

- Claude adapter (`@anthropic-ai/sdk` 1.14.0) with structured output,
  Zod validation + up to 2 re-prompts, 60 s timeout, 100 000-char
  prompt limit; stub provider for tests (non-production only); limits
  checked before the call and logged after (`AiUsageLog`); hard caps
  (30/hour/user, $5/day global, $1/day/user; Sonnet-class price
  estimates, not a quote). Model IDs only from env; unset key/model →
  `503 AI_NOT_CONFIGURED`. **No live Claude call made** (no key in
  this VM) — see `docs/AI.md`.
- File upload + extraction (PDF via pdfjs-dist, DOCX via mammoth,
  PPTX via jszip slide XML, TXT as-is; images stored, OCR not
  available and never faked). Limits: 20 MB/file, 50 MB/day/user.
- Grounded quiz generation: ~6000-char chunks, QUALITY model,
  verbatim-excerpt post-validation with `droppedCount`, never padded
  with invented questions, `insufficientSource` for thin sources.
  Attempts (PRACTICE/TIMED/EXAM, 60-min TIMED limit), server-side
  deterministic grading (AI never grades), missed-to-flashcards,
  AI announcement drafts from user-supplied facts only.

## 0.3.0 — 2026-11-28 (Phase 3 GPA + announcements + flashcards + issuer invites)

- GPA calculator on the explicitly labelled unverified placeholder
  4.0 scale (`aastu-placeholder` — never presented as AASTU's official
  scale), target solver, `POST /gpa/calculate` pure math.
- Announcements with Gregorian + Ethiopian dates, posters, plain-text
  rendering; decks/cards with SM-2 spaced repetition (`ReviewLog`),
  notes, offline sync (last-write-wins on `updatedAt`, tombstones,
  max 200 ops/push).
- `ISSUER` role via `POST /admin/invite-issuer` (hashed 24-byte token,
  7-day expiry, single-use) and `POST /auth/accept-invite`; issuers
  may issue but not revoke, manage users or recompute the leaderboard.

## 0.2.0 — 2026-11-28 (Phase 2 Focus Suite + API/web apps)

- Fastify API + React SPA land: auth (argon2id, sessions, httpOnly
  cookies, Origin CSRF check), certificate issue (single + batch),
  verification, revocation, server-side PNG/PDF rendering, admin UI,
  PWA.
- Focus Suite: Pomodoro sessions (server timestamps, anti-cheat caps:
  240 min/session, +10 min grace, 960 min/day, 10 starts/hour), EAT-day
  streaks, leaderboard (opt-in, anonymous option, group-scoped),
  focus groups, one active session per user (partial unique index).

## 0.1.0 — 2026-11-28 (Phase 1 foundation)

- Monorepo scaffold: pnpm workspaces (`apps/*`, `packages/*`), root
  `package.json` with `packageManager` pinned to pnpm 10.34.9, TypeScript
  strict base config, ESLint (flat config) + Prettier.
- `packages/shared` (complete, tested): branding (`PRODUCT_NAME`,
  `AUTHOR`, `FOOTER_TEXT`, `CREDITS` incl. the Adonay Solomon prototype
  credit), constants (`CERT_EVENT_CODE`, `CATEGORIES`, `ROLES`, reserved
  `ISSUER_ROLE`, `OFFICIAL_DRAFT`), public API types, Zod contracts for all
  API inputs, `formatCertificateNumber` (6-digit) and `buildVerifyUrl`.
  19 unit tests, all passing.
- Prisma schema (PostgreSQL 16, Prisma 6.19.3): `User`, `Session`,
  `CertificateTemplate`, `Certificate`, `CertificateCounter`, `AuditLog`.
  Initial migration `20261128173445_init` generated by Prisma, applied with
  `prisma migrate deploy` against a local PostgreSQL 16, all six tables
  confirmed; `prisma validate` passes; `prisma generate` produces a working
  client.
- Seed data for the three certificate templates with citations copied
  verbatim from the prototype and the verified design colours/fonts.
- Artwork extracted from the prototype (edge-band pattern, watermark,
  crest) as reference-only files, with SHA-256 hashes and a README stating
  the AASTU logo is not used in the UI; placeholder crest SVG created.
- Infrastructure: `docker-compose.yml` (web, api, db with healthcheck,
  optional redis via the `cache` profile), `Dockerfile.web`,
  `Dockerfile.api` (with migration entrypoint), `nginx.conf` (SPA + `/api/*`
  proxy only), `.env.example` (placeholders only).
- CI: typecheck, lint, unit tests, `prisma validate`; api/web build jobs
  marked `continue-on-error` until Phase 2 lands their source.
- Docs: README, ARCHITECTURE, RULES, DEPLOY, ADRs 001–003, THIRD_PARTY_NOTICES.

### Known limits of 0.1.0

- No API or web app source yet — the builds for both fail, as expected.
- `docker compose up` is unverified (no Docker in this VM).
- Prisma engine binaries do not download in this VM (Node fetch gets
  `ECONNRESET` through the egress proxy); see `docs/DEPLOY.md` for the
  curl workaround used to verify Prisma here.
