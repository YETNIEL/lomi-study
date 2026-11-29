/**
 * Quiz + file-upload routes (Phase 4), mounted under /api/v1.
 * All require auth and are owner-only: another user's quiz or file is
 * 404, never 403 (no id probing). File contents are UNTRUSTED: never
 * executed, never interpolated into a system prompt outside a delimited
 * block, never logged in full.
 */
import type { FastifyInstance } from "fastify";
import multipart from "@fastify/multipart";
import { z } from "zod";
import {
  answerSchema,
  createAttemptSchema,
  missedToFlashcardsSchema,
  quizGenerateSchema,
  updateQuizSchema,
} from "@lomi-study/shared";
import { unauthenticated } from "../errors.js";
import { requireAuth } from "../plugins/auth.js";
import { writeAuditLog } from "../services/audit.js";
import {
  answerQuestion,
  deleteQuiz,
  generateQuiz,
  getQuizWithQuestions,
  listQuizzes,
  listUploadedFiles,
  missedToFlashcards,
  startAttempt,
  storeUpload,
  submitAttempt,
  updateQuiz,
} from "../services/quiz.js";
import { MAX_FILE_BYTES } from "../services/files.js";
import { parseBody, parseParams } from "./helpers.js";

const idParamsSchema = z.object({ id: z.string().trim().min(1).max(64) });
const attemptParamsSchema = z.object({
  id: z.string().trim().min(1).max(64),
  attemptId: z.string().trim().min(1).max(64),
});

function requireUserId(request: { user?: { id: string } }): string {
  const userId = request.user?.id;
  if (!userId) throw unauthenticated();
  return userId;
}

export async function quizRoutes(fastify: FastifyInstance): Promise<void> {
  await fastify.register(multipart, {
    limits: { fileSize: MAX_FILE_BYTES, files: 1 },
  });

  // -- Uploads -------------------------------------------------------------
  fastify.post("/quizzes/upload", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request);
    const file = await request.file();
    if (!file) {
      reply.status(400);
      return { error: { code: "VALIDATION_ERROR", message: "No file was uploaded." } };
    }
    const buffer = await file.toBuffer();
    const result = await storeUpload(fastify.db, userId, {
      fileName: file.filename,
      mimeType: file.mimetype,
      buffer,
    });
    await writeAuditLog(fastify.db, {
      actorId: userId,
      action: "quiz.file_upload",
      entityType: "UploadedFile",
      entityId: result.fileId,
      detail: { fileName: result.fileName, sizeBytes: buffer.length },
    });
    reply.status(201);
    return result;
  });

  fastify.get("/quizzes/files", { preHandler: [requireAuth] }, async (request) => {
    const files = await listUploadedFiles(fastify.db, requireUserId(request));
    return { files, total: files.length };
  });

  // -- Generation ----------------------------------------------------------
  fastify.post("/quizzes/generate", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request);
    const input = parseBody(quizGenerateSchema, request.body);
    const result = await generateQuiz(fastify.db, userId, fastify.config, input);
    await writeAuditLog(fastify.db, {
      actorId: userId,
      action: "quiz.generate",
      entityType: "Quiz",
      entityId: result.quizId,
      detail: {
        generatedCount: result.generatedCount,
        requestedCount: result.requestedCount,
        droppedCount: result.droppedCount,
      },
    });
    reply.status(201);
    return result;
  });

  // -- Quizzes -------------------------------------------------------------
  fastify.get("/quizzes", { preHandler: [requireAuth] }, async (request) => {
    const quizzes = await listQuizzes(fastify.db, requireUserId(request));
    return { quizzes, total: quizzes.length };
  });

  fastify.get("/quizzes/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    return getQuizWithQuestions(fastify.db, requireUserId(request), params.id);
  });

  fastify.put("/quizzes/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    const input = parseBody(updateQuizSchema, request.body);
    const updated = await updateQuiz(fastify.db, requireUserId(request), params.id, input);
    await writeAuditLog(fastify.db, {
      actorId: request.user?.id ?? null,
      action: "quiz.update",
      entityType: "Quiz",
      entityId: params.id,
      detail: { status: updated.quiz.status },
    });
    return updated;
  });

  fastify.delete("/quizzes/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    await deleteQuiz(fastify.db, requireUserId(request), params.id);
    return { ok: true };
  });

  // -- Attempts ------------------------------------------------------------
  fastify.post("/quizzes/:id/attempts", { preHandler: [requireAuth] }, async (request, reply) => {
    const params = parseParams(idParamsSchema, request.params);
    const input = parseBody(createAttemptSchema, request.body);
    const attempt = await startAttempt(fastify.db, requireUserId(request), params.id, input.mode);
    reply.status(201);
    return attempt;
  });

  fastify.post(
    "/quizzes/:id/attempts/:attemptId/answer",
    { preHandler: [requireAuth] },
    async (request) => {
      const params = parseParams(attemptParamsSchema, request.params);
      const input = parseBody(answerSchema, request.body);
      return answerQuestion(
        fastify.db,
        requireUserId(request),
        params.id,
        params.attemptId,
        input.questionId,
        input.answer,
      );
    },
  );

  fastify.post(
    "/quizzes/:id/attempts/:attemptId/submit",
    { preHandler: [requireAuth] },
    async (request) => {
      const params = parseParams(attemptParamsSchema, request.params);
      return submitAttempt(fastify.db, requireUserId(request), params.id, params.attemptId);
    },
  );

  fastify.post(
    "/quizzes/:id/missed-to-flashcards",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const params = parseParams(idParamsSchema, request.params);
      const input = parseBody(missedToFlashcardsSchema, request.body);
      const result = await missedToFlashcards(
        fastify.db,
        requireUserId(request),
        params.id,
        input.attemptId,
        input.deckId,
      );
      reply.status(201);
      return result;
    },
  );
}
