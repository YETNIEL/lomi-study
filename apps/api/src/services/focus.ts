/**
 * Focus Suite (Phase 2) — sessions, streaks, leaderboard, groups.
 *
 * Rules (docs/RULES.md §9–§11):
 * - One ACTIVE session per user: checked in a transaction before create AND
 *   enforced by the Postgres partial unique index
 *   `focus_one_active_per_user` (see the phase2_focus migration). A
 *   violation of the index maps to HTTP 409.
 * - Server timestamps are authoritative. A client-supplied `endedAt` is
 *   only accepted inside [startedAt, now + 60s]; durations are always
 *   computed server-side from startedAt/endedAt minus paused seconds.
 * - Minutes are credited to the StreakDay of the EAT calendar date of the
 *   session's START (eatDayKey(startedAt)), even if the session runs past
 *   EAT midnight — the whole session belongs to the day it started.
 * - Leaderboard entries are recomputed from source rows (completed
 *   sessions + streak days), never from client-supplied numbers.
 * - Plausibility caps: one session at most MAX_SESSION_MINUTES (240) and
 *   at most plannedMinutes + FOCUS_SESSION_GRACE_MINUTES (10); one EAT day
 *   at most MAX_DAILY_FOCUSED_MINUTES (960); a session started more than
 *   24h ago cannot be completed; at most
 *   SESSION_START_RATE_LIMIT_PER_HOUR (10) starts per user per hour.
 */
import crypto from "node:crypto";
import {
  FOCUS_SESSION_GRACE_MINUTES,
  MAX_DAILY_FOCUSED_MINUTES,
  MAX_SESSION_MINUTES,
  SESSION_START_RATE_LIMIT_PER_HOUR,
  currentEatIsoWeekKey,
  eatDayKey,
  eatDayKeyToUtcDate,
  eatIsoWeekKey,
  resolveFocusSettings,
  type FocusGroupPublic,
  type FocusGroupType,
  type FocusSessionPublic,
  type FocusSettings,
  type LeaderboardPeriod,
  type LeaderboardResponse,
  type LeaderboardRow,
  type MyFocusGroupsResponse,
  type MyFocusSessionsResponse,
  type StreakDayInfo,
  type StreakInfo,
} from "@lomi-study/shared";
import type {
  FocusGroup,
  FocusGroupMember,
  FocusSession,
  Prisma,
  PrismaClient,
  User,
} from "@prisma/client";
import { ApiError, conflict, forbidden, isUniqueViolation, notFound } from "../errors.js";
import { writeAuditLog } from "./audit.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MAX_SESSION_AGE_MS = 24 * 60 * 60 * 1000;
const CLOCK_SKEW_MS = 60 * 1000;
const ALL_TIME_PERIOD_KEY = "all";

function unprocessable(message: string): ApiError {
  return new ApiError(422, "UNPROCESSABLE", message);
}

function rateLimited(message: string): ApiError {
  return new ApiError(429, "RATE_LIMITED", message);
}

