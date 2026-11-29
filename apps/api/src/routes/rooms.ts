/**
 * Group study room routes (Phase 5), mounted under /api/v1/rooms.
 *
 * Every route requires auth (a session cookie). Non-members get 404 on
 * room resources; host-only actions (mute/remove/timer) are 403 for
 * non-host members. Chat limits and the timer model are documented in
 * docs/RULES.md §19.
 *
 * SSE (GET /rooms/:id/events): a `text/event-stream` response. On
 * connect the client first receives a replay of buffered events after
 * its `Last-Event-ID` (header or `?lastEventId=`), then a `snapshot`
 * ({ timer, presence, messages }) with the current state, then live
 * `timer | presence | message` events as they happen, plus a
 * `heartbeat` every 25 s. Event wire format:
 * `id: <n>\nevent: <type>\ndata: <json>\n\n` (snapshots and heartbeats
 * carry no id — they are direct-only, never replayed).
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  createRoomSchema,
  joinRoomSchema,
  muteRoomMemberSchema,
  reportRoomMessageSchema,
  roomMessagesQuerySchema,
  sendRoomMessageSchema,
  startRoomTimerSchema,
} from "@lomi-study/shared";
import { unauthenticated } from "../errors.js";
import { requireAuth } from "../plugins/auth.js";
import { parseBody, parseParams, parseQuery } from "./helpers.js";
import {
  createRoom,
  getRoomDetail,
  getRoomEventsSince,
  getRoomLastEventId,
  getRoomPresence,
  getRoomSnapshot,
  getRoomTimer,
  joinRoom,
  leaveRoom,
  listMyRooms,
  listRoomMessages,
  listRoomSharedContent,
  markPresenceOffline,
  markPresenceOnline,
  muteRoomMember,
  pauseRoomTimer,
  publishRoomEvent,
  removeRoomMember,
  reportRoomMessage,
  resumeRoomTimer,
  sendRoomMessage,
  startRoomTimer,
  stopRoomTimer,
  unmuteRoomMember,
} from "../services/rooms.js";

const idParamsSchema = z.object({ id: z.string().trim().min(1).max(64) });

const memberParamsSchema = z.object({
  id: z.string().trim().min(1).max(64),
  userId: z.string().trim().min(1).max(64),
});

const sseQuerySchema = z.object({
  lastEventId: z.coerce.number().int().min(0).optional(),
});

function requireUserId(request: { user?: { id: string } }): string {
  const userId = request.user?.id;
  if (!userId) throw unauthenticated();
  return userId;
}

export async function roomRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.post("/rooms", { preHandler: [requireAuth] }, async (request, reply) => {
    const input = parseBody(createRoomSchema, request.body ?? {});
    const room = await createRoom(fastify.db, requireUserId(request), input);
    reply.status(201);
    return room;
  });

  fastify.post("/rooms/join", { preHandler: [requireAuth] }, async (request) => {
    const input = parseBody(joinRoomSchema, request.body ?? {});
    return joinRoom(fastify.db, requireUserId(request), input.inviteCode);
  });

  fastify.get("/rooms/me", { preHandler: [requireAuth] }, async (request) => {
    return listMyRooms(fastify.db, requireUserId(request));
  });

  fastify.get("/rooms/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    return getRoomDetail(fastify.db, requireUserId(request), params.id);
  });

  fastify.post("/rooms/:id/leave", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    return leaveRoom(fastify.db, requireUserId(request), params.id);
  });

  fastify.post(
    "/rooms/:id/members/:userId/mute",
    { preHandler: [requireAuth] },
    async (request) => {
      const params = parseParams(memberParamsSchema, request.params);
      const input = parseBody(muteRoomMemberSchema, request.body ?? {});
      return muteRoomMember(
        fastify.db,
        requireUserId(request),
        params.id,
        params.userId,
        input.durationMinutes,
      );
    },
  );

  fastify.post(
    "/rooms/:id/members/:userId/unmute",
    { preHandler: [requireAuth] },
    async (request) => {
      const params = parseParams(memberParamsSchema, request.params);
      return unmuteRoomMember(fastify.db, requireUserId(request), params.id, params.userId);
    },
  );

  fastify.post(
    "/rooms/:id/members/:userId/remove",
    { preHandler: [requireAuth] },
    async (request) => {
      const params = parseParams(memberParamsSchema, request.params);
      return removeRoomMember(fastify.db, requireUserId(request), params.id, params.userId);
    },
  );

  fastify.post("/rooms/:id/report", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    const input = parseBody(reportRoomMessageSchema, request.body ?? {});
    return reportRoomMessage(
      fastify.db,
      requireUserId(request),
      params.id,
      input.messageId,
      input.reason,
    );
  });

  fastify.post("/rooms/:id/messages", { preHandler: [requireAuth] }, async (request, reply) => {
    const params = parseParams(idParamsSchema, request.params);
    const input = parseBody(sendRoomMessageSchema, request.body ?? {});
    const message = await sendRoomMessage(
      fastify.db,
      requireUserId(request),
      params.id,
      input.body,
    );
    reply.status(201);
    return message;
  });

  fastify.get("/rooms/:id/messages", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    const query = parseQuery(roomMessagesQuerySchema, request.query);
    return listRoomMessages(fastify.db, requireUserId(request), params.id, query);
  });

  fastify.get("/rooms/:id/timer", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    return getRoomTimer(fastify.db, requireUserId(request), params.id);
  });

  fastify.post("/rooms/:id/timer/start", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    const input = parseBody(startRoomTimerSchema, request.body ?? {});
    return startRoomTimer(fastify.db, requireUserId(request), params.id, input);
  });

  fastify.post("/rooms/:id/timer/pause", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    return pauseRoomTimer(fastify.db, requireUserId(request), params.id);
  });

  fastify.post("/rooms/:id/timer/resume", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    return resumeRoomTimer(fastify.db, requireUserId(request), params.id);
  });

  fastify.post("/rooms/:id/timer/stop", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    return stopRoomTimer(fastify.db, requireUserId(request), params.id);
  });

  fastify.get("/rooms/:id/decks", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    return listRoomSharedContent(fastify.db, requireUserId(request), params.id);
  });

  fastify.get("/rooms/:id/events", { preHandler: [requireAuth] }, async (request, reply) => {
    const params = parseParams(idParamsSchema, request.params);
    const query = parseQuery(sseQuerySchema, request.query);
    const userId = requireUserId(request);
    const lastEventIdHeader = request.headers["last-event-id"];
    const lastEventId =
      query.lastEventId ??
      (typeof lastEventIdHeader === "string" ? Number(lastEventIdHeader) : undefined);
    const snapshot = await getRoomSnapshot(fastify.db, userId, params.id);
    const roomId = params.id;

    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const send = (id: number | null, type: string, data: unknown): void => {
      raw.write(
        `${id === null ? "" : `id: ${id}\n`}event: ${type}\ndata: ${JSON.stringify(data)}\n\n`,
      );
    };

    markPresenceOnline(roomId, userId, snapshot.displayName);
    // Replay first (reconnect resume), then a fresh snapshot carrying the
    // current timer + presence (now including this connection as online).
    // The snapshot is sent direct-only — it is never published to the
    // shared log, so other clients never receive someone else's snapshot.
    // A fresh connection (no Last-Event-ID) starts AFTER the newest
    // buffered event: the snapshot already carries the recent messages,
    // so replaying the whole log would resend stale timer/message
    // events the client already has in snapshot form.
    let lastSentId = getRoomLastEventId(roomId);
    if (lastEventId !== undefined && !Number.isNaN(lastEventId)) {
      lastSentId = lastEventId;
      for (const event of getRoomEventsSince(roomId, lastEventId)) {
        send(event.id, event.type, event.data);
        lastSentId = event.id;
      }
    }
    const presence = await getRoomPresence(fastify.db, userId, roomId);
    send(null, "snapshot", { timer: snapshot.timer, presence, messages: snapshot.messages });
    publishRoomEvent(roomId, "presence", presence);

    // Heartbeats are direct-only (never logged): the replay buffer stays
    // for timer/presence/message events.
    const heartbeat = setInterval(() => {
      send(null, "heartbeat", { ts: new Date().toISOString() });
    }, 25_000);

    // Live forwarding: poll the per-room log for new events. (A single
    // in-process log; see the header note in services/rooms.ts.)
    const poller = setInterval(() => {
      for (const event of getRoomEventsSince(roomId, lastSentId)) {
        send(event.id, event.type, event.data);
        lastSentId = event.id;
      }
    }, 500);

    let cleanedUp = false;
    const cleanup = (): void => {
      if (cleanedUp) return;
      cleanedUp = true;
      clearInterval(heartbeat);
      clearInterval(poller);
      markPresenceOffline(roomId, userId);
      const members = presence.members.map((member) =>
        member.userId === userId ? { ...member, online: false } : member,
      );
      publishRoomEvent(roomId, "presence", { roomId, members });
    };
    raw.on("close", cleanup);
    request.raw.on("close", cleanup);
  });
}
