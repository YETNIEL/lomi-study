/**
 * Group study rooms (Phase 5) — rooms, members, chat, shared timer.
 *
 * Rules (docs/RULES.md §19):
 * - Invite codes are 8 hex chars (same generator as Phase 2 focus
 *   groups); joining by code is case-insensitive.
 * - Chat: at most ROOM_MESSAGE_MAX_CHARS (500) characters per message —
 *   a longer body is HTTP 422, not 400 — and at most
 *   ROOM_CHAT_RATE_LIMIT_PER_MINUTE (10) messages per user per room per
 *   rolling minute (11th is 429). Muted members get 403.
 * - The room timer is server-authoritative and timestamp-based (same
 *   model as the Phase 2 Pomodoro): `startedAt`/`endsAt` are stored and
 *   the effective state is DERIVED on every read with
 *   `deriveRoomTimerState`, so two clients reading at the same moment
 *   always agree. Pausing freezes the remaining time at `pausedAt`;
 *   resuming shifts `endsAt` by the paused stretch.
 * - Only the host may mute/remove members or control the timer.
 *   Non-members get 404 on room resources (never 403: the room's
 *   existence is not leaked). The host cannot leave while other members
 *   remain; when the last member leaves the room is deleted.
 * - Reports flag the message and are audit-logged with the host as the
 *   audience (the host reads them from the audit trail; there is no
 *   push channel yet — see RULES.md §19).
 *
 * Presence and the SSE event log are IN-MEMORY and per-process (a
 * single-instance dev deployment assumption, documented in RULES.md
 * §19): restarting the API clears presence and the replay buffer.
 * Nothing about presence is persisted to Postgres.
 */
import crypto from "node:crypto";
import {
  deriveRoomTimerState,
  ROOM_CHAT_RATE_LIMIT_PER_MINUTE,
  ROOM_MESSAGE_MAX_CHARS,
  type DeckPublic,
  type MyRoomsResponse,
  type NotePublic,
  type RoomMemberPublic,
  type RoomMessagePublic,
  type RoomMessagesResponse,
  type RoomPresence,
  type RoomTimerPublic,
  type StudyRoomDetailPublic,
  type StudyRoomPublic,
} from "@lomi-study/shared";
import type {
  Prisma,
  PrismaClient,
  RoomMember,
  RoomMessage,
  RoomTimer,
  StudyRoom,
  User,
} from "@prisma/client";
import { ApiError, conflict, forbidden, isUniqueViolation, notFound } from "../errors.js";
import { writeAuditLog } from "./audit.js";
import { toDeckPublic, toNotePublic } from "./study.js";

const MINUTE_MS = 60 * 1000;
const MAX_SSE_REPLAY_EVENTS = 50;

type MemberWithUser = RoomMember & { user: Pick<User, "id" | "displayName" | "name"> };

type RoomWithMembers = StudyRoom & { members: MemberWithUser[] };

function unprocessable(message: string): ApiError {
  return new ApiError(422, "UNPROCESSABLE", message);
}

function rateLimited(message: string): ApiError {
  return new ApiError(429, "RATE_LIMITED", message);
}

function generateInviteCode(): string {
  return crypto.randomBytes(4).toString("hex").toUpperCase();
}

export function toRoomMemberPublic(member: MemberWithUser): RoomMemberPublic {
  return {
    id: member.id,
    userId: member.userId,
    displayName: member.user.displayName ?? member.user.name,
    role: member.role,
    mutedUntil: member.mutedUntil?.toISOString() ?? null,
    joinedAt: member.joinedAt.toISOString(),
  };
}

export function toStudyRoomPublic(
  room: StudyRoom,
  memberCount: number,
  members?: MemberWithUser[],
): StudyRoomPublic {
  return {
    id: room.id,
    name: room.name,
    inviteCode: room.inviteCode,
    hostId: room.hostId,
    createdAt: room.createdAt.toISOString(),
    memberCount,
    ...(members ? { members: members.map(toRoomMemberPublic) } : {}),
  };
}

export function toRoomMessagePublic(
  message: RoomMessage & { user: Pick<User, "displayName" | "name"> },
): RoomMessagePublic {
  return {
    id: message.id,
    roomId: message.roomId,
    userId: message.userId,
    displayName: message.user.displayName ?? message.user.name,
    body: message.body,
    flagged: message.flagged,
    createdAt: message.createdAt.toISOString(),
  };
}

