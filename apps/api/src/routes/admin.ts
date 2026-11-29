/**
 * Issuer invite routes (Phase 3).
 *
 * POST /admin/invite-issuer — ADMIN only. Creates an ISSUER user and an
 * invite token (7-day expiry, stored hashed). The invite link is emailed
 * when SMTP is configured; otherwise the dev mailer logs it server-side
 * and the response carries { inviteUrl } so the admin can share it.
 *
 * POST /auth/accept-invite — public. Validates the token, sets the
 * password, marks the token used, and logs the user in (session cookie).
 */
import type { FastifyInstance } from "fastify";
import { acceptInviteSchema, inviteIssuerSchema } from "@lomi-study/shared";
import { unauthenticated } from "../errors.js";
import { authRateLimit } from "../plugins/limits.js";
import { requireAdmin, setSessionCookie } from "../plugins/auth.js";
import { writeAuditLog } from "../services/audit.js";
import { acceptInvite, inviteIssuer } from "../services/invites.js";
import { parseBody, toUserPublic } from "./helpers.js";

export async function adminRoutes(fastify: FastifyInstance): Promise<void> {
  const authLimit = authRateLimit(fastify.config);

  fastify.post(
    "/admin/invite-issuer",
    { preHandler: [requireAdmin], config: { rateLimit: authLimit } },
    async (request, reply) => {
      const input = parseBody(inviteIssuerSchema, request.body);
      const result = await inviteIssuer(fastify.db, input.email, fastify.config.APP_URL);
      await fastify.mailer.sendMail({
        to: input.email,
        subject: "Your lomi-study issuer invitation",
        text:
          `You have been invited to issue certificates on lomi-study as an issuer.\n\n` +
          `Open this link within 7 days to set your password and accept:\n\n${result.inviteUrl}\n\n` +
          "If you did not expect this invitation, you can ignore it.",
      });
      await writeAuditLog(fastify.db, {
        actorId: request.user?.id ?? null,
        action: "admin.invite_issuer",
        entityType: "User",
        entityId: null,
        detail: { email: input.email, role: "ISSUER" },
      });
      reply.status(201);
      return { inviteUrl: result.inviteUrl, email: result.email };
    },
  );

  fastify.post(
    "/auth/accept-invite",
    { config: { rateLimit: authLimit } },
    async (request, reply) => {
      const input = parseBody(acceptInviteSchema, request.body);
      const accepted = await acceptInvite(fastify.db, input.token, input.password, input.name);
      await writeAuditLog(fastify.db, {
        actorId: accepted.userId,
        action: "auth.accept_invite",
        entityType: "User",
        entityId: accepted.userId,
        detail: { email: accepted.email },
      });
      setSessionCookie(reply, accepted.sessionToken, fastify.config);
      const user = await fastify.db.user.findUnique({ where: { id: accepted.userId } });
      if (!user) throw unauthenticated();
      reply.status(200);
      return toUserPublic(user);
    },
  );
}
