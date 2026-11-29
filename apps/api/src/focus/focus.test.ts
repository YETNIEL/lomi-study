/**
 * Focus Suite service tests (Phase 2), against the real local Postgres.
 * Skipped when DATABASE_URL is unset, like the Phase 1 integration suite.
 *
 * Test users use the "focus-test-" email prefix and are deleted in
 * beforeAll/afterAll (groups first: FocusGroup.createdBy is RESTRICT).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eatDayKey, eatDayKeyToUtcDate, eatIsoWeekKey } from "@lomi-study/shared";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { hashPassword } from "../services/auth.js";
import {
  abandonSession,
  completeSession,
  computeStreaks,
  createFocusGroup,
  getLeaderboard,
  getStreak,
  joinFocusGroup,
  leaveFocusGroup,
  pauseSession,
  recomputeAllLeaderboards,
  resumeSession,
  startSession,
  updateFocusSettings,
  type StreakDayRow,
} from "../services/focus.js";

const hasDb = Boolean(process.env.DATABASE_URL);
const maybeDescribe = hasDb ? describe : describe.skip;

const PASSWORD = "focus-test-password-123";

let userCounter = 0;

async function makeUser(displayName?: string): Promise<{ id: string; email: string }> {
  userCounter += 1;
  const email = `focus-test-${userCounter}-${Date.now()}@example.com`;
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await hashPassword(PASSWORD),
      name: displayName ?? `Focus Test ${userCounter}`,
      role: "STUDENT",
      emailVerified: true,
    },
  });
  return { id: user.id, email };
}

async function cleanupFocusTestData(): Promise<void> {
  const users = await prisma.user.findMany({
    where: { email: { startsWith: "focus-test-" } },
    select: { id: true },
  });
  const ids = users.map((user) => user.id);
  if (ids.length === 0) return;
  await prisma.focusGroup.deleteMany({ where: { createdById: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

function expectApiError(promise: Promise<unknown>, status: number): Promise<void> {
  return promise.then(
    () => {
      throw new Error(`Expected the call to fail with HTTP ${status}, but it succeeded.`);
    },
    (error: unknown) => {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(status);
    },
  );
}

function streakRow(dateKey: string, focusedMinutes: number, counted: boolean): StreakDayRow {
  return { date: eatDayKeyToUtcDate(dateKey), focusedMinutes, counted };
}

/**
 * A UTC instant for HH:MM on the CURRENT EAT day. Tests that assert
 * against "today" (getStreak) must build their session times from the
 * real clock, not a fixed calendar date — a fixed date goes stale the
 * moment EAT rolls past midnight (the 2026-11-28 fixtures broke at
 * 21:00 UTC on 2026-11-28, when EAT became 2026-11-29).
 */
function eatTodayAt(hour: number, minute: number): Date {
  const [year, month, day] = eatDayKey(new Date()).split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    throw new Error("eatDayKey returned a malformed date key");
  }
  return new Date(Date.UTC(year, month - 1, day, hour - 3, minute));
}

maybeDescribe("eatDayKey (EAT boundaries)", () => {
  it("maps 21:00Z to the next EAT day and 20:59:59Z to the same day", () => {
    expect(eatDayKey(new Date("2026-11-28T21:00:00Z"))).toBe("2026-11-29");
    expect(eatDayKey(new Date("2026-11-28T20:59:59Z"))).toBe("2026-11-28");
  });
});