export function toFocusSessionPublic(row: FocusSession): FocusSessionPublic {
  return {
    id: row.id,
    userId: row.userId,
    kind: row.kind,
    taskLabel: row.taskLabel,
    status: row.status,
    plannedMinutes: row.plannedMinutes,
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt?.toISOString() ?? null,
    pausedSeconds: row.pausedSeconds,
    pausedAt: row.pausedAt?.toISOString() ?? null,
    focusedMinutes: row.focusedMinutes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

type GroupWithMembers = FocusGroup & {
  members: Array<FocusGroupMember & { user: Pick<User, "id" | "displayName" | "name"> }>;
};

export function toFocusGroupPublic(
  group: FocusGroup,
  memberCount: number,
  members?: GroupWithMembers["members"],
): FocusGroupPublic {
  return {
    id: group.id,
    name: group.name,
    type: group.type as FocusGroupType,
    inviteCode: group.inviteCode,
    createdById: group.createdById,
    createdAt: group.createdAt.toISOString(),
    memberCount,
    members: members?.map((member) => ({
      id: member.id,
      userId: member.userId,
      displayName: member.user.displayName ?? member.user.name,
      isHost: member.isHost,
      joinedAt: member.joinedAt.toISOString(),
    })),
  };
}

// ---------------------------------------------------------------------------
// Streaks
// ---------------------------------------------------------------------------

export interface StreakDayRow {
  date: Date;
  focusedMinutes: number;
  counted: boolean;
}

/**
 * Current and longest streaks from a user's StreakDay rows.
 * `todayKey` is the EAT "YYYY-MM-DD" of today. The current streak is the
 * run of consecutive counted days ending today, or ending yesterday when
 * today is not counted yet — a gap anywhere in between breaks it.
 */
export function computeStreaks(
  days: StreakDayRow[],
  todayKey: string,
): { currentStreak: number; longestStreak: number } {
  const countedByKey = new Map<string, boolean>();
  for (const day of days) {
    countedByKey.set(eatDayKey(day.date), day.counted);
  }
  const keyOf = (utcMidnight: Date): string => eatDayKey(utcMidnight);
  const todayMidnight = eatDayKeyToUtcDate(todayKey);

  // Longest run: walk the sorted counted days, counting consecutive dates.
  const countedKeys = [...countedByKey.entries()]
    .filter(([, counted]) => counted)
    .map(([key]) => key)
    .sort();
  let longestStreak = 0;
  let run = 0;
  let previousMidnight: number | null = null;
  for (const key of countedKeys) {
    const midnight = eatDayKeyToUtcDate(key).getTime();
    run = previousMidnight !== null && midnight - previousMidnight === DAY_MS ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run);
    previousMidnight = midnight;
  }

  // Current streak: start at today, or yesterday if today is not counted.
  let cursor = todayMidnight.getTime();
  if (countedByKey.get(keyOf(new Date(cursor))) !== true) {
    cursor -= DAY_MS;
  }
  let currentStreak = 0;
  while (countedByKey.get(keyOf(new Date(cursor))) === true) {
    currentStreak += 1;
    cursor -= DAY_MS;
  }
  return { currentStreak, longestStreak };
}

async function getUserOr404(
  db: PrismaClient | Prisma.TransactionClient,
  userId: string,
): Promise<User> {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) throw notFound(`No user with id "${userId}".`);
  return user;
}

async function getOwnedSessionOr404(
  db: PrismaClient | Prisma.TransactionClient,
  userId: string,
  sessionId: string,
): Promise<FocusSession> {
  const session = await db.focusSession.findUnique({ where: { id: sessionId } });
  if (!session || session.userId !== userId) {
    throw notFound(`No focus session with id "${sessionId}".`);
  }
  return session;
}

function requireActive(session: FocusSession): void {
  if (session.status !== "ACTIVE") {
    throw conflict("SESSION_NOT_ACTIVE", `Focus session ${session.id} is ${session.status}.`);
  }
}

/** The last 30 EAT days ending today, from the user's StreakDay rows. */
function last30Days(
  rows: StreakDayRow[],
  todayKey: string,
): { days: StreakDayInfo[]; todayMinutes: number; countedToday: boolean } {
  const byKey = new Map<string, StreakDayRow>();
  for (const row of rows) byKey.set(eatDayKey(row.date), row);
  const todayMidnight = eatDayKeyToUtcDate(todayKey).getTime();
  const days: StreakDayInfo[] = [];
  for (let offset = 29; offset >= 0; offset -= 1) {
    const key = eatDayKey(new Date(todayMidnight - offset * DAY_MS));
    const row = byKey.get(key);
    days.push({
      date: key,
      focusedMinutes: row?.focusedMinutes ?? 0,
      counted: row?.counted ?? false,
    });
  }
  const today = byKey.get(todayKey);
  return { days, todayMinutes: today?.focusedMinutes ?? 0, countedToday: today?.counted ?? false };
}

