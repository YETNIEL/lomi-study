/**
 * Announcement routes (Phase 3), mounted under /api/v1/announcements.
 * All require auth and are owner-only: another user's announcement is 404.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { announcementSchema } from "@lomi-study/shared";
import { unauthenticated } from "../errors.js";
import { requireAuth } from "../plugins/auth.js";
import { writeAuditLog } from "../services/audit.js";
import {
  ANNOUNCEMENT_HEIGHT,
  ANNOUNCEMENT_WIDTH,
  renderAnnouncementPdf,
  renderAnnouncementPng,
} from "../announcements/render.js";
import {
  buildAnnouncementText,
  createAnnouncement,
  deleteAnnouncement,
  getOwnedAnnouncement,
  listAnnouncements,
  toAnnouncementPublic,
  updateAnnouncement,
} from "../services/announcements.js";
import { parseBody, parseParams, parseQuery } from "./helpers.js";

const idParamsSchema = z.object({ id: z.string().trim().min(1).max(64) });

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

function requireUserId(request: { user?: { id: string } }): string {
  const userId = request.user?.id;
  if (!userId) throw unauthenticated();
  return userId;
}

export async function announcementRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get("/announcements", { preHandler: [requireAuth] }, async (request) => {
    const query = parseQuery(listQuerySchema, request.query);
    return listAnnouncements(fastify.db, requireUserId(request), query.page, query.limit);
  });

  fastify.post("/announcements", { preHandler: [requireAuth] }, async (request, reply) => {
    const input = parseBody(announcementSchema, request.body);
    const created = await createAnnouncement(fastify.db, requireUserId(request), input);
    await writeAuditLog(fastify.db, {
      actorId: request.user?.id ?? null,
      action: "announcement.create",
      entityType: "Announcement",
      entityId: created.id,
      detail: { template: created.template, title: created.title },
    });
    reply.status(201);
    return created;
  });

  fastify.get("/announcements/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    const row = await getOwnedAnnouncement(fastify.db, requireUserId(request), params.id);
    return toAnnouncementPublic(row);
  });

  fastify.put("/announcements/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    const input = parseBody(announcementSchema, request.body);
    return updateAnnouncement(fastify.db, requireUserId(request), params.id, input);
  });

  fastify.delete("/announcements/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    await deleteAnnouncement(fastify.db, requireUserId(request), params.id);
    return { ok: true };
  });

  fastify.get("/announcements/:id/png", { preHandler: [requireAuth] }, async (request, reply) => {
    const params = parseParams(idParamsSchema, request.params);
    const row = await getOwnedAnnouncement(fastify.db, requireUserId(request), params.id);
    const png = await renderAnnouncementPng(row, {
      appUrl: fastify.config.APP_URL,
      crestPath: fastify.config.CREST_PATH,
      officialDraft: fastify.config.OFFICIAL_DRAFT,
      chromiumExecutablePath: fastify.config.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    });
    reply
      .header("Content-Type", "image/png")
      .header("Content-Disposition", `attachment; filename="announcement-${row.id}.png"`)
      .header("X-Announcement-Width", String(ANNOUNCEMENT_WIDTH))
      .header("X-Announcement-Height", String(ANNOUNCEMENT_HEIGHT));
    return reply.send(png);
  });

  fastify.get("/announcements/:id/pdf", { preHandler: [requireAuth] }, async (request, reply) => {
    const params = parseParams(idParamsSchema, request.params);
    const row = await getOwnedAnnouncement(fastify.db, requireUserId(request), params.id);
    const pdf = await renderAnnouncementPdf(row, {
      appUrl: fastify.config.APP_URL,
      crestPath: fastify.config.CREST_PATH,
      officialDraft: fastify.config.OFFICIAL_DRAFT,
      chromiumExecutablePath: fastify.config.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    });
    reply
      .header("Content-Type", "application/pdf")
      .header("Content-Disposition", `attachment; filename="announcement-${row.id}.pdf"`);
    return reply.send(pdf);
  });

  fastify.get("/announcements/:id/text", { preHandler: [requireAuth] }, async (request, reply) => {
    const params = parseParams(idParamsSchema, request.params);
    const row = await getOwnedAnnouncement(fastify.db, requireUserId(request), params.id);
    reply.header("Content-Type", "text/plain; charset=utf-8");
    return reply.send(buildAnnouncementText(row));
  });
}
