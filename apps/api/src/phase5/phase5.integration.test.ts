/**
 * Phase 5 HTTP integration tests: group study rooms (create/join/leave,
 * host-only mute/remove, chat limits, shared timer, SSE) and game scores
 * (validation, rate limit, zero focus minutes, leaderboard).
 *
 * Skipped when DATABASE_URL is unset, like the Phase 1–4 suites. The SSE
 * test opens a real HTTP connection (app.listen on an ephemeral port)
 * because app.inject cannot hold a streaming response open.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eatDayKey } from "@lomi-study/shared";
import { loadConfig } from "../config.js";
import { prisma } from "../db.js";
import { buildApp } from "../index.js";

const hasDb = Boolean(process.env.DATABASE_URL);
const maybeDescribe = hasDb ? describe : describe.skip;

const STUDENT_EMAIL = "phase5-student@example.com";
const SECOND_EMAIL = "phase5-second@example.com";
const THIRD_EMAIL = "phase5-third@example.com";
const FOURTH_EMAIL = "phase5-fourth@example.com";
const PASSWORD = "phase5-student-pass-123";

type Role = "student" | "second" | "third" | "fourth";

const CREDENTIALS: Record<Role, { email: string; password: string }> = {
  student: { email: STUDENT_EMAIL, password: PASSWORD },
  second: { email: SECOND_EMAIL, password: PASSWORD },
  third: { email: THIRD_EMAIL, password: PASSWORD },
  fourth: { email: FOURTH_EMAIL, password: PASSWORD },
};

const ALL_EMAILS = Object.values(CREDENTIALS).map((entry) => entry.email);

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
    where: { email: { in: ALL_EMAILS } },
    select: { id: true },
  });
  const ids = users.map((user) => user.id);
  if (ids.length > 0) {
    // StudyRoom.hostId is RESTRICT (unlike the cascade relations), so
    // hosted rooms go first, then the users (cascade takes the rest).
    await prisma.studyRoom.deleteMany({ where: { hostId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
}

maybeDescribe("Phase 5: rooms + game scores", () => {
  let app: FastifyInstance;
  let baseUrl = "";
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
      SESSION_SECRET: "phase5-test-session-secret-long-enough",
      COOKIE_SECURE: "false",
    });
    app = await buildApp(config);
    await app.ready();
    await app.listen({ port: 0, host: "127.0.0.1" });
    const address = app.server.address();
    if (!address || typeof address === "string") throw new Error("No listen address.");
    baseUrl = `http://127.0.0.1:${address.port}`;
    await cleanup();
    for (const [role, { email }] of Object.entries(CREDENTIALS) as Array<
      [Role, { email: string }]
    >) {
      const register = await app.inject({
        method: "POST",
        url: "/api/v1/auth/register",
        payload: { email, password: PASSWORD, name: `Phase5 ${role}` },
      });
      expect(register.statusCode).toBe(201);
      await login(role);
    }
  });

  afterAll(async () => {
    await cleanup();
    await app.close();
    await prisma.$disconnect();
  });

  it("runs the full rooms flow over HTTP, including SSE", async () => {
    // Create + join.
    const created = await authed("student", "POST", "/api/v1/rooms", { name: "Discrete Group" });
    expect(created.statusCode).toBe(201);
    const room = created.json() as { id: string; inviteCode: string; hostId: string };
    expect(room.inviteCode).toMatch(/^[0-9A-F]{8}$/);
    const badJoin = await authed("second", "POST", "/api/v1/rooms/join", {
      inviteCode: "NOPE1234",
    });
    expect(badJoin.statusCode).toBe(404);
    const joined = await authed("second", "POST", "/api/v1/rooms/join", {
      inviteCode: room.inviteCode.toLowerCase(),
    });
    expect(joined.statusCode).toBe(200);
    expect((joined.json() as { memberCount: number }).memberCount).toBe(2);
    const joinAgain = await authed("second", "POST", "/api/v1/rooms/join", {
      inviteCode: room.inviteCode,
    });
    expect(joinAgain.statusCode).toBe(409);

    // Detail shows members + presence (nobody on SSE yet: all offline).
    const detail = await authed("student", "GET", `/api/v1/rooms/${room.id}`);
    expect(detail.statusCode).toBe(200);
    const detailBody = detail.json() as {
      members: Array<{ userId: string }>;
      presence: { members: Array<{ online: boolean }> };
    };
    expect(detailBody.members).toHaveLength(2);
    expect(detailBody.presence.members).toHaveLength(2);
    expect(detailBody.presence.members.every((member) => member.online === false)).toBe(true);

    // Non-members get 404, never 403.
    expect((await authed("fourth", "GET", `/api/v1/rooms/${room.id}`)).statusCode).toBe(404);
    expect(
      (
        await authed("fourth", "POST", `/api/v1/rooms/${room.id}/messages`, {
          body: "hello?",
        })
      ).statusCode,
    ).toBe(404);

    // Chat: two messages, newest last; 501 chars is 422.
    const first = await authed("student", "POST", `/api/v1/rooms/${room.id}/messages`, {
      body: "Hello room",
    });
    expect(first.statusCode).toBe(201);
    const secondMsg = await authed("second", "POST", `/api/v1/rooms/${room.id}/messages`, {
      body: "Hi",
    });
    expect(secondMsg.statusCode).toBe(201);
    const tooLong = await authed("student", "POST", `/api/v1/rooms/${room.id}/messages`, {
      body: "x".repeat(501),
    });
    expect(tooLong.statusCode).toBe(422);
    const listed = await authed("student", "GET", `/api/v1/rooms/${room.id}/messages?limit=50`);
    expect(listed.statusCode).toBe(200);
    const listedBody = listed.json() as {
      messages: Array<{ body: string }>;
      total: number;
    };
    expect(listedBody.total).toBe(2);
    expect(listedBody.messages.map((message) => message.body)).toEqual(["Hello room", "Hi"]);

    // A member's deck shows up in the room's shared listing (by id only).
    const deck = await authed("student", "POST", "/api/v1/decks", {
      name: "Discrete Ch.1",
      tags: [],
    });
    expect(deck.statusCode).toBe(201);
    const deckId = (deck.json() as { id: string }).id;
    const shared = await authed("second", "GET", `/api/v1/rooms/${room.id}/decks`);
    expect(shared.statusCode).toBe(200);
    const sharedBody = shared.json() as { decks: Array<{ id: string }>; notes: unknown[] };
    expect(sharedBody.decks.map((entry) => entry.id)).toContain(deckId);
    expect(sharedBody.notes).toEqual([]);

    // Timer: idle at first; non-host start is 403; host starts.
    const idle = await authed("student", "GET", `/api/v1/rooms/${room.id}/timer`);
    expect(idle.statusCode).toBe(200);
    expect(idle.json()).toMatchObject({ state: "IDLE", remainingSeconds: null });
    const thirdJoined = await authed("third", "POST", "/api/v1/rooms/join", {
      inviteCode: room.inviteCode,
    });
    expect(thirdJoined.statusCode).toBe(200);
    const thirdStart = await authed("third", "POST", `/api/v1/rooms/${room.id}/timer/start`, {
      kind: "FOCUS",
      durationMinutes: 25,
      cycle: 1,
    });
    expect(thirdStart.statusCode).toBe(403);
    const started = await authed("student", "POST", `/api/v1/rooms/${room.id}/timer/start`, {
      kind: "FOCUS",
      durationMinutes: 25,
      cycle: 1,
    });
    expect(started.statusCode).toBe(200);
    const startedBody = started.json() as { state: string; remainingSeconds: number };
    expect(startedBody.state).toBe("FOCUS");
    expect(startedBody.remainingSeconds).toBeGreaterThan(1400);
    expect(startedBody.remainingSeconds).toBeLessThanOrEqual(1500);
    const startAgain = await authed("student", "POST", `/api/v1/rooms/${room.id}/timer/start`, {
      kind: "FOCUS",
      durationMinutes: 25,
      cycle: 1,
    });
    expect(startAgain.statusCode).toBe(409);

    // Two sequential GETs agree (same endsAt; remaining within 1 second).
    const readA = await authed("student", "GET", `/api/v1/rooms/${room.id}/timer`);
    const readB = await authed("second", "GET", `/api/v1/rooms/${room.id}/timer`);
    const timerA = readA.json() as { state: string; remainingSeconds: number; endsAt: string };
    const timerB = readB.json() as { state: string; remainingSeconds: number; endsAt: string };
    expect(timerA.state).toBe("FOCUS");
    expect(timerB.state).toBe("FOCUS");
    expect(timerA.endsAt).toBe(timerB.endsAt);
    expect(Math.abs(timerA.remainingSeconds - timerB.remainingSeconds)).toBeLessThanOrEqual(1);

    // SSE: open the stream, then pause the timer and have a fourth member
    // join while it is open — the stream must carry the snapshot (with
    // the FOCUS timer + presence) and live timer + presence events.
    const controller = new AbortController();
    const sseResponse = await fetch(`${baseUrl}/api/v1/rooms/${room.id}/events`, {
      headers: { cookie: cookies.student ?? "" },
      signal: controller.signal,
    });
    expect(sseResponse.status).toBe(200);
    expect(sseResponse.headers.get("content-type")).toContain("text/event-stream");
    const reader = sseResponse.body?.getReader();
    if (!reader) throw new Error("SSE response has no body reader.");
    const decoder = new TextDecoder();
    let sseText = "";
    const readLoop = (async () => {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          sseText += decoder.decode(value, { stream: true });
          if (
            sseText.includes("event: snapshot") &&
            sseText.includes("event: timer") &&
            sseText.includes("event: presence")
          ) {
            break;
          }
        }
      } catch {
        // Aborted below once the expected events arrived (or on timeout).
      }
    })();
    // Give the stream a moment to deliver the snapshot, then trigger
    // the two live events from other calls.
    await new Promise((resolve) => setTimeout(resolve, 500));
    const paused = await authed("student", "POST", `/api/v1/rooms/${room.id}/timer/pause`);
    expect(paused.statusCode).toBe(200);
    expect((paused.json() as { paused: boolean }).paused).toBe(true);
    const fourthJoined = await authed("fourth", "POST", "/api/v1/rooms/join", {
      inviteCode: room.inviteCode,
    });
    expect(fourthJoined.statusCode).toBe(200);
    const sseTimeout = setTimeout(() => controller.abort(), 10_000);
    await readLoop;
    clearTimeout(sseTimeout);
    controller.abort();
    expect(sseText).toContain("event: snapshot");
    expect(sseText).toContain('"state":"FOCUS"');
    expect(sseText).toContain("event: timer");
    expect(sseText).toContain('"paused":true');
    expect(sseText).toContain("event: presence");

    // Paused remaining time is frozen: two GETs agree exactly.
    const pausedA = await authed("student", "GET", `/api/v1/rooms/${room.id}/timer`);
    const pausedB = await authed("second", "GET", `/api/v1/rooms/${room.id}/timer`);
    expect((pausedA.json() as { remainingSeconds: number }).remainingSeconds).toBe(
      (pausedB.json() as { remainingSeconds: number }).remainingSeconds,
    );
    const resumed = await authed("student", "POST", `/api/v1/rooms/${room.id}/timer/resume`);
    expect(resumed.statusCode).toBe(200);
    expect((resumed.json() as { paused: boolean }).paused).toBe(false);
    const resumeAgain = await authed("student", "POST", `/api/v1/rooms/${room.id}/timer/resume`);
    expect(resumeAgain.statusCode).toBe(409);
    const stopped = await authed("student", "POST", `/api/v1/rooms/${room.id}/timer/stop`);
    expect(stopped.statusCode).toBe(200);
    expect(stopped.json()).toMatchObject({ state: "IDLE", remainingSeconds: null });
    const pauseIdle = await authed("student", "POST", `/api/v1/rooms/${room.id}/timer/pause`);
    expect(pauseIdle.statusCode).toBe(409);

    // Report: the host flags the second member's message.
    const report = await authed("student", "POST", `/api/v1/rooms/${room.id}/report`, {
      messageId: (secondMsg.json() as { id: string }).id,
      reason: "spam",
    });
    expect(report.statusCode).toBe(200);
    expect((report.json() as { flagged: boolean }).flagged).toBe(true);
    const reportAudit = await prisma.auditLog.count({
      where: { action: "room.message_report", entityId: (secondMsg.json() as { id: string }).id },
    });
    expect(reportAudit).toBe(1);

    // Host-only mute/remove: non-host attempts are 403.
    const secondUser = await prisma.user.findUnique({ where: { email: SECOND_EMAIL } });
    if (!secondUser) throw new Error("Second user missing.");
    const thirdMuteReal = await authed(
      "third",
      "POST",
      `/api/v1/rooms/${room.id}/members/${secondUser.id}/mute`,
      { durationMinutes: 60 },
    );
    expect(thirdMuteReal.statusCode).toBe(403);
    const thirdRemove = await authed(
      "third",
      "POST",
      `/api/v1/rooms/${room.id}/members/${secondUser.id}/remove`,
    );
    expect(thirdRemove.statusCode).toBe(403);
    const muted = await authed(
      "student",
      "POST",
      `/api/v1/rooms/${room.id}/members/${secondUser.id}/mute`,
      { durationMinutes: 60 },
    );
    expect(muted.statusCode).toBe(200);
    expect((muted.json() as { mutedUntil: string | null }).mutedUntil).not.toBeNull();
    // The room detail (and the SSE presence entries) carry the mute,
    // so connected clients learn about it without rejoining.
    const detailMuted = await authed("student", "GET", `/api/v1/rooms/${room.id}`);
    const mutedMember = (
      detailMuted.json() as { members: Array<{ userId: string; mutedUntil: string | null }> }
    ).members.find((member) => member.userId === secondUser.id);
    expect(mutedMember?.mutedUntil).not.toBeNull();
    const mutedSend = await authed("second", "POST", `/api/v1/rooms/${room.id}/messages`, {
      body: "I am muted",
    });
    expect(mutedSend.statusCode).toBe(403);
    // Unmute: a non-host attempt is 403; the host clears the mute and
    // the member can send again (mutedUntil back to null).
    const thirdUnmute = await authed(
      "third",
      "POST",
      `/api/v1/rooms/${room.id}/members/${secondUser.id}/unmute`,
    );
    expect(thirdUnmute.statusCode).toBe(403);
    const unmuted = await authed(
      "student",
      "POST",
      `/api/v1/rooms/${room.id}/members/${secondUser.id}/unmute`,
    );
    expect(unmuted.statusCode).toBe(200);
    expect((unmuted.json() as { mutedUntil: string | null }).mutedUntil).toBeNull();
    const detailUnmuted = await authed("student", "GET", `/api/v1/rooms/${room.id}`);
    const unmutedMember = (
      detailUnmuted.json() as { members: Array<{ userId: string; mutedUntil: string | null }> }
    ).members.find((member) => member.userId === secondUser.id);
    expect(unmutedMember?.mutedUntil).toBeNull();
    const afterUnmute = await authed("second", "POST", `/api/v1/rooms/${room.id}/messages`, {
      body: "I am back",
    });
    expect(afterUnmute.statusCode).toBe(201);
    const removed = await authed(
      "student",
      "POST",
      `/api/v1/rooms/${room.id}/members/${secondUser.id}/remove`,
    );
    expect(removed.statusCode).toBe(200);
    expect((await authed("second", "GET", `/api/v1/rooms/${room.id}`)).statusCode).toBe(404);

    // Leaves: members leave, then the sole host leaving deletes the room.
    const fourthLeave = await authed("fourth", "POST", `/api/v1/rooms/${room.id}/leave`);
    expect(fourthLeave.statusCode).toBe(200);
    const thirdLeave = await authed("third", "POST", `/api/v1/rooms/${room.id}/leave`);
    expect(thirdLeave.statusCode).toBe(200);
    const hostLeave = await authed("student", "POST", `/api/v1/rooms/${room.id}/leave`);
    expect(hostLeave.statusCode).toBe(200);
    expect((await authed("student", "GET", `/api/v1/rooms/${room.id}`)).statusCode).toBe(404);
    const myRooms = await authed("student", "GET", "/api/v1/rooms/me");
    expect((myRooms.json() as { total: number }).total).toBe(0);

    // Chat rate limit: a fresh room, 10 messages pass, the 11th is 429.
    const rateRoom = await authed("student", "POST", "/api/v1/rooms", { name: "Rate Room" });
    expect(rateRoom.statusCode).toBe(201);
    const rateRoomId = (rateRoom.json() as { id: string }).id;
    for (let i = 1; i <= 10; i += 1) {
      const sent = await authed("student", "POST", `/api/v1/rooms/${rateRoomId}/messages`, {
        body: `message ${i}`,
      });
      expect(sent.statusCode).toBe(201);
    }
    const eleventh = await authed("student", "POST", `/api/v1/rooms/${rateRoomId}/messages`, {
      body: "message 11",
    });
    expect(eleventh.statusCode).toBe(429);
  });

  it("validates game scores, keeps them off the focus streak, and orders the leaderboard", async () => {
    // Leaderboard profiles: student + second named, fourth anonymous.
    for (const [role, displayName, anonymous] of [
      ["student", "Phase5 Student", false],
      ["second", "Phase5 Second", false],
      ["fourth", "Phase5 Fourth", true],
    ] as const) {
      const profile = await authed(role, "PUT", "/api/v1/focus/profile", {
        displayName,
        optIn: true,
        anonymous,
      });
      expect(profile.statusCode).toBe(200);
    }

    // Baseline: a real 30-minute focus session for the student.
    const student = await prisma.user.findUnique({ where: { email: STUDENT_EMAIL } });
    if (!student) throw new Error("Student user missing.");
    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000);
    const seeded = await prisma.focusSession.create({
      data: {
        userId: student.id,
        kind: "FOCUS",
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
    const sessionDay = eatDayKey(thirtyMinutesAgo);
    const streakBefore = await authed("student", "GET", "/api/v1/focus/streak/me");
    const streakBeforeBody = streakBefore.json() as {
      currentStreak: number;
      days: Array<{ date: string; focusedMinutes: number }>;
    };
    expect(streakBeforeBody.currentStreak).toBe(1);
    expect(streakBeforeBody.days.find((day) => day.date === sessionDay)?.focusedMinutes).toBe(30);
    const boardBefore = await authed("student", "GET", "/api/v1/focus/leaderboard?period=weekly");
    const boardBeforeRows = (
      boardBefore.json() as { rows: Array<{ displayName: string; focusedMinutes: number }> }
    ).rows.filter((row) => row.displayName === "Phase5 Student");
    expect(boardBeforeRows).toHaveLength(1);
    expect(boardBeforeRows[0]?.focusedMinutes).toBe(30);

    // Validation: unknown game -> 400, over-max -> 422, bad duration -> 422.
    const badGame = await authed("student", "POST", "/api/v1/games/scores", {
      game: "CHESS",
      score: 10,
      durationSeconds: 60,
    });
    expect(badGame.statusCode).toBe(400);
    const overMax = await authed("student", "POST", "/api/v1/games/scores", {
      game: "SPEED_QUIZ",
      score: 1001,
      durationSeconds: 300,
    });
    expect(overMax.statusCode).toBe(422);
    const badDuration = await authed("student", "POST", "/api/v1/games/scores", {
      game: "SPEED_QUIZ",
      score: 10,
      durationSeconds: 3601,
    });
    expect(badDuration.statusCode).toBe(422);

    // Valid submissions.
    const studentScore = await authed("student", "POST", "/api/v1/games/scores", {
      game: "SPEED_QUIZ",
      score: 500,
      durationSeconds: 600,
    });
    expect(studentScore.statusCode).toBe(201);
    expect((studentScore.json() as { game: string; score: number }).score).toBe(500);
    const secondScore = await authed("second", "POST", "/api/v1/games/scores", {
      game: "SPEED_QUIZ",
      score: 900,
      durationSeconds: 300,
    });
    expect(secondScore.statusCode).toBe(201);
    const fourthScore = await authed("fourth", "POST", "/api/v1/games/scores", {
      game: "SPEED_QUIZ",
      score: 700,
      durationSeconds: 400,
    });
    expect(fourthScore.statusCode).toBe(201);
    const myScores = await authed("student", "GET", "/api/v1/games/scores/me?game=SPEED_QUIZ");
    expect(myScores.statusCode).toBe(200);
    expect((myScores.json() as { total: number }).total).toBe(1);
    const myMemory = await authed("student", "GET", "/api/v1/games/scores/me?game=MEMORY_MATCH");
    expect((myMemory.json() as { total: number }).total).toBe(0);

    // Idempotent replay: the same user + game + client timestamp is the
    // same submission — a retry after an aborted POST returns the stored
    // row instead of a duplicate (one row, same id, both 201).
    // (One minute ago: safely inside the 24 h / 60 s-skew window the
    // server validates client timestamps against.)
    const replayTimestamp = new Date(Date.now() - 60_000).toISOString();
    const replayPayload = {
      game: "SPEED_QUIZ",
      score: 500,
      durationSeconds: 600,
      clientTimestamp: replayTimestamp,
    };
    const firstSubmit = await authed("student", "POST", "/api/v1/games/scores", replayPayload);
    expect(firstSubmit.statusCode).toBe(201);
    const replay = await authed("student", "POST", "/api/v1/games/scores", replayPayload);
    expect(replay.statusCode).toBe(201);
    expect((replay.json() as { id: string }).id).toBe((firstSubmit.json() as { id: string }).id);
    const replayCount = await prisma.gameScore.count({
      where: {
        userId: student.id,
        game: "SPEED_QUIZ",
        clientTimestamp: new Date(replayTimestamp),
      },
    });
    expect(replayCount).toBe(1);

    // ZERO focus minutes: streak and focus leaderboard are unchanged.
    const streakAfter = await authed("student", "GET", "/api/v1/focus/streak/me");
    const streakAfterBody = streakAfter.json() as {
      currentStreak: number;
      days: Array<{ date: string; focusedMinutes: number }>;
    };
    expect(streakAfterBody.currentStreak).toBe(1);
    expect(streakAfterBody.days.find((day) => day.date === sessionDay)?.focusedMinutes).toBe(30);
    const boardAfter = await authed("student", "GET", "/api/v1/focus/leaderboard?period=weekly");
    const boardAfterRows = (
      boardAfter.json() as { rows: Array<{ displayName: string; focusedMinutes: number }> }
    ).rows.filter((row) => row.displayName === "Phase5 Student");
    expect(boardAfterRows).toHaveLength(1);
    expect(boardAfterRows[0]?.focusedMinutes).toBe(30);
    const completedSessions = await prisma.focusSession.count({
      where: { userId: student.id, status: "COMPLETED" },
    });
    expect(completedSessions).toBe(1);

    // Game leaderboard: best score per user, highest first; the
    // anonymous row shows "Anonymous" with no userId.
    const gameBoard = await authed("student", "GET", "/api/v1/games/leaderboard?game=SPEED_QUIZ");
    expect(gameBoard.statusCode).toBe(200);
    const gameRows = (
      gameBoard.json() as {
        rows: Array<{
          rank: number;
          displayName: string;
          score: number;
          anonymous: boolean;
          userId?: string;
        }>;
      }
    ).rows;
    expect(gameRows.map((row) => [row.displayName, row.score])).toEqual([
      ["Phase5 Second", 900],
      ["Anonymous", 700],
      ["Phase5 Student", 500],
    ]);
    expect(gameRows.map((row) => row.rank)).toEqual([1, 2, 3]);
    expect(gameRows[1]?.anonymous).toBe(true);
    expect(gameRows[1]).not.toHaveProperty("userId");
    expect(gameRows[0]?.userId).toBeTruthy();

    // Score rate limit: 20 submissions pass, the 21st is 429.
    for (let i = 1; i <= 20; i += 1) {
      const submitted = await authed("third", "POST", "/api/v1/games/scores", {
        game: "MEMORY_MATCH",
        score: 10,
        durationSeconds: 60,
      });
      expect(submitted.statusCode).toBe(201);
    }
    const twentyFirst = await authed("third", "POST", "/api/v1/games/scores", {
      game: "MEMORY_MATCH",
      score: 10,
      durationSeconds: 60,
    });
    expect(twentyFirst.statusCode).toBe(429);
  });
});
