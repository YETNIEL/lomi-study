# Third-party notices

lomi-study is MIT-licensed (see `LICENSE`). This file lists every third-party
library installed in this repository, with the license recorded in each
package's own `package.json`. The full license text of each library ships
inside its installed package directory (`node_modules/.pnpm/...`); the
direct dependencies' license files are named in the section below.

Generated 2026-11-28 from the installed `node_modules` tree (206 packages,
from `pnpm-lock.yaml`). Regenerate after any dependency change.

## Direct dependencies

| Package                  | Version | License    | License file in the package |
| ------------------------ | ------- | ---------- | --------------------------- |
| `typescript`             | 5.9.3   | Apache-2.0 | `LICENSE.txt`               |
| `eslint`                 | 9.39.5  | MIT        | `LICENSE`                   |
| `prettier`               | 3.10.1  | MIT        | `LICENSE`                   |
| `zod`                    | 4.6.7   | MIT        | `LICENSE`                   |
| `prisma`                 | 6.19.3  | Apache-2.0 | `LICENSE`                   |
| `@prisma/client`         | 6.19.3  | Apache-2.0 | `LICENSE`                   |
| `typescript-eslint`      | 8.74.0  | MIT        | `LICENSE`                   |
| `eslint-config-prettier` | 10.1.9  | MIT        | `LICENSE`                   |
| `@eslint/js`             | 9.39.5  | MIT        | `LICENSE`                   |
| `vitest`                 | 5.1.2   | MIT        | `LICENSE.md`                |
| `@types/node`            | 24.19.4 | MIT        | `LICENSE`                   |

## API dependencies (`@lomi-study/api`)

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