export function toRoomTimerPublic(timer: RoomTimer, now: Date = new Date()): RoomTimerPublic {
  const derived = deriveRoomTimerState(
    {
      state: timer.state,
      durationMinutes: timer.durationMinutes,
      cycle: timer.cycle,
      endsAt: timer.endsAt,
      pausedAt: timer.pausedAt,
    },
    now,
  );
  return {
    roomId: timer.roomId,
    state: derived.state,
    remainingSeconds: derived.remainingSeconds,
    durationMinutes: derived.state === "IDLE" ? null : timer.durationMinutes,
    cycle: derived.state === "IDLE" ? 0 : timer.cycle,
    endsAt: derived.state === "IDLE" ? null : (timer.endsAt?.toISOString() ?? null),
    paused: derived.paused,
    updatedAt: timer.updatedAt.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// In-memory presence + SSE event log (per-process; see the header note)
// ---------------------------------------------------------------------------

export interface RoomSseEventRecord {
  id: number;
  type: "snapshot" | "timer" | "presence" | "message" | "heartbeat";
  data: unknown;
}

const roomEventSeq = new Map<string, number>();
const roomEventLog = new Map<string, RoomSseEventRecord[]>();
const roomPresenceOnline = new Map<string, Map<string, string | null>>();

/** Append an event to a room's replay log and return it (with its id). */
export function publishRoomEvent(
  roomId: string,
  type: RoomSseEventRecord["type"],
  data: unknown,
): RoomSseEventRecord {
  const id = (roomEventSeq.get(roomId) ?? 0) + 1;
  roomEventSeq.set(roomId, id);
  const event: RoomSseEventRecord = { id, type, data };
  const log = roomEventLog.get(roomId) ?? [];
  log.push(event);
  if (log.length > MAX_SSE_REPLAY_EVENTS) log.splice(0, log.length - MAX_SSE_REPLAY_EVENTS);
  roomEventLog.set(roomId, log);
  return event;
}

/** Events after `lastEventId` (0/undefined replays the whole buffer). */
export function getRoomEventsSince(roomId: string, lastEventId?: number): RoomSseEventRecord[] {
  const log = roomEventLog.get(roomId) ?? [];
  if (lastEventId === undefined) return [...log];
  return log.filter((event) => event.id > lastEventId);
}

/** Id of the newest buffered event for a room (0 when the log is empty). */
export function getRoomLastEventId(roomId: string): number {
  const log = roomEventLog.get(roomId) ?? [];
  return log.length > 0 ? (log[log.length - 1]?.id ?? 0) : 0;
}

export function markPresenceOnline(
  roomId: string,
  userId: string,
  displayName: string | null,
): void {
  let online = roomPresenceOnline.get(roomId);
  if (!online) {
    online = new Map();
    roomPresenceOnline.set(roomId, online);
  }
  online.set(userId, displayName);
}

export function markPresenceOffline(roomId: string, userId: string): void {
  roomPresenceOnline.get(roomId)?.delete(userId);
}

export function buildPresence(roomId: string, members: MemberWithUser[]): RoomPresence {
  const online = roomPresenceOnline.get(roomId) ?? new Map();
  return {
    roomId,
    members: members.map((member) => ({
      userId: member.userId,
      displayName: member.user.displayName ?? member.user.name,
      online: online.has(member.userId),
      mutedUntil: member.mutedUntil?.toISOString() ?? null,
    })),
  };
}

// ---------------------------------------------------------------------------
// Membership helpers
// ---------------------------------------------------------------------------

async function getRoomOr404(
  db: PrismaClient | Prisma.TransactionClient,
  roomId: string,
): Promise<StudyRoom> {
  const room = await db.studyRoom.findUnique({ where: { id: roomId } });
  if (!room) throw notFound(`No study room with id "${roomId}".`);
  return room;
}

async function getMembershipOr404(
  db: PrismaClient | Prisma.TransactionClient,
  roomId: string,
  userId: string,
): Promise<RoomMember> {
  const membership = await db.roomMember.findUnique({
    where: { roomId_userId: { roomId, userId } },
  });
  // 404 (not 403): a non-member must not learn the room exists.
  if (!membership) throw notFound(`No study room with id "${roomId}".`);
  return membership;
}

function requireHost(membership: RoomMember): void {
  if (membership.role !== "HOST") {
    throw forbidden("Only the room host can do that.");
  }
}

function isMuted(member: RoomMember, now: Date): boolean {
  return member.mutedUntil !== null && member.mutedUntil.getTime() > now.getTime();
}

async function getOrCreateTimer(
  db: PrismaClient | Prisma.TransactionClient,
  roomId: string,
): Promise<RoomTimer> {
  const existing = await db.roomTimer.findUnique({ where: { roomId } });
  if (existing) return existing;
  return db.roomTimer.create({ data: { roomId } });
}

async function getRoomWithMembers(db: PrismaClient, roomId: string): Promise<RoomWithMembers> {
  const room = await db.studyRoom.findUnique({
    where: { id: roomId },
    include: { members: { include: { user: true }, orderBy: { joinedAt: "asc" } } },
  });
  if (!room) throw notFound(`No study room with id "${roomId}".`);
  return room;
}

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------

export async function createRoom(
  db: PrismaClient,
  userId: string,
  input: { name: string },
): Promise<StudyRoomPublic> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      const created = await db.$transaction(async (tx) => {
        const room = await tx.studyRoom.create({
          data: { name: input.name, inviteCode: generateInviteCode(), hostId: userId },
        });
        await tx.roomMember.create({ data: { roomId: room.id, userId, role: "HOST" } });
        await tx.roomTimer.create({ data: { roomId: room.id } });
        await writeAuditLog(tx, {
          actorId: userId,
          action: "room.create",
          entityType: "StudyRoom",
          entityId: room.id,
          detail: { name: room.name },
        });
        return room;
      });
      return toStudyRoomPublic(created, 1);
    } catch (error) {
      lastError = error;
      if (!isUniqueViolation(error) || attempt === 5) throw error;
      // Invite-code collision: generate a fresh code and retry.
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Could not create study room.");
}

export async function joinRoom(
  db: PrismaClient,
  userId: string,
  inviteCode: string,
): Promise<StudyRoomPublic> {
  const room = await db.studyRoom.findUnique({
    where: { inviteCode: inviteCode.toUpperCase() },
    include: { members: { include: { user: true }, orderBy: { joinedAt: "asc" } } },
  });
  if (!room) throw notFound(`No study room with invite code "${inviteCode}".`);
  if (room.members.some((member) => member.userId === userId)) {
    throw conflict("ALREADY_MEMBER", "You are already a member of this room.");
  }
  try {
    const updated = await db.$transaction(async (tx) => {
      await tx.roomMember.create({ data: { roomId: room.id, userId } });
      await writeAuditLog(tx, {
        actorId: userId,
        action: "room.join",
        entityType: "StudyRoom",
        entityId: room.id,
        detail: {},
      });
      return tx.studyRoom.findUnique({
        where: { id: room.id },
        include: { members: { include: { user: true }, orderBy: { joinedAt: "asc" } } },
      });
    });
    if (!updated) throw notFound(`No study room with id "${room.id}".`);
    const publicRoom = toStudyRoomPublic(updated, updated.members.length, updated.members);
    publishRoomEvent(room.id, "presence", buildPresence(room.id, updated.members));
    return publicRoom;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw conflict("ALREADY_MEMBER", "You are already a member of this room.");
    }
    throw error;
  }
}

