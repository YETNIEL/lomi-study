# lomi-study

A multi-user study platform for students at Addis Ababa Science and
Technology University (AASTU), built by **Nebiyu Biniyam Solomon**.
Upload a document and get flashcards, notes, quizzes and a tutor grounded
in that document; track focus with Pomodoro timers and streaks; check your
GPA; study together in live rooms; play offline games — and issue
verifiable certificates for AASTU events.

> **Not official AASTU.** Nothing in this project claims to be an official
> AASTU system or document. Certificates issued here are **drafts**
> (`OFFICIAL_DRAFT=true`) until the platform has written authorisation to
> issue on AASTU's behalf. The AASTU logo is not used: rendered
> certificates carry a clearly marked placeholder crest. See
> `docs/RULES.md` §4/§8 and `docs/ADR/003-placeholder-crest.md`.

**Status: Phase 6 (release) — all six phases built and tested.**
Shared 64/64 tests (8 files), API 77/77 (12 files), web 151/151
(24 files) at HEAD `0aa270d`. The stack has **not** yet been deployed to
a VPS: `docker compose up` is unverified (no Docker in this VM) and no
VPS host/SSH credentials have been provided. See `docs/DEPLOY.md` for
exactly what is still needed to go live. A Vercel Hobby path (no card,
Neon Postgres, one project) is adapted in `docs/DEPLOY_VERCEL.md` and
also not yet deployed.

## Stack

- **Monorepo:** pnpm 10.34.9 workspaces (`apps/*`, `packages/*`),
  TypeScript strict, ESLint + Prettier, exact pinned versions.
- **API:** Node 22, Fastify 5, Prisma 6.19.3 (do not upgrade to Prisma 7),
  PostgreSQL 16. Auth is argon2id passwords + opaque session tokens
  (SHA-256 hashed) in httpOnly `SameSite=Lax` cookies, with an
  Origin/Referer CSRF check on state-changing routes.
- **Web:** React 19 SPA (Vite 8, Tailwind 4, TanStack Query 5), PWA with
  offline storage (Dexie/IndexedDB) for study data and game scores.
- **AI:** Claude via `@anthropic-ai/sdk` 1.14.0, model IDs only from env
  (`AI_MODEL_FAST` / `AI_MODEL_QUALITY`); a stub provider for tests.
  No live Claude call has been made yet — see `docs/AI.md`.
- **Certificates:** server-side PNG (2808×1985) / PDF (A4) rendering
  with Playwright + Chromium; QR codes link to `/verify/:token`.
- **Deploy:** Docker Compose on a single VPS (Ubuntu 24.04) — web
  (nginx) + api + PostgreSQL 16, optional Redis via the `cache` profile.
  **VPS-only by the owner's explicit choice; never Vercel**
  (see `docs/ADR/001-docker-over-vercel.md`).

## What is in this repo

| Path                                                                   | Contents                                                                                                                                                        |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared`                                                      | Branding, constants, public API types, Zod request contracts, helpers (SM-2, GPA, Ethiopian calendar, EAT dates, room-timer derivation, game-score validation). |
| `apps/api`                                                             | Fastify API, Prisma schema + 6 migrations, services, AI adapter, certificate renderer, upload extraction.                                                       |
| `apps/web`                                                             | React SPA: auth, certificates, focus, GPA, announcements, flashcards/notes, quizzes, rooms, games, PWA.                                                         |
| `docker-compose.yml`, `Dockerfile.api`, `Dockerfile.web`, `nginx.conf` | Deployment stack (see `docs/DEPLOY.md`).                                                                                                                        |
| `docs/`                                                                | Architecture, binding rules, AI, deployment, security checklist, ADRs.                                                                                          |

## Features by phase

- **Phase 1 — Foundation:** monorepo, shared contracts, Prisma schema
  (User, Session, Certificate*, AuditLog), certificate numbering via
  `CertificateCounter`, verification via `publicToken`, seed templates
  (Coordinator / Supervisor / Volunteer, event `AASTU-FW26`), infra + CI.
- **Phase 2 — Focus Suite:** Pomodoro sessions (server timestamps,
  anti-cheat caps), EAT-day streaks, leaderboard (opt-in, anonymous
  option), focus groups, one active session per user (partial unique
  index), session-start rate limit.
- **Phase 3 — GPA, announcements, flashcards, issuer invites:** GPA
  calculator on the explicitly labelled **unverified placeholder**
  4.0 scale (`aastu-placeholder` — never presented as AASTU's official
  scale), announcements with Gregorian + Ethiopian dates and posters,
  decks/cards with SM-2 spaced repetition, notes, offline sync
  (last-write-wins + tombstones), `ISSUER` role via emailed invites.
- **Phase 4 — Real AI + quizzes:** Claude adapter (structured output
  with Zod validation + retries, cost caps, usage logging), stub
  provider for tests, file upload + text extraction (PDF/DOCX/PPTX/TXT;
  images stored, OCR not available — never faked), grounded quiz
  generation (verbatim-excerpt post-validation, never padded with
  invented questions), attempts with server-side deterministic grading,
  missed-to-flashcards, AI announcement drafts.
- **Phase 5 — Rooms + games:** group study rooms with SSE live sync
  (snapshot + replay + heartbeat, in-memory per process), shared
  server-derived timer, chat (500 chars, rate-limited, host mute),
  reports, shared decks/notes listing; offline games (Memory Match,
  Word Scramble, Hangman, Speed Quiz, Arcade) with server-validated,
  idempotent score submission — scores grant **zero** focus/streak credit.
- **Phase 6 — Release:** completed docs, VPS deploy guide, ADRs for the
  Phase 5 decisions, security checklist, changelog. No new features.

## Quickstart — local development

Prerequisites: Node 20+, pnpm 10.34.9, PostgreSQL 16 (local install or
Docker). In this VM, pnpm lives at `~/.local/bin/pnpm`
(`export PATH="$HOME/.local/bin:$PATH"`).

```sh
git clone <repo-url> lomi-study
cd lomi-study
cp .env.example .env        # fill in the real values (see docs/DEPLOY.md §2)
pnpm install
pnpm typecheck
pnpm lint
pnpm test                   # shared package tests
pnpm --filter @lomi-study/api test      # API tests (needs DATABASE_URL, see below)
pnpm --filter @lomi-study/web test      # web tests
pnpm build                  # shared + api + web builds
```

API tests need a PostgreSQL database (the suite uses its own schema;
never point it at the deployment database):

```sh
DATABASE_URL=postgresql://lomi:lomi-dev-only@localhost:5432/lomi_study_verify \
  PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/google-chrome \
  pnpm --filter @lomi-study/api test
