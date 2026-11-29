import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { loadConfig } from "./config.js";
import { prisma } from "./db.js";
import { buildApp } from "./index.js";
import { hashPassword } from "./services/auth.js";

const hasDb = Boolean(process.env.DATABASE_URL);
const maybeDescribe = hasDb ? describe : describe.skip;

const FLAGGED_EMAIL = "password-change-flagged@example.com";
const FLAGGED_PASSWORD = "flagged-password-123";
const PLAIN_EMAIL = "password-change-plain@example.com";
const PLAIN_PASSWORD = "plain-password-12345";

function cookieFrom(response: { headers: Record<string, unknown> }): string {
  const setCookie = response.headers["set-cookie"];
  const first = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  if (typeof first !== "string") throw new Error("No set-cookie header in response.");
  const sessionCookie = first.split(";")[0];
  if (!sessionCookie) throw new Error("Empty set-cookie header.");
  return sessionCookie;
}

async function login(app: FastifyInstance, email: string, password: string): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { email, password },
  });
  expect(response.statusCode).toBe(200);
  return cookieFrom(response);
}

maybeDescribe("forced password change (Phase 6 API enforcement)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    const config = loadConfig({
      ...process.env,
      NODE_ENV: "test",
      APP_URL: "http://localhost:3001",
      SESSION_SECRET: "dev-only-test-secret-0123456789abcdef",
      COOKIE_SECURE: "false",
    });
    app = await buildApp(config);
    await app.ready();
    await prisma.session.deleteMany();
    await prisma.user.deleteMany({
      where: { email: { in: [FLAGGED_EMAIL, PLAIN_EMAIL] } },
    });
    await prisma.user.create({
      data: {
        email: FLAGGED_EMAIL,
        passwordHash: await hashPassword(FLAGGED_PASSWORD),
        name: "Flagged User",
        role: "STUDENT",
        emailVerified: true,
        mustChangePassword: true,
      },
    });
    await prisma.user.create({
      data: {
        email: PLAIN_EMAIL,
        passwordHash: await hashPassword(PLAIN_PASSWORD),
        name: "Plain User",
        role: "STUDENT",
        emailVerified: true,
        mustChangePassword: false,
      },
    });
  });

  afterAll(async () => {
    await prisma.session.deleteMany();
    await prisma.user.deleteMany({
      where: { email: { in: [FLAGGED_EMAIL, PLAIN_EMAIL] } },
    });
    await app.close();
    await prisma.$disconnect();
  });

  it("blocks other routes for a mustChangePassword user, then unblocks after the change", async () => {
    const cookie = await login(app, FLAGGED_EMAIL, FLAGGED_PASSWORD);

    // /auth/me still works: the client needs it to learn the flag.
    const me = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().mustChangePassword).toBe(true);

    // Any other authenticated route is rejected with the specific code.
    const blocked = await app.inject({
      method: "GET",
      url: "/api/v1/focus/streak/me",
      headers: { cookie },
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe("PASSWORD_CHANGE_REQUIRED");

    // The change itself works without currentPassword (session proves
    // ownership), and the flag clears.
    const changed = await app.inject({
      method: "POST",
      url: "/api/v1/auth/change-password",
      headers: { cookie },
      payload: { newPassword: "flagged-new-password-1" },
    });
    expect(changed.statusCode).toBe(200);

    const meAfter = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie },
    });
    expect(meAfter.statusCode).toBe(200);
    expect(meAfter.json().mustChangePassword).toBe(false);

    const unblocked = await app.inject({
      method: "GET",
      url: "/api/v1/focus/streak/me",
      headers: { cookie },
    });
    expect(unblocked.statusCode).toBe(200);
  });

  it("invalidates other sessions when the password changes", async () => {
    const sessionA = await login(app, PLAIN_EMAIL, PLAIN_PASSWORD);
    const sessionB = await login(app, PLAIN_EMAIL, PLAIN_PASSWORD);
    expect(sessionA).not.toBe(sessionB);

    // Both sessions work before the change.
    for (const cookie of [sessionA, sessionB]) {
      const me = await app.inject({
        method: "GET",
        url: "/api/v1/auth/me",
        headers: { cookie },
      });
      expect(me.statusCode).toBe(200);
    }

    const changed = await app.inject({
      method: "POST",
      url: "/api/v1/auth/change-password",
      headers: { cookie: sessionA },
      payload: { currentPassword: PLAIN_PASSWORD, newPassword: "plain-new-password-12" },
    });
    expect(changed.statusCode).toBe(200);

    // The session that changed the password still works.
    const meA = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: sessionA },
    });
    expect(meA.statusCode).toBe(200);

    // The other session is dead.
    const meB = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: sessionB },
    });
    expect(meB.statusCode).toBe(401);
  });
});
