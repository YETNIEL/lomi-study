# ADR 003 — Placeholder crest (AASTU logo permission unconfirmed)

- Status: Accepted (Phase 1, 2026-11-28)
- Deciders: Nebiyu Biniyam Solomon (project owner); foundation worker

## Context

The original prototype embeds the AASTU logo (crest + "AASTU" wordmark) and
uses it on every certificate: top-right on the coordinator and supervisor
designs, as a faint watermark on the coordinator design. Using an
institution's logo on documents normally needs that institution's
permission. No such permission has been confirmed for lomi-study.

## Decision

- Rendered certificates and the UI use a **clearly marked placeholder
  crest** (`apps/web/public/assets/branding/crest.placeholder.svg`), served
  via the `CREST_PATH` environment variable
  (`/assets/branding/crest.placeholder.svg`).
- The extracted real logo files (`crest.png`, `watermark.png` in
  `apps/web/public/assets/cert/original/`) are **reference-only** and must
  never be served or rendered by the app.
- The abstract navy edge-band pattern (`edge-background.png`) is not
  crest-derived (verified visually, 2026-11-28) and may be reused as a
  decorative band; the fallback is plain navy CSS.

## Rationale

- **Using the logo without permission would misrepresent the platform as
  official AASTU.** Combined with the `OFFICIAL_DRAFT` rule, the placeholder
  keeps every certificate visibly unofficial until authorisation exists.
- **The placeholder is honest by design**: it says "PLACEHOLDER CREST" and
  "NOT THE OFFICIAL LOGO" on the artwork itself, so even a screenshot
  cannot be mistaken for the real logo.
- **Swapping later is one config change**: when permission is confirmed,
  set `CREST_PATH` to the authorised artwork path and record the permission
  (who granted it, when, scope) in the repo. No code change is needed.

## Consequences

- Certificates look less "official" until permission is granted. That is
  intentional — see `docs/RULES.md` rule 4.
- The web worker must wire `CREST_PATH` into the certificate rendering path
  and must not import the reference-only PNGs.
- If AASTU declines permission, the placeholder stays permanently and the
  design is adjusted around it (e.g. a typographic mark instead of a crest).
