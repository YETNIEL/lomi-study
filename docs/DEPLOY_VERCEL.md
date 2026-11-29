# Deploying lomi-study on Vercel (Hobby, no card) + Neon Postgres

**Status: code ready, NOT deployed.** The repo is adapted so one Vercel
project serves the whole stack — the Vite frontend as static files and
the Fastify API as a single serverless function — against the
already-running Neon free Postgres (Frankfurt). The deploy itself is a
dashboard flow (import repo → set env vars → deploy); no Vercel login
exists in this VM, so nobody has run it yet. Everything below is what
the person doing the deploy needs: the env-var names, the exact steps,
the verified platform limits, and what is degraded on this tier.

This is an alternative to `docs/DEPLOY.md` (VPS + Docker Compose). Render
is documented in `docs/DEPLOY_FREE.md` and is **blocked**: new Render
accounts must add a credit card for identity verification before any
service, even a free one. Vercel Hobby has never asked this account for
a card, which is why it was chosen.

## 1. How it is put together

One Vercel project, one origin (`https://<project>.vercel.app`):

| Request                     | Served by                                            |
| --------------------------- | ---------------------------------------------------- |
| `/` and all frontend routes | Static files from `apps/web/dist` (Vite build)       |
| `/api/*`                    | Serverless function `api/index.ts` (Node.js runtime) |

One origin matters: the session cookie is `httpOnly`, `SameSite=Lax`,
and the API's CSRF check compares `Origin`/`Referer` against
`APP_URL`. Same-origin `/api` keeps both working exactly as they do
behind the single VPS server — no CORS, no cookie-domain work.

### Files changed for Vercel (nothing else)

- **`api/index.ts` (new)** — the serverless entry point. It lazily
  builds the Fastify app once per function container (`buildApp` from
  `apps/api/dist`), connects Prisma, bootstraps the seed admin
  idempotently, and hands the platform's `(req, res)` to the app's
  underlying HTTP server (`app.server.emit("request", req, res)`).
  Vercel's rewrite is transparent: the function still sees the
  **original** request URL in `req.url`, so every route behaves as
  before. There is no listener and no long-lived process. No route,
  auth, or behaviour change lives here.
- **`api/package.json` (new)** — `{"type": "module"}` and nothing
  else. This is load-bearing: the API bundle is ESM, and Vercel
  decides the function file's module format from the nearest
  `package.json`. Without it the entry compiles to CommonJS, its
  imports become `require()`, and every `/api/*` call 500s with
  `ERR_REQUIRE_ESM` (seen live 2026-11-29). The entry also loads the
  bundle with dynamic `import()` rather than static imports, for the
  same reason. `api/` is deliberately NOT a pnpm workspace member
  (`pnpm-workspace.yaml` lists only `apps/*` and `packages/*`), so
  this file does not affect installs.
- **`vercel.json` (new)** — install command (corepack → pnpm 10.34.9,
  frozen lockfile), build command (shared → `prisma generate` → API
  build → `prisma migrate deploy` → seed → web build), output
  directory `apps/web/dist`, rewrites (`/api/:path*` → `/api/index`,
  then everything else → `/index.html` for the SPA), and the function
  config (`maxDuration: 300`, `regions: ["fra1"]` — Frankfurt,
  closest to the Neon database in `eu-central-1`).
  `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` is set for the build so the
  Playwright postinstall does not try to download a browser. The build
  command itself lives in the root `package.json` as the `vercel:build`
  script and `vercel.json` only calls `pnpm vercel:build` — Vercel's
  dashboard rejects build commands longer than 256 characters and the
  full chain is ~375.
- **`apps/api/src/index.ts`** — one-word change: `ensureSeedAdmin` is
  now exported so the serverless entry can call it. No behaviour
  change; the long-lived server calls it the same way.
