#!/bin/sh
# lomi-study api entrypoint: apply pending Prisma migrations, then start the API.
# DATABASE_URL must be set (docker-compose.yml provides it). Exits non-zero
# if the migrations fail, so the container does not start against a stale schema.
set -e
echo "lomi-study api: applying database migrations..."
pnpm --filter @lomi-study/api exec prisma migrate deploy
echo "lomi-study api: seeding certificate templates..."
pnpm --filter @lomi-study/api run seed
echo "lomi-study api: starting..."
exec "$@"
