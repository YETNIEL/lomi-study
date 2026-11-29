/**
 * Room live events (SSE).
 *
 * The server is the source of truth for the room timer, presence and
 * chat: this hook opens GET /rooms/:id/events with EventSource
 * (withCredentials, so the session cookie is sent) and hands parsed
 * events to the caller. EventSource reconnects on its own, but the
 * hook manages reconnect itself so it can use exponential backoff and
 * report an honest "reconnecting…" state instead of silently stalling.
 *
 * Event shape follows the landed shared contract
 * (packages/shared/src/rooms.ts, RoomSseEvent) and the landed routes
 * (apps/api/src/routes/rooms.ts). On the wire the type travels in the
 * SSE `event:` field and the JSON is the bare payload
 * (`event: timer` + a RoomTimerPublic, `event: message` + a
 * RoomMessagePublic, `event: snapshot` + { timer, presence, messages },
 * `event: presence` + a RoomPresence, `event: heartbeat` + { ts });
 * the snapshot is fanned out to the timer/presence/message handlers.
 * The parser also accepts the { type, data } envelope shape (the
 * brief's draft contract) so either landing shape works. Unknown event
 * types are ignored, never crash the stream.
 */
import { useEffect, useRef, useState } from "react";
import { config } from "../../config";
import { normalizeMember, normalizeTimer } from "./types";
import type { RoomMember, RoomMessage, RoomPublic, RoomTimer } from "./types";

export type RoomConnection = "connecting" | "connected" | "reconnecting" | "failed";

export interface RoomEventHandlers {
  onTimer: (timer: RoomTimer) => void;
  onMembers: (members: RoomMember[]) => void;
  onMessage: (message: RoomMessage) => void;
  onRoom: (room: RoomPublic) => void;
}

export type RoomEvent =
  | { type: "timer"; timer: RoomTimer }
  | { type: "presence"; members: RoomMember[] }
  | { type: "message"; message: RoomMessage }
  | { type: "room"; room: RoomPublic }
  | {
      type: "snapshot";
      timer: RoomTimer;
      members: RoomMember[];
      messages: RoomMessage[];
    }
  | { type: "heartbeat" }
  | { type: "unknown" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function parseMessage(data: unknown): RoomMessage | null {
  const record = isRecord(data) ? data : null;
  if (record === null || typeof record.id !== "string") return null;
  const authorName =
    typeof record.displayName === "string" && record.displayName.length > 0
      ? record.displayName
      : typeof record.authorName === "string"
        ? record.authorName
        : "Unknown member";
  return {
    id: String(record.id),
    roomId: String(record.roomId ?? ""),
    userId: String(record.userId ?? ""),
    authorName,
    body: String(record.body ?? record.text ?? ""),
    createdAt: String(record.createdAt ?? ""),
    reported: record.reported === true || record.flagged === true,
  };
}

/**
 * Parse one SSE data payload into a typed room event.
 *
 * Two shapes are accepted, because the type can arrive in two places:
 * - Envelope shape ({ type, data }): the JSON carries its own type.
 *   This is what the unit tests and the brief's draft contract use.
 * - Wire shape (bare payload + SSE event field): the landed routes
 *   (apps/api/src/routes/rooms.ts) send `event: <type>` on the wire
 *   and the JSON is the bare payload (a RoomTimerPublic, a
 *   RoomMessagePublic, ...), with NO `type` field inside it. The
 *   caller passes the MessageEvent's type as `sseType` for this shape.
 *   Without it, every real wire event would parse as "unknown" — the
 *   type is on the wire, not in the JSON.
 */
export function parseRoomEvent(raw: string, sseType?: string): RoomEvent {
  let data: unknown;
  try {
    data = JSON.parse(raw) as unknown;
  } catch {
    return { type: "unknown" };
  }
  const envelopeType = isRecord(data) && typeof data.type === "string" ? data.type : undefined;
  const type = envelopeType ?? sseType;
  if (typeof type !== "string") {
    return { type: "unknown" };
  }
  // Envelope shape: the payload lives under `data`; wire shape: the
  // parsed JSON IS the payload.
  const payload: unknown =
    envelopeType !== undefined && isRecord(data) && "data" in data ? data.data : data;

  if (type === "heartbeat") {
    return { type: "heartbeat" };
  }
  if (type === "timer") {
    const timerRaw = isRecord(payload) && isRecord(payload.timer) ? payload.timer : payload;
    return { type: "timer", timer: normalizeTimer(timerRaw) };
  }
  if (type === "presence" || type === "members") {
    const list = isRecord(payload) && Array.isArray(payload.members) ? payload.members : [];
    return { type: "presence", members: list.map((entry) => normalizeMember(entry)) };
  }
  if (type === "message") {
    const messageRaw = isRecord(payload) && isRecord(payload.message) ? payload.message : payload;
    const message = parseMessage(messageRaw);
    return message ? { type: "message", message } : { type: "unknown" };
  }
  if (type === "snapshot") {
    // The landed SSE snapshot carries { timer, presence, messages },
    // not a room — fan it out to the three handlers.
    const snapshot = isRecord(payload) ? payload : {};
    const timerRaw = isRecord(snapshot.timer) ? snapshot.timer : {};
    const presenceRaw = isRecord(snapshot.presence) ? snapshot.presence : {};
    const memberList = Array.isArray(presenceRaw.members) ? presenceRaw.members : [];
    const messageList = Array.isArray(snapshot.messages) ? snapshot.messages : [];
    const messages: RoomMessage[] = [];
    for (const entry of messageList) {
      const parsed = parseMessage(entry);
      if (parsed) messages.push(parsed);
    }
    return {
      type: "snapshot",
      timer: normalizeTimer(timerRaw),
      members: memberList.map((entry) => normalizeMember(entry)),
      messages,
    };
  }
  if (type === "room") {
    const roomRaw = isRecord(payload) && isRecord(payload.room) ? payload.room : payload;
    if (!isRecord(roomRaw) || typeof roomRaw.id !== "string") {
      return { type: "unknown" };
    }
    return { type: "room", room: roomRaw as unknown as RoomPublic };
  }
  return { type: "unknown" };
}

const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;

/** Next reconnect delay: 1s, 2s, 4s, … capped at 30s. */
export function reconnectDelayMs(attempt: number): number {
  return Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** Math.max(0, attempt));
}