export async function getStreak(db: PrismaClient, userId: string): Promise<StreakInfo> {
  const user = await getUserOr404(db, userId);
  const settings = resolveFocusSettings(user.focusSettings);
  const todayKey = eatDayKey(new Date());
  const rows = await db.streakDay.findMany({
    where: { userId },
    orderBy: { date: "asc" },
  });
  const { currentStreak, longestStreak } = computeStreaks(rows, todayKey);
  const { days, todayMinutes, countedToday } = last30Days(rows, todayKey);
  return {
    currentStreak,
    longestStreak,
    todayMinutes,
    thresholdMinutes: settings.streakThresholdMinutes,
    countedToday,
    days,
  };
}

// ---------------------------------------------------------------------------
// Leaderboard (recomputed from source rows, never from client numbers)
// ---------------------------------------------------------------------------

async function recomputeUserLeaderboardEntries(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  const user = await getUserOr404(tx, userId);
  const completed = await tx.focusSession.findMany({
    where: { userId, status: "COMPLETED" },
    select: { startedAt: true, focusedMinutes: true },
  });
  const streakRows = await tx.streakDay.findMany({ where: { userId } });
  const { currentStreak } = computeStreaks(streakRows, eatDayKey(new Date()));

  const weeklyMinutes = new Map<string, number>();
  let allTimeMinutes = 0;
  for (const session of completed) {
    const minutes = session.focusedMinutes ?? 0;
    allTimeMinutes += minutes;
    const weekKey = eatIsoWeekKey(session.startedAt);
    weeklyMinutes.set(weekKey, (weeklyMinutes.get(weekKey) ?? 0) + minutes);
  }

  const displayName = user.displayName ?? user.name ?? null;
  const entryData = {
    focusedMinutes: 0,
    streak: currentStreak,
    displayName,
    anonymous: user.leaderboardAnonymous,
  };
  await tx.leaderboardEntry.upsert({
    where: {
      userId_period_periodKey: { userId, period: "ALL_TIME", periodKey: ALL_TIME_PERIOD_KEY },
    },
    create: {
      userId,
      period: "ALL_TIME",
      periodKey: ALL_TIME_PERIOD_KEY,
      ...entryData,
      focusedMinutes: allTimeMinutes,
    },
    update: { ...entryData, focusedMinutes: allTimeMinutes },
  });
  for (const [weekKey, minutes] of weeklyMinutes) {
    await tx.leaderboardEntry.upsert({
      where: { userId_period_periodKey: { userId, period: "WEEKLY", periodKey: weekKey } },
      create: {
        userId,
        period: "WEEKLY",
        periodKey: weekKey,
        ...entryData,
        focusedMinutes: minutes,
      },
      update: { ...entryData, focusedMinutes: minutes },
    });
  }
}

export async function recomputeAllLeaderboards(
  db: PrismaClient,
  actorId: string,
): Promise<{ users: number; entries: number }> {
  const userIds = await db.focusSession.findMany({
    where: { status: "COMPLETED" },
    select: { userId: true },
    distinct: ["userId"],
  });
  const result = await db.$transaction(async (tx) => {
    await tx.leaderboardEntry.deleteMany();
    for (const { userId } of userIds) {
      await recomputeUserLeaderboardEntries(tx, userId);
    }
    const entries = await tx.leaderboardEntry.count();
    await writeAuditLog(tx, {
      actorId,
      action: "focus.leaderboard_recompute",
      entityType: "LeaderboardEntry",
      entityId: null,
      detail: { users: userIds.length, entries },
    });
    return { users: userIds.length, entries };
  });
  return result;
}

