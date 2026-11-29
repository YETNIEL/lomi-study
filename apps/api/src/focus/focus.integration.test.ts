/**
 * Focus Suite HTTP flow test (Phase 2): register → login → start →
 * complete → streak → leaderboard → abandon, plus pause/resume math,
 * settings, profile, groups and the admin recompute endpoint.
 *
 * Skipped when DATABASE_URL is unset, like the Phase 1 integration suite.
 * One user completes a real 30-minute session seeded directly in the
 * database (startedAt 30 minutes ago) because the API has no backdated
 * start — the HTTP complete call itself is exercised end to end.
 *
 * Parallel-suite note: the Phase 1 integration file wipes ALL sessions in
 * its beforeAll/afterAll, and vitest runs test files in parallel workers
 * against the same dev database. An authenticated call here therefore
 * retries once after a fresh login when it gets a 401, so a wipe landing
 * mid-file cannot fail the suite. The retry is test-only scaffolding; the
 * API itself is unchanged.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eatDayKey } from "@lomi-study/shared";
import { loadConfig } from "../config.js";
import { prisma } from "../db.js";
import { buildApp } from "../index.js";
import { hashPassword } from "../services/auth.js";

const hasDb = Boolean(process.env.DATABASE_URL);
const maybeDescribe = hasDb ? describe : describe.skip;

const ADMIN_EMAIL = "focus-http-admin@example.com";
const ADMIN_PASSWORD = "focus-http-admin-pass-123";
const STUDENT_EMAIL = "focus-http-student@example.com";
const STUDENT_PASSWORD = "focus-http-student-pass-123";
const SECOND_EMAIL = "focus-http-second@example.com";

type Role = "student" | "second" | "admin";

const CREDENTIALS: Record<Role, { email: string; password: string }> = {
  student: { email: STUDENT_EMAIL, password: STUDENT_PASSWORD },
  second: { email: SECOND_EMAIL, password: STUDENT_PASSWORD },
  admin: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
};

function cookieFrom(response: { headers: Record<string, unknown> }): string {
  const setCookie = response.headers["set-cookie"];
  const first = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  if (typeof first !== "string") throw new Error("No set-cookie header in response.");
  const sessionCookie = first.split(";")[0];
  if (!sessionCookie) throw new Error("Empty set-cookie header.");
  return sessionCookie;
}

async function cleanup(): Promise<void> {
  const users = await prisma.user.findMany({
    where: { email: { in: [ADMIN_EMAIL, STUDENT_EMAIL, SECOND_EMAIL] } },
    select: { id: true },
  });
  const ids = users.map((user) => user.id);
  if (ids.length > 0) {
    await prisma.focusGroup.deleteMany({ where: { createdById: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
}

maybeDescribe("HTTP focus flow (register → start → complete → streak → leaderboard)", () => {
  let app: FastifyInstance;
  const cookies: Partial<Record<Role, string>> = {};

  async function login(role: Role): Promise<string> {
    const { email, password } = CREDENTIALS[role];
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email, password },
    });
    expect(response.statusCode).toBe(200);
    const cookie = cookieFrom(response);
    cookies[role] = cookie;
    return cookie;
  }

  /**
   * Authenticated inject with one re-login retry on 401 (see the
   * parallel-suite note at the top of this file).
   */
  async function authed(
    role: Role,
    method: "GET" | "POST" | "PUT",
    url: string,
    payload?: Record<string, unknown>,
  ) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const cookie = cookies[role] ?? (await login(role));
      const response = await app.inject({
        method,
        url,
        headers: { cookie },
        ...(payload !== undefined ? { payload } : {}),
      });
      if (response.statusCode !== 401 || attempt === 1) return response;
      cookies[role] = undefined;
    }
    throw new Error("Authenticated request failed after a re-login retry.");
  }

  beforeAll(async () => {
    const config = loadConfig({
      ...process.env,
      NODE_ENV: "test",
      DATABASE_URL: process.env.DATABASE_URL ?? "",
      APP_URL: "http://localhost:3001",
      SESSION_SECRET: "focus-http-test-session-secret-long-enough",
      COOKIE_SECURE: "false",
    });
    app = await buildApp(config);
    await app.ready();
    await cleanup();
    await prisma.user.create({
      data: {
        email: ADMIN_EMAIL,
        passwordHash: await hashPassword(ADMIN_PASSWORD),
        name: "Focus HTTP Admin",
        role: "ADMIN",
        emailVerified: true,
        mustChangePassword: false,
      },
    });
  });

  afterAll(async () => {
    await cleanup();
    await app.close();
    await prisma.$disconnect();
  });

  it("runs the full focus flow over HTTP", async () => {
    const register = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email: STUDENT_EMAIL, password: STUDENT_PASSWORD, name: "Focus Student" },
    });
    expect(register.statusCode).toBe(201);
    await login("student");
    const secondRegister = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email: SECOND_EMAIL, password: STUDENT_PASSWORD, name: "Focus Second" },
    });
    expect(secondRegister.statusCode).toBe(201);
    await login("second");
    await login("admin");

    // Unauthenticated focus calls are 401.
    expect((await app.inject({ method: "GET", url: "/api/v1/focus/streak/me" })).statusCode).toBe(
      401,
    );

    // Settings: defaults, then a custom set; invalid values are 400.
    const defaults = await authed("student", "GET", "/api/v1/focus/settings");
    expect(defaults.statusCode).toBe(200);
    expect(defaults.json()).toEqual({
      focusMinutes: 25,
      shortBreakMinutes: 5,
      longBreakMinutes: 15,
      cyclesBeforeLongBreak: 4,
      streakThresholdMinutes: 25,
    });
    const badSettings = await authed("student", "PUT", "/api/v1/focus/settings", {
      focusMinutes: 0,
      shortBreakMinutes: 5,
      longBreakMinutes: 15,
      cyclesBeforeLongBreak: 4,
      streakThresholdMinutes: 25,
    });
    expect(badSettings.statusCode).toBe(400);
    const updatedSettings = await authed("student", "PUT", "/api/v1/focus/settings", {
      focusMinutes: 50,
      shortBreakMinutes: 10,
      longBreakMinutes: 30,
      cyclesBeforeLongBreak: 3,
      streakThresholdMinutes: 25,
    });
    expect(updatedSettings.statusCode).toBe(200);
    expect((updatedSettings.json() as { focusMinutes: number }).focusMinutes).toBe(50);

    // Opt in to the leaderboard under a display name.
    const profile = await authed("student", "PUT", "/api/v1/focus/profile", {
      displayName: "Focus Student",
      optIn: true,
      anonymous: false,
    });
    expect(profile.statusCode).toBe(200);
    expect(profile.json()).toEqual({
      displayName: "Focus Student",
      optIn: true,
      anonymous: false,
    });

    // Start a session; a second start while ACTIVE is 409.
    const start = await authed("student", "POST", "/api/v1/focus/sessions/start", {
      kind: "FOCUS",
      taskLabel: "Discrete Math",
      plannedMinutes: 25,
    });
    expect(start.statusCode).toBe(201);
    const session = start.json() as { id: string; status: string };
    expect(session.status).toBe("ACTIVE");
    const secondStart = await authed("student", "POST", "/api/v1/focus/sessions/start", {
      plannedMinutes: 25,
    });
    expect(secondStart.statusCode).toBe(409);

    // Pause, double-pause 409, resume, then complete (a few seconds in).
    const pause = await authed("student", "POST", `/api/v1/focus/sessions/${session.id}/pause`);
    expect(pause.statusCode).toBe(200);
    expect((pause.json() as { pausedAt: string | null }).pausedAt).not.toBeNull();
    const pauseAgain = await authed(
      "student",
      "POST",
      `/api/v1/focus/sessions/${session.id}/pause`,
    );
    expect(pauseAgain.statusCode).toBe(409);
    const resume = await authed("student", "POST", `/api/v1/focus/sessions/${session.id}/resume`);
    expect(resume.statusCode).toBe(200);
    expect((resume.json() as { pausedAt: string | null }).pausedAt).toBeNull();
    const complete = await authed(
      "student",
      "POST",
      `/api/v1/focus/sessions/${session.id}/complete`,
      {},
    );
    expect(complete.statusCode).toBe(200);
    expect((complete.json() as { status: string }).status).toBe("COMPLETED");
    expect((complete.json() as { focusedMinutes: number }).focusedMinutes).toBe(0);

    // A 30-minute session seeded 30 minutes ago: completing it over HTTP
    // credits 30 minutes and counts the day towards the streak.
    const student = await prisma.user.findUnique({ where: { email: STUDENT_EMAIL } });
    if (!student) throw new Error("Student user missing.");
    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000);
    const seeded = await prisma.focusSession.create({
      data: {
        userId: student.id,
        kind: "FOCUS",
        taskLabel: "Probability",
        plannedMinutes: 25,
        startedAt: thirtyMinutesAgo,
      },
    });
    const completeSeeded = await authed(
      "student",
      "POST",
      `/api/v1/focus/sessions/${seeded.id}/complete`,
      {},
    );
    expect(completeSeeded.statusCode).toBe(200);
    expect((completeSeeded.json() as { focusedMinutes: number }).focusedMinutes).toBe(30);

    // Paused seconds are excluded: 40 elapsed minutes, 10 paused.
    const fortyMinutesAgo = new Date(Date.now() - 40 * 60 * 1000);
    const pausedSeed = await prisma.focusSession.create({
      data: {
        userId: student.id,
        kind: "FOCUS",
        plannedMinutes: 30,
        startedAt: fortyMinutesAgo,
        pausedSeconds: 600,
      },
    });
    const completePaused = await authed(
      "student",
      "POST",
      `/api/v1/focus/sessions/${pausedSeed.id}/complete`,
      {},
    );
    expect(completePaused.statusCode).toBe(200);
    expect((completePaused.json() as { focusedMinutes: number }).focusedMinutes).toBe(30);

    // Streak: the two seeded sessions (30 + 30 minutes) credit to the
    // EAT day they started on. That is usually today, but a run in the
    // first 30–40 minutes after EAT midnight seeds them on yesterday —
    // so assert against that day in the `days` array, not against
    // `todayMinutes`. (A streak ending yesterday still counts as 1, so
    // currentStreak is stable either way.)
    const streak = await authed("student", "GET", "/api/v1/focus/streak/me");
    expect(streak.statusCode).toBe(200);
    const streakBody = streak.json() as {
      todayMinutes: number;
      countedToday: boolean;
      currentStreak: number;
      days: Array<{ date: string; focusedMinutes: number; counted: boolean }>;
    };
    const sessionDay = eatDayKey(thirtyMinutesAgo);
    const dayEntry = streakBody.days.find((day) => day.date === sessionDay);
    expect(dayEntry?.focusedMinutes).toBe(60);
    expect(dayEntry?.counted).toBe(true);
    expect(streakBody.currentStreak).toBe(1);

    // Leaderboard shows the opted-in student; the second user opted out.
    // (The dev database is shared, so filter to this test's student.)
    const board = await authed("student", "GET", "/api/v1/focus/leaderboard?period=weekly");
    expect(board.statusCode).toBe(200);
    const boardBody = board.json() as {
      period: string;
      rows: Array<{ displayName: string; focusedMinutes: number }>;
    };
    expect(boardBody.period).toBe("WEEKLY");
    const rows = boardBody.rows.filter((row) => row.displayName === "Focus Student");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.displayName).toBe("Focus Student");
    expect(rows[0]?.focusedMinutes).toBe(60);

    // Abandon path: start, abandon, then the session list shows all four.
    const startAgain = await authed("student", "POST", "/api/v1/focus/sessions/start", {
      plannedMinutes: 25,
    });
    expect(startAgain.statusCode).toBe(201);
    const toAbandon = startAgain.json() as { id: string };
    const abandoned = await authed(
      "student",
      "POST",
      `/api/v1/focus/sessions/${toAbandon.id}/abandon`,
    );
    expect(abandoned.statusCode).toBe(200);
    expect((abandoned.json() as { status: string }).status).toBe("ABANDONED");
    expect((abandoned.json() as { focusedMinutes: number }).focusedMinutes).toBe(0);
    const mySessions = await authed("student", "GET", "/api/v1/focus/sessions/me?limit=20");
    expect(mySessions.statusCode).toBe(200);
    expect((mySessions.json() as { sessions: unknown[] }).sessions.length).toBe(4);

    // Groups: create, join, host cannot leave while members remain.
    const created = await authed("student", "POST", "/api/v1/focus/groups", {
      name: "Section 3",
      type: "CLASS",
    });
    expect(created.statusCode).toBe(201);
    const group = created.json() as { id: string; inviteCode: string };
    expect(group.inviteCode).toMatch(/^[0-9A-F]{8}$/);
    const joined = await authed("second", "POST", "/api/v1/focus/groups/join", {
      inviteCode: group.inviteCode,
    });
    expect(joined.statusCode).toBe(200);
    const hostLeave = await authed("student", "POST", `/api/v1/focus/groups/${group.id}/leave`);
    expect(hostLeave.statusCode).toBe(409);
    const memberLeave = await authed("second", "POST", `/api/v1/focus/groups/${group.id}/leave`);
    expect(memberLeave.statusCode).toBe(200);
    const myGroups = await authed("student", "GET", "/api/v1/focus/groups/me");
    expect(myGroups.statusCode).toBe(200);
    expect(
      (myGroups.json() as { groups: Array<{ memberCount: number }> }).groups[0]?.memberCount,
    ).toBe(1);

    // Leaderboard recompute is admin-only.
    const recomputeAsStudent = await authed(
      "student",
      "POST",
      "/api/v1/focus/leaderboard/recompute",
    );
    expect(recomputeAsStudent.statusCode).toBe(403);
    const recompute = await authed("admin", "POST", "/api/v1/focus/leaderboard/recompute");
    expect(recompute.statusCode).toBe(200);
    expect((recompute.json() as { entries: number }).entries).toBeGreaterThan(0);
  });
});
