/**
 * Study rooms — local types matching the landed Phase 5 shared contract
 * (packages/shared/src/rooms.ts) and API routes
 * (apps/api/src/routes/rooms.ts). The client (roomsApi.ts) maps the
 * shared shapes tolerantly: the server sends displayName / mutedUntil /
 * flagged where the brief's draft contract said name / muted /
 * reported, and the timer arrives as a RoomTimerPublic with a
 * server-derived remainingSeconds.
 */
export type RoomTimerState = "IDLE" | "FOCUS" | "BREAK";

export interface RoomTimer {
  state: RoomTimerState;
  /** ISO end time of the running phase, or null when idle. */
  endsAt: string | null;
  /** Planned length of the running phase, in seconds. */
  durationSeconds: number;
  /**
   * Server-derived remaining seconds at the last event (null while
   * idle). Frozen while paused; while running, the ticking display is
   * derived from endsAt instead, so it stays live between events.
   */
  remainingSeconds: number | null;
  /** True while the timer is paused (remaining time frozen). */
  paused: boolean;
  /** Full length of the running (or last) timer, in minutes. */
  durationMinutes: number | null;
}

export type RoomMemberRole = "HOST" | "MEMBER";

export interface RoomMember {
  id: string;
  userId: string;
  name: string;
  role: RoomMemberRole;
  /** True while the member has the room open (server presence). */
  online: boolean;
  /** True when the host muted this member's chat. */
  muted: boolean;
}

export interface SharedDeck {
  id: string;
  name: string;
  /** Owner's user id (for resolving the owner's name from the member list). */
  userId?: string;
  ownerName?: string;
  cardCount?: number;
}

export interface SharedNote {
  id: string;
  title: string;
  /** Owner's user id (for resolving the owner's name from the member list). */
  userId?: string;
  ownerName?: string;
}

export interface RoomPublic {
  id: string;
  name: string;
  inviteCode: string;
  hostId: string;
  /** Members on the detail response; the list response may omit them. */
  members: RoomMember[];
  /** Member count from the list response (authoritative when members is absent). */
  memberCount: number;
  timer: RoomTimer;
  /** Decks members shared in this room (read-only links). */
  sharedDecks: SharedDeck[];
  /** Notes members shared in this room (read-only links). */
  sharedNotes: SharedNote[];
  createdAt: string;
  updatedAt: string;
}

export interface RoomMessage {
  id: string;
  roomId: string;
  userId: string;
  authorName: string;
  body: string;
  createdAt: string;
  reported?: boolean;
}

/** Timer control actions the host can send. */
export type TimerAction = "start" | "pause" | "resume" | "stop";
export type TimerKind = "FOCUS" | "BREAK";

/**
 * Map one member from either the shared shape (displayName /
 * mutedUntil, presence separate) or the brief's draft shape
 * (name / muted / online). A mutedUntil in the future counts as
 * muted; presence arrives over SSE and fills in `online`.
 */
export function normalizeMember(data: unknown): RoomMember {
  const record = (data ?? {}) as Record<string, unknown>;
  const mutedUntil = typeof record.mutedUntil === "string" ? Date.parse(record.mutedUntil) : NaN;
  const muted = record.muted === true || (Number.isFinite(mutedUntil) && mutedUntil > Date.now());
  return {
    id: String(record.id ?? record.userId ?? ""),
    userId: String(record.userId ?? record.id ?? ""),
    name:
      typeof record.displayName === "string" && record.displayName.length > 0
        ? record.displayName
        : typeof record.name === "string" && record.name.length > 0
          ? record.name
          : "Unknown member",
    role: record.role === "HOST" ? "HOST" : "MEMBER",
    online: record.online === true,
    muted,
  };
}

/** Map a RoomTimerPublic (or the brief's draft timer) to the local timer. */
export function normalizeTimer(data: unknown): RoomTimer {
  const record = (data ?? {}) as Record<string, unknown>;
  const state = record.state;
  const durationMinutes =
    typeof record.durationMinutes === "number" ? record.durationMinutes : null;
  return {
    state: state === "FOCUS" || state === "BREAK" ? state : "IDLE",
    endsAt: typeof record.endsAt === "string" ? record.endsAt : null,
    durationSeconds:
      typeof record.durationSeconds === "number"
        ? record.durationSeconds
        : durationMinutes !== null
          ? durationMinutes * 60
          : 0,
    remainingSeconds: typeof record.remainingSeconds === "number" ? record.remainingSeconds : null,
    paused: record.paused === true,
    durationMinutes,
  };
}

/** "mm:ss" remaining display, never negative. */
export function formatRemaining(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/** Seconds left until an ISO end time, from a given "now" (testable). */
export function secondsUntil(endsAt: string | null, nowMs: number): number {
  if (endsAt === null) return 0;
  return Math.max(0, Math.floor((Date.parse(endsAt) - nowMs) / 1000));
}

/**
 * Seconds to show for a server timer: a paused timer shows its frozen
 * remainingSeconds; a running timer is derived from endsAt so it ticks
 * between SSE events; anything else falls back to remainingSeconds.
 */
export function displayRemainingSeconds(timer: RoomTimer, nowMs: number): number {
  if (timer.state === "IDLE") return 0;
  if (timer.paused && timer.remainingSeconds !== null) return timer.remainingSeconds;
  if (timer.endsAt !== null) return secondsUntil(timer.endsAt, nowMs);
  return timer.remainingSeconds ?? 0;
}