- **`apps/api/src/services/files.ts`** — `UPLOAD_DIR` may now be set
  from the environment (`UPLOAD_DIR=/tmp/lomi-study-uploads` on
  Vercel). Default is unchanged (`apps/api/uploads/`). Vercel's
  filesystem is read-only except `/tmp`, so without this the quiz
  upload endpoint would fail. The stored file is only needed
  transiently — extraction runs at upload time and quiz generation
  reads the extracted text from the database, never the file — so
  pointing it at an ephemeral `/tmp` path is harmless.
- **`apps/api/prisma/schema.prisma`** — the Prisma generator now has
  `binaryTargets = ["native", "rhel-openssl-3.0.x"]`. Vercel's runtime
  is Amazon Linux (OpenSSL 3); without the `rhel-openssl-3.0.x` engine
  the generated client cannot run there. `prisma generate` at build
  time downloads that engine (a normal network, unlike this VM).
- **`.env.example`** — documents `UPLOAD_DIR` and
  `DIRECT_DATABASE_URL` (Vercel-only, see §2).
- **`CHANGELOG.md`** — 0.7.0 entry.

No new dependencies. No secrets anywhere in the repo.

## 2. Environment variables (dashboard only — never in the repo)

Set these in the Vercel dashboard: project → Settings → Environment
Variables, scope **Production** (and Preview if a preview deploy is
wanted). Names only — the values live with the owner.

| Variable                                                                        | Value (where it comes from)                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                  | Neon **pooled** connection string for the `lomi-study` project, with `&pgbouncer=true` appended (e.g. `...?sslmode=require&pgbouncer=true`). Runtime queries go through the pooler.                                                                                                                                                                      |
| `DIRECT_DATABASE_URL`                                                           | Neon **direct** (non-pooled) connection string for the same database. Used only at build time by `prisma migrate deploy` + `seed`: Prisma migrate takes session-level advisory locks, which fail on PgBouncer transaction mode. If this is left unset the build falls back to `DATABASE_URL` and the migrate step will most likely fail loudly — set it. |
| `SESSION_SECRET`                                                                | Generate a fresh random value (e.g. `openssl rand -hex 32`). Required in production; the app refuses to boot without it.                                                                                                                                                                                                                                 |
| `APP_URL`                                                                       | The deployed URL, e.g. `https://lomi-study.vercel.app`. This is the origin the CSRF check trusts and the base of the `/verify/:token` links in certificates.                                                                                                                                                                                             |
| `ADMIN_EMAIL`                                                                   | The seed admin's email.                                                                                                                                                                                                                                                                                                                                  |
| `ADMIN_PASSWORD`                                                                | The temporary seed-admin password (the one created with the Neon database). **Change it immediately after the first login** — the app forces a password change on first login.                                                                                                                                                                           |
| `UPLOAD_DIR`                                                                    | `/tmp/lomi-study-uploads`                                                                                                                                                                                                                                                                                                                                |
| `AI_MODEL_FAST` / `AI_MODEL_QUALITY`                                            | Only if AI is wanted. Model IDs from env only (never hardcode).                                                                                                                                                                                                                                                                                          |
| `ANTHROPIC_API_KEY`                                                             | Only if AI is wanted. Without it, quiz generation answers 503 `AI_NOT_CONFIGURED`.                                                                                                                                                                                                                                                                       |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM`             | Optional. Without SMTP, password-reset/verification links are only written to the server log.                                                                                                                                                                                                                                                            |
| `AI_DAILY_COST_CAP_USD` / `AI_USER_DAILY_COST_CAP_USD` / `AI_REQUESTS_PER_HOUR` | Optional; defaults are in `.env.example`.                                                                                                                                                                                                                                                                                                                |
| `CREST_PATH` / `OFFICIAL_DRAFT`                                                 | Defaults are fine (`OFFICIAL_DRAFT=true` until AASTU logo permission is confirmed — see `docs/ADR/003-placeholder-crest.md`).                                                                                                                                                                                                                            |
| `NODE_ENV`                                                                      | `production` (Vercel sets this automatically; do not override).                                                                                                                                                                                                                                                                                          |

Do **not** set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` — there is no
Chromium on Vercel (see §4).