export async function getLeaderboard(
  db: PrismaClient,
  callerId: string,
  period: LeaderboardPeriod,
  groupId?: string,
): Promise<LeaderboardResponse> {
  const now = new Date();
  const periodKey = period === "WEEKLY" ? currentEatIsoWeekKey(now) : ALL_TIME_PERIOD_KEY;
  let memberUserIds: Set<string> | null = null;
  if (groupId) {
    const membership = await db.focusGroupMember.findUnique({
      where: { groupId_userId: { groupId, userId: callerId } },
    });
    if (!membership) {
      throw forbidden("You are not a member of this group.");
    }
    const members = await db.focusGroupMember.findMany({
      where: { groupId },
      select: { userId: true },
    });
    memberUserIds = new Set(members.map((member) => member.userId));
  }
  const entries = await db.leaderboardEntry.findMany({
    where: { period, periodKey },
    orderBy: [{ focusedMinutes: "desc" }, { streak: "desc" }],
  });
  const users = await db.user.findMany({
    where: { id: { in: entries.map((entry) => entry.userId) } },
    select: {
      id: true,
      displayName: true,
      name: true,
      leaderboardOptIn: true,
      leaderboardAnonymous: true,
    },
  });
  const userById = new Map(users.map((user) => [user.id, user]));
  const rows: LeaderboardRow[] = [];
  for (const entry of entries) {
    const user = userById.get(entry.userId);
    // Only opted-in users appear; entries are snapshots, the live user
    // record is the source of truth for opt-in and anonymity.
    if (!user || !user.leaderboardOptIn) continue;
    if (memberUserIds && !memberUserIds.has(entry.userId)) continue;
    const anonymous = user.leaderboardAnonymous;
    rows.push({
      rank: rows.length + 1,
      displayName: anonymous ? "Anonymous" : (user.displayName ?? user.name ?? "Student"),
      focusedMinutes: entry.focusedMinutes,
      streak: entry.streak,
      anonymous,
      ...(anonymous ? {} : { userId: entry.userId }),
    });
  }
  return { period, periodKey, rows };
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

export interface StartSessionInput {
  kind: "FOCUS" | "SHORT_BREAK" | "LONG_BREAK";
  taskLabel?: string;
  plannedMinutes: number;
}

export async function startSession(
  db: PrismaClient,
  userId: string,
  input: StartSessionInput,
  now: Date = new Date(),
): Promise<FocusSessionPublic> {
  const hourAgo = new Date(now.getTime() - HOUR_MS);
  const startsLastHour = await db.focusSession.count({
    where: { userId, createdAt: { gte: hourAgo } },
  });
  if (startsLastHour >= SESSION_START_RATE_LIMIT_PER_HOUR) {
    throw rateLimited(
      `Too many focus sessions started in the last hour (max ${SESSION_START_RATE_LIMIT_PER_HOUR}).`,
    );
  }
  try {
    const created = await db.$transaction(async (tx) => {
      const existing = await tx.focusSession.findFirst({
        where: { userId, status: "ACTIVE" },
      });
      if (existing) {
        throw conflict(
          "ACTIVE_SESSION_EXISTS",
          "You already have an active focus session. Complete or abandon it first.",
        );
      }
      const session = await tx.focusSession.create({
        data: {
          userId,
          kind: input.kind,
          taskLabel: input.taskLabel ?? null,
          plannedMinutes: input.plannedMinutes,
          startedAt: now,
        },
      });
      await writeAuditLog(tx, {
        actorId: userId,
        action: "focus.session_start",
        entityType: "FocusSession",
        entityId: session.id,
        detail: { kind: session.kind, plannedMinutes: session.plannedMinutes },
      });
      return session;
    });
    return toFocusSessionPublic(created);
  } catch (error) {
    // The partial unique index is the second line of defence: a race that
    // slips past the check-then-create above lands here as P2002.
    if (isUniqueViolation(error)) {
      throw conflict(
        "ACTIVE_SESSION_EXISTS",
        "You already have an active focus session. Complete or abandon it first.",
      );
    }
    throw error;
  }
}

export interface CompleteSessionInput {
  endedAt?: string;
}

export async function completeSession(
  db: PrismaClient,
  userId: string,
  sessionId: string,
  input: CompleteSessionInput,
  now: Date = new Date(),
): Promise<FocusSessionPublic> {
  const session = await getOwnedSessionOr404(db, userId, sessionId);
  requireActive(session);
  const endedAt = input.endedAt ? new Date(input.endedAt) : now;
  if (Number.isNaN(endedAt.getTime())) {
    throw unprocessable("endedAt is not a valid date.");
  }
  if (endedAt.getTime() < session.startedAt.getTime()) {
    throw unprocessable("endedAt is before the session started.");
  }
  if (endedAt.getTime() > now.getTime() + CLOCK_SKEW_MS) {
    throw unprocessable("endedAt is in the future.");
  }
  const elapsedMs = endedAt.getTime() - session.startedAt.getTime();
  if (elapsedMs > MAX_SESSION_AGE_MS) {
    throw unprocessable("A focus session cannot be completed more than 24 hours after it started.");
  }
  // Time spent paused does not count. If the session is currently paused,
  // the stretch from pausedAt to endedAt is paused time too.
  const pausedSeconds =
    session.pausedSeconds +
    (session.pausedAt
      ? Math.max(0, Math.floor((endedAt.getTime() - session.pausedAt.getTime()) / 1000))
      : 0);
  const focusedSeconds = Math.floor(elapsedMs / 1000) - pausedSeconds;
  if (focusedSeconds < 0) {
    throw unprocessable("Paused time exceeds the session length.");
  }
  const focusedMinutes = Math.floor(focusedSeconds / 60);
  if (focusedMinutes > MAX_SESSION_MINUTES) {
    throw unprocessable(
      `Focused time (${focusedMinutes} minutes) exceeds the per-session cap of ${MAX_SESSION_MINUTES} minutes.`,
    );
  }
  if (focusedMinutes > session.plannedMinutes + FOCUS_SESSION_GRACE_MINUTES) {
    throw unprocessable(
      `Focused time (${focusedMinutes} minutes) exceeds the planned ${session.plannedMinutes} minutes by more than the ${FOCUS_SESSION_GRACE_MINUTES}-minute grace.`,
    );
  }

  const user = await getUserOr404(db, userId);
  const settings = resolveFocusSettings(user.focusSettings);
  // Minutes credit to the EAT day the session STARTED on.
  const dayKey = eatDayKey(session.startedAt);
  const dayDate = eatDayKeyToUtcDate(dayKey);
  const existingDay = await db.streakDay.findUnique({
    where: { userId_date: { userId, date: dayDate } },
  });
  const existingMinutes = existingDay?.focusedMinutes ?? 0;
  if (existingMinutes + focusedMinutes > MAX_DAILY_FOCUSED_MINUTES) {
    throw unprocessable(
      `Completing this session would exceed the daily cap of ${MAX_DAILY_FOCUSED_MINUTES} focused minutes for ${dayKey}.`,
    );
  }
  const newDayTotal = existingMinutes + focusedMinutes;
  const counted = newDayTotal >= settings.streakThresholdMinutes;

  const updated = await db.$transaction(async (tx) => {
    const completed = await tx.focusSession.update({
      where: { id: session.id },
      data: { status: "COMPLETED", endedAt, focusedMinutes, pausedSeconds, pausedAt: null },
    });
    await tx.streakDay.upsert({
      where: { userId_date: { userId, date: dayDate } },
      create: { userId, date: dayDate, focusedMinutes, counted },
      update: { focusedMinutes: newDayTotal, counted },
    });
    await recomputeUserLeaderboardEntries(tx, userId);
    await writeAuditLog(tx, {
      actorId: userId,
      action: "focus.session_complete",
      entityType: "FocusSession",
      entityId: session.id,
      detail: { focusedMinutes, dayKey, counted },
    });
    return completed;
  });
  return toFocusSessionPublic(updated);
}

export async function pauseSession(
  db: PrismaClient,
  userId: string,
  sessionId: string,
  now: Date = new Date(),
): Promise<FocusSessionPublic> {
  const session = await getOwnedSessionOr404(db, userId, sessionId);
  requireActive(session);
  if (session.pausedAt) {
    throw conflict("ALREADY_PAUSED", "This focus session is already paused.");
  }
  const updated = await db.$transaction(async (tx) => {
    const paused = await tx.focusSession.update({
      where: { id: session.id },
      data: { pausedAt: now },
    });
    await writeAuditLog(tx, {
      actorId: userId,
      action: "focus.session_pause",
      entityType: "FocusSession",
      entityId: session.id,
      detail: {},
    });
    return paused;
  });
  return toFocusSessionPublic(updated);
}

export async function resumeSession(
  db: PrismaClient,
  userId: string,
  sessionId: string,
  now: Date = new Date(),
): Promise<FocusSessionPublic> {
  const session = await getOwnedSessionOr404(db, userId, sessionId);
  requireActive(session);
  if (!session.pausedAt) {
    throw conflict("NOT_PAUSED", "This focus session is not paused.");
  }
  const pausedSeconds =
    session.pausedSeconds +
    Math.max(0, Math.floor((now.getTime() - session.pausedAt.getTime()) / 1000));
  const updated = await db.$transaction(async (tx) => {
    const resumed = await tx.focusSession.update({
      where: { id: session.id },
      data: { pausedSeconds, pausedAt: null },
    });
    await writeAuditLog(tx, {
      actorId: userId,
      action: "focus.session_resume",
      entityType: "FocusSession",
      entityId: session.id,
      detail: { pausedSeconds },
    });
    return resumed;
  });
  return toFocusSessionPublic(updated);
}

export async function abandonSession(
  db: PrismaClient,
  userId: string,
  sessionId: string,
  now: Date = new Date(),
): Promise<FocusSessionPublic> {
  const session = await getOwnedSessionOr404(db, userId, sessionId);
  requireActive(session);
  const updated = await db.$transaction(async (tx) => {
    const abandoned = await tx.focusSession.update({
      where: { id: session.id },
      data: { status: "ABANDONED", endedAt: now, focusedMinutes: 0, pausedAt: null },
    });
    await writeAuditLog(tx, {
      actorId: userId,
      action: "focus.session_abandon",
      entityType: "FocusSession",
      entityId: session.id,
      detail: {},
    });
    return abandoned;
  });
  return toFocusSessionPublic(updated);
}

export async function listMySessions(
  db: PrismaClient,
  userId: string,
  limit: number,
): Promise<MyFocusSessionsResponse> {
  const [total, rows] = await Promise.all([
    db.focusSession.count({ where: { userId } }),
    db.focusSession.findMany({
      where: { userId },
      orderBy: [{ startedAt: "desc" }],
      take: limit,
    }),
  ]);
  return { sessions: rows.map(toFocusSessionPublic), total };
}

// ---------------------------------------------------------------------------
// Settings and leaderboard profile
// ---------------------------------------------------------------------------

export async function getFocusSettings(db: PrismaClient, userId: string): Promise<FocusSettings> {
  const user = await getUserOr404(db, userId);
  return resolveFocusSettings(user.focusSettings);
}

export async function updateFocusSettings(
  db: PrismaClient,
  userId: string,
  settings: FocusSettings,
): Promise<FocusSettings> {
  const updated = await db.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: userId },
      data: { focusSettings: settings as unknown as Prisma.InputJsonValue },
    });
    await writeAuditLog(tx, {
      actorId: userId,
      action: "focus.settings_update",
      entityType: "User",
      entityId: userId,
      detail: { ...settings },
    });
    return user;
  });
  return resolveFocusSettings(updated.focusSettings);
}

