# Deployment

Target: a single VPS (Ubuntu 24.04) running the Docker Compose stack
(web + api + PostgreSQL 16). Redis is optional (compose profile `cache`)
and unused by any phase so far. **VPS-only by the owner's explicit
choice — never Vercel** (see `docs/ADR/001-docker-over-vercel.md`).

> `docker compose up` has **not** been verified anywhere yet: there is
> no Docker in this VM, so `docker compose config` could not even be run
> here. The first build on a Docker host is the real test of the
> Dockerfiles and compose file. If it fails, fix it there and commit
> the fix. The compose file and Dockerfiles were written from the
> documented behaviour of their base images (`node:22-alpine`,
> `nginx:alpine`, `postgres:16-alpine`, `redis:7-alpine`), not from a
> successful build.

## 0. What is needed from the owner before going live

The VPS access details have **not** been provided. Nothing can be
deployed until the owner supplies all of these:

1. **VPS host / IP address** (e.g. `203.0.113.10`).
2. **SSH user** (e.g. `root`, or a named user with sudo).
3. **SSH authentication method** — a private key file (or its public
   key to install) or a password; and whether SSH is on a non-standard
   port.
4. **Domain name, if any** (e.g. `lomi-study.example.com`) — needed for
   `APP_URL`, TLS, and the verify links. If there is no domain yet,
   the first deploy uses the raw IP and `APP_URL=http://<ip>`.
5. **Anthropic API key, only if AI features should work on day one**
   (optional — the app runs without it; AI routes return
   `503 AI_NOT_CONFIGURED`). Never send a key in chat; put it straight
   into the VPS `.env`.

Do **not** invent any of these. No deploy step below can run without
items 1–3.

## 1. Prepare the VPS

```sh
# On the VPS as root (or with sudo):
apt-get update && apt-get install -y docker.io docker-compose-plugin git openssl curl
systemctl enable --now docker
docker --version && docker compose version
```

Minimum VPS size: 2 vCPU / 2 GB RAM is the working assumption
(certificate rendering runs Chromium). 1 GB may work but has not been
tested — if the API container is killed during a render, raise the
memory first.

## 2. Get the code and the environment file

```sh
git clone <repo-url> lomi-study
cd lomi-study
cp .env.example .env
```

Fill in `.env`. Every variable is described in `.env.example`; the
table below is the complete list — nothing else is read from the
environment.