maybeDescribe("focus sessions", () => {
  beforeAll(cleanupFocusTestData);
  afterAll(cleanupFocusTestData);

  it("starts a session and rejects a second ACTIVE session with 409", async () => {
    const user = await makeUser();
    const first = await startSession(prisma, user.id, { kind: "FOCUS", plannedMinutes: 25 });
    expect(first.status).toBe("ACTIVE");
    expect(first.plannedMinutes).toBe(25);
    await expectApiError(startSession(prisma, user.id, { kind: "FOCUS", plannedMinutes: 25 }), 409);
    await abandonSession(prisma, user.id, first.id);
  });

  it("rejects completing more than planned + 10 minutes with 422", async () => {
    const user = await makeUser();
    const startedAt = new Date("2026-11-28T10:00:00Z");
    const session = await startSession(
      prisma,
      user.id,
      { kind: "FOCUS", plannedMinutes: 25 },
      startedAt,
    );
    await expectApiError(
      completeSession(
        prisma,
        user.id,
        session.id,
        { endedAt: "2026-11-28T10:36:00Z" },
        new Date("2026-11-28T10:36:00Z"),
      ),
      422,
    );
    await abandonSession(prisma, user.id, session.id, new Date("2026-11-28T10:36:00Z"));
  });

  it("rejects completing more than 24h after the start with 422", async () => {
    const user = await makeUser();
    const startedAt = new Date("2026-11-27T10:00:00Z");
    const session = await startSession(
      prisma,
      user.id,
      { kind: "FOCUS", plannedMinutes: 240 },
      startedAt,
    );
    await expectApiError(
      completeSession(
        prisma,
        user.id,
        session.id,
        { endedAt: "2026-11-28T11:00:00Z" },
        new Date("2026-11-28T11:00:00Z"),
      ),
      422,
    );
    await abandonSession(prisma, user.id, session.id, new Date("2026-11-28T11:00:00Z"));
  });

  it("rejects the 11th start within an hour with 429", async () => {
    const user = await makeUser();
    for (let i = 0; i < 10; i += 1) {
      const session = await startSession(prisma, user.id, {
        kind: "FOCUS",
        plannedMinutes: 1,
      });
      await abandonSession(prisma, user.id, session.id);
    }
    await expectApiError(startSession(prisma, user.id, { kind: "FOCUS", plannedMinutes: 1 }), 429);
  });

  it("rejects a completion that would exceed the 960-minute daily cap with 422", async () => {
    const user = await makeUser();
    const todayKey = eatDayKey(new Date());
    await prisma.streakDay.create({
      data: {
        userId: user.id,
        date: eatDayKeyToUtcDate(todayKey),
        focusedMinutes: 940,
        counted: true,
      },
    });
    const startedAt = eatTodayAt(10, 0);
    const session = await startSession(
      prisma,
      user.id,
      { kind: "FOCUS", plannedMinutes: 240 },
      startedAt,
    );
    await expectApiError(
      completeSession(
        prisma,
        user.id,
        session.id,
        { endedAt: eatTodayAt(10, 30).toISOString() },
        eatTodayAt(10, 30),
      ),
      422,
    );
    await abandonSession(prisma, user.id, session.id, eatTodayAt(10, 30));
  });

  it("credits a session crossing EAT midnight to its START day", async () => {
    const user = await makeUser();
    // 23:50 EAT on 2026-11-28 is 20:50Z; 00:20 EAT on 2026-11-29 is 21:20Z.
    const startedAt = new Date("2026-11-28T20:50:00Z");
    const session = await startSession(
      prisma,
      user.id,
      { kind: "FOCUS", taskLabel: "Midnight crosser", plannedMinutes: 60 },
      startedAt,
    );
    const completed = await completeSession(
      prisma,
      user.id,
      session.id,
      { endedAt: "2026-11-28T21:20:00Z" },
      new Date("2026-11-28T21:25:00Z"),
    );
    expect(completed.status).toBe("COMPLETED");
    expect(completed.focusedMinutes).toBe(30);
    const days = await prisma.streakDay.findMany({ where: { userId: user.id } });
    expect(days).toHaveLength(1);
    expect(eatDayKey(days[0]?.date as Date)).toBe("2026-11-28");
    expect(days[0]?.focusedMinutes).toBe(30);
    expect(days[0]?.counted).toBe(true);
  });

  it("excludes paused seconds from focusedMinutes", async () => {
    const user = await makeUser();
    const startedAt = new Date("2026-11-28T10:00:00Z");
    const session = await prisma.focusSession.create({
      data: {
        userId: user.id,
        kind: "FOCUS",
        plannedMinutes: 30,
        startedAt,
        pausedAt: new Date("2026-11-28T10:10:00Z"),
        pausedSeconds: 0,
      },
    });
    const resumed = await resumeSession(
      prisma,
      user.id,
      session.id,
      new Date("2026-11-28T10:15:00Z"),
    );
    expect(resumed.pausedAt).toBeNull();
    expect(resumed.pausedSeconds).toBe(300);
    const completed = await completeSession(
      prisma,
      user.id,
      session.id,
      { endedAt: "2026-11-28T10:40:00Z" },
      new Date("2026-11-28T10:40:00Z"),
    );
    // 40 elapsed minutes minus 5 paused minutes = 35 focused minutes.
    expect(completed.focusedMinutes).toBe(35);
  });

  it("pause rejects a second pause and resume rejects when not paused", async () => {
    const user = await makeUser();
    const session = await startSession(prisma, user.id, { kind: "FOCUS", plannedMinutes: 25 });
    await expectApiError(resumeSession(prisma, user.id, session.id), 409);
    await pauseSession(prisma, user.id, session.id);
    await expectApiError(pauseSession(prisma, user.id, session.id), 409);
    await resumeSession(prisma, user.id, session.id);
    await abandonSession(prisma, user.id, session.id);
  });

  it("abandon sets status ABANDONED with 0 focused minutes", async () => {
    const user = await makeUser();
    const session = await startSession(prisma, user.id, { kind: "FOCUS", plannedMinutes: 25 });
    const abandoned = await abandonSession(prisma, user.id, session.id);
    expect(abandoned.status).toBe("ABANDONED");
    expect(abandoned.focusedMinutes).toBe(0);
    expect(abandoned.endedAt).not.toBeNull();
  });
});

