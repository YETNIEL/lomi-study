# Third-party notices — web app (`@lomi-study/web`)

This file lists every third-party dependency of the web app, with the exact
pinned version and the license read from the installed package in
`node_modules`. The coordinator merges this file into the repo-root
`THIRD_PARTY_NOTICES.md` — do not edit that file directly for web changes.

All versions below are pinned exactly in `apps/web/package.json` (enforced
by `.npmrc` `save-exact=true`) and recorded in `pnpm-lock.yaml`.

## Runtime dependencies

| Package               | Version     | License    | Notes                                                   |
| --------------------- | ----------- | ---------- | ------------------------------------------------------- |
| react                 | 19.3.1      | MIT        | UI library                                              |
| react-dom             | 19.3.1      | MIT        | React DOM renderer                                      |
| react-router-dom      | 7.18.7      | MIT        | Client-side routing                                     |
| @tanstack/react-query | 5.108.4     | MIT        | Server-state fetching/caching                           |
| dexie                 | 4.4.7       | Apache-2.0 | IndexedDB wrapper (offline store + sync-queue skeleton) |
| qrcode                | 1.5.4       | MIT        | Client-side QR code generation for certificates         |
| zod                   | 4.6.7       | MIT        | Runtime config validation                               |
| @lomi-study/shared    | workspace:* | (own code) | Monorepo shared contract — not third-party              |

## Development dependencies

| Package                   | Version | License    | Notes                                                                 |
| ------------------------- | ------- | ---------- | --------------------------------------------------------------------- |
| vite                      | 8.4.0   | MIT        | Build tool / dev server                                               |
| @vitejs/plugin-react      | 6.3.0   | MIT        | React Fast Refresh for Vite                                           |
| tailwindcss               | 4.3.5   | MIT        | Utility-first CSS                                                     |
| @tailwindcss/vite         | 4.3.5   | MIT        | Tailwind v4 Vite plugin                                               |
| vite-plugin-pwa           | 2.0.0   | MIT        | PWA manifest + service worker (Workbox 7.4.1, Apache-2.0, transitive) |
| vitest                    | 5.1.2   | MIT        | Test runner                                                           |
| jsdom                     | 31.0.1  | MIT        | DOM environment for tests                                             |
| @testing-library/react    | 16.3.3  | MIT        | Component testing                                                     |
| @testing-library/jest-dom | 8.0.0   | MIT        | DOM assertions for tests                                              |
| @types/qrcode             | 1.5.6   | MIT        | TypeScript types for qrcode                                           |
| typescript                | 5.9.3   | Apache-2.0 | Type checker (also a root devDependency)                              |
| @types/react              | 19.3.3  | MIT        | TypeScript types for React                                            |
| @types/react-dom          | 19.3.0  | MIT        | TypeScript types for React DOM                                        |

## Fonts and assets

| Asset                                                                                              | Source                                                                                                                                                                                                                                                                                | License                         |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Noto Sans Ethiopic (variable font, Ethiopic subset) — `public/assets/fonts/NotoSansEthiopic.woff2` | Google Fonts, downloaded 2026-11-28 from `https://fonts.gstatic.com/s/notosansethiopic/v50/7cHAv50vjIepfJVOZZgcpQ5B9FBTH9KGNfhSTgtoow1KVnIv4gckut2Q.woff2` (the Ethiopic-subset URL from the official Google Fonts CSS API response for `family=Noto+Sans+Ethiopic:wght@400;600;700`) | SIL Open Font License 1.1 (OFL) |
| Cinzel, Cormorant Garamond, Playfair Display, Public Sans                                          | Google Fonts web fonts, loaded at runtime via `fonts.googleapis.com` / `fonts.gstatic.com` with `font-display: swap` (see `index.html`)                                                                                                                                               | SIL Open Font License 1.1 (OFL) |
| PWA icons (`public/icons/icon-*.png`)                                                              | Generated locally with Pillow in this repo (navy square, gold outline, "L") — no third-party artwork                                                                                                                                                                                  | —                               |

## Notes

- The placeholder crest (`public/assets/branding/crest.placeholder.svg`) is
  original artwork drawn for this project; it is not the AASTU logo.
- The extracted prototype artwork in `public/assets/cert/original/` is
  reference-only and is **excluded from the production build** (see the
  `excludeReferenceArtwork` plugin in `vite.config.ts`); it is not served
  and is not listed as a shipped asset.