export async function listMyRooms(db: PrismaClient, userId: string): Promise<MyRoomsResponse> {
  const memberships = await db.roomMember.findMany({
    where: { userId },
    include: { room: { include: { _count: { select: { members: true } } } } },
    orderBy: { joinedAt: "desc" },
  });
  return {
    rooms: memberships.map((membership) =>
      toStudyRoomPublic(membership.room, membership.room._count.members),
    ),
    total: memberships.length,
  };
}

export async function getRoomDetail(
  db: PrismaClient,
  userId: string,
  roomId: string,
): Promise<StudyRoomDetailPublic> {
  await getMembershipOr404(db, roomId, userId);
  const room = await getRoomWithMembers(db, roomId);
  return {
    ...toStudyRoomPublic(room, room.members.length, room.members),
    presence: buildPresence(room.id, room.members),
  };
}

export async function leaveRoom(
  db: PrismaClient,
  userId: string,
  roomId: string,
): Promise<{ ok: true; roomId: string }> {
  const membership = await getMembershipOr404(db, roomId, userId);
  const memberCount = await db.roomMember.count({ where: { roomId } });
  if (membership.role === "HOST" && memberCount > 1) {
    throw conflict(
      "HOST_CANNOT_LEAVE",
      "The host cannot leave while other members remain. Remove the other members first.",
    );
  }
  await db.$transaction(async (tx) => {
    await tx.roomMember.delete({ where: { id: membership.id } });
    await writeAuditLog(tx, {
      actorId: userId,
      action: "room.leave",
      entityType: "StudyRoom",
      entityId: roomId,
      detail: {},
    });
    // The room dies with its last member (timer/messages cascade).
    if (memberCount <= 1) {
      await tx.studyRoom.delete({ where: { id: roomId } });
    }
  });
  markPresenceOffline(roomId, userId);
  if (memberCount > 1) {
    const room = await db.studyRoom.findUnique({
      where: { id: roomId },
      include: { members: { include: { user: true }, orderBy: { joinedAt: "asc" } } },
    });
    if (room) publishRoomEvent(roomId, "presence", buildPresence(roomId, room.members));
  }
  return { ok: true as const, roomId };
}

