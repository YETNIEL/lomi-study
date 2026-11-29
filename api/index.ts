/**
 * lomi-study API — Vercel serverless entry point.
 *
 * Vercel runs this file as a single Node.js serverless function at
 * `/api/index`. `vercel.json` rewrites every `/api/*` request to it, and
 * the rewrite is transparent: the function still sees the ORIGINAL
 * request URL in `req.url` (verified against Vercel's docs and the
 * community's Express/Fastify-on-Vercel write-ups), so the Fastify app
 * routes exactly as it does behind the long-lived server — no path
 * rewriting here.
 *
 * There is no listener: the Fastify instance's underlying HTTP server
 * handles the platform's `req`/`res` directly via `server.emit`.
 * The app is built ONCE per function container and reused across
 * invocations (warm starts); the seed admin is bootstrapped on the
 * same cold start, idempotently, and a transient database failure
 * there is logged — not fatal — so one cold-start blip cannot take
 * down the DB-free health endpoint.
 *
 * MODULE FORMAT — READ BEFORE TOUCHING THE IMPORTS: the API bundle
 * (`apps/api/dist`) is ESM (`"type": "module"` in apps/api), but
 * Vercel compiles this file to CommonJS, so a static `import` of the
 * bundle compiles to `require()` and crashes at runtime with
 * ERR_REQUIRE_ESM (seen live 2026-11-29: every /api/* call 500'd).
 * The bundle is therefore loaded with dynamic `import()` inside
 * `getApp()` — available in CommonJS and ESM alike — and the static
 * imports here are `import type` only, which the compiler erases.
 * Never turn these back into value imports.
 *
 * No behaviour, route or auth change lives here: this file only adapts
 * the existing `buildApp` to the serverless lifecycle. See
 * docs/DEPLOY_VERCEL.md for the platform limits this implies (300 s
 * max duration, 4.5 MB request bodies, ephemeral filesystem).
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { buildApp } from "../apps/api/dist/index.js";

// The Fastify instance type, inferred from buildApp's return type —
// no direct `fastify` import here, so this file typechecks from the
// repo root where `fastify` is not a direct dependency.
type FastifyApp = Awaited<ReturnType<typeof buildApp>>;

let appPromise: Promise<FastifyApp> | null = null;

async function getApp(): Promise<FastifyApp> {
  if (appPromise) return appPromise;
  appPromise = (async () => {
    // Dynamic import() — see the module-format note above. The three
    // modules are cached by Node after the first import, so warm
    // starts stay cheap.
    const [api, apiConfig, apiDb] = await Promise.all([
      import("../apps/api/dist/index.js"),
      import("../apps/api/dist/config.js"),
      import("../apps/api/dist/db.js"),
    ]);
    const config = apiConfig.loadConfig();
    const app = await api.buildApp(config);
    await apiDb.prisma.$connect();
    // Idempotent: returns immediately when an ADMIN already exists.
    // A transient DB failure here must not fail the function — the
    // bootstrap is retried on the next cold start.
    await api.ensureSeedAdmin(config).catch((error: unknown) => {
      console.error(
        "[lomi-study] ensureSeedAdmin failed on cold start (will retry on the next cold start):",
        error,
      );
    });
    return app;
  })();
  return appPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = await getApp();
  await app.ready();
  app.server.emit("request", req, res);
}