| Variable                                                            | Required?       | Value                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POSTGRES_USER`                                                     | yes             | `lomi` (default)                                                                                                                                                                                                                                             |
| `POSTGRES_PASSWORD`                                                 | yes             | Long random string — generate, do not reuse anything                                                                                                                                                                                                         |
| `POSTGRES_DB`                                                       | yes             | `lomi_study` (default)                                                                                                                                                                                                                                       |
| `DB_PORT`                                                           | no              | `5432` (host port for Postgres; only needed for direct `psql`)                                                                                                                                                                                               |
| `DATABASE_URL`                                                      | local runs only | Compose builds it from the `POSTGRES_*` values; only set it by hand for non-Docker runs                                                                                                                                                                      |
| `APP_URL`                                                           | yes             | Public base URL, e.g. `https://lomi-study.example.com` (or `http://<vps-ip>` before a domain exists). No trailing slash. Used for verify links and as the allowed Origin for the CSRF check — it must match the URL users actually visit, or POSTs will 403. |
| `PORT`                                                              | no              | `3001` (API port inside the stack)                                                                                                                                                                                                                           |
| `WEB_PORT`                                                          | no              | `80` (host port for the web service)                                                                                                                                                                                                                         |
| `ADMIN_EMAIL`                                                       | yes             | Seed admin email, e.g. your own address                                                                                                                                                                                                                      |
| `ADMIN_PASSWORD`                                                    | yes             | Long random string; change it again after first login (the account is created with `mustChangePassword = true`)                                                                                                                                              |
| `SESSION_SECRET`                                                    | yes             | Long random string; required in production — the API refuses to start without it                                                                                                                                                                             |
| `AI_MODEL_FAST`                                                     | no              | Claude model ID for announcement drafts; leave empty to disable AI                                                                                                                                                                                           |
| `AI_MODEL_QUALITY`                                                  | no              | Claude model ID for quiz generation; leave empty to disable AI                                                                                                                                                                                               |
| `ANTHROPIC_API_KEY`                                                 | no              | Claude API key (server-side only, never commit, never put in the web image)                                                                                                                                                                                  |
| `AI_PROVIDER`                                                       | no              | `claude` (default) or `stub` (tests only — never in production)                                                                                                                                                                                              |
| `AI_DAILY_COST_CAP_USD`                                             | no              | `5` (global daily AI cost cap)                                                                                                                                                                                                                               |
| `AI_USER_DAILY_COST_CAP_USD`                                        | no              | `1` (per-user daily AI cost cap)                                                                                                                                                                                                                             |
| `AI_REQUESTS_PER_HOUR`                                              | no              | `30` (per-user AI requests per rolling hour)                                                                                                                                                                                                                 |
| `AI_PRICE_INPUT_PER_MTOK_USD`                                       | no              | `3.00` (estimate, not a quote)                                                                                                                                                                                                                               |
| `AI_PRICE_OUTPUT_PER_MTOK_USD`                                      | no              | `15.00` (estimate, not a quote)                                                                                                                                                                                                                              |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | no              | Email for issuer invites and password resets; leave empty and those links are only logged server-side (the API warns at boot)                                                                                                                                |
| `CREST_PATH`                                                        | no              | `/assets/branding/crest.placeholder.svg` — leave it until AASTU logo permission is confirmed in writing (ADR 003)                                                                                                                                            |
| `OFFICIAL_DRAFT`                                                    | yes             | `true` — leave it until there is written authorisation to issue on AASTU's behalf (RULES §4)                                                                                                                                                                 |
| `REDIS_PORT`                                                        | no              | `6379` (only with the `cache` profile; unused)                                                                                                                                                                                                               |

Generate each random secret separately:

```sh
openssl rand -base64 32   # run once per secret: POSTGRES_PASSWORD, SESSION_SECRET, ADMIN_PASSWORD
```

Rules: never commit `.env` (it is gitignored); never reuse the same
value for two secrets; never use the local dev values from this repo's
docs or tests (the `lomi-dev-only` database password appears in test
files and is a throwaway local credential, not a deployment value).

## 3. Start the stack

```sh
docker compose up --build -d
docker compose ps
docker compose logs -f api
```

What happens on start:

- `db` starts PostgreSQL 16 with a named volume
  (`lomi-study-db-data`) and a `pg_isready` healthcheck.
- `api` waits for `db` to be healthy, then its entrypoint runs
  `prisma migrate deploy` (applies all 6 pending migrations, up to
  `20261129010000_phase5_score_idempotency`), runs the template seed
  (`pnpm --filter @lomi-study/api run seed`), and starts the API on
  `$PORT` (default 3001).
- `web` builds the SPA, serves it with nginx on `$WEB_PORT`
  (default 80), and proxies `/api/*` to `api:3001`. `/verify` is a
  web route, not proxied.

With Redis (when a later phase needs it — nothing does yet):

```sh
docker compose --profile cache up --build -d
```

## 4. Verify the deployment

Run these on the VPS, in order. Stop at the first failure and see §8.

```sh
# 1. Containers are up and (for db) healthy:
docker compose ps

# 2. API health (the route is /api/v1/health — not /api/health):
curl -s http://localhost/api/v1/health        # expect: {"ok":true}
curl -s http://localhost/api/v1/health/db     # expect: {"ok":true}

# 3. The SPA loads:
curl -s -o /dev/null -w "%{http_code}\n" http://localhost/
curl -s http://localhost/ | head -c 200       # expect the SPA's index.html

# 4. Tables exist (all six migrations applied):
docker compose exec db psql -U lomi -d lomi_study -c '\dt'
# Expect: User, Session, CertificateTemplate, Certificate,
# CertificateCounter, AuditLog, FocusSession, StreakDay,
# LeaderboardEntry, FocusGroup, FocusGroupMember, GpaProfile, Course,
# Announcement, Deck, Card, ReviewLog, Note, SyncTombstone,
# InviteToken, UploadedFile, Quiz, QuizQuestion, QuizAttempt,
# AiUsageLog, StudyRoom, RoomMember, RoomMessage, RoomTimer,
# GameScore, _prisma_migrations
```