// ---------------------------------------------------------------------------
// Members (host-only)
// ---------------------------------------------------------------------------

export async function muteRoomMember(
  db: PrismaClient,
  hostId: string,
  roomId: string,
  targetUserId: string,
  durationMinutes: number,
  now: Date = new Date(),
): Promise<RoomMemberPublic> {
  const hostMembership = await getMembershipOr404(db, roomId, hostId);
  requireHost(hostMembership);
  const target = await db.roomMember.findUnique({
    where: { roomId_userId: { roomId, userId: targetUserId } },
    include: { user: true },
  });
  if (!target) throw notFound(`No member with user id "${targetUserId}" in this room.`);
  if (target.role === "HOST") {
    throw conflict("CANNOT_MUTE_HOST", "The room host cannot be muted.");
  }
  const mutedUntil = new Date(now.getTime() + durationMinutes * MINUTE_MS);
  const updated = await db.$transaction(async (tx) => {
    const muted = await tx.roomMember.update({
      where: { id: target.id },
      data: { mutedUntil },
      include: { user: true },
    });
    await writeAuditLog(tx, {
      actorId: hostId,
      action: "room.member_mute",
      entityType: "RoomMember",
      entityId: target.id,
      detail: { targetUserId, durationMinutes, mutedUntil: mutedUntil.toISOString() },
    });
    return muted;
  });
  // Mute state travels to every connected client on the presence
  // channel (presence entries carry mutedUntil), so the muted member's
  // own page learns about it without polling or rejoining.
  const room = await getRoomWithMembers(db, roomId);
  publishRoomEvent(roomId, "presence", buildPresence(roomId, room.members));
  return toRoomMemberPublic(updated);
}

export async function unmuteRoomMember(
  db: PrismaClient,
  hostId: string,
  roomId: string,
  targetUserId: string,
): Promise<RoomMemberPublic> {
  const hostMembership = await getMembershipOr404(db, roomId, hostId);
  requireHost(hostMembership);
  const target = await db.roomMember.findUnique({
    where: { roomId_userId: { roomId, userId: targetUserId } },
    include: { user: true },
  });
  if (!target) throw notFound(`No member with user id "${targetUserId}" in this room.`);
  if (target.role === "HOST") {
    throw conflict("CANNOT_MUTE_HOST", "The room host cannot be muted.");
  }
  const updated = await db.$transaction(async (tx) => {
    const unmuted = await tx.roomMember.update({
      where: { id: target.id },
      data: { mutedUntil: null },
      include: { user: true },
    });
    await writeAuditLog(tx, {
      actorId: hostId,
      action: "room.member_unmute",
      entityType: "RoomMember",
      entityId: target.id,
      detail: { targetUserId },
    });
    return unmuted;
  });
  // Same presence channel as the mute: every connected client learns
  // the mute is lifted without polling or rejoining.
  const room = await getRoomWithMembers(db, roomId);
  publishRoomEvent(roomId, "presence", buildPresence(roomId, room.members));
  return toRoomMemberPublic(updated);
}

