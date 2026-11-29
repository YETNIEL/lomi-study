/**
 * Study rooms API client.
 *
 * Mirrors lib/api.ts / focusApi.ts exactly: same-origin base from
 * config.apiBase, credentials "include" (httpOnly session cookie), and
 * the x-csrf-token header when a lomi_csrf cookie exists.
 *
 * Contract: the landed API routes in apps/api/src/routes/rooms.ts
 * plus the shared types in packages/shared/src/rooms.ts. The client
 * maps those shapes tolerantly — displayName/mutedUntil/flagged and
 * the RoomTimerPublic envelope — and accepts both bare arrays and the
 * { rooms } / { messages } envelopes. Paths follow the landed routes
 * (POST /rooms, POST /rooms/join, GET /rooms/me, GET /rooms/:id,
 * POST /rooms/:id/leave, POST /rooms/:id/messages, GET
 * /rooms/:id/messages, POST /rooms/:id/report {messageId, reason},
 * POST /rooms/:id/members/:userId/mute|unmute|remove, GET
 * /rooms/:id/timer, POST /rooms/:id/timer/start|pause|resume|stop,
 * GET /rooms/:id/decks, GET /rooms/:id/events).
 */
import { ApiError } from "../../lib/api";
import { config } from "../../config";
import type { DeckPublic, NotePublic } from "@lomi-study/shared";
import type {
  RoomMessage,
  RoomPublic,
  RoomTimer,
  SharedDeck,
  SharedNote,
  TimerAction,
  TimerKind,
} from "./types";
import { normalizeMember, normalizeTimer } from "./types";

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1] ?? "") : null;
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (method !== "GET" && method !== "HEAD") {
    const csrf = readCookie("lomi_csrf");
    if (csrf) {
      headers["x-csrf-token"] = csrf;
    }
  }
  const response = await fetch(`${config.apiBase}${path}`, {
    method,
    headers,
    credentials: "include",
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  const data: unknown = text.length > 0 ? (JSON.parse(text) as unknown) : null;
  if (!response.ok) {
    const message =
      data !== null &&
      typeof data === "object" &&
      "message" in data &&
      typeof data.message === "string"
        ? data.message
        : `Request failed with status ${response.status}`;
    throw new ApiError(response.status, message, data);
  }
  return data as T;
}

function asList<T>(data: T[] | { rooms?: T[]; messages?: T[]; items?: T[] }): T[] {
  if (Array.isArray(data)) return data;
  const record = data as { rooms?: T[]; messages?: T[]; items?: T[] };
  return record.rooms ?? record.messages ?? record.items ?? [];
}

/**
 * Map one member from either the shared shape (displayName /
 * mutedUntil, presence separate) or the brief's draft shape
 * (name / muted / online). A mutedUntil in the future counts as
 * muted; presence arrives over SSE and fills in `online`.
 * (Re-exported from types.ts so the API client and the SSE hook share
 * one mapping; the export lives here for callers that already import
 * from the client module.)
 */
export { normalizeMember, normalizeTimer } from "./types";

function normalizeRoom(data: unknown): RoomPublic {
  const record = (data ?? {}) as Record<string, unknown>;
  const inner = (record.room ?? record) as Record<string, unknown>;
  const members = Array.isArray(inner.members)
    ? (inner.members as unknown[]).map((member) => normalizeMember(member))
    : [];
  const memberCount = typeof inner.memberCount === "number" ? inner.memberCount : members.length;
  return {
    id: String(inner.id ?? ""),
    name: String(inner.name ?? ""),
    inviteCode: String(inner.inviteCode ?? inner.code ?? ""),
    hostId: String(inner.hostId ?? inner.host_id ?? ""),
    members,
    memberCount,
    timer: normalizeTimer(inner.timer),
    sharedDecks: Array.isArray(inner.sharedDecks)
      ? (inner.sharedDecks as RoomPublic["sharedDecks"])
      : [],
    sharedNotes: Array.isArray(inner.sharedNotes)
      ? (inner.sharedNotes as RoomPublic["sharedNotes"])
      : [],
    createdAt: String(inner.createdAt ?? ""),
    updatedAt: String(inner.updatedAt ?? ""),
  };
}

function normalizeMessage(data: unknown): RoomMessage {
  const record = (data ?? {}) as Record<string, unknown>;
  const inner = (record.message ?? record) as Record<string, unknown>;
  const authorName =
    typeof inner.displayName === "string" && inner.displayName.length > 0
      ? inner.displayName
      : typeof inner.authorName === "string"
        ? inner.authorName
        : typeof inner.author === "string"
          ? inner.author
          : "Unknown member";
  return {
    id: String(inner.id ?? ""),
    roomId: String(inner.roomId ?? ""),
    userId: String(inner.userId ?? ""),
    authorName,
    body: String(inner.body ?? inner.text ?? ""),
    createdAt: String(inner.createdAt ?? ""),
    reported: inner.reported === true || inner.flagged === true,
  };
}

// --- Rooms ---
export async function listMyRooms(): Promise<RoomPublic[]> {
  const data = await request<RoomPublic[] | { rooms: RoomPublic[] }>("/rooms/me");
  return asList(data).map((room) => normalizeRoom(room));
}

export async function createRoom(name: string): Promise<RoomPublic> {
  return normalizeRoom(await request<unknown>("/rooms", { method: "POST", body: { name } }));
}

export async function joinRoom(inviteCode: string): Promise<RoomPublic> {
  return normalizeRoom(
    await request<unknown>("/rooms/join", { method: "POST", body: { inviteCode } }),
  );
}

export async function getRoom(id: string): Promise<RoomPublic> {
  return normalizeRoom(await request<unknown>(`/rooms/${encodeURIComponent(id)}`));
}

export async function leaveRoom(id: string): Promise<void> {
  await request<void>(`/rooms/${encodeURIComponent(id)}/leave`, { method: "POST" });
}

// --- Timer (host only) ---
/**
 * Control the room timer. The landed routes return the timer itself
 * (RoomTimerPublic), not the room — so this returns the normalised
 * timer and callers merge it into their room state.
 */
export async function controlTimer(
  id: string,
  action: TimerAction,
  input?: { kind?: TimerKind; durationMinutes?: number },
): Promise<RoomTimer> {
  const body: Record<string, unknown> = {};
  if (input?.kind !== undefined) body.kind = input.kind;
  if (input?.durationMinutes !== undefined) body.durationMinutes = input.durationMinutes;
  return normalizeTimer(
    await request<unknown>(`/rooms/${encodeURIComponent(id)}/timer/${action}`, {
      method: "POST",
      body,
    }),
  );
}

/** Read the server timer directly (fallback when the SSE snapshot has not arrived). */
export async function getRoomTimer(id: string): Promise<RoomTimer> {
  return normalizeTimer(await request<unknown>(`/rooms/${encodeURIComponent(id)}/timer`));
}

/** Shared decks + notes in a room (read-only listing, by reference only). */
export async function listSharedContent(
  roomId: string,
): Promise<{ decks: SharedDeck[]; notes: SharedNote[] }> {
  const data = await request<{ decks?: DeckPublic[]; notes?: NotePublic[] }>(
    `/rooms/${encodeURIComponent(roomId)}/decks`,
  );
  return {
    decks: (data.decks ?? []).map((deck) => ({
      id: deck.id,
      name: deck.name,
      userId: deck.userId,
      cardCount: deck.cardCount,
    })),
    notes: (data.notes ?? []).map((note) => ({
      id: note.id,
      title: note.title,
      userId: note.userId,
    })),
  };
}

// --- Chat ---
export async function listMessages(roomId: string): Promise<RoomMessage[]> {
  const data = await request<RoomMessage[] | { messages: RoomMessage[] }>(
    `/rooms/${encodeURIComponent(roomId)}/messages`,
  );
  return asList(data).map((message) => normalizeMessage(message));
}

export async function sendMessage(roomId: string, body: string): Promise<RoomMessage> {
  return normalizeMessage(
    await request<unknown>(`/rooms/${encodeURIComponent(roomId)}/messages`, {
      method: "POST",
      body: { body },
    }),
  );
}

/**
 * Report a message. The landed route is POST /rooms/:id/report with
 * messageId + reason in the body. The reason is required by the
 * schema; the UI has no reason field, so a plain default is sent.
 */
export async function reportMessage(roomId: string, messageId: string): Promise<void> {
  await request<void>(`/rooms/${encodeURIComponent(roomId)}/report`, {
    method: "POST",
    body: { messageId, reason: "Reported by a room member." },
  });
}

// --- Members (host only) ---
/**
 * Mute a member. The landed route requires a durationMinutes in the
 * body (max 1440); the UI offers no duration picker, so the default
 * is 60 minutes.
 */
export async function muteMember(
  roomId: string,
  memberUserId: string,
  durationMinutes = 60,
): Promise<void> {
  await request<void>(
    `/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(memberUserId)}/mute`,
    { method: "POST", body: { durationMinutes } },
  );
}

export async function unmuteMember(roomId: string, memberUserId: string): Promise<void> {
  await request<void>(
    `/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(memberUserId)}/unmute`,
    { method: "POST" },
  );
}

export async function removeMember(roomId: string, memberUserId: string): Promise<void> {
  await request<void>(
    `/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(memberUserId)}/remove`,
    { method: "POST" },
  );
}
