/**
 * lomi-study API — Fastify bootstrap.
 *
 * Routes are mounted under /api/v1 (all API routes). The public verify
 * endpoint is additionally mounted under /api/verify/:token, the path
 * docs/ARCHITECTURE.md says the SPA calls.
 *
 * CSRF approach (documented choice): SameSite=Lax session cookies PLUS an
 * Origin/Referer check on every state-changing /api route. A cross-site
 * browser POST always carries an Origin header, and SameSite=Lax withholds
 * the cookie on cross-site POSTs anyway; the Origin check is the second
 * layer. Requests with neither Origin nor Referer (curl, server-to-server,
 * the SPA's same-origin fetch via nginx) are allowed — they carry no
 * ambient browser credentials from another site. The allowed origin is
 * APP_URL.
 */
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import fastifyCookie from "@fastify/cookie";
import fastifyHelmet from "@fastify/helmet";
import fastifyRateLimit from "@fastify/rate-limit";
import { loadConfig, type AppConfig } from "./config.js";
import { prisma } from "./db.js";
import { ApiError } from "./errors.js";
import { AiError } from "@lomi-study/shared";
import { globalRateLimit } from "./plugins/limits.js";
import { hashPassword } from "./services/auth.js";
import { createMailer } from "./services/email.js";
import { closeBrowser } from "./certificates/render.js";
import { adminRoutes } from "./routes/admin.js";
import { aiRoutes } from "./routes/ai.js";
import { announcementRoutes } from "./routes/announcements.js";
import { authRoutes } from "./routes/auth.js";
import { certificateRoutes } from "./routes/certificates.js";
import { focusRoutes } from "./routes/focus.js";
import { gameRoutes } from "./routes/games.js";
import { gpaRoutes } from "./routes/gpa.js";
import { healthRoutes } from "./routes/health.js";
import { roomRoutes } from "./routes/rooms.js";
import { studyRoutes } from "./routes/study.js";
import { quizRoutes } from "./routes/quizzes.js";
import { syncRoutes } from "./routes/sync.js";
import { templateRoutes } from "./routes/templates.js";
import { verifyRoutes } from "./routes/verify.js";

export async function ensureSeedAdmin(config: AppConfig): Promise<void> {
  const existingAdmin = await prisma.user.findFirst({ where: { role: "ADMIN" } });
  if (existingAdmin) return;
  if (!config.ADMIN_EMAIL || !config.ADMIN_PASSWORD) {
    console.warn(
      "[lomi-study] WARNING: no ADMIN user exists and ADMIN_EMAIL / ADMIN_PASSWORD " +
        "are not set; starting without an admin account. Set them and restart to bootstrap one.",
    );
    return;
  }
  const existing = await prisma.user.findUnique({ where: { email: config.ADMIN_EMAIL } });
  if (existing) {
    console.warn(
      `[lomi-study] WARNING: ${config.ADMIN_EMAIL} already exists but is not an ADMIN; ` +
        "not promoting it automatically. Create the admin account explicitly.",
    );
    return;
  }
  await prisma.user.create({
    data: {
      email: config.ADMIN_EMAIL,
      passwordHash: await hashPassword(config.ADMIN_PASSWORD),
      name: config.ADMIN_NAME,
      role: "ADMIN",
      emailVerified: true,
      mustChangePassword: true,
    },
  });

  console.log(
    `[lomi-study] Bootstrapped admin account ${config.ADMIN_EMAIL} (mustChangePassword=true).`,
  );
}