maybeDescribe("streaks", () => {
  beforeAll(cleanupFocusTestData);
  afterAll(cleanupFocusTestData);

  it("counts a day iff focusedMinutes >= threshold (24 no, 25 yes)", async () => {
    const user = await makeUser();
    const start24 = eatTodayAt(8, 0);
    const session24 = await startSession(
      prisma,
      user.id,
      { kind: "FOCUS", plannedMinutes: 25 },
      start24,
    );
    await completeSession(
      prisma,
      user.id,
      session24.id,
      { endedAt: eatTodayAt(8, 24).toISOString() },
      eatTodayAt(8, 24),
    );
    let streak = await getStreak(prisma, user.id);
    expect(streak.todayMinutes).toBe(24);
    expect(streak.countedToday).toBe(false);
    expect(streak.currentStreak).toBe(0);

    const start25 = eatTodayAt(9, 0);
    const session25 = await startSession(
      prisma,
      user.id,
      { kind: "FOCUS", plannedMinutes: 25 },
      start25,
    );
    await completeSession(
      prisma,
      user.id,
      session25.id,
      { endedAt: eatTodayAt(9, 25).toISOString() },
      eatTodayAt(9, 25),
    );
    streak = await getStreak(prisma, user.id);
    expect(streak.todayMinutes).toBe(49);
    expect(streak.countedToday).toBe(true);
    expect(streak.currentStreak).toBe(1);
  });

  it("respects a threshold override from focusSettings", async () => {
    const user = await makeUser();
    await updateFocusSettings(prisma, user.id, {
      focusMinutes: 25,
      shortBreakMinutes: 5,
      longBreakMinutes: 15,
      cyclesBeforeLongBreak: 4,
      streakThresholdMinutes: 10,
    });
    const startedAt = eatTodayAt(8, 0);
    const session = await startSession(
      prisma,
      user.id,
      { kind: "FOCUS", plannedMinutes: 25 },
      startedAt,
    );
    await completeSession(
      prisma,
      user.id,
      session.id,
      { endedAt: eatTodayAt(8, 15).toISOString() },
      eatTodayAt(8, 15),
    );
    const streak = await getStreak(prisma, user.id);
    expect(streak.thresholdMinutes).toBe(10);
    expect(streak.countedToday).toBe(true);
  });

  it("current streak breaks across a gap, and a streak ending yesterday still counts", () => {
    const today = "2026-11-28";
    const gap = computeStreaks(
      [
        streakRow("2026-11-28", 30, true),
        streakRow("2026-11-26", 30, true),
        streakRow("2026-11-25", 30, true),
      ],
      today,
    );
    expect(gap.currentStreak).toBe(1);
    expect(gap.longestStreak).toBe(2);

    const endsYesterday = computeStreaks(
      [streakRow("2026-11-27", 30, true), streakRow("2026-11-26", 30, true)],
      today,
    );
    expect(endsYesterday.currentStreak).toBe(2);
    expect(endsYesterday.longestStreak).toBe(2);
  });
});