Then, in a browser, do the first-login check:

1. Open the site, log in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
2. **Change the admin password immediately.** On first login the app
   shows a blocking change-password screen (and the API refuses every
   other route until the password is changed, HTTP 403
   `PASSWORD_CHANGE_REQUIRED`). If no on-screen prompt appears, change
   it with the API directly:
   `curl -s -X POST http://localhost/api/v1/auth/change-password -H 'Content-Type: application/json' -b <cookie-file> -d '{"newPassword":"<new-long-password>"}'` after logging in with `-c <cookie-file>`. A seed admin may omit `currentPassword` on this first change. Do not keep using the bootstrap password.
3. Issue a test certificate (Admin → issue, template Coordinator, any
   name) and confirm it appears with a number like
   `AASTU-FW26-CO-000001`.
4. Open its verify link (`/verify/<token>`) in a private window and
   confirm it shows valid.
5. Download the PNG, scan the QR code with a phone, and confirm it
   opens the same verify page. Revoke the test certificate afterwards
   (it stays verifiable as revoked) or leave it as a known test record.
6. If AI is configured, generate one announcement draft and one quiz
   from a short uploaded PDF, and record the outcome in `docs/AI.md`
   (the first live Claude call is still unverified).

## 5. TLS (do this before any real user signs up)

The compose stack serves plain HTTP on port 80 only — there is no TLS
in it. Do not collect real passwords over plain HTTP on a public VPS.
Pick one:

- **Recommended:** put Caddy or nginx + certbot in front of the stack
  on the VPS, terminating TLS for the domain and proxying to
  `localhost:80`. Set `APP_URL=https://<domain>` afterwards and
  restart (`docker compose up -d`), because `APP_URL` is the allowed
  Origin for the CSRF check and the base of the verify links.
- Or terminate TLS at a cloud load balancer / CDN in front of the VPS.

Until TLS is in place, treat the deployment as a staging check, not a
launch.

## 6. Database backups

The database lives in the named volume `lomi-study-db-data`. Back it up
with `pg_dump` from the running container — never copy the volume files
while PostgreSQL is running.

```sh
# One-off backup (run from the repo directory on the VPS):
docker compose exec -T db pg_dump -U lomi -d lomi_study > "backup-$(date +%Y%m%d%H%M%S).sql"

# Restore into an empty database (stop the api first so nothing writes mid-restore):
docker compose stop api
docker compose exec -T db psql -U lomi -d lomi_study < backup-YYYYMMDDHHMMSS.sql
docker compose start api
```

Recommended schedule: a nightly `pg_dump` via cron, kept for 30 days,
copied off the VPS (e.g. `rsync` to a second machine or object storage).
Test a restore at least once before the first real event — an untested
backup is not a backup.

```sh
# Example nightly cron (as root, adjust paths):
# 0 3 * * * cd /root/lomi-study && docker compose exec -T db pg_dump -U lomi -d lomi_study > /var/backups/lomi-study/backup-$(date +\%Y\%m\%d).sql && find /var/backups/lomi-study -name 'backup-*.sql' -mtime +30 -delete
```

Also back up `.env` itself (off the VPS, in a password manager — it
holds the database password, session secret and admin password). There
is no recovery for a lost `POSTGRES_PASSWORD` except resetting it in
the database (and updating `.env` to match); a changed
`SESSION_SECRET` invalidates outstanding password-reset and
email-verification tokens (they are HMAC-signed with it) but not
existing sessions, which are opaque database rows.

## 7. Updating

```sh
git pull
docker compose up --build -d
```

The API entrypoint runs `prisma migrate deploy` on every start, so a
rebuild applies new migrations automatically. If the container was
already running and you only changed the image, the rebuild restarts it
anyway. After an update, re-run the §4 health checks.

## 8. Logs and troubleshooting

```sh
docker compose logs -f api
docker compose logs -f web
docker compose logs -f db
docker compose ps
```