export async function buildApp(config: AppConfig): Promise<FastifyInstance> {
  const fastify = Fastify({ logger: config.NODE_ENV !== "test", trustProxy: true });
  fastify.decorate("db", prisma);
  fastify.decorate("config", config);
  fastify.decorate("mailer", createMailer(config));

  await fastify.register(fastifyHelmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    },
  });
  await fastify.register(fastifyCookie);
  const globalLimit = globalRateLimit(config);
  await fastify.register(fastifyRateLimit, {
    global: true,
    max: globalLimit.max,
    timeWindow: globalLimit.timeWindow,
    errorResponseBuilder: (_request, context) => ({
      error: {
        code: "RATE_LIMITED",
        message: `Too many requests. Retry after ${context.after}.`,
      },
    }),
  });

  // CSRF: Origin/Referer check on state-changing API routes (see header).
  fastify.addHook("onRequest", async (request, reply) => {
    const method = request.method;
    if (method !== "POST" && method !== "PUT" && method !== "PATCH" && method !== "DELETE") {
      return;
    }
    if (!request.url.startsWith("/api/")) return;
    const allowedOrigin = new URL(config.APP_URL).origin;
    const origin = request.headers.origin;
    if (origin) {
      if (origin !== allowedOrigin) {
        reply.status(403);
        throw new ApiError(403, "FORBIDDEN", "Origin not allowed.");
      }
      return;
    }
    const referer = request.headers.referer;
    if (referer) {
      try {
        if (new URL(referer).origin !== allowedOrigin) {
          reply.status(403);
          throw new ApiError(403, "FORBIDDEN", "Referer not allowed.");
        }
      } catch (error) {
        if (error instanceof ApiError) throw error;
        // Unparseable Referer: ignore it (same as absent).
      }
    }
  });

  fastify.setErrorHandler((error: FastifyError, _request, reply) => {
    if (error instanceof AiError) {
      return reply.status(error.status).send({
        error: { code: error.code, message: error.message },
      });
    }
    if (error instanceof ApiError) {
      return reply.status(error.status).send({
        error: { code: error.code, message: error.message, details: error.details },
      });
    }
    const statusCode = error.statusCode ?? 500;
    if (statusCode >= 500) {
      fastify.log.error(error);
    }
    return reply.status(statusCode).send({
      error: {
        code: statusCode === 404 ? "NOT_FOUND" : "INTERNAL_ERROR",
        message: statusCode === 404 ? "Not found." : "Internal server error.",
      },
    });
  });

  fastify.setNotFoundHandler((_request, reply) => {
    return reply.status(404).send({ error: { code: "NOT_FOUND", message: "Not found." } });
  });

  await fastify.register(healthRoutes, { prefix: "/api/v1" });
  await fastify.register(authRoutes, { prefix: "/api/v1" });
  await fastify.register(adminRoutes, { prefix: "/api/v1" });
  await fastify.register(aiRoutes, { prefix: "/api/v1" });
  await fastify.register(announcementRoutes, { prefix: "/api/v1" });
  await fastify.register(quizRoutes, { prefix: "/api/v1" });
  await fastify.register(roomRoutes, { prefix: "/api/v1" });
  await fastify.register(certificateRoutes, { prefix: "/api/v1" });
  await fastify.register(focusRoutes, { prefix: "/api/v1" });
  await fastify.register(gameRoutes, { prefix: "/api/v1" });
  await fastify.register(gpaRoutes, { prefix: "/api/v1" });
  await fastify.register(studyRoutes, { prefix: "/api/v1" });
  await fastify.register(syncRoutes, { prefix: "/api/v1" });
  await fastify.register(templateRoutes, { prefix: "/api/v1" });
  await fastify.register(verifyRoutes, { prefix: "/api/v1" });
  // Alias required by docs/ARCHITECTURE.md (the SPA calls GET /api/verify/:token).
  await fastify.register(verifyRoutes, { prefix: "/api" });

  return fastify;
}

async function main(): Promise<void> {
  const config = loadConfig();
  const app = await buildApp(config);
  await prisma.$connect();
  // Templates are NOT seeded here: the seed data lives in prisma/seed-data.ts
  // (outside the build rootDir), so boot seeding would break the build.
  // Run `pnpm --filter @lomi-study/api run seed` once after migrating
  // (the docker entrypoint does this automatically); /templates is empty
  // until then.
  await ensureSeedAdmin(config);
  const { PORT, HOST } = config;
  await app.listen({ port: PORT, host: HOST });

  console.log(`[lomi-study] API listening on http://${HOST}:${PORT} (prefix /api/v1).`);

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[lomi-study] ${signal} received; shutting down.`);
    await closeBrowser().catch(() => undefined);
    await app.close().catch(() => undefined);
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error: unknown) => {
    console.error("[lomi-study] Fatal startup error:", error);
    process.exit(1);
  });
}
