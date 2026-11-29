/**
 * Phase 4 HTTP integration tests: file upload + extraction, grounded
 * quiz generation (stub provider), human review, attempts + grading,
 * missed-to-flashcards, announcement drafting, AI limits, and the
 * no-key 503. Uses the stub provider (AI_PROVIDER=stub); no live Claude
 * call is made anywhere in this file.
 *
 * Skipped when DATABASE_URL is unset, like the Phase 1–3 suites.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { loadConfig, type AppConfig } from "../config.js";
import { prisma } from "../db.js";
import { buildApp } from "../index.js";
import { hashPassword } from "../services/auth.js";
import { draftAnnouncement } from "../services/ai.js";
import { StubProvider } from "../ai/stub.js";
import { UPLOAD_DIR } from "../services/files.js";

const hasDb = Boolean(process.env.DATABASE_URL);
const maybeDescribe = hasDb ? describe : describe.skip;

const STUDENT_EMAIL = "phase4-student@example.com";
const SECOND_EMAIL = "phase4-second@example.com";
const RATE_EMAIL = "phase4-rate@example.com";
const CAP_EMAIL = "phase4-cap@example.com";
const PASSWORD = "phase4-student-pass-123";

function cookieFrom(response: { headers: Record<string, unknown> }): string {
  const setCookie = response.headers["set-cookie"];
  const first = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  if (typeof first !== "string") throw new Error("No set-cookie header in response.");
  const sessionCookie = first.split(";")[0];
  if (!sessionCookie) throw new Error("Empty set-cookie header.");
  return sessionCookie;
}

/** Hand-written minimal PDF (no pdf-lib dependency): one page, Helvetica. */
function pdfEscape(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function makeMinimalPdf(lines: string[]): Buffer {
  const objects: string[] = [];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [0];
  const add = (body: string): void => {
    offsets.push(Buffer.byteLength(out));
    out += `${objects.length + 1} 0 obj\n${body}\nendobj\n`;
    objects.push(body);
  };
  const content = lines
    .map((line, i) => `BT /F1 12 Tf 72 ${750 - i * 20} Td (${pdfEscape(line)}) Tj ET`)
    .join("\n");
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  add(
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
  );
  add(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`);
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const xrefPos = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    out += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(out, "latin1");
}

function multipartBody(
  fieldName: string,
  fileName: string,
  mimeType: string,
  content: Buffer,
): { body: Buffer; contentType: string } {
  const boundary = "----phase4testboundary";
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${fileName}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
    "latin1",
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, "latin1");
  return {
    body: Buffer.concat([head, content, tail]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

const PHOTOSYNTHESIS_LINES = [
  "Photosynthesis is the process by which green plants make food using sunlight.",
  "The leaves of a plant capture sunlight for photosynthesis.",
  "Chlorophyll is the green pigment that absorbs light energy in the leaves.",
  "Plants take in carbon dioxide from the air and water from the soil.",
  "Oxygen is released into the air as a byproduct of photosynthesis.",
  "Without sunlight, the rate of photosynthesis falls sharply.",
  "Farmers in the highlands plant teff and barley in the rainy season.",
  "The process sustains nearly all life on Earth, directly or indirectly.",
];

async function cleanupUsers(emails: string[]): Promise<void> {
  const users = await prisma.user.findMany({ where: { email: { in: emails } } });
  for (const user of users) {
    await fs.promises.rm(path.join(UPLOAD_DIR, user.id), { recursive: true, force: true });
  }
  await prisma.session.deleteMany({ where: { user: { email: { in: emails } } } });
  await prisma.user.deleteMany({ where: { email: { in: emails } } });
}

function baseEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_ENV: "test",
    DATABASE_URL: process.env.DATABASE_URL ?? "",
    APP_URL: "http://localhost:3001",
    SESSION_SECRET: "phase4-test-session-secret-long-enough",
    COOKIE_SECURE: "false",
    AI_PROVIDER: "stub",
    ...overrides,
  };
}

maybeDescribe("Phase 4 HTTP (uploads, grounded quizzes, attempts, AI limits)", () => {
  let app: FastifyInstance;
  let studentCookie = "";
  let secondCookie = "";
  let studentId = "";

  async function login(appInstance: FastifyInstance, email: string): Promise<string> {
    const response = await appInstance.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email, password: PASSWORD },
    });
    expect(response.statusCode).toBe(200);
    return cookieFrom(response);
  }

  async function upload(
    cookie: string,
    fileName: string,
    mimeType: string,
    content: Buffer,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const { body, contentType } = multipartBody("file", fileName, mimeType, content);
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/quizzes/upload",
      headers: { cookie, "content-type": contentType },
      payload: body,
    });
    return { status: response.statusCode, body: response.json() as Record<string, unknown> };
  }

  beforeAll(async () => {
    const config: AppConfig = loadConfig(baseEnv());
    app = await buildApp(config);
    await app.ready();
    await cleanupUsers([STUDENT_EMAIL, SECOND_EMAIL, RATE_EMAIL, CAP_EMAIL]);
    for (const email of [STUDENT_EMAIL, SECOND_EMAIL, RATE_EMAIL, CAP_EMAIL]) {
      await prisma.user.create({
        data: {
          email,
          passwordHash: await hashPassword(PASSWORD),
          name: email.split("@")[0] ?? "Phase 4",
          role: "STUDENT",
          emailVerified: true,
        },
      });
    }
    studentCookie = await login(app, STUDENT_EMAIL);
    secondCookie = await login(app, SECOND_EMAIL);
    const student = await prisma.user.findUnique({ where: { email: STUDENT_EMAIL } });
    studentId = student?.id ?? "";
  });

  afterAll(async () => {
    await cleanupUsers([STUDENT_EMAIL, SECOND_EMAIL, RATE_EMAIL, CAP_EMAIL]);
    await app.close();
    await prisma.$disconnect();
  });

  it("upload: real PDF extracts text with page count; other user's file is 404", async () => {
    const pdf = makeMinimalPdf(PHOTOSYNTHESIS_LINES);
    const uploaded = await upload(studentCookie, "photosynthesis.pdf", "application/pdf", pdf);
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.fileName).toBe("photosynthesis.pdf");
    expect(uploaded.body.pageCount).toBe(1);
    expect(Number(uploaded.body.extractedChars)).toBeGreaterThan(500);
    expect(uploaded.body.ocrAvailable).toBe(true);

    const files = await app.inject({
      method: "GET",
      url: "/api/v1/quizzes/files",
      headers: { cookie: studentCookie },
    });
    expect(files.json().total).toBe(1);

    // TXT upload works too.
    const txt = await upload(
      studentCookie,
      "notes.txt",
      "text/plain",
      Buffer.from("Short note about photosynthesis and sunlight.", "utf8"),
    );
    expect(txt.status).toBe(201);
    expect(txt.body.extractedChars).toBeGreaterThan(10);

    // An image is accepted but OCR is honestly unavailable.
    const png = await upload(
      studentCookie,
      "page.png",
      "image/png",
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
    expect(png.status).toBe(201);
    expect(png.body.ocrAvailable).toBe(false);
    expect(String(png.body.warning ?? "")).toContain("OCR is not available");

    // Unsupported type is rejected.
    const bad = await upload(studentCookie, "archive.zip", "application/zip", Buffer.from("PK"));
    expect(bad.status).toBe(400);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/api/v1/quizzes/files",
          headers: { cookie: secondCookie },
        })
      ).json().total,
    ).toBe(0);
  });

  it("grounding: generate from the real PDF → verbatim excerpts, all questions grounded", async () => {
    const pdf = makeMinimalPdf(PHOTOSYNTHESIS_LINES);
    const uploaded = await upload(studentCookie, "grounding.pdf", "application/pdf", pdf);
    const fileId = uploaded.body.fileId as string;

    const generated = await app.inject({
      method: "POST",
      url: "/api/v1/quizzes/generate",
      headers: { cookie: studentCookie },
      payload: { fileId, count: 10 },
    });
    expect(generated.statusCode).toBe(201);
    const result = generated.json() as {
      quizId: string;
      generatedCount: number;
      requestedCount: number;
      droppedCount: number;
      insufficientSource?: string;
    };
    expect(result.generatedCount).toBe(2);
    expect(result.requestedCount).toBe(10);
    expect(result.droppedCount).toBe(0);
    expect(result.insufficientSource).toBeUndefined();

    const detail = await app.inject({
      method: "GET",
      url: `/api/v1/quizzes/${result.quizId}`,
      headers: { cookie: studentCookie },
    });
    expect(detail.statusCode).toBe(200);
    const questions = detail.json().questions as Array<{
      excerpt: string;
      sourceRef: { fileName: string; page: number | null; section: string | null };
    }>;
    expect(questions).toHaveLength(2);
    const sourceText = PHOTOSYNTHESIS_LINES.join(" ");
    for (const question of questions) {
      expect(question.sourceRef.page).toBe(1);
      expect(sourceText).toContain(question.excerpt);
      expect(question.sourceRef.fileName).toBe("grounding.pdf");
    }
    // Another user's quiz is 404, not 403.
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/api/v1/quizzes/${result.quizId}`,
          headers: { cookie: secondCookie },
        })
      ).statusCode,
    ).toBe(404);
  });

  it("grounding: a 100-char source yields fewer questions + insufficientSource", async () => {
    const uploaded = await upload(
      studentCookie,
      "tiny.txt",
      "text/plain",
      Buffer.from("A very short note about plants and light.", "utf8"),
    );
    const generated = await app.inject({
      method: "POST",
      url: "/api/v1/quizzes/generate",
      headers: { cookie: studentCookie },
      payload: { fileId: uploaded.body.fileId as string, count: 10 },
    });
    expect(generated.statusCode).toBe(201);
    const result = generated.json() as {
      generatedCount: number;
      droppedCount: number;
      insufficientSource?: string;
    };
    expect(result.generatedCount).toBe(0);
    expect(result.insufficientSource).toBeDefined();
    expect(result.insufficientSource).toContain("characters");
  });

  it("injected stub output is dropped by excerpt validation", async () => {
    const injectedConfig = loadConfig(baseEnv({ AI_STUB_MODE: "injected" }));
    const injectedApp = await buildApp(injectedConfig);
    await injectedApp.ready();
    try {
      const cookie = await login(injectedApp, STUDENT_EMAIL);
      const pdf = makeMinimalPdf(PHOTOSYNTHESIS_LINES);
      const { body, contentType } = multipartBody("file", "injected.pdf", "application/pdf", pdf);
      const uploaded = await injectedApp.inject({
        method: "POST",
        url: "/api/v1/quizzes/upload",
        headers: { cookie, "content-type": contentType },
        payload: body,
      });
      expect(uploaded.statusCode).toBe(201);
      const generated = await injectedApp.inject({
        method: "POST",
        url: "/api/v1/quizzes/generate",
        headers: { cookie },
        payload: { fileId: (uploaded.json() as { fileId: string }).fileId, count: 5 },
      });
      expect(generated.statusCode).toBe(201);
      const result = generated.json() as { generatedCount: number; droppedCount: number };
      expect(result.generatedCount).toBe(0);
      expect(result.droppedCount).toBe(1);
    } finally {
      await injectedApp.close();
    }
  });

  it("review edit: PUT with a replacement question list edits one and deletes the other", async () => {
    const pdf = makeMinimalPdf(PHOTOSYNTHESIS_LINES);
    const uploaded = await upload(studentCookie, "review.pdf", "application/pdf", pdf);
    const generated = await app.inject({
      method: "POST",
      url: "/api/v1/quizzes/generate",
      headers: { cookie: studentCookie },
      payload: { fileId: uploaded.body.fileId as string, count: 2 },
    });
    const quizId = (generated.json() as { quizId: string }).quizId;
    const detail = await app.inject({
      method: "GET",
      url: `/api/v1/quizzes/${quizId}`,
      headers: { cookie: studentCookie },
    });
    const questions = detail.json().questions as Array<{
      id: string;
      type: string;
      question: string;
      options: string[] | null;
      answer: string;
      explanation: string | null;
      topic: string | null;
      sourceRef: { fileName: string; page: number | null; section: string | null };
      excerpt: string;
      outsideKnowledge: boolean;
    }>;
    expect(questions).toHaveLength(2);
    const kept = questions[0] as (typeof questions)[number];
    const edited = await app.inject({
      method: "PUT",
      url: `/api/v1/quizzes/${quizId}`,
      headers: { cookie: studentCookie },
      payload: {
        questions: [
          {
            id: kept.id,
            type: kept.type,
            question: kept.question,
            ...(kept.options ? { options: kept.options } : {}),
            answer: kept.answer,
            explanation: kept.explanation ?? undefined,
            topic: "Edited topic",
            sourcePage: kept.sourceRef.page ?? undefined,
            sourceSection: kept.sourceRef.section ?? undefined,
            excerpt: kept.excerpt,
            outsideKnowledge: kept.outsideKnowledge,
          },
        ],
      },
    });
    expect(edited.statusCode).toBe(200);
    const remaining = edited.json().questions as Array<{ topic: string | null }>;
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.topic).toBe("Edited topic");
  });

  it("quiz flow: review edit → READY → practice feedback → submit → per-topic result → missed-to-flashcards", async () => {
    const pdf = makeMinimalPdf(PHOTOSYNTHESIS_LINES);
    const uploaded = await upload(studentCookie, "flow.pdf", "application/pdf", pdf);
    const generated = await app.inject({
      method: "POST",
      url: "/api/v1/quizzes/generate",
      headers: { cookie: studentCookie },
      payload: { fileId: uploaded.body.fileId as string, count: 2 },
    });
    const quizId = (generated.json() as { quizId: string }).quizId;

    // DRAFT quizzes cannot be attempted.
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/v1/quizzes/${quizId}/attempts`,
          headers: { cookie: studentCookie },
          payload: { mode: "PRACTICE" },
        })
      ).statusCode,
    ).toBe(400);

    // Human review: rename + set READY (questions unchanged).
    const detail = await app.inject({
      method: "GET",
      url: `/api/v1/quizzes/${quizId}`,
      headers: { cookie: studentCookie },
    });
    const questions = detail.json().questions as Array<Record<string, unknown>>;
    const reviewed = await app.inject({
      method: "PUT",
      url: `/api/v1/quizzes/${quizId}`,
      headers: { cookie: studentCookie },
      payload: { title: "Photosynthesis quiz", status: "READY" },
    });
    expect(reviewed.statusCode).toBe(200);
    expect(reviewed.json().quiz.status).toBe("READY");
    expect(reviewed.json().quiz.title).toBe("Photosynthesis quiz");

    const q1 = questions[0] as { id: string; answer: string };
    const q2 = questions[1] as { id: string; answer: string };

    // Practice attempt: immediate feedback.
    const attempt = await app.inject({
      method: "POST",
      url: `/api/v1/quizzes/${quizId}/attempts`,
      headers: { cookie: studentCookie },
      payload: { mode: "PRACTICE" },
    });
    expect(attempt.statusCode).toBe(201);
    const attemptId = (attempt.json() as { id: string }).id;
    const correct = await app.inject({
      method: "POST",
      url: `/api/v1/quizzes/${quizId}/attempts/${attemptId}/answer`,
      headers: { cookie: studentCookie },
      payload: { questionId: q1.id, answer: q1.answer },
    });
    expect(correct.json()).toEqual(expect.objectContaining({ correct: true }));
    const wrong = await app.inject({
      method: "POST",
      url: `/api/v1/quizzes/${quizId}/attempts/${attemptId}/answer`,
      headers: { cookie: studentCookie },
      payload: { questionId: q2.id, answer: "False" },
    });
    expect(wrong.json()).toEqual(expect.objectContaining({ correct: false }));

    const submitted = await app.inject({
      method: "POST",
      url: `/api/v1/quizzes/${quizId}/attempts/${attemptId}/submit`,
      headers: { cookie: studentCookie },
    });
    expect(submitted.statusCode).toBe(200);
    const result = submitted.json() as {
      score: number;
      total: number;
      perTopic: Array<{ topic: string; correct: number; total: number }>;
      missedQuestionIds: string[];
    };
    expect(result.score).toBe(1);
    expect(result.total).toBe(2);
    expect(result.perTopic).toEqual([{ topic: "Photosynthesis", correct: 1, total: 2 }]);
    expect(result.missedQuestionIds).toEqual([q2.id]);

    // Missed → flashcards in a deck named after the quiz.
    const cards = await app.inject({
      method: "POST",
      url: `/api/v1/quizzes/${quizId}/missed-to-flashcards`,
      headers: { cookie: studentCookie },
      payload: { attemptId },
    });
    expect(cards.statusCode).toBe(201);
    const created = cards.json() as { created: number; deckId: string };
    expect(created.created).toBe(1);
    const deckCards = await app.inject({
      method: "GET",
      url: `/api/v1/decks/${created.deckId}/cards`,
      headers: { cookie: studentCookie },
    });
    expect(deckCards.statusCode).toBe(200);
    const cardList = deckCards.json().cards as Array<{
      front: string;
      back: string;
      easeFactor: number;
    }>;
    expect(cardList).toHaveLength(1);
    expect(cardList[0]?.front).toBe("The leaves of a plant capture sunlight for photosynthesis.");
    expect(cardList[0]?.back).toContain("True");
    expect(cardList[0]?.easeFactor).toBe(2.5);

    // TIMED attempt: answers stored silently; expired submit is 422.
    const timed = await app.inject({
      method: "POST",
      url: `/api/v1/quizzes/${quizId}/attempts`,
      headers: { cookie: studentCookie },
      payload: { mode: "TIMED" },
    });
    const timedId = (timed.json() as { id: string }).id;
    const silent = await app.inject({
      method: "POST",
      url: `/api/v1/quizzes/${quizId}/attempts/${timedId}/answer`,
      headers: { cookie: studentCookie },
      payload: { questionId: q1.id, answer: q1.answer },
    });
    expect(silent.json()).toEqual({ ok: true });
    await prisma.quizAttempt.update({
      where: { id: timedId },
      data: { startedAt: new Date(Date.now() - 2 * 60 * 60 * 1000) },
    });
    const expired = await app.inject({
      method: "POST",
      url: `/api/v1/quizzes/${quizId}/attempts/${timedId}/submit`,
      headers: { cookie: studentCookie },
    });
    expect(expired.statusCode).toBe(422);
    expect(expired.json().error.code).toBe("ATTEMPT_EXPIRED");

    // Delete the quiz (owner only).
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: `/api/v1/quizzes/${quizId}`,
          headers: { cookie: secondCookie },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: `/api/v1/quizzes/${quizId}`,
          headers: { cookie: studentCookie },
        })
      ).statusCode,
    ).toBe(200);
  });

  it("announcement draft uses only the entered facts (service-level prompt check)", async () => {
    const config = loadConfig(baseEnv());
    const stub = new StubProvider("valid");
    const draft = await draftAnnouncement(
      prisma,
      studentId,
      config,
      {
        title: "Freshman Welcoming",
        body: "All first-years are welcome to the ceremony.",
        facts: "Place: AASTU Main Hall. Date: 1 December 2026.",
        tone: "friendly",
        language: "en",
      },
      stub,
    );
    // The outbound prompt carries the facts inside a delimited block.
    expect(stub.lastPrompt).toContain("<facts>");
    expect(stub.lastPrompt).toContain("AASTU Main Hall");
    // The draft contains only those facts — no invented date.
    expect(draft.draft).toContain("AASTU Main Hall");
    expect(draft.draft).toContain("1 December 2026");
    expect(draft.draft).not.toContain("25 December");
    expect(draft.language).toBe("en");

    // Same check through HTTP.
    const httpDraft = await app.inject({
      method: "POST",
      url: "/api/v1/ai/draft-announcement",
      headers: { cookie: studentCookie },
      payload: {
        title: "Exam notice",
        body: "The midterm is next week.",
        tone: "formal",
        language: "en",
      },
    });
    expect(httpDraft.statusCode).toBe(201);
    expect((httpDraft.json() as { draft: string }).draft).toContain("Exam notice");
  });

  it("limits: per-user rate limit 2/hour → third AI call is 429", async () => {
    const rateConfig = loadConfig(baseEnv({ AI_REQUESTS_PER_HOUR: "2" }));
    const rateApp = await buildApp(rateConfig);
    await rateApp.ready();
    try {
      const cookie = await login(rateApp, RATE_EMAIL);
      const draft = (n: number) =>
        rateApp.inject({
          method: "POST",
          url: "/api/v1/ai/draft-announcement",
          headers: { cookie },
          payload: {
            title: `Notice ${n}`,
            body: "Body text.",
            tone: "formal",
            language: "en",
          },
        });
      expect((await draft(1)).statusCode).toBe(201);
      expect((await draft(2)).statusCode).toBe(201);
      const third = await draft(3);
      expect(third.statusCode).toBe(429);
      expect(third.json().error.code).toBe("AI_RATE_LIMITED");
    } finally {
      await rateApp.close();
    }
  });

  it("limits: tiny daily cost cap → second AI call is 429 AI_DAILY_CAP_EXCEEDED", async () => {
    // Only the PER-USER cap is tiny here: the global cap is shared with
    // every user in the dev DB, so a tiny global cap would already be
    // spent by earlier tests in this file.
    const capConfig = loadConfig(baseEnv({ AI_USER_DAILY_COST_CAP_USD: "0.00001" }));
    const capApp = await buildApp(capConfig);
    await capApp.ready();
    try {
      const cookie = await login(capApp, CAP_EMAIL);
      const draft = () =>
        capApp.inject({
          method: "POST",
          url: "/api/v1/ai/draft-announcement",
          headers: { cookie },
          payload: { title: "Notice", body: "Body text.", tone: "formal", language: "en" },
        });
      expect((await draft()).statusCode).toBe(201);
      const second = await draft();
      expect(second.statusCode).toBe(429);
      expect(second.json().error.code).toBe("AI_DAILY_CAP_EXCEEDED");
    } finally {
      await capApp.close();
    }
  });

  it("no-key behaviour: draft endpoint returns 503 AI_NOT_CONFIGURED, not a fake draft", async () => {
    const noKeyConfig = loadConfig({
      ...process.env,
      NODE_ENV: "test",
      DATABASE_URL: process.env.DATABASE_URL ?? "",
      APP_URL: "http://localhost:3001",
      SESSION_SECRET: "phase4-test-session-secret-long-enough",
      COOKIE_SECURE: "false",
      AI_PROVIDER: undefined,
      ANTHROPIC_API_KEY: undefined,
      AI_MODEL_FAST: undefined,
      AI_MODEL_QUALITY: undefined,
    });
    const noKeyApp = await buildApp(noKeyConfig);
    await noKeyApp.ready();
    try {
      const cookie = await login(noKeyApp, STUDENT_EMAIL);
      const response = await noKeyApp.inject({
        method: "POST",
        url: "/api/v1/ai/draft-announcement",
        headers: { cookie },
        payload: { title: "Notice", body: "Body text.", tone: "formal", language: "en" },
      });
      expect(response.statusCode).toBe(503);
      expect(response.json().error.code).toBe("AI_NOT_CONFIGURED");
    } finally {
      await noKeyApp.close();
    }
  });
});