## 3. Deploy steps (dashboard)

1. In Vercel: **Add New → Project → Import** the GitHub repository
   **`YETNIEL/lomi-study`** (branch `main`). Root directory: the repo
   root (default). Framework preset: leave it — `vercel.json` drives
   the build (install, build, output directory are all explicit).
2. Set every variable in §2 (Production scope at minimum).
3. **Deploy.** The build runs: shared build → `prisma generate` →
   API build → `prisma migrate deploy` against `DIRECT_DATABASE_URL`
   → `seed` (upserts the 3 certificate templates) → web build.
   Expect the build to take a few minutes on first deploy (Prisma
   engine download + Vite build).
4. Verify on the live URL (see §5), then log in as the seed admin and
   change the password when prompted.
5. If the build-time migrate ever fails: remove the migrate + seed
   steps from `buildCommand` in `vercel.json`, redeploy, and run
   `prisma migrate deploy` + `prisma db seed` once against Neon from
   any machine that has the repo and the **direct** URL
   (`DATABASE_URL=<direct-url> pnpm --filter @lomi-study/api run prisma:migrate`
   then `... run seed`). Migrations are idempotent; re-running them is
   safe.

## 4. Verified Vercel Hobby limits (from Vercel's own docs)

Read 2026-11-29 from `vercel.com/docs/functions/limitations`
(last updated 2026-08-24 on the page) and the serverless-functions
docs. Hobby figures:

- **Max duration: 300 s** — default and maximum on Hobby with Fluid
  compute (default for new projects since 2026-04-23). Exceeding it
  returns `504 FUNCTION_INVOCATION_TIMEOUT`; the clock includes
  streamed responses.
- **Request body: 4.5 MB** by default. The 20 MiB option is a public
  beta that needs Pro/Enterprise with Performance (4 GB) memory plus
  `VERCEL_SUPPORT_LARGE_REQUEST_BODY=1` — **not available on Hobby**.
  Exceeding it returns `413 FUNCTION_PAYLOAD_TOO_LARGE`.
  Response bodies are also 4.5 MB except streamed responses (exempt).
- **Bundle size: 250 MB** uncompressed (large-functions beta up to
  5 GB, Pro+).
- **Memory: 2 GB / 1 vCPU** on Hobby (default and maximum).
- **File descriptors: 1,024**, shared across concurrent executions.
- **Region:** one region per function on Hobby; this project uses
  `fra1` (Frankfurt), closest to Neon `eu-central-1`.
- **Filesystem:** read-only except `/tmp` (ephemeral, per invocation).
- **Cold starts:** the first request after idle waits for a container
  start + the Fastify cold start (Prisma connect + seed-admin check).
  Expect roughly 30–60 s on a first visit after idle, then warm
  responses.

### What is degraded on Vercel (honest, verified against the code)

- **Group-study rooms (SSE): the live stream is cut at 300 s.**
  The function is killed and the client sees the stream end. This is
  **not** a broken room: the web client (`useRoomEvents.ts`) manages
  reconnect itself with exponential backoff (1 s, 2 s, 4 s, … capped
  at 30 s), shows an honest "reconnecting…" state, and re-syncs from
  the snapshot on reconnect; the room timer is derived server-side
  from `endsAt`, so it survives the cut. What does **not** survive
  cleanly: presence is in-memory and per-process, and Vercel may route
  different clients to different function instances, so the
  who's-online list can disagree across instances. Worse than the
  single-instance VPS/Render setup, where presence was at least
  consistent for everyone on that instance.
- **Quiz uploads are capped at 4.5 MB by Vercel.** The app's own
  20 MB limit is never reached; a larger file gets Vercel's 413 before
  the app sees it.