export interface LeaderboardProfilePublic {
  displayName: string | null;
  optIn: boolean;
  anonymous: boolean;
}

export async function updateLeaderboardProfile(
  db: PrismaClient,
  userId: string,
  input: { displayName?: string; optIn: boolean; anonymous: boolean },
): Promise<LeaderboardProfilePublic> {
  const updated = await db.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: userId },
      data: {
        ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
        leaderboardOptIn: input.optIn,
        leaderboardAnonymous: input.anonymous,
      },
    });
    await writeAuditLog(tx, {
      actorId: userId,
      action: "focus.profile_update",
      entityType: "User",
      entityId: userId,
      detail: { optIn: input.optIn, anonymous: input.anonymous },
    });
    return user;
  });
  return {
    displayName: updated.displayName,
    optIn: updated.leaderboardOptIn,
    anonymous: updated.leaderboardAnonymous,
  };
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

function generateInviteCode(): string {
  return crypto.randomBytes(4).toString("hex").toUpperCase();
}

export async function createFocusGroup(
  db: PrismaClient,
  userId: string,
  input: { name: string; type: FocusGroupType },
): Promise<FocusGroupPublic> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      const created = await db.$transaction(async (tx) => {
        const group = await tx.focusGroup.create({
          data: {
            name: input.name,
            type: input.type,
            inviteCode: generateInviteCode(),
            createdById: userId,
          },
        });
        await tx.focusGroupMember.create({
          data: { groupId: group.id, userId, isHost: true },
        });
        await writeAuditLog(tx, {
          actorId: userId,
          action: "focus.group_create",
          entityType: "FocusGroup",
          entityId: group.id,
          detail: { name: group.name, type: group.type },
        });
        return group;
      });
      return toFocusGroupPublic(created, 1);
    } catch (error) {
      lastError = error;
      if (!isUniqueViolation(error) || attempt === 5) throw error;
      // Invite-code collision: generate a fresh code and retry.
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Could not create focus group.");
}

