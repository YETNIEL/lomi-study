# lomi-study — free-tier deployment (Render + Neon)

This is the **"use it now, with a link"** deployment: everything runs on
free tiers that need **no credit card anywhere**. It is the demo / first-use
deployment. The real production path is still the VPS deployment in
`docs/DEPLOY.md` — move there when the free tier's limits (below) start to
hurt. Nothing in `docker-compose.yml`, `Dockerfile.api`, `Dockerfile.web`
or `docs/DEPLOY.md` was changed for this deployment.

## Live URLs

| Service | URL |
| --- | --- |
| Web app (open this) | https://lomi-study-web.onrender.com |
| API (same-origin via the web site, `/api/*`) | https://lomi-study-api.onrender.com |
| Database | Neon Postgres (free plan, dashboard only — no public URL) |

If Render renamed a service because a name was taken, the real URLs are
shown in the Render dashboard. `APP_URL` on the API and the `/api/*`
rewrite on the static site must match the real web URL exactly — update
both and re-sync the Blueprint if they differ.

## Architecture

```
Browser ──HTTPS──> Render static site (React SPA, global CDN, never sleeps)
                        │  rewrite /api/* ──> Render web service (Fastify API)
                        │                      │  512 MB, sleeps after 15 min idle
                        │                      └──> Neon Postgres (free plan)
```

### Why the `/api/*` rewrite exists (same-origin auth)

Auth is an `httpOnly` session cookie (`SameSite=Lax`, `Secure` in
production, no `Domain`). The SPA calls `/api/v1` on its **own origin**
(`VITE_API_BASE` defaults to `/api/v1` — see `apps/web/src/config.ts`),
and the static site proxies `/api/*` to the API service. The browser
therefore sees one origin: the cookie is set on the web origin, it is
sent on every same-origin request, and the API's CSRF Origin check
(`APP_URL`) passes. If the SPA called the API origin directly, login
would not stick — do not "simplify" this away.

## What is deployed

- **GitHub repo:** `YETNIEL/lomi-study` (public), branch `main`.
  `render.yaml` at the repo root is the Render Blueprint.
- **API:** Render free web service `lomi-study-api`, Node native runtime
  (not Docker), region `frankfurt`, plan `free` (0.1 CPU, 512 MB).
  Build: `corepack` pnpm 10.34.9, `pnpm install --frozen-lockfile`,
  shared build, `prisma generate`, API build. Start: `prisma migrate
  deploy`, idempotent template `seed`, then `node dist/index.js`.
  Render injects `PORT`; the API reads it from the environment.
  Free plans have no `preDeployCommand`, which is why migrations run in
  the start command — the same order as
  `apps/api/docker-entrypoint.sh` (migrate → seed → start).
- **Web:** Render free static site `lomi-study-web`, publish directory
  `apps/web/dist`. No build-time `VITE_*` variables are needed
  (defaults cover `VITE_API_BASE` and `VITE_APP_URL`).
- **Database:** Neon Postgres, free plan (permanent; 1 GB storage,
  100 CU-hours/month, scales to zero after 5 minutes idle). No card.

## Environment variables (API service)

| Variable | Value / source |
| --- | --- |
| `NODE_ENV` | `production` |
| `NODE_VERSION` | `22` (matches CI) |
| `DATABASE_URL` | **Set in the dashboard** — Neon **pooled** connection string. See below. |
| `APP_URL` | `https://lomi-study-web.onrender.com` (must be the web origin, exactly) |
| `SESSION_SECRET` | `generateValue: true` in the Blueprint (Render generates it) |
| `ADMIN_EMAIL` | `nebiyubiniyams@gmail.com` |
| `ADMIN_PASSWORD` | **Set in the dashboard** — temporary seed-admin password (≥ 12 chars). The app forces a password change on first login, so this is single-use. It is **not** in the repo or this doc. |
| `OFFICIAL_DRAFT` | `true` |
| `CREST_PATH` | `/assets/branding/crest.placeholder.svg` |
| `ANTHROPIC_API_KEY` | Not set — AI features answer `AI_NOT_CONFIGURED` (honest, by design) |
| `SMTP_*` | Not set — verification / password-reset links are logged server-side only |

## Setting it up (first time)

### 1. Neon (database)

1. Sign up at Neon with **Continue with GitHub** (account `YETNIEL`,
   email `nebiyubiniyams@gmail.com`). No card is asked for on the free plan.
2. Create a project (region closest to Frankfurt, Postgres 16/17).
3. Copy the **pooled** connection string (it contains `-pooler` in the
   host, e.g. `...@ep-xxx-pooler.eu-central-1.aws.neon.tech/...`).
   If Prisma reports prepared-statement errors against the pooler,
   append `&pgbouncer=true` to the URL (the URL already carries
   `?sslmode=require`).