- **No certificate PNG/PDF export.** No Chromium on Vercel and none is
  installed; those endpoints answer `503 RENDER_UNAVAILABLE`, exactly
  as they do on any host without Chromium. Issuing, verifying and
  listing certificates work; only the rendered download is affected.
- **AI off without a key** (`503 AI_NOT_CONFIGURED`); **no SMTP**
  (links are server-logged only); **cold starts** on first visit after
  idle.
- **Rate limiting is per-instance in-memory**, so on Vercel it is less
  strict than on a single server (each function instance keeps its own
  counters).

## 5. What was verified (locally, 2026-11-29) and what was not

Verified in this VM against the recreated local dev DB
(`lomi_study_verify`, Postgres 16; the Neon database was never touched):

- `pnpm typecheck` (shared + API) — pass. `api/index.ts` typechecks
  from the repo root.
- `pnpm lint` (whole repo, incl. `api/index.ts`) — pass.
- `pnpm format` (`prettier --check .`) — pass.
- Tests: shared **64/64**, web **166/166**, API **77/79**. The 2 API
  failures are the Chromium render tests (certificate PNG in
  `integration.test.ts`, announcement PDF in
  `phase3.integration.test.ts`): they expect 200 and get the designed
  `503 RENDER_UNAVAILABLE` because **no Chromium can launch in this
  VM** — the only browser present (`/opt/meta-chromium/chrome`)
  refuses to start ("Hatch WebGL domain policy is required for browser
  startup"), and `/usr/bin/google-chrome` does not exist. This is the
  environment, not the Vercel change: the render path is untouched by
  this diff, and the 503 is the app's correct behaviour without
  Chromium — the same 503 Vercel will return.
- Production builds: shared + API (`tsc`) + web (`vite build`, PWA
  40 entries) — all pass.
- `prisma generate` with the new `binaryTargets` — pass (both the
  native and the `rhel-openssl-3.0.x` engines; the rhel engine was
  fetched with `curl` because Node fetch is blocked by the VM's egress
  proxy — on Vercel's build network the download works normally).
- **Serverless simulation, 11/11 checks passed.** No `vercel dev`
  (needs a login) — instead a plain `node:http` server delegated every
  `(req, res)` to the exported handler from `api/index.ts`, exactly
  the way Vercel's Node runtime invokes it, with the local dev DB and
  `UPLOAD_DIR=/tmp/lomi-study-uploads`. It exercised the cold start
  (app build + Prisma connect + seed-admin bootstrap) and then:
  `GET /api/v1/health` 200, `GET /api/v1/health/db` 200, register 201,
  login 200 with a `lomi_session` cookie, `GET /api/v1/auth/me` 200,
  `GET /api/verify/<unknown-token>` 200 (RULES §2), seed-admin login
  200 (proves the cold-start `ensureSeedAdmin` ran), quiz upload 201
  with the file landing under `/tmp/lomi-study-uploads`, room create
  201, and a live SSE `GET /api/v1/rooms/:id/events` returning
  `text/event-stream` with a `snapshot` event (timer `IDLE`).

**Not verified** (cannot be verified without the real deploy):

- The Vercel build itself (install → buildCommand → output), the
  rewrites (`/api/:path*` → `/api/index`, SPA fallback), and the
  function bundling of `api/index.ts` + `apps/api/dist`.
- Any connection from Vercel to Neon (pooled runtime URL, direct
  build-time URL, `?pgbouncer=true` behaviour, Frankfurt latency).
- The build-time `prisma migrate deploy` + `seed` against Neon.
- Real cold-start time on Vercel, and the 300 s SSE cut in practice
  (the client reconnect logic is verified in the web unit tests, not
  against a live 300 s kill).

First thing to check after the dashboard deploy: `GET /api/v1/health`
and `GET /api/v1/health/db` on the live URL, then register, log in,
issue a test certificate, and open its `/verify/:token` link.