export async function joinFocusGroup(
  db: PrismaClient,
  userId: string,
  inviteCode: string,
): Promise<FocusGroupPublic> {
  const group = await db.focusGroup.findUnique({
    where: { inviteCode: inviteCode.toUpperCase() },
    include: { members: { include: { user: true } } },
  });
  if (!group) throw notFound(`No focus group with invite code "${inviteCode}".`);
  if (group.members.some((member) => member.userId === userId)) {
    throw conflict("ALREADY_MEMBER", "You are already a member of this group.");
  }
  try {
    const updated = await db.$transaction(async (tx) => {
      await tx.focusGroupMember.create({ data: { groupId: group.id, userId } });
      await writeAuditLog(tx, {
        actorId: userId,
        action: "focus.group_join",
        entityType: "FocusGroup",
        entityId: group.id,
        detail: {},
      });
      return tx.focusGroup.findUnique({
        where: { id: group.id },
        include: { members: { include: { user: true } } },
      });
    });
    if (!updated) throw notFound(`No focus group with id "${group.id}".`);
    return toFocusGroupPublic(updated, updated.members.length, updated.members);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw conflict("ALREADY_MEMBER", "You are already a member of this group.");
    }
    throw error;
  }
}

export async function leaveFocusGroup(
  db: PrismaClient,
  userId: string,
  groupId: string,
): Promise<{ ok: true; groupId: string }> {
  const membership = await db.focusGroupMember.findUnique({
    where: { groupId_userId: { groupId, userId } },
  });
  if (!membership) throw notFound(`You are not a member of this group.`);
  const memberCount = await db.focusGroupMember.count({ where: { groupId } });
  if (membership.isHost && memberCount > 1) {
    throw conflict(
      "HOST_CANNOT_LEAVE",
      "The host cannot leave while other members remain. Transfer the group or remove the other members first.",
    );
  }
  await db.$transaction(async (tx) => {
    await tx.focusGroupMember.delete({ where: { id: membership.id } });
    await writeAuditLog(tx, {
      actorId: userId,
      action: "focus.group_leave",
      entityType: "FocusGroup",
      entityId: groupId,
      detail: {},
    });
  });
  return { ok: true as const, groupId };
}

export async function listMyGroups(
  db: PrismaClient,
  userId: string,
): Promise<MyFocusGroupsResponse> {
  const memberships = await db.focusGroupMember.findMany({
    where: { userId },
    include: { group: { include: { _count: { select: { members: true } } } } },
    orderBy: { joinedAt: "desc" },
  });
  return {
    groups: memberships.map((membership) =>
      toFocusGroupPublic(membership.group, membership.group._count.members),
    ),
    total: memberships.length,
  };
}
