# Third-party notices — API (`@lomi-study/api`)

This file lists the third-party packages the API depends on directly, with
the exact pinned version and the license declared in each package's own
`package.json` (read from `node_modules`). The complete transitive
closure, with integrity hashes, is pinned in the repo-root
`pnpm-lock.yaml`. This file is maintained by the api worker; the
coordinator merges it into the repo-root `THIRD_PARTY_NOTICES.md` (do not
edit that file directly).

The lomi-study code itself is under the repo-root `LICENSE` (MIT,
Copyright (c) 2026 Nebiyu Biniyam Solomon).

## Runtime dependencies

| Package               | Version | License    |
| --------------------- | ------- | ---------- |
| `@fastify/cookie`     | 11.1.5  | MIT        |
| `@fastify/helmet`     | 13.2.0  | MIT        |
| `@fastify/rate-limit` | 11.3.0  | MIT        |
| `@prisma/client`      | 6.19.3  | Apache-2.0 |
| `archiver`            | 8.0.0   | MIT        |
| `argon2`              | 0.45.2  | MIT        |
| `fastify`             | 5.12.8  | MIT        |
| `nodemailer`          | 10.6.1  | MIT-0      |
| `playwright`          | 1.65.1  | Apache-2.0 |
| `qrcode`              | 1.5.4   | MIT        |
| `zod`                 | 4.6.7   | MIT        |

Notes:

- `@lomi-study/shared` (`workspace:*`) is a first-party workspace package,
  not a third-party dependency; it is covered by the repo-root `LICENSE`.
- `archiver` 8 is a pure-ESM rewrite: there is no factory function. The API
  uses `new ZipArchive(...)` from its named exports.
- `playwright` 1.65.1 is the browser-automation library only. The Chromium
  binary it normally downloads (`npx playwright install chromium`) could
  NOT be downloaded in this VM — the egress proxy blocks Playwright's
  download hosts (`playwright.download.prss.microsoft.com`) — so rendering
  was verified against system Google Chrome 158 via
  `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. The Docker image installs the
  distro Chromium instead (see `Dockerfile.api`).
- Prisma is pinned at 6.19.3. Do NOT upgrade to Prisma 7: v7 rejects
  `url = env("DATABASE_URL")` in the schema, which this schema uses.

## Development dependencies

| Package             | Version | License    |
| ------------------- | ------- | ---------- |
| `@types/archiver`   | 8.0.0   | MIT        |
| `@types/node`       | 24.19.4 | MIT        |
| `@types/nodemailer` | 8.0.2   | MIT        |
| `@types/qrcode`     | 1.5.6   | MIT        |
| `prisma`            | 6.19.3  | Apache-2.0 |
| `tsx`               | 4.23.15 | MIT        |
| `typescript`        | 5.9.3   | Apache-2.0 |
| `vitest`            | 5.1.2   | MIT        |
