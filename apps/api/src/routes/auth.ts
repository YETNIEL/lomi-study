import type { FastifyInstance } from "fastify";
import {
  loginSchema,
  registerSchema,
  requestPasswordResetSchema,
  resetPasswordSchema,
} from "@lomi-study/shared";
import { z } from "zod";
import { unauthenticated, conflict, badRequest, notFound } from "../errors.js";
import { authRateLimit } from "../plugins/limits.js";
import { clearSessionCookie, requireAuth, setSessionCookie } from "../plugins/auth.js";
import {
  EMAIL_VERIFY_TTL_MS,
  PASSWORD_RESET_TTL_MS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  createSessionToken,
  hashPassword,
  hashSessionToken,
  signToken,
  verifyPassword,
  verifySignedToken,
} from "../services/auth.js";
import { writeAuditLog } from "../services/audit.js";
import { buildEmailVerificationLink, buildPasswordResetLink } from "../services/email.js";
import { parseBody, toUserPublic } from "./helpers.js";

/**
 * Change-password input.
 *
 * CONTRACT GAP: the shared changePasswordSchema requires currentPassword
 * unconditionally, but the Phase 2 brief requires the one exception where a
 * seeded admin (mustChangePassword = true) proves ownership via the session
 * and may change the password with { newPassword } alone. This route
 * therefore validates with a local schema (same newPassword rule as the
 * shared one) and enforces: currentPassword is required unless the caller
 * is a mustChangePassword user acting on their own session — in that one
 * case it may be omitted, and mustChangePassword is cleared on success.
 * The shared schema should gain this conditional form in a later phase.
 */
const changePasswordRouteSchema = z.object({
  currentPassword: z.string().min(1).max(128).optional(),
  newPassword: z.string().min(12, "Password must be at least 12 characters long.").max(128),
});

