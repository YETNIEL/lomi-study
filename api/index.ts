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
 * No behaviour, route or auth change lives here: this file only adapts
 * the existing `buildApp` to the serverless lifecycle. See
 * docs/DEPLOY_VERCEL.md for the platform limits this implies (300 s
 * max duration, 4.5 MB request bodies, ephemeral filesystem).
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { buildApp, ensureSeedAdmin } from "../apps/api/dist/index.js";
import { loadConfig } from "../apps/api/dist/config.js";
import { prisma } from "../apps/api/dist/db.js";

// The Fastify instance type, inferred from buildApp's return type —
// no direct `fastify` import here, so this file typechecks from the
// repo root where `fastify` is not a direct dependency.
type FastifyApp = Awaited<ReturnType<typeof buildApp>>;

let appPromise: Promise<FastifyApp> | null = null;

async function getApp(): Promise<FastifyApp> {
  if (appPromise) return appPromise;
  appPromise = (async () => {
    const config = loadConfig();
    const app = await buildApp(config);
    await prisma.$connect();
    // Idempotent: returns immediately when an ADMIN already exists.
    // A transient DB failure here must not fail the function — the
    // bootstrap is retried on the next cold start.
    await ensureSeedAdmin(config).catch((error: unknown) => {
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