4. Paste it as `DATABASE_URL` on the `lomi-study-api` service in Render.

If `prisma migrate deploy` fails through the pooler, run the migration
once with the **direct** (non-pooled) connection string instead, then
switch `DATABASE_URL` back to the pooled one for runtime.

### 2. Render (API + web)

1. Sign up at Render with **Continue with GitHub** (same account).
   No card is asked for on the free plan.
2. Dashboard → **New → Blueprint**, pick the `YETNIEL/lomi-study` repo.
   Render creates `lomi-study-api` and `lomi-study-web` from `render.yaml`.
3. On `lomi-study-api` → Environment, set `DATABASE_URL` (Neon pooled)
   and `ADMIN_PASSWORD` (temporary seed-admin password).
4. Trigger a **Manual Deploy** of `lomi-study-api` (the first Blueprint
   deploy fails until the two values above are set — that is expected).
5. Wait for both services to show **Live**.

### 3. First login

- Admin: sign in at the web URL with `nebiyubiniyams@gmail.com` and the
  temporary password. The app forces a password change on first login;
  after that the temporary password stops working.
- Anyone else: sign up from the web app (email + password). Email
  verification links are only logged server-side on this deployment
  (no SMTP), so new accounts work without clicking a link.

## Free-tier behaviour (expected, not bugs)

- **Cold start:** the free API sleeps after 15 minutes idle. The first
  visit after a sleep takes about 30–60 seconds to wake. The static
  site itself never sleeps, so the page loads and then waits on the API.
- **Neon wake:** the database scales to zero after 5 minutes idle; the
  first query after that takes a few extra seconds.
- **750 hours/month** of free web-service time is more than a month, so
  the API is effectively always available (just asleep when idle).

## What does NOT work on the free tier

- **Certificate PNG / PDF export and announcement posters: unavailable.**
  Rendering needs Playwright Chromium, which is not installed in the
  Node native runtime and would very likely run out of memory on the
  512 MB free instance anyway. The API fails gracefully: those endpoints
  answer `503 RENDER_UNAVAILABLE` with a clear message, and the server
  keeps running. Everything else — sign-up, login, issuing, public
  `/verify` links, revocation, focus sessions, GPA, flashcards, quizzes,
  group study rooms — is pure API + database and works.
- **AI features off.** No Anthropic key is configured; AI drafting and
  quiz generation answer `AI_NOT_CONFIGURED`. Add a key later to turn
  them on (server env only, never in the repo).
- **No email sending.** Verification and password-reset links are only
  written to the API logs.
- **No account deletion / data export yet** (same as the VPS build —
  see `docs/SECURITY_CHECKLIST.md`).

## Files omitted from the GitHub push

The connector used to push this repo cannot transfer binary files, so
7 binary files that exist in the local checkout are **not** in the
GitHub repo:

- `apps/web/public/assets/cert/original/` — `crest.png`,
  `edge-background.png`, `watermark.png` (reference-only artwork; the
  web build deletes this folder from `dist/` anyway — the live site is
  unaffected)
- `apps/web/public/assets/fonts/NotoSansEthiopic.woff2` — the Amharic
  web font. The SPA falls back to device system fonts (fine on phones);
  server-side certificate rendering falls back the same way.
- `apps/web/public/icons/` — `icon-192.png`, `icon-512.png`,
  `icon-maskable-512.png` (PWA install icons; missing icons only affect
  the installed-app icon)

To restore them, upload the 7 files at the same paths via the GitHub
web UI, or `git push` from a machine with GitHub credentials. The local
checkout (`~/workspace/projects/lomi-study`, branch `main`) still has
all of them.

## Verification checklist (run in a real browser)

1. Open the web URL — the app loads.
2. Sign up a new user, log in, reload the page — still logged in.
3. Log in as the seed admin — forced password change appears.
4. Issue a certificate, open its public `/verify/<token>` link — VALID.
5. Start a focus session.
6. Open the GPA page and the flashcards page — both load.
7. Create a group study room — the room and its timer page load.
8. Try a certificate PNG export — expect `503 RENDER_UNAVAILABLE`
   (documented free-tier limitation, not a failure of the deploy).

## Moving to production later

When the free tier's limits hurt (Chromium export, always-on API,
real email), deploy the same repo on a VPS with `docs/DEPLOY.md`.
The VPS path needs a server and a card; this free deployment exists so
people can use the app now, with a link, while that is arranged.