export async function authRoutes(fastify: FastifyInstance): Promise<void> {
  const authLimit = authRateLimit(fastify.config);

  fastify.post("/auth/register", { config: { rateLimit: authLimit } }, async (request, reply) => {
    const input = parseBody(registerSchema, request.body);
    const existing = await fastify.db.user.findUnique({ where: { email: input.email } });
    if (existing) {
      throw conflict("EMAIL_TAKEN", "An account with this email already exists.");
    }
    const user = await fastify.db.user.create({
      data: {
        email: input.email,
        passwordHash: await hashPassword(input.password),
        name: input.name ?? null,
        role: "STUDENT",
        emailVerified: false,
      },
    });
    await writeAuditLog(fastify.db, {
      actorId: user.id,
      action: "user.register",
      entityType: "User",
      entityId: user.id,
      detail: { email: user.email },
    });
    reply.status(201);
    return toUserPublic(user);
  });

  fastify.post("/auth/login", { config: { rateLimit: authLimit } }, async (request, reply) => {
    const input = parseBody(loginSchema, request.body);
    const user = await fastify.db.user.findUnique({ where: { email: input.email } });
    const valid = user ? await verifyPassword(user.passwordHash, input.password) : false;
    if (!user || !valid) {
      // Generic message: do not reveal whether the email exists.
      throw unauthenticated("Invalid email or password.");
    }
    const { token, tokenHash } = createSessionToken();
    await fastify.db.session.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      },
    });
    await writeAuditLog(fastify.db, {
      actorId: user.id,
      action: "auth.login",
      entityType: "User",
      entityId: user.id,
      detail: { role: user.role, admin: user.role === "ADMIN" },
    });
    setSessionCookie(reply, token, fastify.config);
    return toUserPublic(user);
  });

  fastify.post("/auth/logout", async (request, reply) => {
    const token = request.cookies?.["lomi_session"];
    if (token) {
      await fastify.db.session
        .delete({ where: { tokenHash: hashSessionToken(token) } })
        .catch(() => undefined);
    }
    clearSessionCookie(reply, fastify.config);
    return { ok: true };
  });

  fastify.get("/auth/me", { preHandler: [requireAuth] }, async (request) => {
    const user = await fastify.db.user.findUnique({ where: { id: request.user?.id } });
    if (!user) throw unauthenticated();
    return toUserPublic(user);
  });

  fastify.post(
    "/auth/change-password",
    { preHandler: [requireAuth], config: { rateLimit: authLimit } },
    async (request) => {
      const input = parseBody(changePasswordRouteSchema, request.body);
      const user = await fastify.db.user.findUnique({ where: { id: request.user?.id } });
      if (!user) throw unauthenticated();
      if (user.mustChangePassword) {
        // Seed-admin first login: the session itself proves ownership, so
        // currentPassword may be omitted. If it IS supplied, verify it.
        if (input.currentPassword !== undefined) {
          const ok = await verifyPassword(user.passwordHash, input.currentPassword);
          if (!ok) throw badRequest("Current password is incorrect.");
        }
      } else {
        if (input.currentPassword === undefined) {
          throw badRequest("Current password is required.");
        }
        const ok = await verifyPassword(user.passwordHash, input.currentPassword);
        if (!ok) throw badRequest("Current password is incorrect.");
      }
      await fastify.db.user.update({
        where: { id: user.id },
        data: { passwordHash: await hashPassword(input.newPassword), mustChangePassword: false },
      });
      // Phase 6: a password change invalidates every other session for
      // this user (the current session stays valid). A stolen or leftover
      // session must not outlive a password change.
      const currentToken = request.cookies?.[SESSION_COOKIE_NAME];
      await fastify.db.session.deleteMany({
        where: {
          userId: user.id,
          ...(currentToken ? { tokenHash: { not: hashSessionToken(currentToken) } } : {}),
        },
      });
      await writeAuditLog(fastify.db, {
        actorId: user.id,
        action: "auth.password_change",
        entityType: "User",
        entityId: user.id,
        detail: { firstLoginChange: user.mustChangePassword },
      });
      return { ok: true };
    },
  );

  fastify.post(
    "/auth/request-password-reset",
    { config: { rateLimit: authLimit } },
    async (request) => {
      const input = parseBody(requestPasswordResetSchema, request.body);
      // Always 200: never reveal whether the email exists.
      const user = await fastify.db.user.findUnique({ where: { email: input.email } });
      if (user) {
        const token = signToken(
          fastify.config.sessionSecret,
          "password_reset",
          user.id,
          PASSWORD_RESET_TTL_MS,
        );
        const link = buildPasswordResetLink(fastify.config.APP_URL, token);
        await fastify.mailer.sendMail({
          to: user.email,
          subject: "Reset your lomi-study password",
          text:
            `You asked to reset your lomi-study password. Open this link within 1 hour:\n\n${link}\n\n` +
            "If you did not ask for this, you can ignore this email.",
        });
      }
      return { ok: true };
    },
  );

  fastify.post("/auth/reset-password", { config: { rateLimit: authLimit } }, async (request) => {
    const input = parseBody(resetPasswordSchema, request.body);
    const verified = verifySignedToken(fastify.config.sessionSecret, "password_reset", input.token);
    if (!verified) {
      throw badRequest("The password-reset link is invalid or has expired.");
    }
    const user = await fastify.db.user.findUnique({ where: { id: verified.userId } });
    if (!user) throw notFound("User not found.");
    await fastify.db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash: await hashPassword(input.newPassword) },
      });
      // Invalidate every session: a stolen reset token cannot be replayed
      // against a still-logged-in session, and the old password is gone.
      await tx.session.deleteMany({ where: { userId: user.id } });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "auth.password_reset",
        entityType: "User",
        entityId: user.id,
        detail: {},
      });
    });
    return { ok: true };
  });

  fastify.get("/auth/verify-email", async (request) => {
    const token = (request.query as { token?: unknown } | undefined)?.token;
    if (typeof token !== "string" || token.length === 0) {
      throw badRequest("A verification token is required.");
    }
    const verified = verifySignedToken(fastify.config.sessionSecret, "email_verify", token);
    if (!verified) {
      throw badRequest("The verification link is invalid or has expired.");
    }
    const user = await fastify.db.user.findUnique({ where: { id: verified.userId } });
    if (!user) throw notFound("User not found.");
    await fastify.db.user.update({
      where: { id: user.id },
      data: { emailVerified: true },
    });
    return { ok: true };
  });

  fastify.post(
    "/auth/resend-verification",
    { preHandler: [requireAuth], config: { rateLimit: authLimit } },
    async (request) => {
      const user = await fastify.db.user.findUnique({ where: { id: request.user?.id } });
      if (!user) throw unauthenticated();
      if (!user.emailVerified) {
        const token = signToken(
          fastify.config.sessionSecret,
          "email_verify",
          user.id,
          EMAIL_VERIFY_TTL_MS,
        );
        const link = buildEmailVerificationLink(fastify.config.APP_URL, token);
        await fastify.mailer.sendMail({
          to: user.email,
          subject: "Verify your lomi-study email",
          text:
            `Confirm your email address by opening this link within 24 hours:\n\n${link}\n\n` +
            "If you did not create this account, you can ignore this email.",
        });
      }
      return { ok: true };
    },
  );
}