- **API exits on start:** read the api logs; the entrypoint stops the
  container if `prisma migrate deploy` fails (usually a wrong
  `DATABASE_URL` — in compose that means a wrong `POSTGRES_PASSWORD`
  or `POSTGRES_DB`) or if `SESSION_SECRET` is missing in production.
- **`/api/*` returns 502:** the api container is down or unhealthy —
  check `docker compose ps` and the api logs.
- **POSTs return 403 "Origin not allowed":** `APP_URL` does not match
  the URL the browser used. Set `APP_URL` to the exact public origin
  (scheme + host + port if non-standard) and restart the api.
- **Verify page loads but the certificate is "not found":** the token
  in the URL must match the stored `publicToken` exactly; check the
  link was copied whole (QR codes encode the full URL).
- **Certificate numbers jump or duplicate:** stop issuing immediately;
  check `CertificateCounter` and read `docs/RULES.md` rule 1. Do not
  hand-edit counter rows without recording why.
- **AI routes return 503 `AI_NOT_CONFIGURED`:** `ANTHROPIC_API_KEY`,
  `AI_MODEL_FAST` or `AI_MODEL_QUALITY` is unset — see §2. This is
  expected when AI is not configured.
- **Uploads fail with 429:** the per-user daily upload quota is 50 MB
  (20 MB per file) — see `docs/RULES.md` §18.
- **Rooms show everyone offline after an API restart:** expected —
  presence is in-memory per process (ADR 004). Users reappear when
  they reconnect.

## 9. Prisma engines in this VM

On a normal network, `pnpm install` runs the `@prisma/engines`
postinstall, which downloads the Prisma engine binaries from
`binaries.prisma.sh`. In this VM that download fails: Node's network
stack gets `ECONNRESET` through the egress proxy (the Prisma CLI and
postinstall use Node fetch), while `curl` to the same host works. The
workaround used for verification (Prisma 6.19.3, engines commit
`c2990dca591cba766e3b7ef5d9e8a84796e47ab7`, platform
`debian-openssl-3.0.x`):

```sh
# Download with curl (works where Node fetch does not):
mkdir -p /tmp/prisma-engines
curl -sL -o /tmp/prisma-engines/schema-engine.gz \
  https://binaries.prisma.sh/all_commits/c2990dca591cba766e3b7ef5d9e8a84796e47ab7/debian-openssl-3.0.x/schema-engine.gz
gunzip /tmp/prisma-engines/schema-engine.gz
curl -sL -o /tmp/prisma-engines/libquery_engine.so.node.gz \
  https://binaries.prisma.sh/all_commits/c2990dca591cba766e3b7ef5d9e8a84796e47ab7/debian-openssl-3.0.x/libquery_engine.so.node.gz
gunzip /tmp/prisma-engines/libquery_engine.so.node.gz

# Place them where Prisma looks:
cp /tmp/prisma-engines/schema-engine \
  node_modules/.pnpm/@prisma+engines@6.19.3/node_modules/@prisma/engines/schema-engine
cp /tmp/prisma-engines/libquery_engine.so.node \
  node_modules/.pnpm/prisma@6.19.3_typescript@5.9.3/node_modules/prisma/libquery_engine-debian-openssl-3.0.x.so.node
chmod +x node_modules/.pnpm/@prisma+engines@6.19.3/node_modules/@prisma/engines/schema-engine

# Then run Prisma with the schema engine pointed at explicitly:
PRISMA_SCHEMA_ENGINE_BINARY=/tmp/prisma-engines/schema-engine CHECKPOINT_DISABLE=1 \
  pnpm --filter @lomi-study/api exec prisma validate
```

`prisma validate`, `prisma migrate diff`, `prisma migrate deploy` and
`prisma generate` were all verified this way against a local PostgreSQL 16.
This workaround is VM-specific; do not bake it into the Dockerfiles or CI —
on a normal network the postinstall works and the CLI downloads engines
itself. **Do not run `pnpm install` in this VM** — it can wipe the
manually seeded engines; if API tests then fail with
`PrismaClientInitializationError`, re-seed them with the curl steps
above (including `query-engine-debian-openssl-3.0.x` and
`libquery_engine.so.node` in
`node_modules/.pnpm/@prisma+engines@6.19.3/node_modules/@prisma/engines/`).