export async function removeRoomMember(
  db: PrismaClient,
  hostId: string,
  roomId: string,
  targetUserId: string,
): Promise<{ ok: true; roomId: string; userId: string }> {
  const hostMembership = await getMembershipOr404(db, roomId, hostId);
  requireHost(hostMembership);
  const target = await db.roomMember.findUnique({
    where: { roomId_userId: { roomId, userId: targetUserId } },
  });
  if (!target) throw notFound(`No member with user id "${targetUserId}" in this room.`);
  if (target.role === "HOST") {
    throw conflict(
      "CANNOT_REMOVE_HOST",
      "The room host cannot be removed. Leave the room instead.",
    );
  }
  await db.$transaction(async (tx) => {
    await tx.roomMember.delete({ where: { id: target.id } });
    await writeAuditLog(tx, {
      actorId: hostId,
      action: "room.member_remove",
      entityType: "RoomMember",
      entityId: target.id,
      detail: { targetUserId },
    });
  });
  markPresenceOffline(roomId, targetUserId);
  const room = await getRoomWithMembers(db, roomId);
  publishRoomEvent(roomId, "presence", buildPresence(roomId, room.members));
  return { ok: true as const, roomId, userId: targetUserId };
}

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

export async function sendRoomMessage(
  db: PrismaClient,
  userId: string,
  roomId: string,
  body: string,
  now: Date = new Date(),
): Promise<RoomMessagePublic> {
  const membership = await getMembershipOr404(db, roomId, userId);
  if (isMuted(membership, now)) {
    throw forbidden(
      `You are muted in this room until ${membership.mutedUntil?.toISOString() ?? "unknown"}.`,
    );
  }
  if (body.length > ROOM_MESSAGE_MAX_CHARS) {
    throw unprocessable(
      `Message is ${body.length} characters; the limit is ${ROOM_MESSAGE_MAX_CHARS}.`,
    );
  }
  const minuteAgo = new Date(now.getTime() - MINUTE_MS);
  const sentLastMinute = await db.roomMessage.count({
    where: { roomId, userId, createdAt: { gte: minuteAgo } },
  });
  if (sentLastMinute >= ROOM_CHAT_RATE_LIMIT_PER_MINUTE) {
    throw rateLimited(
      `Too many messages in the last minute (max ${ROOM_CHAT_RATE_LIMIT_PER_MINUTE}).`,
    );
  }
  const created = await db.$transaction(async (tx) => {
    const message = await tx.roomMessage.create({
      data: { roomId, userId, body },
      include: { user: true },
    });
    await writeAuditLog(tx, {
      actorId: userId,
      action: "room.message_send",
      entityType: "RoomMessage",
      entityId: message.id,
      detail: { roomId },
    });
    return message;
  });
  const publicMessage = toRoomMessagePublic(created);
  publishRoomEvent(roomId, "message", publicMessage);
  return publicMessage;
}

export async function listRoomMessages(
  db: PrismaClient,
  userId: string,
  roomId: string,
  query: { limit: number; before?: string },
): Promise<RoomMessagesResponse> {
  await getMembershipOr404(db, roomId, userId);
  const where: Prisma.RoomMessageWhereInput = { roomId };
  if (query.before) {
    where.createdAt = { lt: new Date(query.before) };
  }
  const [total, rows] = await Promise.all([
    db.roomMessage.count({ where: { roomId } }),
    db.roomMessage.findMany({
      where,
      include: { user: true },
      orderBy: { createdAt: "desc" },
      take: query.limit,
    }),
  ]);
  // Newest last: the page is fetched newest-first, then reversed.
  return { messages: rows.reverse().map(toRoomMessagePublic), total };
}

export async function reportRoomMessage(
  db: PrismaClient,
  userId: string,
  roomId: string,
  messageId: string,
  reason: string,
): Promise<RoomMessagePublic> {
  await getMembershipOr404(db, roomId, userId);
  const room = await getRoomOr404(db, roomId);
  const message = await db.roomMessage.findUnique({
    where: { id: messageId },
    include: { user: true },
  });
  if (!message || message.roomId !== roomId) {
    throw notFound(`No message with id "${messageId}" in this room.`);
  }
  const flagged = await db.$transaction(async (tx) => {
    const updated = await tx.roomMessage.update({
      where: { id: message.id },
      data: { flagged: true, flagReason: reason },
      include: { user: true },
    });
    // The host is notified through the audit trail: the entry names the
    // reporter, the message and the host, and the host reads reports
    // from it (there is no push channel yet — see RULES.md §19).
    await writeAuditLog(tx, {
      actorId: userId,
      action: "room.message_report",
      entityType: "RoomMessage",
      entityId: message.id,
      detail: { roomId, reporterId: userId, hostId: room.hostId, reason },
    });
    return updated;
  });
  return toRoomMessagePublic(flagged);
}

