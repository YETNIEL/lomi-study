/**
 * Offline sync routes (Phase 3), mounted under /api/v1/sync.
 * Both require auth; a user can only push/pull their own rows.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { syncPushSchema } from "@lomi-study/shared";
import { unauthenticated } from "../errors.js";
import { requireAuth } from "../plugins/auth.js";
import { writeAuditLog } from "../services/audit.js";
import { pullSync, pushSync } from "../services/sync.js";
import { parseBody, parseQuery } from "./helpers.js";

const pullQuerySchema = z.object({
  since: z.string().datetime({ offset: true }),
});

function requireUserId(request: { user?: { id: string } }): string {
  const userId = request.user?.id;
  if (!userId) throw unauthenticated();
  return userId;
}

export async function syncRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.post("/sync/push", { preHandler: [requireAuth] }, async (request) => {
    const input = parseBody(syncPushSchema, request.body);
    const result = await pushSync(fastify.db, requireUserId(request), input.operations);
    await writeAuditLog(fastify.db, {
      actorId: request.user?.id ?? null,
      action: "sync.push",
      entityType: "Sync",
      entityId: null,
      detail: { applied: result.applied.length, conflicts: result.conflicts.length },
    });
    return result;
  });

  fastify.get("/sync/pull", { preHandler: [requireAuth] }, async (request) => {
    const query = parseQuery(pullQuerySchema, request.query);
    return pullSync(fastify.db, requireUserId(request), query.since);
  });
}