export function useRoomEvents(
  roomId: string,
  handlers: RoomEventHandlers,
): { connection: RoomConnection } {
  const [connection, setConnection] = useState<RoomConnection>("connecting");
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const attemptRef = useRef(0);

  useEffect(() => {
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    const dispatch = (raw: string, sseType?: string) => {
      const event = parseRoomEvent(raw, sseType);
      if (event.type === "timer") handlersRef.current.onTimer(event.timer);
      else if (event.type === "presence") handlersRef.current.onMembers(event.members);
      else if (event.type === "message") handlersRef.current.onMessage(event.message);
      else if (event.type === "room") handlersRef.current.onRoom(event.room);
      else if (event.type === "snapshot") {
        handlersRef.current.onTimer(event.timer);
        handlersRef.current.onMembers(event.members);
        for (const message of event.messages) handlersRef.current.onMessage(message);
      }
      // heartbeat / unknown: no state change.
    };

    const connect = () => {
      if (stopped) return;
      setConnection(attemptRef.current === 0 ? "connecting" : "reconnecting");
      const url = `${config.apiBase}/rooms/${encodeURIComponent(roomId)}/events`;
      const next = new EventSource(url, { withCredentials: true });
      source = next;
      next.onopen = () => {
        if (stopped) return;
        attemptRef.current = 0;
        setConnection("connected");
      };
      // onmessage fires for events whose SSE type is "message" (the
      // chat-message event); named listeners fire for the rest. Either
      // way the MessageEvent's type is passed so the parser can read
      // the wire shape, where the type is on the wire, not in the JSON.
      next.onmessage = (event) => {
        if (!stopped) dispatch(event.data, event.type);
      };
      for (const name of ["timer", "presence", "room", "member", "snapshot", "heartbeat"]) {
        next.addEventListener(name, (event) => {
          if (!stopped) dispatch((event as MessageEvent).data, (event as MessageEvent).type);
        });
      }
      next.onerror = () => {
        if (stopped) return;
        next.close();
        source = null;
        const delay = reconnectDelayMs(attemptRef.current);
        attemptRef.current += 1;
        setConnection("reconnecting");
        timer = setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
      if (source !== null) source.close();
    };
    // roomId only: handlers are read through handlersRef.
  }, [roomId]);

  return { connection };
}
