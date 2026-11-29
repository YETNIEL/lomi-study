/**
 * AI routes (Phase 4), mounted under /api/v1.
 *
 * POST /ai/draft-announcement activates the Phase 3 drafting UI: it
 * builds a draft from ONLY the facts the user entered (title/body/facts)
 * — the prompt forbids inventing dates, names, places or numbers.
 * AI limits (rate + daily cost caps) are enforced before the call; with
 * no key configured the endpoint answers 503 AI_NOT_CONFIGURED, never a
 * fake draft.
 */
import type { FastifyInstance } from "fastify";
import { draftAnnouncementSchema } from "@lomi-study/shared";
import { unauthenticated } from "../errors.js";
import { requireAuth } from "../plugins/auth.js";
import { writeAuditLog } from "../services/audit.js";
import { draftAnnouncement } from "../services/ai.js";
import { parseBody } from "./helpers.js";

function requireUserId(request: { user?: { id: string } }): string {
  const userId = request.user?.id;
  if (!userId) throw unauthenticated();
  return userId;
}

export async function aiRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.post("/ai/draft-announcement", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request);
    const input = parseBody(draftAnnouncementSchema, request.body);
    const draft = await draftAnnouncement(fastify.db, userId, fastify.config, input);
    await writeAuditLog(fastify.db, {
      actorId: userId,
      action: "ai.draft_announcement",
      entityType: "Announcement",
      entityId: input.announcementId ?? null,
      detail: { language: draft.language, tone: draft.tone, model: draft.model },
    });
    reply.status(201);
    return draft;
  });
}