// ---------------------------------------------------------------------------
// Room timer (host-only control; derived state on read)
// ---------------------------------------------------------------------------

export async function getRoomTimer(
  db: PrismaClient,
  userId: string,
  roomId: string,
  now: Date = new Date(),
): Promise<RoomTimerPublic> {
  await getMembershipOr404(db, roomId, userId);
  const timer = await getOrCreateTimer(db, roomId);
  return toRoomTimerPublic(timer, now);
}

export async function startRoomTimer(
  db: PrismaClient,
  hostId: string,
  roomId: string,
  input: { kind: "FOCUS" | "BREAK"; durationMinutes: number; cycle: number },
  now: Date = new Date(),
): Promise<RoomTimerPublic> {
  const hostMembership = await getMembershipOr404(db, roomId, hostId);
  requireHost(hostMembership);
  const timer = await getOrCreateTimer(db, roomId);
  const derived = deriveRoomTimerState(
    {
      state: timer.state,
      durationMinutes: timer.durationMinutes,
      cycle: timer.cycle,
      endsAt: timer.endsAt,
      pausedAt: timer.pausedAt,
    },
    now,
  );
  if (derived.state !== "IDLE") {
    throw conflict(
      "TIMER_ALREADY_RUNNING",
      "This room already has a running timer. Stop it first.",
    );
  }
  const endsAt = new Date(now.getTime() + input.durationMinutes * MINUTE_MS);
  const updated = await db.$transaction(async (tx) => {
    const started = await tx.roomTimer.update({
      where: { roomId },
      data: {
        state: input.kind,
        durationMinutes: input.durationMinutes,
        cycle: input.cycle,
        startedAt: now,
        endsAt,
        pausedAt: null,
      },
    });
    await writeAuditLog(tx, {
      actorId: hostId,
      action: "room.timer_start",
      entityType: "RoomTimer",
      entityId: started.id,
      detail: {
        roomId,
        kind: input.kind,
        durationMinutes: input.durationMinutes,
        cycle: input.cycle,
      },
    });
    return started;
  });
  const publicTimer = toRoomTimerPublic(updated, now);
  publishRoomEvent(roomId, "timer", publicTimer);
  return publicTimer;
}

export async function pauseRoomTimer(
  db: PrismaClient,
  hostId: string,
  roomId: string,
  now: Date = new Date(),
): Promise<RoomTimerPublic> {
  const hostMembership = await getMembershipOr404(db, roomId, hostId);
  requireHost(hostMembership);
  const timer = await getOrCreateTimer(db, roomId);
  const derived = deriveRoomTimerState(
    {
      state: timer.state,
      durationMinutes: timer.durationMinutes,
      cycle: timer.cycle,
      endsAt: timer.endsAt,
      pausedAt: timer.pausedAt,
    },
    now,
  );
  if (derived.state === "IDLE") {
    throw conflict("TIMER_NOT_RUNNING", "There is no running timer to pause.");
  }
  if (derived.paused) {
    throw conflict("TIMER_ALREADY_PAUSED", "This room timer is already paused.");
  }
  const updated = await db.$transaction(async (tx) => {
    const paused = await tx.roomTimer.update({
      where: { roomId },
      data: { pausedAt: now },
    });
    await writeAuditLog(tx, {
      actorId: hostId,
      action: "room.timer_pause",
      entityType: "RoomTimer",
      entityId: paused.id,
      detail: { roomId },
    });
    return paused;
  });
  const publicTimer = toRoomTimerPublic(updated, now);
  publishRoomEvent(roomId, "timer", publicTimer);
  return publicTimer;
}