API development dependencies: `@types/archiver` 8.0.0 (MIT), `@types/node` 24.19.4 (MIT), `@types/nodemailer` 8.0.2 (MIT), `@types/qrcode` 1.5.6 (MIT), `prisma` 6.19.3 (Apache-2.0), `tsx` 4.23.15 (MIT), `typescript` 5.9.3 (Apache-2.0), `vitest` 5.1.2 (MIT). Notes: `archiver` 8 is a pure-ESM rewrite (no factory function; the API uses `new ZipArchive(...)`); `playwright` is the browser-automation library only — its Chromium download could not be fetched in this VM (egress proxy blocks Playwright's download hosts), so rendering was verified against system Google Chrome 158 via `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`; the Docker image installs the distro Chromium instead. Prisma is pinned at 6.19.3 — do NOT upgrade to Prisma 7 (v7 rejects `url = env("DATABASE_URL")` in the schema).

## Web dependencies (`@lomi-study/web`)

| Package                 | Version | License    |
| ----------------------- | ------- | ---------- |
| `react`                 | 19.3.1  | MIT        |
| `react-dom`             | 19.3.1  | MIT        |
| `react-router-dom`      | 7.18.7  | MIT        |
| `@tanstack/react-query` | 5.108.4 | MIT        |
| `dexie`                 | 4.4.7   | Apache-2.0 |
| `qrcode`                | 1.5.4   | MIT        |
| `zod`                   | 4.6.7   | MIT        |

Web development dependencies: `vite` 8.4.0 (MIT), `@vitejs/plugin-react` 6.3.0 (MIT), `tailwindcss` 4.3.5 (MIT), `@tailwindcss/vite` 4.3.5 (MIT), `vite-plugin-pwa` 2.0.0 (MIT; bundles Workbox 7.4.1, Apache-2.0), `vitest` 5.1.2 (MIT), `jsdom` 31.0.1 (MIT), `@testing-library/react` 16.3.3 (MIT), `@testing-library/jest-dom` 8.0.0 (MIT), `@types/qrcode` 1.5.6 (MIT), `typescript` 5.9.3 (Apache-2.0), `@types/react` 19.3.3 (MIT), `@types/react-dom` 19.3.0 (MIT).

## Fonts and assets

| Asset                                                                                                       | Source                                                                                                                                                                                                                                                                            | License                         |
| ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Noto Sans Ethiopic (variable font, Ethiopic subset) — `apps/web/public/assets/fonts/NotoSansEthiopic.woff2` | Google Fonts, downloaded 2026-11-28 from `https://fonts.gstatic.com/s/notosansethiopic/v50/7cHAv50vjIepfJVOZZgcpQ5B9FBTH9KGNfhSTgtoow1KVnIv4gckut2Q.woff2` (Ethiopic-subset URL from the official Google Fonts CSS API response for `family=Noto+Sans+Ethiopic:wght@400;600;700`) | SIL Open Font License 1.1 (OFL) |
| Cinzel, Cormorant Garamond, Playfair Display, Public Sans                                                   | Google Fonts web fonts, loaded at runtime via `fonts.googleapis.com` / `fonts.gstatic.com` with `font-display: swap`                                                                                                                                                              | SIL Open Font License 1.1 (OFL) |
| PWA icons (`apps/web/public/icons/icon-*.png`)                                                              | Generated locally with Pillow (navy square, gold outline, "L") — no third-party artwork                                                                                                                                                                                           | —                               |

Notes: the placeholder crest (`apps/web/public/assets/branding/crest.placeholder.svg`) is original artwork drawn for this project; it is not the AASTU logo. The extracted prototype artwork in `apps/web/public/assets/cert/original/` is reference-only and is **excluded from the production build** (see the `excludeReferenceArtwork` plugin in `vite.config.ts`); it is not served and is not listed as a shipped asset. Full detail (including per-worker notes) lives in `apps/api/THIRD_PARTY_API.md` and `apps/web/THIRD_PARTY_WEB.md`.

> NOTE (2026-11-28, integration): the table below was generated at foundation time (206 packages). API and web dependencies added since then are listed in the sections above; the authoritative transitive list with integrity hashes is `pnpm-lock.yaml`. Regenerate this table after any dependency change.

## All installed packages (direct + transitive)

| Package                                 | Version | License            |
| --------------------------------------- | ------- | ------------------ |
| `@lomi-study/api`                       | 0.1.0   | MIT (this project) |
| `@lomi-study/shared`                    | 0.1.0   | MIT (this project) |
| `@lomi-study/web`                       | 0.1.0   | MIT (this project) |
| `acorn`                                 | 8.19.0  | MIT                |
| `acorn-jsx`                             | 5.3.2   | MIT                |
| `ajv`                                   | 6.15.0  | MIT                |
| `ajv`                                   | 8.20.0  | MIT                |
| `ansi-styles`                           | 4.3.0   | MIT                |
| `argparse`                              | 2.0.1   | Python-2.0         |
| `assertion-error`                       | 2.0.1   | MIT                |
| `aws-ssl-profiles`                      | 1.1.2   | MIT                |
| `balanced-match`                        | 1.0.2   | MIT                |
| `balanced-match`                        | 4.0.4   | MIT                |
| `better-result`                         | 2.10.0  | MIT                |
| `brace-expansion`                       | 1.1.22  | MIT                |
| `brace-expansion`                       | 5.1.0   | MIT                |
| `c12`                                   | 3.1.0   | MIT                |
| `c12`                                   | 3.3.4   | MIT                |
| `callsites`                             | 3.1.0   | MIT                |
| `chai`                                  | 6.3.0   | MIT                |
| `chalk`                                 | 4.1.2   | MIT                |
| `chokidar`                              | 4.0.3   | MIT                |
| `chokidar`                              | 5.0.0   | MIT                |
| `citty`                                 | 0.1.6   | MIT                |
| `citty`                                 | 0.2.2   | MIT                |
| `classnames`                            | 2.5.1   | MIT                |
| `color-convert`                         | 2.0.1   | MIT                |
| `color-name`                            | 1.1.4   | MIT                |
| `concat-map`                            | 0.0.1   | MIT                |
| `confbox`                               | 0.2.4   | MIT                |
| `confbox`                               | 0.3.2   | MIT                |
| `consola`                               | 3.4.2   | MIT                |
| `cross-spawn`                           | 7.0.6   | MIT                |
| `csstype`                               | 3.2.4   | MIT                |
| `d3-array`                              | 3.2.1   | ISC                |
| `d3-array`                              | 3.2.4   | ISC                |
| `d3-color`                              | 3.1.0   | ISC                |
| `d3-delaunay`                           | 6.0.2   | ISC                |
| `d3-format`                             | 3.1.0   | ISC                |
| `d3-geo`                                | 3.1.0   | ISC                |
| `d3-interpolate`                        | 3.0.1   | ISC                |
| `d3-path`                               | 3.1.0   | ISC                |
| `d3-path`                               | 3.1.1   | ISC                |
| `d3-scale`                              | 4.0.2   | ISC                |
| `d3-shape`                              | 3.2.0   | ISC                |
| `d3-time`                               | 3.1.0   | ISC                |
| `d3-time-format`                        | 4.1.0   | ISC                |
| `debug`                                 | 4.4.3   | MIT                |
| `deep-is`                               | 0.1.4   | MIT                |
| `deepmerge-ts`                          | 7.1.5   | BSD-3-Clause       |
| `deepmerge-ts`                          | 8.0.2   | BSD-3-Clause       |
| `defu`                                  | 6.1.7   | MIT                |
| `delaunator`                            | 5.1.0   | ISC                |
| `destr`                                 | 2.0.5   | MIT                |
| `detect-libc`                           | 2.1.2   | Apache-2.0         |
| `dotenv`                                | 16.6.1  | BSD-2-Clause       |
| `dotenv`                                | 17.4.2  | BSD-2-Clause       |
| `effect`                                | 3.20.0  | MIT                |
| `effect`                                | 3.21.0  | MIT                |
| `elkjs`                                 | 0.11.1  | EPL-2.0            |
| `empathic`                              | 2.0.0   | MIT                |
| `env-paths`                             | 3.0.0   | MIT                |
| `es-module-lexer`                       | 2.3.2   | MIT                |
| `escape-string-regexp`                  | 4.0.0   | MIT                |
| `eslint`                                | 9.39.5  | MIT                |
| `eslint-config-prettier`                | 10.1.9  | MIT                |
| `eslint-scope`                          | 8.4.0   | BSD-2-Clause       |
| `eslint-visitor-keys`                   | 3.4.3   | Apache-2.0         |
| `eslint-visitor-keys`                   | 4.2.1   | Apache-2.0         |
| `eslint-visitor-keys`                   | 5.0.1   | Apache-2.0         |
| `espree`                                | 10.4.0  | BSD-2-Clause       |
| `esquery`                               | 1.7.0   | BSD-3-Clause       |
| `esrecurse`                             | 4.3.0   | BSD-2-Clause       |
| `estraverse`                            | 5.3.0   | BSD-2-Clause       |
| `estree-walker`                         | 3.0.3   | MIT                |
| `esutils`                               | 2.0.3   | BSD-2-Clause       |
| `expect-type`                           | 1.4.0   | Apache-2.0         |
| `exsolve`                               | 1.2.0   | MIT                |
| `fast-check`                            | 3.23.2  | MIT                |
| `fast-decode-uri-component`             | 1.0.1   | MIT                |
| `fast-deep-equal`                       | 3.1.3   | MIT                |
| `fast-json-stable-stringify`            | 2.1.0   | MIT                |
| `fast-levenshtein`                      | 2.0.6   | MIT                |
| `fast-querystring`                      | 1.1.2   | MIT                |
| `fast-uri`                              | 3.1.9   | BSD-3-Clause       |
| `fdir`                                  | 6.5.0   | MIT                |
| `file-entry-cache`                      | 8.0.0   | MIT                |
| `find-my-way`                           | 9.7.0   | MIT                |
| `find-up`                               | 5.0.0   | MIT                |
| `flat-cache`                            | 4.0.1   | MIT                |
| `flatted`                               | 3.4.4   | ISC                |
| `foreground-child`                      | 3.3.1   | ISC                |
| `generate-function`                     | 2.3.1   | MIT                |
| `get-port-please`                       | 3.2.0   | MIT                |
| `giget`                                 | 2.0.0   | MIT                |
| `giget`                                 | 3.3.1   | MIT                |
| `glob-parent`                           | 6.0.2   | ISC                |
| `globals`                               | 14.0.0  | MIT                |
| `graceful-fs`                           | 4.2.12  | BlueOak-1.0.0      |
| `grammex`                               | 3.1.13  | MIT                |
| `graphmatch`                            | 1.1.1   | MIT                |
| `has-flag`                              | 4.0.0   | MIT                |
| `iconv-lite`                            | 0.7.3   | MIT                |
| `ignore`                                | 5.3.2   | MIT                |
| `ignore`                                | 7.0.17  | MIT                |
| `import-fresh`                          | 3.3.1   | MIT                |
| `imurmurhash`                           | 0.1.4   | MIT                |
| `internmap`                             | 2.0.3   | ISC                |
| `is-extglob`                            | 2.1.1   | MIT                |
| `is-glob`                               | 4.0.3   | MIT                |
| `is-property`                           | 1.0.2   | MIT                |
| `isexe`                                 | 2.0.0   | ISC                |
| `jiti`                                  | 2.7.0   | MIT                |
| `js-yaml`                               | 4.3.2   | MIT                |
| `json-buffer`                           | 3.0.1   | MIT                |
| `json-schema-traverse`                  | 0.4.1   | MIT                |
| `json-schema-traverse`                  | 1.0.0   | MIT                |
| `json-stable-stringify-without-jsonify` | 1.0.1   | MIT                |
| `keyv`                                  | 4.5.4   | MIT                |
| `levn`                                  | 0.4.1   | MIT                |
| `lightningcss`                          | 1.33.0  | MPL-2.0            |
| `lightningcss-linux-x64-gnu`            | 1.33.0  | MPL-2.0            |
| `locate-path`                           | 6.0.0   | MIT                |
| `lodash`                                | 4.18.1  | MIT                |
| `lodash.merge`                          | 4.6.2   | MIT                |
| `lomi-study`                            | 0.1.0   | MIT (this project) |
| `long`                                  | 5.3.2   | Apache-2.0         |
| `lru.min`                               | 1.1.5   | MIT                |
| `magic-string`                          | 1.4.5   | MIT                |
| `minimatch`                             | 11.0.9  | BlueOak-1.0.0      |
| `minimatch`                             | 3.1.5   | ISC                |
| `ms`                                    | 2.1.3   | MIT                |
| `mysql2`                                | 3.24.4  | MIT                |
| `named-placeholders`                    | 1.1.6   | MIT                |
| `nanoid`                                | 3.3.20  | MIT                |
| `natural-compare`                       | 1.4.0   | MIT                |
| `node-fetch-native`                     | 1.6.7   | MIT                |
| `nypm`                                  | 0.6.12  | MIT                |
| `obug`                                  | 3.0.0   | MIT                |
| `ohash`                                 | 2.0.12  | MIT                |
| `optionator`                            | 0.9.4   | MIT                |
| `p-limit`                               | 3.1.0   | MIT                |
| `p-locate`                              | 5.0.0   | MIT                |
| `parent-module`                         | 1.0.1   | MIT                |
| `path-exists`                           | 4.0.0   | MIT                |
| `path-key`                              | 3.1.1   | MIT                |
| `pathe`                                 | 2.0.3   | MIT                |
| `perfect-debounce`                      | 1.0.0   | MIT                |
| `perfect-debounce`                      | 2.1.0   | MIT                |
| `picocolors`                            | 1.1.1   | ISC                |
| `picomatch`                             | 4.0.7   | MIT                |
| `pkg-types`                             | 2.4.0   | MIT                |
| `postcss`                               | 8.5.34  | MIT                |
| `postgres`                              | 3.4.7   | Unlicense          |
| `prelude-ls`                            | 1.2.1   | MIT                |
| `prettier`                              | 3.10.1  | MIT                |
| `prisma`                                | 6.19.3  | Apache-2.0         |
| `prisma`                                | 7.10.1  | Apache-2.0         |
| `proper-lockfile`                       | 4.1.2   | MIT                |
| `punycode`                              | 2.3.1   | MIT                |
| `pure-rand`                             | 6.1.0   | MIT                |
| `rc9`                                   | 2.1.2   | MIT                |
| `rc9`                                   | 3.1.0   | MIT                |
| `react`                                 | 19.3.1  | MIT                |
| `react-dom`                             | 19.3.1  | MIT                |
| `readdirp`                              | 4.1.2   | MIT                |
| `readdirp`                              | 5.1.1   | MIT                |
| `remeda`                                | 2.33.4  | MIT                |
| `require-from-string`                   | 2.0.2   | MIT                |
| `resolve-from`                          | 4.0.0   | MIT                |
| `ret`                                   | 0.5.1   | MIT                |
| `retry`                                 | 0.12.0  | MIT                |
| `robust-predicates`                     | 3.0.3   | Unlicense          |
| `rolldown`                              | 1.3.4   | MIT                |
| `safe-regex2`                           | 5.1.2   | MIT                |
| `safer-buffer`                          | 2.1.2   | MIT                |
| `scheduler`                             | 0.28.0  | MIT                |
| `semver`                                | 7.8.6   | ISC                |
| `shebang-command`                       | 2.0.0   | MIT                |
| `shebang-regex`                         | 3.0.0   | MIT                |
| `signal-exit`                           | 3.0.7   | ISC                |
| `signal-exit`                           | 4.1.0   | ISC                |
| `source-map-js`                         | 1.2.4   | BSD-3-Clause       |
| `sql-escaper`                           | 1.9.1   | MIT                |
| `std-env`                               | 3.10.0  | MIT                |
| `std-env`                               | 4.3.0   | MIT                |
| `strip-json-comments`                   | 3.1.1   | MIT                |
| `supports-color`                        | 7.2.0   | MIT                |
| `tinybench`                             | 6.2.5   | MIT                |
| `tinyexec`                              | 1.4.0   | MIT                |
| `tinyglobby`                            | 0.2.17  | MIT                |
| `ts-api-utils`                          | 2.5.0   | MIT                |
| `type-check`                            | 0.4.0   | MIT                |
| `typescript`                            | 5.9.3   | Apache-2.0         |
| `typescript-eslint`                     | 8.74.0  | MIT                |
| `undici-types`                          | 7.24.6  | MIT                |
| `uri-js`                                | 4.4.1   | BSD-2-Clause       |
| `valibot`                               | 1.4.2   | MIT                |
| `vite`                                  | 8.4.0   | MIT                |
| `vitest`                                | 5.1.2   | MIT                |
| `which`                                 | 2.0.2   | ISC                |
| `why-is-node-running`                   | 3.2.1   | MIT                |
| `word-wrap`                             | 1.2.5   | MIT                |
| `yocto-queue`                           | 0.1.0   | MIT                |
| `zeptomatch`                            | 2.1.0   | MIT                |
| `zod`                                   | 4.6.7   | MIT                |
