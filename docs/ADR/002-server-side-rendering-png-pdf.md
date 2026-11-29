# ADR 002 — Server-side rendering of certificates (PNG/PDF)

- Status: Accepted (Phase 1, 2026-11-28)
- Deciders: Nebiyu Biniyam Solomon (project owner); foundation worker

## Context

Certificates must be downloadable as print-ready PNG (A4 landscape at
~300 DPI, as in the prototype) and as PDF. Rendering could happen:

1. **Client-side** (the browser draws the certificate on a canvas, as the
   single-file prototype does) and downloads it.
2. **Server-side** (the API renders PNG/PDF from the stored template and
   certificate data).

## Decision

Render server-side (option 2). The API owns rendering; the web app only
displays and downloads what the API produces.

## Rationale

- **One source of truth.** The stored `Certificate` row and its template
  `designJson` are the certificate. Server rendering guarantees the file a
  student downloads is byte-identical to what verification shows, with no
  dependence on the visitor's browser, fonts, or screen.
- **Fonts.** The designs use Cinzel, Cormorant Garamond, Playfair Display
  and Public Sans. Client-side rendering depends on those fonts loading in
  the visitor's browser; a server renderer bundles them once.
- **Trust.** A client-rendered certificate is whatever the client drew —
  anyone can edit the page and re-render a "certificate" with any name.
  Server rendering means the file only exists if the API issued the
  certificate (and the API logs it).
- **Verification parity.** The QR code on the certificate encodes the verify
  URL for the stored `publicToken`; the server renders it from the same row
  the verify endpoint reads.
- **The prototype already proved the design** client-side; porting its
  layout to a server renderer is a known, bounded job, not a redesign.

## Consequences

- The api worker picks and documents the rendering stack (e.g. a headless
  browser, canvas, or PDF library) and its font bundling. That choice is
  Phase 2 work.
- Rendering is CPU-bound; batch issuing should render asynchronously or
  stream results, not block the request. (Batch size is capped at 500 by
  `batchIssueSchema`.)
- The web app must not implement its own renderer "for convenience" — if a
  preview is needed, it asks the API for a render.