export async function resumeRoomTimer(
  db: PrismaClient,
  hostId: string,
  roomId: string,
  now: Date = new Date(),
): Promise<RoomTimerPublic> {
  const hostMembership = await getMembershipOr404(db, roomId, hostId);
  requireHost(hostMembership);
  const timer = await getOrCreateTimer(db, roomId);
  if (!timer.pausedAt) {
    throw conflict("TIMER_NOT_PAUSED", "This room timer is not paused.");
  }
  if (timer.endsAt === null) {
    throw conflict("TIMER_NOT_RUNNING", "There is no running timer to resume.");
  }
  // Shift endsAt by the paused stretch so the remaining time is kept.
  const pausedMs = now.getTime() - timer.pausedAt.getTime();
  const endsAt = new Date(timer.endsAt.getTime() + pausedMs);
  const updated = await db.$transaction(async (tx) => {
    const resumed = await tx.roomTimer.update({
      where: { roomId },
      data: { endsAt, pausedAt: null },
    });
    await writeAuditLog(tx, {
      actorId: hostId,
      action: "room.timer_resume",
      entityType: "RoomTimer",
      entityId: resumed.id,
      detail: { roomId, pausedSeconds: Math.floor(pausedMs / 1000) },
    });
    return resumed;
  });
  const publicTimer = toRoomTimerPublic(updated, now);
  publishRoomEvent(roomId, "timer", publicTimer);
  return publicTimer;
}

export async function stopRoomTimer(
  db: PrismaClient,
  hostId: string,
  roomId: string,
  now: Date = new Date(),
): Promise<RoomTimerPublic> {
  const hostMembership = await getMembershipOr404(db, roomId, hostId);
  requireHost(hostMembership);
  await getOrCreateTimer(db, roomId);
  const updated = await db.$transaction(async (tx) => {
    const stopped = await tx.roomTimer.update({
      where: { roomId },
      data: {
        state: "IDLE",
        durationMinutes: null,
        cycle: 0,
        startedAt: null,
        endsAt: null,
        pausedAt: null,
      },
    });
    await writeAuditLog(tx, {
      actorId: hostId,
      action: "room.timer_stop",
      entityType: "RoomTimer",
      entityId: stopped.id,
      detail: { roomId },
    });
    return stopped;
  });
  const publicTimer = toRoomTimerPublic(updated, now);
  publishRoomEvent(roomId, "timer", publicTimer);
  return publicTimer;
}

export async function getRoomPresence(
  db: PrismaClient,
  userId: string,
  roomId: string,
): Promise<RoomPresence> {
  await getMembershipOr404(db, roomId, userId);
  const room = await getRoomWithMembers(db, roomId);
  return buildPresence(roomId, room.members);
}

// ---------------------------------------------------------------------------
// SSE snapshot (timer + presence + recent messages, for GET /rooms/:id/events)
// ---------------------------------------------------------------------------

export interface RoomSnapshot {
  timer: RoomTimerPublic;
  presence: RoomPresence;
  messages: RoomMessagePublic[];
  displayName: string | null;
}

export async function getRoomSnapshot(
  db: PrismaClient,
  userId: string,
  roomId: string,
  now: Date = new Date(),
): Promise<RoomSnapshot> {
  await getMembershipOr404(db, roomId, userId);
  const room = await getRoomWithMembers(db, roomId);
  const timer = await getOrCreateTimer(db, roomId);
  const recent = await db.roomMessage.findMany({
    where: { roomId },
    include: { user: true },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  const user = await db.user.findUnique({ where: { id: userId } });
  return {
    timer: toRoomTimerPublic(timer, now),
    presence: buildPresence(roomId, room.members),
    messages: recent.reverse().map(toRoomMessagePublic),
    displayName: user?.displayName ?? user?.name ?? null,
  };
}

// ---------------------------------------------------------------------------
// Shared decks + notes in a room (read-only listing, by reference only)
// ---------------------------------------------------------------------------

export async function listRoomSharedContent(
  db: PrismaClient,
  userId: string,
  roomId: string,
): Promise<{ decks: DeckPublic[]; notes: NotePublic[] }> {
  await getMembershipOr404(db, roomId, userId);
  const members = await db.roomMember.findMany({ where: { roomId }, select: { userId: true } });
  const memberUserIds = members.map((member) => member.userId);
  const [decks, notes] = await Promise.all([
    db.deck.findMany({
      where: { userId: { in: memberUserIds } },
      include: { _count: { select: { cards: true } } },
      orderBy: { updatedAt: "desc" },
    }),
    db.note.findMany({
      where: { userId: { in: memberUserIds } },
      orderBy: { updatedAt: "desc" },
    }),
  ]);
  // Reference by id only: deck contents (cards) and note bodies are NOT
  // duplicated here — the web opens them through the study routes.
  return {
    decks: decks.map((deck) => toDeckPublic(deck, deck._count.cards)),
    notes: notes.map(toNotePublic),
  };
}