maybeDescribe("leaderboard", () => {
  beforeAll(cleanupFocusTestData);
  afterAll(cleanupFocusTestData);

  it("orders by minutes then streak, excludes opt-outs, hides anonymous userIds", async () => {
    const top = await makeUser("Top User");
    const tied = await makeUser("Tied User");
    const optedOut = await makeUser("Opted Out");
    const anon = await makeUser("Anon User");
    const now = new Date();

    // top: 100 minutes, 1-day streak. tied: 100 minutes, 3-day streak.
    for (const [user, minutes, streakDays] of [
      [top, 100, 1],
      [tied, 100, 3],
      [optedOut, 500, 1],
      [anon, 50, 1],
    ] as const) {
      await prisma.focusSession.create({
        data: {
          userId: user.id,
          kind: "FOCUS",
          status: "COMPLETED",
          plannedMinutes: 100,
          startedAt: now,
          endedAt: now,
          focusedMinutes: minutes,
        },
      });
      const todayMidnight = eatDayKeyToUtcDate(eatDayKey(now)).getTime();
      for (let i = 0; i < streakDays; i += 1) {
        await prisma.streakDay.create({
          data: {
            userId: user.id,
            date: new Date(todayMidnight - i * 24 * 60 * 60 * 1000),
            focusedMinutes: 30,
            counted: true,
          },
        });
      }
    }
    await prisma.user.update({
      where: { id: top.id },
      data: { leaderboardOptIn: true, displayName: "Top User" },
    });
    await prisma.user.update({
      where: { id: tied.id },
      data: { leaderboardOptIn: true, displayName: "Tied User" },
    });
    await prisma.user.update({
      where: { id: optedOut.id },
      data: { leaderboardOptIn: false, displayName: "Opted Out" },
    });
    await prisma.user.update({
      where: { id: anon.id },
      data: { leaderboardOptIn: true, leaderboardAnonymous: true, displayName: "Anon User" },
    });

    await recomputeAllLeaderboards(prisma, top.id);
    const board = await getLeaderboard(prisma, top.id, "WEEKLY");
    expect(board.period).toBe("WEEKLY");
    expect(board.periodKey).toBe(eatIsoWeekKey(now));
    // The dev database is shared with parallel work, so other opted-in
    // users may appear; assert on this test's own users only, in order.
    const mine = board.rows.filter((row) =>
      ["Tied User", "Top User", "Anonymous"].includes(row.displayName),
    );
    // tied (100 min, streak 3) outranks top (100 min, streak 1); the
    // 500-minute opt-out user never appears.
    expect(mine.map((row) => row.displayName)).toEqual(["Tied User", "Top User", "Anonymous"]);
    expect(mine[0]?.rank).toBeLessThan(mine[1]?.rank ?? 0);
    expect(mine[1]?.rank).toBeLessThan(mine[2]?.rank ?? 0);
    expect(mine[0]?.userId).toBe(tied.id);
    expect(mine[1]?.userId).toBe(top.id);
    const anonRow = mine[2];
    expect(anonRow?.anonymous).toBe(true);
    expect(anonRow).not.toHaveProperty("userId");
    expect(mine.map((row) => row.focusedMinutes)).toEqual([100, 100, 50]);
    expect(board.rows.some((row) => row.displayName === "Opted Out")).toBe(false);
  });
});

maybeDescribe("focus groups", () => {
  beforeAll(cleanupFocusTestData);
  afterAll(cleanupFocusTestData);

  it("creates, joins, and enforces the host-leave rule", async () => {
    const host = await makeUser("Host");
    const member = await makeUser("Member");
    const group = await createFocusGroup(prisma, host.id, { name: "Section 3", type: "CLASS" });
    expect(group.inviteCode).toMatch(/^[0-9A-F]{8}$/);
    expect(group.memberCount).toBe(1);
    await expectApiError(joinFocusGroup(prisma, host.id, group.inviteCode), 409);
    const joined = await joinFocusGroup(prisma, member.id, group.inviteCode.toLowerCase());
    expect(joined.memberCount).toBe(2);
    // Group leaderboard: members may read it; outsiders get 403.
    const outsider = await makeUser("Outsider");
    await expectApiError(getLeaderboard(prisma, outsider.id, "WEEKLY", group.id), 403);
    const groupBoard = await getLeaderboard(prisma, host.id, "WEEKLY", group.id);
    expect(groupBoard.rows.every((row) => row.userId !== outsider.id)).toBe(true);
    await expectApiError(leaveFocusGroup(prisma, host.id, group.id), 409);
    const left = await leaveFocusGroup(prisma, member.id, group.id);
    expect(left.ok).toBe(true);
    const hostLeft = await leaveFocusGroup(prisma, host.id, group.id);
    expect(hostLeft.ok).toBe(true);
  });
});