```

Run the API locally with `pnpm --filter @lomi-study/api run dev` and the
web app with `pnpm --filter @lomi-study/web run dev` (Vite proxies
`/api` to the API).

## Quickstart — Docker (VPS)

```sh
cp .env.example .env        # fill in every value — see docs/DEPLOY.md §2
docker compose up --build -d
curl -s http://localhost/api/v1/health
curl -s http://localhost/api/v1/health/db
```

Full steps, first-login checks, backups, updates and troubleshooting:
`docs/DEPLOY.md`. **Unverified:** `docker compose up` has never run
successfully anywhere yet (no Docker in this VM); the first build on the
VPS is the real test.

## Testing

| Command                              | Suite                                                                       |
| ------------------------------------ | --------------------------------------------------------------------------- |
| `pnpm test`                          | Shared: 64 tests, 8 files                                                   |
| `pnpm --filter @lomi-study/api test` | API: 77 tests, 12 files (unit + HTTP integration, incl. Phase 3/4/5 suites) |
| `pnpm --filter @lomi-study/web test` | Web: 151 tests, 24 files                                                    |
| `pnpm typecheck`                     | `tsc --noEmit` for shared + API                                             |
| `pnpm lint` / `pnpm format`          | ESLint / Prettier check over the repo                                       |
| `pnpm build`                         | Builds shared, API and web                                                  |

Two honest limits, recorded in the code and docs rather than hidden:

- **Prisma engine downloads fail in this VM.** Node fetch gets
  `ECONNRESET` through the egress proxy; `curl` to the same host works.
  The workaround (curl the engine binaries into `node_modules`) is in
  `docs/DEPLOY.md`. **Do not run `pnpm install` in this VM** — it can
  wipe the manually seeded engines. On a normal network `pnpm install`
  downloads them automatically.
- **Migrations are applied via psql in this VM**, never via the Prisma
  CLI (its startup network call fails through the proxy). On the VPS
  the API entrypoint runs `prisma migrate deploy` normally.

## Certificate model (short version)

- Three templates: Coordinator (`CO`), Supervisor (`SU`), Volunteer
  (`VO`), event code `AASTU-FW26`, citations copied verbatim from the
  prototype.
- Numbers are `AASTU-FW26-CO-000001` (6 digits), allocated from
  `CertificateCounter` inside a transaction — never computed from a row
  count.
- Every certificate gets a random `publicToken`; `/verify/:token` is the
  only public verification path. Revocation keeps the record and marks
  it `REVOKED` with a reason; revoked certificates stay verifiable as
  revoked.
- Full rules: `docs/RULES.md`.

## Docs

- `docs/ARCHITECTURE.md` — system shape, data model, request flows,
  SSE/presence, offline sync, AI pipeline.
- `docs/RULES.md` — the binding rules (§1–§20), audited against the code
  in Phase 6.
- `docs/AI.md` — AI adapter, caps, prompts, grounding; live-call status.
- `docs/DEPLOY.md` — VPS deployment, `.env` values, backups, updates,
  troubleshooting.
- `docs/SECURITY_CHECKLIST.md` — OWASP ASVS baseline walk against the
  actual code, with honest gaps.
- `docs/ADR/` — 001 Docker over Vercel, 002 server-side rendering,
  003 placeholder crest, 004 SSE for rooms, 005 server-side score
  validation + idempotency, 006 room timer derived from `endsAt`,
  007 pending-score dequeue-before-submit.
- `CHANGELOG.md`, `THIRD_PARTY_NOTICES.md`, `LICENSE` (MIT, Nebiyu
  Biniyam Solomon, 2026).
