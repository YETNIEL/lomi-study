# ADR 004 — SSE (not WebSocket) for group study rooms

- Status: Accepted (Phase 5, 2026-11-29)
- Deciders: Nebiyu Biniyam Solomon (project owner); Phase 5 worker

## Context

Group study rooms need live updates: the shared timer, presence
(who is online, who is muted) and chat messages. The two realistic
transports were:

1. **WebSocket** (bidirectional, e.g. `fastify-websocket` / `ws`).
2. **Server-Sent Events** (SSE, one-way server → client over plain
   HTTP; the client sends chat/timer actions as normal POSTs).

## Decision

Use SSE (option 2): `GET /rooms/:id/events` returns a
`text/event-stream` response. All client → server actions stay as
ordinary authenticated REST calls.

## Rationale

- **One-way traffic is all the room needs.** The server pushes timer,
  presence and message events; the client never needs to push
  anything except discrete actions (send a message, start a timer),
  which are already REST endpoints with Zod validation, rate limits
  and audit logging. A socket would duplicate that surface.
- **Works with the existing stack unchanged.** SSE is plain HTTP: it
  passes through the nginx proxy (`/api/*` → `api:3001`) with no
  upgrade handling, no extra dependency, and no change to the
  session-cookie auth (the browser sends the cookie on the
  `EventSource`/fetch request; no token-in-URL scheme is needed).
- **Reconnect/resume is simple.** Events carry monotonic per-room ids;
  the client resumes with `Last-Event-ID` and the server replays the
  buffered events, then sends a fresh snapshot. No socket
  reconnection state machine.
- **Debuggable.** An SSE stream is `curl`-able text; the wire format
  (`id: <n>\nevent: <type>\ndata: <json>`) is documented in
  `docs/RULES.md` §19.

## Consequences

- Presence and the replay buffer (last 50 events per room) are
  **in-memory and per-process**: restarting the API clears online
  flags and the buffer. A multi-instance deployment would need a
  shared store (e.g. Redis) — out of scope for Phase 5, and recorded
  in `docs/RULES.md` §19 and `docs/ARCHITECTURE.md`.
- Live forwarding is a 500 ms poll of the per-room log inside the
  handler, not a pub/sub — fine for one process and a small room
  count, and a known scaling limit if rooms grow.
- Heartbeats (25 s) are direct-only and never logged, so idle
  connections do not grow the replay buffer.
