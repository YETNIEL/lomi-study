/**
 * Phase 3 HTTP integration tests: GPA, announcements (+ PNG/PDF/text
 * renders), flashcards + SM-2 review, notes, import/export, sync
 * push/pull with tombstones, and issuer invites + role enforcement.
 *
 * Skipped when DATABASE_URL is unset, like the Phase 1/2 suites.
 * Uses its own users (phase3-*@example.com) and cleans them up; files
 * run sequentially (fileParallelism: false) against the shared dev DB.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import type { FastifyInstance } from "fastify";
import { loadConfig } from "../config.js";
import { prisma } from "../db.js";
import { buildApp } from "../index.js";
import { templateSeeds } from "../../prisma/seed-data.js";
import { seedTemplates } from "../services/seed.js";
import { hashPassword } from "../services/auth.js";
import { renderAnnouncementPng } from "../announcements/render.js";

if (!process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH && fs.existsSync("/usr/bin/google-chrome")) {
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = "/usr/bin/google-chrome";
}

function pngDimensions(buffer: Buffer): { width: number; height: number } {
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

const hasDb = Boolean(process.env.DATABASE_URL);
const maybeDescribe = hasDb ? describe : describe.skip;

const ADMIN_EMAIL = "phase3-admin@example.com";
const ADMIN_PASSWORD = "phase3-admin-pass-123";
const STUDENT_EMAIL = "phase3-student@example.com";
const STUDENT_PASSWORD = "phase3-student-pass-123";
const SECOND_EMAIL = "phase3-second@example.com";
const ISSUER_EMAIL = "phase3-issuer@example.com";

function cookieFrom(response: { headers: Record<string, unknown> }): string {
  const setCookie = response.headers["set-cookie"];
  const first = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  if (typeof first !== "string") throw new Error("No set-cookie header in response.");
  const sessionCookie = first.split(";")[0];
  if (!sessionCookie) throw new Error("Empty set-cookie header.");
  return sessionCookie;
}

async function cleanup(): Promise<void> {
  await prisma.certificate.deleteMany({
    where: { issuedBy: { email: { in: [ADMIN_EMAIL, ISSUER_EMAIL] } } },
  });
  await prisma.inviteToken.deleteMany({ where: { email: ISSUER_EMAIL } });
  await prisma.session.deleteMany({
    where: { user: { email: { in: [ADMIN_EMAIL, STUDENT_EMAIL, SECOND_EMAIL, ISSUER_EMAIL] } } },
  });
  await prisma.user.deleteMany({
    where: { email: { in: [ADMIN_EMAIL, STUDENT_EMAIL, SECOND_EMAIL, ISSUER_EMAIL] } },
  });
}

maybeDescribe("Phase 3 HTTP (GPA, announcements, flashcards, notes, sync, issuer)", () => {
  let app: FastifyInstance;
  let adminCookie = "";
  let studentCookie = "";
  let secondCookie = "";

  async function login(email: string, password: string): Promise<string> {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email, password },
    });
    expect(response.statusCode).toBe(200);
    return cookieFrom(response);
  }

  beforeAll(async () => {
    const config = loadConfig({
      ...process.env,
      NODE_ENV: "test",
      DATABASE_URL: process.env.DATABASE_URL ?? "",
      APP_URL: "http://localhost:3001",
      SESSION_SECRET: "phase3-test-session-secret-long-enough",
      COOKIE_SECURE: "false",
    });
    app = await buildApp(config);
    await app.ready();
    await cleanup();
    await seedTemplates(prisma, templateSeeds);
    await prisma.user.create({
      data: {
        email: ADMIN_EMAIL,
        passwordHash: await hashPassword(ADMIN_PASSWORD),
        name: "Phase 3 Admin",
        role: "ADMIN",
        emailVerified: true,
        mustChangePassword: true,
      },
    });
    await prisma.user.create({
      data: {
        email: STUDENT_EMAIL,
        passwordHash: await hashPassword(STUDENT_PASSWORD),
        name: "Phase 3 Student",
        role: "STUDENT",
        emailVerified: true,
      },
    });
    await prisma.user.create({
      data: {
        email: SECOND_EMAIL,
        passwordHash: await hashPassword(STUDENT_PASSWORD),
        name: "Phase 3 Second",
        role: "STUDENT",
        emailVerified: true,
      },
    });
    adminCookie = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
    studentCookie = await login(STUDENT_EMAIL, STUDENT_PASSWORD);
    secondCookie = await login(SECOND_EMAIL, STUDENT_PASSWORD);
    // Phase 6: the test admin is flagged mustChangePassword, so the
    // first-login password change must happen before any admin route
    // works (the API enforces the flag). The current session stays valid.
    const changed = await app.inject({
      method: "POST",
      url: "/api/v1/auth/change-password",
      headers: { cookie: adminCookie },
      payload: { newPassword: "phase3-new-admin-password" },
    });
    if (changed.statusCode !== 200) {
      throw new Error(`admin first-login password change failed: ${changed.body}`);
    }
  });

  afterAll(async () => {
    await cleanup();
    await app.close();
    await prisma.$disconnect();
  });

  it("GPA: profile auto-creates with the UNVERIFIED label; other scales are 422", async () => {
    const profile = await app.inject({
      method: "GET",
      url: "/api/v1/gpa/profile",
      headers: { cookie: studentCookie },
    });
    expect(profile.statusCode).toBe(200);
    expect(profile.json().gradingScaleKey).toBe("aastu-placeholder");
    expect(profile.json().gradingScaleLabel).toContain("UNVERIFIED");

    const bad = await app.inject({
      method: "PUT",
      url: "/api/v1/gpa/profile",
      headers: { cookie: studentCookie },
      payload: { gradingScaleKey: "official-aastu" },
    });
    expect(bad.statusCode).toBe(422);

    const ok = await app.inject({
      method: "PUT",
      url: "/api/v1/gpa/profile",
      headers: { cookie: studentCookie },
      payload: { gradingScaleKey: "aastu-placeholder" },
    });
    expect(ok.statusCode).toBe(200);
  });

  it("GPA: ten parallel profile reads for a fresh user all succeed (no P2002 race)", async () => {
    // The GPA page fires profile + courses in parallel and StrictMode
    // double-invokes, so find-then-create raced: the second create hit the
    // unique constraint on userId (P2002 → 500). Upsert must make this safe.
    await prisma.gpaProfile.deleteMany({ where: { user: { email: SECOND_EMAIL } } });
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        app.inject({
          method: "GET",
          url: "/api/v1/gpa/profile",
          headers: { cookie: secondCookie },
        }),
      ),
    );
    for (const res of results) expect(res.statusCode).toBe(200);
    const ids = new Set(results.map((res) => res.json().id as string));
    expect(ids.size).toBe(1);
    await prisma.gpaProfile.deleteMany({ where: { user: { email: SECOND_EMAIL } } });
  });

  it("GPA: 30 parallel getOrCreateProfile calls return one profile (service-level race)", async () => {
    // The inject-level test above passed even with the buggy code because
    // app.inject serialises; the live server reproduced the race twice.
    // Hitting the service directly with real concurrency exercises it.
    const { getOrCreateProfile } = await import("../services/gpa.js");
    const user = await prisma.user.findUnique({ where: { email: SECOND_EMAIL } });
    if (!user) throw new Error("Second user missing.");
    await prisma.gpaProfile.deleteMany({ where: { userId: user.id } });
    const profiles = await Promise.all(
      Array.from({ length: 30 }, () => getOrCreateProfile(prisma, user.id)),
    );
    expect(new Set(profiles.map((p) => p.id)).size).toBe(1);
    await prisma.gpaProfile.deleteMany({ where: { userId: user.id } });
  });

  it("GPA: courses CRUD, semester filter, calculate and target solver", async () => {
    const mk = async (payload: Record<string, unknown>) =>
      app.inject({
        method: "POST",
        url: "/api/v1/gpa/courses",
        headers: { cookie: studentCookie },
        payload,
      });
    const a = await mk({
      name: "Discrete Maths",
      code: "DM101",
      creditHours: 3,
      grade: "A",
      semester: "Y2S1",
    });
    expect(a.statusCode).toBe(201);
    const b = await mk({ name: "Programming", creditHours: 4, grade: "B", semester: "Y2S1" });
    expect(b.statusCode).toBe(201);
    const c = await mk({ name: "History", creditHours: 2, grade: "C", semester: "Y2S1" });
    expect(c.statusCode).toBe(201);
    const planned = await mk({
      name: "Databases",
      creditHours: 3,
      grade: "A",
      semester: "Y2S2",
      isPlanned: true,
    });
    expect(planned.statusCode).toBe(201);

    const list = await app.inject({
      method: "GET",
      url: "/api/v1/gpa/courses?semester=Y2S1",
      headers: { cookie: studentCookie },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().total).toBe(3);

    // Pure calculation over supplied courses: (4*3 + 3*4 + 2*2)/9 = 28/9 = 3.11.
    const calc = await app.inject({
      method: "POST",
      url: "/api/v1/gpa/calculate",
      headers: { cookie: studentCookie },
      payload: {
        courses: [
          { creditHours: 3, grade: "A" },
          { creditHours: 4, grade: "B" },
          { creditHours: 2, grade: "C" },
          { creditHours: 3, grade: null },
        ],
      },
    });
    expect(calc.statusCode).toBe(200);
    expect(calc.json().gpa).toBe(3.11);
    expect(calc.json().totalCredits).toBe(9);
    expect(calc.json().excludedCount).toBe(1);
    expect(calc.json().formula).toBe("GPA = Σ(grade points × credit hours) / Σ(credit hours)");
    expect(calc.json().gradingScaleLabel).toContain("UNVERIFIED");

    // What-if: planned course excluded unless includePlanned.
    const whatIf = await app.inject({
      method: "POST",
      url: "/api/v1/gpa/calculate",
      headers: { cookie: studentCookie },
      payload: {
        courses: [
          { creditHours: 3, grade: "A" },
          { creditHours: 3, grade: "A", isPlanned: true },
        ],
        includePlanned: false,
      },
    });
    expect(whatIf.json().gpa).toBe(4);
    expect(whatIf.json().totalCredits).toBe(3);

    // Target: current 3.0, 30cr, target 3.5, 15cr remaining → required 4.5, infeasible.
    const infeasible = await app.inject({
      method: "POST",
      url: "/api/v1/gpa/target",
      headers: { cookie: studentCookie },
      payload: { currentGpa: 3.0, earnedCredits: 30, targetGpa: 3.5, remainingCredits: 15 },
    });
    expect(infeasible.json()).toEqual(
      expect.objectContaining({ requiredAveragePoints: null, feasible: false }),
    );
    const feasible = await app.inject({
      method: "POST",
      url: "/api/v1/gpa/target",
      headers: { cookie: studentCookie },
      payload: { currentGpa: 3.0, earnedCredits: 30, targetGpa: 3.2, remainingCredits: 30 },
    });
    expect(feasible.json().requiredAveragePoints).toBe(3.4);
    expect(feasible.json().feasible).toBe(true);

    // Invalid inputs rejected.
    const invalid = await app.inject({
      method: "POST",
      url: "/api/v1/gpa/target",
      headers: { cookie: studentCookie },
      payload: { currentGpa: 3.0, earnedCredits: 30, targetGpa: 3.5, remainingCredits: 0 },
    });
    expect(invalid.statusCode).toBe(400);

    // Other user's course is 404 on update; own course deletes.
    const otherUpdate = await app.inject({
      method: "PUT",
      url: `/api/v1/gpa/courses/${a.json().id}`,
      headers: { cookie: secondCookie },
      payload: { name: "Hijack", creditHours: 3, semester: "Y2S1" },
    });
    expect(otherUpdate.statusCode).toBe(404);
    const deleted = await app.inject({
      method: "DELETE",
      url: `/api/v1/gpa/courses/${planned.json().id}`,
      headers: { cookie: studentCookie },
    });
    expect(deleted.statusCode).toBe(200);
    void b;
    void c;
  });

  it("Announcements: CRUD ownership, PNG 1080x1350, PDF, and dual-date text", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/announcements",
      headers: { cookie: studentCookie },
      payload: {
        template: "EVENT",
        title: "Freshman Welcoming",
        body: "All first-years are welcome to the ceremony.",
        dateTime: "2026-12-01T10:00:00.000Z",
        place: "AASTU Main Hall",
        audience: "First-year students",
        contact: "student union",
        callToAction: "Bring your student ID.",
      },
    });
    expect(created.statusCode).toBe(201);
    const announcement = created.json() as { id: string };

    // Another user's announcement is 404, not 403 (no id probing).
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/api/v1/announcements/${announcement.id}`,
          headers: { cookie: secondCookie },
        })
      ).statusCode,
    ).toBe(404);

    const list = await app.inject({
      method: "GET",
      url: "/api/v1/announcements",
      headers: { cookie: studentCookie },
    });
    expect(list.json().total).toBe(1);

    const text = await app.inject({
      method: "GET",
      url: `/api/v1/announcements/${announcement.id}/text`,
      headers: { cookie: studentCookie },
    });
    expect(text.statusCode).toBe(200);
    expect(text.body).toContain("Freshman Welcoming");
    expect(text.body).toContain("1 December 2026");
    // 1 December 2026 Gregorian = 22 Hidar 2019 EC.
    expect(text.body).toContain("22 Hidar 2019");
    expect(text.body).toContain("AASTU Main Hall");
    expect(text.body).toContain("Bring your student ID.");

    const pdf = await app.inject({
      method: "GET",
      url: `/api/v1/announcements/${announcement.id}/pdf`,
      headers: { cookie: studentCookie },
    });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.body.slice(0, 5)).toBe("%PDF-");

    const png = await app.inject({
      method: "GET",
      url: `/api/v1/announcements/${announcement.id}/png`,
      headers: { cookie: studentCookie },
    });
    expect(png.statusCode).toBe(200);
    expect(png.headers["content-type"]).toBe("image/png");
    expect(png.body.length).toBeGreaterThan(10_000);

    // Byte-exact dimensions via a direct render (inject mangles binary).
    const row = await prisma.announcement.findUnique({ where: { id: announcement.id } });
    expect(row).not.toBeNull();
    const directPng = await renderAnnouncementPng(row as NonNullable<typeof row>, {
      appUrl: "http://localhost:3001",
      crestPath: "/assets/branding/crest.placeholder.svg",
      officialDraft: true,
      chromiumExecutablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    });
    expect(pngDimensions(directPng)).toEqual({ width: 1080, height: 1350 });
  });

  it("Flashcards: deck/card CRUD, SM-2 review persists, due list ordering", async () => {
    const deck = await app.inject({
      method: "POST",
      url: "/api/v1/decks",
      headers: { cookie: studentCookie },
      payload: { name: "Discrete Ch.1", tags: ["discrete"] },
    });
    expect(deck.statusCode).toBe(201);
    const deckId = (deck.json() as { id: string }).id;

    const cardA = await app.inject({
      method: "POST",
      url: `/api/v1/decks/${deckId}/cards`,
      headers: { cookie: studentCookie },
      payload: { front: "What is 2+2?", back: "4", tags: ["maths"] },
    });
    expect(cardA.statusCode).toBe(201);
    const cardAId = (cardA.json() as { id: string }).id;
    const cardB = await app.inject({
      method: "POST",
      url: `/api/v1/decks/${deckId}/cards`,
      headers: { cookie: studentCookie },
      payload: { front: "Capital of Ethiopia?", back: "Addis Ababa" },
    });
    const cardBId = (cardB.json() as { id: string }).id;

    // Canonical SM-2: q=5 from EF 2.5 → interval 1, EF 2.6; again → 6, 2.7.
    const review1 = await app.inject({
      method: "POST",
      url: `/api/v1/cards/${cardAId}/review`,
      headers: { cookie: studentCookie },
      payload: { quality: 5 },
    });
    expect(review1.statusCode).toBe(200);
    expect(review1.json()).toEqual(
      expect.objectContaining({ intervalDays: 1, easeFactor: 2.6, repetitions: 1 }),
    );
    const review2 = await app.inject({
      method: "POST",
      url: `/api/v1/cards/${cardAId}/review`,
      headers: { cookie: studentCookie },
      payload: { quality: 5 },
    });
    expect(review2.json()).toEqual(
      expect.objectContaining({ intervalDays: 6, easeFactor: 2.7, repetitions: 2 }),
    );
    // ReviewLog persisted.
    expect(await prisma.reviewLog.count({ where: { cardId: cardAId } })).toBe(2);

    // Due list: reviewed card A is due in 6 days, unreviewed card B is due now.
    const due = await app.inject({
      method: "GET",
      url: "/api/v1/cards/due",
      headers: { cookie: studentCookie },
    });
    expect(due.statusCode).toBe(200);
    const dueIds = (due.json().cards as Array<{ id: string }>).map((c) => c.id);
    expect(dueIds).toContain(cardBId);
    expect(dueIds).not.toContain(cardAId);

    // A low-quality review resets the card to due tomorrow.
    const reviewLow = await app.inject({
      method: "POST",
      url: `/api/v1/cards/${cardBId}/review`,
      headers: { cookie: studentCookie },
      payload: { quality: 2 },
    });
    expect(reviewLow.json()).toEqual(expect.objectContaining({ intervalDays: 1, repetitions: 0 }));

    // Invalid quality rejected.
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/v1/cards/${cardBId}/review`,
          headers: { cookie: studentCookie },
          payload: { quality: 6 },
        })
      ).statusCode,
    ).toBe(400);

    // Deleting the deck deletes its cards (cascade).
    const deleted = await app.inject({
      method: "DELETE",
      url: `/api/v1/decks/${deckId}`,
      headers: { cookie: studentCookie },
    });
    expect(deleted.statusCode).toBe(200);
    expect(await prisma.card.count({ where: { deckId } })).toBe(0);
  });

  it("Import/export: CSV with one bad row, JSON round-trip", async () => {
    const deck = await app.inject({
      method: "POST",
      url: "/api/v1/decks",
      headers: { cookie: studentCookie },
      payload: { name: "Import deck" },
    });
    const deckId = (deck.json() as { id: string }).id;

    const imported = await app.inject({
      method: "POST",
      url: "/api/v1/import",
      headers: { cookie: studentCookie },
      payload: {
        format: "csv",
        deckId,
        payload:
          "front,back,tags\nWhat is 2+2?,4,maths\n,missing front,\nCapital of Ethiopia?,Addis Ababa,geography",
      },
    });
    expect(imported.statusCode).toBe(200);
    expect(imported.json()).toEqual(expect.objectContaining({ imported: 2, skipped: 1 }));
    expect((imported.json().errors as unknown[]).length).toBe(1);

    const exported = await app.inject({
      method: "GET",
      url: `/api/v1/export?format=json&deckId=${deckId}`,
      headers: { cookie: studentCookie },
    });
    expect(exported.statusCode).toBe(200);
    const rows = JSON.parse(exported.body) as Array<{ front: string }>;
    expect(rows.map((r) => r.front).sort()).toEqual(["Capital of Ethiopia?", "What is 2+2?"]);

    const csv = await app.inject({
      method: "GET",
      url: `/api/v1/export?format=csv&deckId=${deckId}`,
      headers: { cookie: studentCookie },
    });
    expect(csv.body).toContain("front,back,tags");
    expect(csv.body).toContain("What is 2+2?");

    // JSON import of a single card into a fresh deck (no deckId → new deck).
    const jsonImport = await app.inject({
      method: "POST",
      url: "/api/v1/import",
      headers: { cookie: studentCookie },
      payload: {
        format: "json",
        payload: JSON.stringify([{ front: "Q?", back: "A.", tags: ["t"] }]),
      },
    });
    expect(jsonImport.json()).toEqual(expect.objectContaining({ imported: 1, skipped: 0 }));

    // Over the 500-row cap is refused, not silently truncated.
    const tooMany = await app.inject({
      method: "POST",
      url: "/api/v1/import",
      headers: { cookie: studentCookie },
      payload: {
        format: "json",
        payload: JSON.stringify(
          Array.from({ length: 501 }, (_, i) => ({ front: `Q${i}`, back: "A" })),
        ),
      },
    });
    expect(tooMany.json()).toEqual(expect.objectContaining({ imported: 0 }));
  });

  it("Notes: create, search and tag filter, ownership", async () => {
    const note = await app.inject({
      method: "POST",
      url: "/api/v1/notes",
      headers: { cookie: studentCookie },
      payload: {
        title: "Counting principles",
        bodyMarkdown: "The pigeonhole principle says...",
        tags: ["discrete"],
      },
    });
    expect(note.statusCode).toBe(201);
    const noteId = (note.json() as { id: string }).id;

    const search = await app.inject({
      method: "GET",
      url: "/api/v1/notes?search=pigeonhole",
      headers: { cookie: studentCookie },
    });
    expect((search.json().notes as unknown[]).length).toBe(1);
    const tag = await app.inject({
      method: "GET",
      url: "/api/v1/notes?tag=discrete",
      headers: { cookie: studentCookie },
    });
    expect((tag.json().notes as unknown[]).length).toBe(1);
    const miss = await app.inject({
      method: "GET",
      url: "/api/v1/notes?search=zzz-no-match",
      headers: { cookie: studentCookie },
    });
    expect((miss.json().notes as unknown[]).length).toBe(0);
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/api/v1/notes/${noteId}`,
          headers: { cookie: secondCookie },
        })
      ).statusCode,
    ).toBe(404);
  });

  it("Sync: push new → pull returns it; stale push conflicts; delete → tombstone", async () => {
    const since = "2026-01-01T00:00:00.000Z";
    const push = await app.inject({
      method: "POST",
      url: "/api/v1/sync/push",
      headers: { cookie: studentCookie },
      payload: {
        operations: [
          {
            entityType: "deck",
            clientId: "sync-deck-1",
            data: { name: "Synced deck", tags: [] },
            updatedAt: "2026-11-28T10:00:00.000Z",
          },
        ],
      },
    });
    expect(push.statusCode).toBe(200);
    expect(push.json()).toEqual({ applied: ["sync-deck-1"], conflicts: [] });

    const pull = await app.inject({
      method: "GET",
      url: `/api/v1/sync/pull?since=${encodeURIComponent(since)}`,
      headers: { cookie: studentCookie },
    });
    expect(pull.statusCode).toBe(200);
    const pulled = (
      pull.json().changes as Array<{ clientId: string; data: { name: string } }>
    ).find((c) => c.clientId === "sync-deck-1");
    expect(pulled?.data.name).toBe("Synced deck");

    // Stale push (older updatedAt) conflicts and the server version is kept.
    const stale = await app.inject({
      method: "POST",
      url: "/api/v1/sync/push",
      headers: { cookie: studentCookie },
      payload: {
        operations: [
          {
            entityType: "deck",
            clientId: "sync-deck-1",
            data: { name: "Stale rename", tags: [] },
            updatedAt: "2026-11-27T10:00:00.000Z",
          },
        ],
      },
    });
    expect(stale.json().applied).toEqual([]);
    expect(stale.json().conflicts).toHaveLength(1);
    expect(stale.json().conflicts[0].clientId).toBe("sync-deck-1");
    const kept = await prisma.deck.findFirst({ where: { clientId: "sync-deck-1" } });
    expect(kept?.name).toBe("Synced deck");

    // Delete with a newer updatedAt applies and leaves a tombstone in pull.
    const deleted = await app.inject({
      method: "POST",
      url: "/api/v1/sync/push",
      headers: { cookie: studentCookie },
      payload: {
        operations: [
          {
            entityType: "deck",
            clientId: "sync-deck-1",
            data: {},
            updatedAt: "2026-11-28T11:00:00.000Z",
            deleted: true,
          },
        ],
      },
    });
    expect(deleted.json().applied).toEqual(["sync-deck-1"]);
    expect(await prisma.deck.findFirst({ where: { clientId: "sync-deck-1" } })).toBeNull();
    const pullAfterDelete = await app.inject({
      method: "GET",
      url: `/api/v1/sync/pull?since=${encodeURIComponent(since)}`,
      headers: { cookie: studentCookie },
    });
    const tombstone = (
      pullAfterDelete.json().changes as Array<{ clientId: string; deleted: boolean }>
    ).find((c) => c.clientId === "sync-deck-1");
    expect(tombstone?.deleted).toBe(true);

    // Over the 200-operation cap is rejected.
    const tooMany = await app.inject({
      method: "POST",
      url: "/api/v1/sync/push",
      headers: { cookie: studentCookie },
      payload: {
        operations: Array.from({ length: 201 }, (_, i) => ({
          entityType: "deck",
          clientId: `sync-deck-${i}`,
          data: { name: `Deck ${i}`, tags: [] },
          updatedAt: "2026-11-28T10:00:00.000Z",
        })),
      },
    });
    expect(tooMany.statusCode).toBe(400);
  });

  it("Issuer: invite (token hashed), accept-invite logs in, issuer can issue but not revoke/recompute", async () => {
    // Non-admins cannot invite.
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/admin/invite-issuer",
          headers: { cookie: studentCookie },
          payload: { email: ISSUER_EMAIL },
        })
      ).statusCode,
    ).toBe(403);

    const invite = await app.inject({
      method: "POST",
      url: "/api/v1/admin/invite-issuer",
      headers: { cookie: adminCookie },
      payload: { email: ISSUER_EMAIL },
    });
    expect(invite.statusCode).toBe(201);
    const inviteUrl = (invite.json() as { inviteUrl: string }).inviteUrl;
    expect(inviteUrl).toContain("/accept-invite?token=");
    const token = new URL(inviteUrl).searchParams.get("token");
    expect(token).toBeTruthy();

    // The token is stored hashed, never plain.
    const stored = await prisma.inviteToken.findFirst({ where: { email: ISSUER_EMAIL } });
    expect(stored).not.toBeNull();
    expect(stored?.tokenHash).not.toContain(token as string);
    expect(stored?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    const invitedUser = await prisma.user.findUnique({ where: { email: ISSUER_EMAIL } });
    expect(invitedUser?.role).toBe("ISSUER");

    const accepted = await app.inject({
      method: "POST",
      url: "/api/v1/auth/accept-invite",
      payload: { token, password: "issuer-password-123", name: "Phase 3 Issuer" },
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().role).toBe("ISSUER");
    expect(accepted.json().mustChangePassword).toBe(false);
    const issuerCookie = cookieFrom(accepted);

    // The token is single-use.
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/auth/accept-invite",
          payload: { token, password: "issuer-password-123" },
        })
      ).statusCode,
    ).toBe(400);

    // Issuer can issue a certificate.
    const issued = await app.inject({
      method: "POST",
      url: "/api/v1/certificates",
      headers: { cookie: issuerCookie },
      payload: { templateKey: "volunteer", recipientName: "Issuer Test Recipient" },
    });
    expect(issued.statusCode).toBe(201);
    const certId = (issued.json() as { id: string }).id;

    // Issuer cannot revoke, and cannot recompute the leaderboard.
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/v1/certificates/${certId}/revoke`,
          headers: { cookie: issuerCookie },
          payload: { reason: "Nope." },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/focus/leaderboard/recompute",
          headers: { cookie: issuerCookie },
        })
      ).statusCode,
    ).toBe(403);

    // Admin can still revoke the issuer-issued certificate.
    const revoked = await app.inject({
      method: "POST",
      url: `/api/v1/certificates/${certId}/revoke`,
      headers: { cookie: adminCookie },
      payload: { reason: "Cleanup." },
    });
    expect(revoked.statusCode).toBe(200);
  });
});
