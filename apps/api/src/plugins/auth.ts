/**
 * Session authentication for Fastify routes.
 *
 * The session cookie (`lomi_session`) holds an opaque random token; only
 * its SHA-256 hash is stored (Session.tokenHash). A request is
 * authenticated when the cookie maps to a non-expired Session row.
 *
 * `requireAuth` / `requireAdmin` are preHandlers. ADMIN is the only role
 * that can issue, revoke or list certificates in Phase 1 (docs/RULES.md §6).
 */
import type { FastifyReply, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import type { AppConfig } from "../config.js";
import { ApiError, forbidden, unauthenticated } from "../errors.js";
import { SESSION_COOKIE_NAME, SESSION_TTL_MS, hashSessionToken } from "../services/auth.js";
import type { Mailer } from "../services/email.js";

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
  role: "STUDENT" | "ADMIN" | "ISSUER";
  emailVerified: boolean;
  mustChangePassword: boolean;
}

declare module "fastify" {
  interface FastifyInstance {
    db: PrismaClient;
    config: AppConfig;
    mailer: Mailer;
  }
  interface FastifyRequest {
    user?: SessionUser;
  }
}

export function sessionCookieOptions(config: AppConfig): {
  httpOnly: boolean;
  secure: boolean;
  sameSite: "lax";
  path: string;
  maxAge: number;
} {
  return {
    httpOnly: true,
    secure: config.COOKIE_SECURE,
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  };
}

export function setSessionCookie(reply: FastifyReply, token: string, config: AppConfig): void {
  reply.setCookie(SESSION_COOKIE_NAME, token, sessionCookieOptions(config));
}

export function clearSessionCookie(reply: FastifyReply, config: AppConfig): void {
  reply.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: config.COOKIE_SECURE,
    sameSite: "lax",
    path: "/",
  });
}

export async function getSessionUser(
  request: FastifyRequest,
  db: PrismaClient,
): Promise<SessionUser | null> {
  const token = request.cookies?.[SESSION_COOKIE_NAME];
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: { user: true },
  });
  if (!session || session.expiresAt <= new Date()) return null;
  const { user } = session;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    emailVerified: user.emailVerified,
    mustChangePassword: user.mustChangePassword,
  };
}

export async function requireAuth(request: FastifyRequest): Promise<void> {
  const user = await getSessionUser(request, request.server.db);
  if (!user) throw unauthenticated();
  request.user = user;
  if (user.mustChangePassword) {
    // Phase 6: the flag is enforced server-side, not just a client-side
    // hint. A user flagged mustChangePassword (seed admin on first login,
    // or an invited account whose placeholder password was never replaced)
    // may only use the password-change flow until the flag is cleared —
    // otherwise the bootstrap password would keep working for every
    // route. Exempt: GET /auth/me (so the client can learn the flag),
    // POST /auth/change-password, POST /auth/logout.
    const routeUrl = request.routeOptions?.url ?? request.url;
    const exempt = PASSWORD_CHANGE_EXEMPT.some(
      (route) => route.method === request.method && route.url === routeUrl,
    );
    if (!exempt) {
      throw new ApiError(
        403,
        "PASSWORD_CHANGE_REQUIRED",
        "You must change your password before continuing.",
      );
    }
  }
}

/**
 * Routes a mustChangePassword user may call before changing the password.
 * Paths are the full route patterns (prefix included), as reported by
 * `request.routeOptions.url`.
 */
const PASSWORD_CHANGE_EXEMPT: ReadonlyArray<{ method: string; url: string }> = [
  { method: "GET", url: "/api/v1/auth/me" },
  { method: "POST", url: "/api/v1/auth/change-password" },
  { method: "POST", url: "/api/v1/auth/logout" },
];

export async function requireAdmin(request: FastifyRequest): Promise<void> {
  await requireAuth(request);
  if (request.user?.role !== "ADMIN") {
    throw forbidden("Admin access required.");
  }
}

/**
 * Phase 3: ADMIN or ISSUER. Issuers may issue certificates (single and
 * batch) but nothing else admin-gated: revocation, user management and
 * the leaderboard recompute stay ADMIN-only (docs/RULES.md §6).
 */
export async function requireAdminOrIssuer(request: FastifyRequest): Promise<void> {
  await requireAuth(request);
  if (request.user?.role !== "ADMIN" && request.user?.role !== "ISSUER") {
    throw forbidden("Admin or issuer access required.");
  }
}
