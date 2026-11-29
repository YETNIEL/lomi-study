import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import type { FastifyInstance } from "fastify";
import { loadConfig } from "./config.js";
import { prisma } from "./db.js";
import { buildApp } from "./index.js";
import { templateSeeds } from "../prisma/seed-data.js";
import { seedTemplates } from "./services/seed.js";
import { hashPassword } from "./services/auth.js";
import { renderCertificatePdf, renderCertificatePng } from "./certificates/render.js";
import type { CertificateDesign } from "@lomi-study/shared";
import type { CertificatePublicRow } from "./services/certificates.js";

// Rendering needs a Chromium binary. `npx playwright install chromium`
// cannot download one in this VM (the egress proxy blocks Playwright's
// download hosts), so the suite falls back to the system Google Chrome
// installed from dl.google.com when no executable path is configured.
if (!process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH && fs.existsSync("/usr/bin/google-chrome")) {
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = "/usr/bin/google-chrome";
}

/** Read width/height from a PNG buffer's IHDR chunk. */
function pngDimensions(buffer: Buffer): { width: number; height: number } {
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

const hasDb = Boolean(process.env.DATABASE_URL);
const maybeDescribe = hasDb ? describe : describe.skip;

const ADMIN_EMAIL = "integration-admin@example.com";
const ADMIN_PASSWORD = "integration-admin-pass-123";
const STUDENT_EMAIL = "integration-student@example.com";
const STUDENT_PASSWORD = "integration-student-pass-123";

function cookieFrom(response: { headers: Record<string, unknown> }): string {
  const setCookie = response.headers["set-cookie"];
  const first = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  if (typeof first !== "string") throw new Error("No set-cookie header in response.");
  const sessionCookie = first.split(";")[0];
  if (!sessionCookie) throw new Error("Empty set-cookie header.");
  return sessionCookie;
}

maybeDescribe("HTTP integration (register → login → issue → verify → revoke → render)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    const config = loadConfig({
      ...process.env,
      NODE_ENV: "test",
      DATABASE_URL: process.env.DATABASE_URL ?? "",
      APP_URL: "http://localhost:3001",
      SESSION_SECRET: "integration-test-session-secret-long-enough",
      COOKIE_SECURE: "false",
    });
    app = await buildApp(config);
    await app.ready();
    await prisma.certificate.deleteMany();
    await prisma.certificateCounter.deleteMany();
    await prisma.session.deleteMany();
    await prisma.user.deleteMany({
      where: { email: { in: [ADMIN_EMAIL, STUDENT_EMAIL] } },
    });
    await seedTemplates(prisma, templateSeeds);
    await prisma.user.create({
      data: {
        email: ADMIN_EMAIL,
        passwordHash: await hashPassword(ADMIN_PASSWORD),
        name: "Integration Admin",
        role: "ADMIN",
        emailVerified: true,
        mustChangePassword: true,
      },
    });
  });

  afterAll(async () => {
    await prisma.certificate.deleteMany();
    await prisma.certificateCounter.deleteMany();
    await prisma.session.deleteMany();
    await prisma.user.deleteMany({
      where: { email: { in: [ADMIN_EMAIL, STUDENT_EMAIL] } },
    });
    await app.close();
    await prisma.$disconnect();
  });

  it("health endpoints report ok, including the database check", async () => {
    const health = await app.inject({ method: "GET", url: "/api/v1/health" });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toEqual({ ok: true });
    const db = await app.inject({ method: "GET", url: "/api/v1/health/db" });
    expect(db.statusCode).toBe(200);
    expect(db.json()).toEqual({ ok: true });
  });

  it("lists the three seeded templates publicly", async () => {
    const response = await app.inject({ method: "GET", url: "/api/v1/templates" });
    expect(response.statusCode).toBe(200);
    const templates = response.json() as Array<{ key: string; code: string }>;
    expect(templates.map((t) => t.key).sort()).toEqual(["coordinator", "supervisor", "volunteer"]);
    expect(templates.find((t) => t.key === "coordinator")?.code).toBe("CO");
  });

  it("runs the full auth + certificate flow", async () => {
    // Register a student; the hash must never leak into the response.
    const register = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email: STUDENT_EMAIL, password: STUDENT_PASSWORD, name: "Test Student" },
    });
    expect(register.statusCode).toBe(201);
    expect(register.json()).not.toHaveProperty("passwordHash");
    expect(register.json().emailVerified).toBe(false);

    const duplicate = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email: STUDENT_EMAIL, password: STUDENT_PASSWORD },
    });
    expect(duplicate.statusCode).toBe(409);

    // Unauthenticated /me is 401.
    expect((await app.inject({ method: "GET", url: "/api/v1/auth/me" })).statusCode).toBe(401);

    // Student login + me.
    const studentLogin = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: STUDENT_EMAIL, password: STUDENT_PASSWORD },
    });
    expect(studentLogin.statusCode).toBe(200);
    const studentCookie = cookieFrom(studentLogin);
    expect(studentCookie).toMatch(/^lomi_session=/);
    const me = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: studentCookie },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().email).toBe(STUDENT_EMAIL);

    // Students cannot issue certificates.
    const forbidden = await app.inject({
      method: "POST",
      url: "/api/v1/certificates",
      headers: { cookie: studentCookie },
      payload: { templateKey: "coordinator", recipientName: "Nope" },
    });
    expect(forbidden.statusCode).toBe(403);

    // Admin login.
    const adminLogin = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    expect(adminLogin.statusCode).toBe(200);
    const adminCookie = cookieFrom(adminLogin);

    // Phase 6: a mustChangePassword admin cannot call other routes until
    // the password is changed — the flag is enforced by the API, not just
    // the web UI.
    const blocked = await app.inject({
      method: "POST",
      url: "/api/v1/certificates",
      headers: { cookie: adminCookie },
      payload: { templateKey: "coordinator", recipientName: "Blocked" },
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe("PASSWORD_CHANGE_REQUIRED");

    // Seed-admin first-login password change without currentPassword.
    const changed = await app.inject({
      method: "POST",
      url: "/api/v1/auth/change-password",
      headers: { cookie: adminCookie },
      payload: { newPassword: "new-admin-password-123" },
    });
    expect(changed.statusCode).toBe(200);

    // Single issue: first coordinator number.
    const issued = await app.inject({
      method: "POST",
      url: "/api/v1/certificates",
      headers: { cookie: adminCookie },
      payload: { templateKey: "coordinator", recipientName: "Abebe Tesfaye" },
    });
    expect(issued.statusCode).toBe(201);
    const cert = issued.json() as { id: string; number: string; publicToken: string };
    expect(cert.number).toBe("AASTU-FW26-CO-000001");
    expect(cert.publicToken).toMatch(/^[0-9a-f]{64}$/);

    // Batch issue: next two coordinator numbers, one batch id.
    const batch = await app.inject({
      method: "POST",
      url: "/api/v1/certificates/batch",
      headers: { cookie: adminCookie },
      payload: {
        templateKey: "coordinator",
        recipients: [{ recipientName: "Hana Girma" }, { recipientName: "Dawit Alemu" }],
      },
    });
    expect(batch.statusCode).toBe(201);
    const batchBody = batch.json() as {
      batchId: string;
      created: Array<{ number: string }>;
      errors: unknown[];
    };
    expect(batchBody.created.map((c) => c.number)).toEqual([
      "AASTU-FW26-CO-000002",
      "AASTU-FW26-CO-000003",
    ]);
    expect(batchBody.errors).toEqual([]);

    // List with a template filter.
    const list = await app.inject({
      method: "GET",
      url: "/api/v1/certificates?template=coordinator&page=1&limit=20",
      headers: { cookie: adminCookie },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().total).toBe(3);

    // Public verification (both the versioned path and the /api alias).
    for (const url of [`/api/v1/verify/${cert.publicToken}`, `/api/verify/${cert.publicToken}`]) {
      const verify = await app.inject({ method: "GET", url });
      expect(verify.statusCode).toBe(200);
      expect(verify.json().valid).toBe(true);
      expect(verify.json().certificate.number).toBe("AASTU-FW26-CO-000001");
      expect(verify.json().reason).toBeNull();
    }
    const unknown = await app.inject({ method: "GET", url: "/api/v1/verify/does-not-exist" });
    expect(unknown.statusCode).toBe(200);
    expect(unknown.json()).toEqual({ valid: false, certificate: null, reason: "not_found" });

    // Get by id, then revoke; a second revoke is a 409.
    const fetched = await app.inject({
      method: "GET",
      url: `/api/v1/certificates/${cert.id}`,
      headers: { cookie: adminCookie },
    });
    expect(fetched.statusCode).toBe(200);
    const revoked = await app.inject({
      method: "POST",
      url: `/api/v1/certificates/${cert.id}/revoke`,
      headers: { cookie: adminCookie },
      payload: { reason: "Issued in error." },
    });
    expect(revoked.statusCode).toBe(200);
    expect(revoked.json().status).toBe("REVOKED");
    expect(revoked.json().revokeReason).toBe("Issued in error.");
    const revokedAgain = await app.inject({
      method: "POST",
      url: `/api/v1/certificates/${cert.id}/revoke`,
      headers: { cookie: adminCookie },
      payload: { reason: "Again." },
    });
    expect(revokedAgain.statusCode).toBe(409);

    // Verification now reports the revocation.
    const verifyRevoked = await app.inject({
      method: "GET",
      url: `/api/v1/verify/${cert.publicToken}`,
    });
    expect(verifyRevoked.json().valid).toBe(false);
    expect(verifyRevoked.json().reason).toBe("revoked");
    expect(verifyRevoked.json().certificate.status).toBe("REVOKED");

    // Renders: PNG (2808x1985 at 2.5x), PDF (A4 landscape), batch ZIP.
    const png = await app.inject({
      method: "GET",
      url: `/api/v1/certificates/${cert.id}/png`,
      headers: { cookie: adminCookie },
    });
    // Route-level checks use the response string: light-my-request decodes
    // the payload as UTF-8 into `body`, which mangles binary bytes, so only
    // ASCII markers are asserted here. Byte-exact checks (PNG dimensions,
    // PDF media box, ZIP magic) run against a direct render below.
    expect(png.statusCode).toBe(200);
    expect(png.headers["content-type"]).toBe("image/png");
    expect(png.body.length).toBeGreaterThan(10_000);

    const pdf = await app.inject({
      method: "GET",
      url: `/api/v1/certificates/${cert.id}/pdf`,
      headers: { cookie: adminCookie },
    });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.body.slice(0, 5)).toBe("%PDF-");
    // A4 landscape: Skia writes the media box as [0 0 842.88 595.92].
    expect(pdf.body).toContain("842.88");
    expect(pdf.body).toContain("595.91998");

    const zip = await app.inject({
      method: "GET",
      url: `/api/v1/certificates/batch/${batchBody.batchId}/zip`,
      headers: { cookie: adminCookie },
    });
    expect(zip.statusCode).toBe(200);
    expect(zip.headers["content-type"]).toBe("application/zip");
    expect(zip.body.slice(0, 2)).toBe("PK");

    // Byte-exact render checks on the revoked certificate, bypassing
    // inject's UTF-8 body decoding.
    const templatesResponse = await app.inject({ method: "GET", url: "/api/v1/templates" });
    const coordinator = (
      templatesResponse.json() as Array<{ key: string; design: CertificateDesign }>
    ).find((template) => template.key === "coordinator");
    expect(coordinator).toBeDefined();
    const renderOptions = {
      appUrl: "http://localhost:3001",
      crestPath: "/assets/branding/crest.placeholder.svg",
      officialDraft: true,
      chromiumExecutablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    };
    const directPng = await renderCertificatePng(
      revoked.json() as CertificatePublicRow,
      (coordinator as { design: CertificateDesign }).design,
      renderOptions,
    );
    expect(directPng.length).toBeGreaterThan(10_000);
    // 1123x794 canvas at deviceScaleFactor 2.5 → 2808x1985.
    expect(pngDimensions(directPng)).toEqual({ width: 2808, height: 1985 });
    const directPdf = await renderCertificatePdf(
      revoked.json() as CertificatePublicRow,
      (coordinator as { design: CertificateDesign }).design,
      renderOptions,
    );
    expect(directPdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(directPdf.toString("latin1")).toContain("/MediaBox [0 0 842.88 595.91998]");

    // Password reset request never enumerates users.
    const resetUnknown = await app.inject({
      method: "POST",
      url: "/api/v1/auth/request-password-reset",
      payload: { email: "nobody@example.com" },
    });
    expect(resetUnknown.statusCode).toBe(200);
    expect(resetUnknown.json()).toEqual({ ok: true });

    // Logout invalidates the session.
    const logout = await app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
      headers: { cookie: adminCookie },
    });
    expect(logout.statusCode).toBe(200);
    const meAfterLogout = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: adminCookie },
    });
    expect(meAfterLogout.statusCode).toBe(401);

    // The new admin password works.
    const relogin = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: ADMIN_EMAIL, password: "new-admin-password-123" },
    });
    expect(relogin.statusCode).toBe(200);
    expect(relogin.json().mustChangePassword).toBe(false);
  });
});
