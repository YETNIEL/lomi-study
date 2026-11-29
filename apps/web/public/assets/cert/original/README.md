# Certificate artwork — reference only

The PNGs in this directory were extracted from the original single-file
prototype (`Freshman_Welcoming_Certificate_Maker__2.html`) with
`scripts/extract-artwork.py`. They are **reference material for the web
worker**, not assets the UI serves.

| File                  | Size                        | SHA-256                                                            | What it is                            |
| --------------------- | --------------------------- | ------------------------------------------------------------------ | ------------------------------------- |
| `edge-background.png` | 762 × 5208, 1,707,549 bytes | `31ea279cb3399d9c064f3c20d5fdf62a2f7159e2bf380e75acc29136f891a007` | Coordinator edge-band pattern         |
| `watermark.png`       | 243 × 174, 52,811 bytes     | `0ed82f898300dfb559514edaea8f2fa84363a46c0a525da33d240c144d6c2747` | AASTU logo, used as a faint watermark |
| `crest.png`           | 243 × 251, 75,277 bytes     | `3167c944e7f93205ad7260485892b0890d1ef22e5db4265fa93c14617585a0b0` | AASTU logo + "AASTU" wordmark         |

## What may and may not be used

- **The AASTU crest/logo artwork is NOT used in the UI.** Permission to use
  the AASTU logo is unconfirmed. `watermark.png` and `crest.png` are both the
  AASTU logo, so neither may be served or rendered anywhere in the app.
  Rendered certificates use the placeholder crest at
  `../branding/crest.placeholder.svg` (see `CREST_PATH` in `.env.example`).
- **The edge-band pattern is NOT crest-derived.** It is an abstract navy
  geometric pattern (verified visually, 2026-11-28). The web worker may reuse
  it as the coordinator design's decorative edge band. If in doubt, the
  fallback is plain navy CSS (`#1a2c49`, the band's background colour in the
  prototype) — no artwork is needed for a correct render.
- The prototype embedded the crest three times; the three copies are
  byte-identical, so only one copy is kept here.

Do not add these files to any public asset manifest, sitemap or preload list.
