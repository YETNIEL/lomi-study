/**
 * Group study rooms (Phase 5) — shared types, Zod contracts and the
 * room-timer derivation helper.
 *
 * The room timer is server-authoritative and timestamp-based, the same
 * approach as the Phase 2 Pomodoro (docs/RULES.md §11): the server stores
 * `startedAt`/`endsAt` and the effective state is DERIVED from those
 * timestamps on every read (see `deriveRoomTimerState`), so two clients
 * reading the same timer at the same moment always agree. A timer whose
 * `endsAt` has passed reads as IDLE with 0 seconds remaining; a paused
 * timer freezes its remaining time at `pausedAt`.
 *
 * Chat limits (docs/RULES.md §19): messages are at most
 * ROOM_MESSAGE_MAX_CHARS characters and at most
 * ROOM_CHAT_RATE_LIMIT_PER_MINUTE per user per room per rolling minute.
 * The 500-character limit is a business rule enforced by the service with
 * HTTP 422; the Zod schema below caps the raw body higher so the server
 * can return that 422 instead of a generic 400 (the web app should
 * pre-validate with ROOM_MESSAGE_MAX_CHARS for instant feedback).
 */
import { z } from "zod";

/** Maximum chat message length in a room, in characters. */
export const ROOM_MESSAGE_MAX_CHARS = 500;

/** Maximum chat messages per user per room per rolling minute. */
export const ROOM_CHAT_RATE_LIMIT_PER_MINUTE = 10;

/** Maximum room name length, in characters. */
export const ROOM_NAME_MAX_CHARS = 80;

/** Maximum mute duration, in minutes (24 hours). */
export const ROOM_MUTE_MAX_MINUTES = 1440;

export type RoomMemberRole = "HOST" | "MEMBER";

export type RoomTimerState = "IDLE" | "FOCUS" | "BREAK";

export type RoomTimerKind = "FOCUS" | "BREAK";

export interface StudyRoomPublic {
  id: string;
  name: string;
  inviteCode: string;
  hostId: string;
  createdAt: string;
  memberCount: number;
  members?: RoomMemberPublic[];
}

export interface RoomMemberPublic {
  id: string;
  userId: string;
  displayName: string | null;
  role: RoomMemberRole;
  /** ISO timestamp until which the member is muted, or null. */
  mutedUntil: string | null;
  joinedAt: string;
}

export interface RoomMessagePublic {
  id: string;
  roomId: string;
  userId: string;
  displayName: string | null;
  body: string;
  flagged: boolean;
  createdAt: string;
}

export interface RoomTimerPublic {
  roomId: string;
  /** Effective state, derived from the stored timestamps (see above). */
  state: RoomTimerState;
  /** Remaining seconds while FOCUS/BREAK; null while IDLE. Frozen while paused. */
  remainingSeconds: number | null;
  /** Full length of the running (or last) timer, in minutes; null while IDLE. */
  durationMinutes: number | null;
  /** Cycle number of the running (or last) timer; 0 while IDLE. */
  cycle: number;
  endsAt: string | null;
  /** True while the timer is paused (remaining time frozen at pausedAt). */
  paused: boolean;
  updatedAt: string;
}

export interface RoomPresenceEntry {
  userId: string;
  displayName: string | null;
  online: boolean;
  /** ISO end of a chat mute, or null when the member is not muted. */
  mutedUntil: string | null;
}

export interface RoomPresence {
  roomId: string;
  members: RoomPresenceEntry[];
}

/** One event on the room SSE stream (GET /rooms/:id/events). */
export interface RoomSseEvent {
  /** Monotonic per-room sequence number; clients resume with Last-Event-ID. */
  id: number;
  type: "snapshot" | "timer" | "presence" | "message" | "heartbeat";
  data: unknown;
}

export interface RoomMessagesResponse {
  messages: RoomMessagePublic[];
  total: number;
}

export interface MyRoomsResponse {
  rooms: StudyRoomPublic[];
  total: number;
}

/** GET /rooms/:id — the room with its members plus live presence. */
export interface StudyRoomDetailPublic extends StudyRoomPublic {
  presence: RoomPresence;
}

// ---------------------------------------------------------------------------
// Timer derivation (pure; shared so the web can render the same state)
// ---------------------------------------------------------------------------

export interface RoomTimerStored {
  state: RoomTimerState;
  durationMinutes: number | null;
  cycle: number;
  endsAt: Date | null;
  pausedAt: Date | null;
}

/**
 * Derive the effective timer state from the stored timestamps.
 * - IDLE (or no endsAt): remaining null.
 * - Paused (pausedAt set): remaining frozen at endsAt - pausedAt.
 * - endsAt reached: effective state IDLE, remaining 0.
 * - Otherwise: remaining = endsAt - now (whole seconds, floored at 0).
 */
export function deriveRoomTimerState(
  timer: RoomTimerStored,
  now: Date = new Date(),
): { state: RoomTimerState; remainingSeconds: number | null; paused: boolean } {
  if (timer.state === "IDLE" || timer.endsAt === null) {
    return { state: "IDLE", remainingSeconds: null, paused: false };
  }
  if (timer.pausedAt !== null) {
    const remaining = Math.max(
      0,
      Math.floor((timer.endsAt.getTime() - timer.pausedAt.getTime()) / 1000),
    );
    return { state: timer.state, remainingSeconds: remaining, paused: true };
  }
  const remaining = Math.floor((timer.endsAt.getTime() - now.getTime()) / 1000);
  if (remaining <= 0) {
    return { state: "IDLE", remainingSeconds: 0, paused: false };
  }
  return { state: timer.state, remainingSeconds: remaining, paused: false };
}

// ---------------------------------------------------------------------------
// Zod contracts (request validation; the api imports these in routes)
// ---------------------------------------------------------------------------

export const createRoomSchema = z.object({
  name: z.string().trim().min(1).max(ROOM_NAME_MAX_CHARS),
});

export type CreateRoomInput = z.infer<typeof createRoomSchema>;

export const joinRoomSchema = z.object({
  inviteCode: z.string().trim().min(1).max(32),
});

export type JoinRoomInput = z.infer<typeof joinRoomSchema>;

/**
 * Raw chat body accepted by the route (up to 10 000 chars so the service
 * can answer an over-long message with 422 ROOM_MESSAGE_TOO_LONG instead
 * of a generic 400). Clients must pre-validate at ROOM_MESSAGE_MAX_CHARS.
 */
export const sendRoomMessageSchema = z.object({
  body: z.string().min(1).max(10_000),
});

export type SendRoomMessageInput = z.infer<typeof sendRoomMessageSchema>;

export const startRoomTimerSchema = z.object({
  kind: z.enum(["FOCUS", "BREAK"]),
  durationMinutes: z.number().int().min(1).max(240),
  cycle: z.number().int().min(1).max(8).default(1),
});

export type StartRoomTimerInput = z.infer<typeof startRoomTimerSchema>;

export const muteRoomMemberSchema = z.object({
  durationMinutes: z.number().int().min(1).max(ROOM_MUTE_MAX_MINUTES),
});

export type MuteRoomMemberInput = z.infer<typeof muteRoomMemberSchema>;

export const reportRoomMessageSchema = z.object({
  messageId: z.string().trim().min(1).max(64),
  reason: z.string().trim().min(1).max(500),
});

export type ReportRoomMessageInput = z.infer<typeof reportRoomMessageSchema>;

export const roomMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.string().datetime({ offset: true }).optional(),
});

export type RoomMessagesQuery = z.infer<typeof roomMessagesQuerySchema>;
