/**
 * Quiz service (Phase 4).
 *
 * Ownership is always the quiz/file owner; a missing row and another
 * user's row both answer 404, so ids cannot be probed.
 *
 * Grounding pipeline (generate): the AI's questions are POST-VALIDATED
 * here — the excerpt MUST appear verbatim (case-insensitive) in the
 * extracted source text, MCQ questions need >= 2 options, and empty
 * answers are dropped. Dropped questions are counted in `droppedCount`.
 * A source under 500 chars returns fewer questions with
 * `insufficientSource` set; it is never padded with invented questions.
 *
 * Grading is server-side, deterministic, and honest: MCQ/TRUE_FALSE
 * exact match; FILL_BLANK case-insensitive trimmed match; SHORT_ANSWER
 * normalised exact/contains match, labelled auto-graded-by-exact-match
 * (review manually) — the AI never grades anything.
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { PrismaClient, Quiz, QuizAttempt, QuizQuestion, UploadedFile } from "@prisma/client";
import type {
  QuizAttemptPublic,
  QuizGenerationResult,
  QuizPublic,
  QuizQuestionPublic,
  QuizResult,
} from "@lomi-study/shared";
import type { AppConfig } from "../config.js";
import { ApiError, notFound } from "../errors.js";
import { createProvider } from "../ai/provider.js";
import { generateQuizQuestions } from "./ai.js";
import {
  MAX_DAILY_UPLOAD_BYTES,
  MAX_FILE_BYTES,
  UPLOAD_DIR,
  excerptAppearsInSource,
  extractText,
  isAcceptedUpload,
  sanitiseFileName,
  type ExtractedPage,
} from "./files.js";

export const TIMED_ATTEMPT_MINUTES = 60;
export const MIN_SOURCE_CHARS = 500;

export function toQuizPublic(
  quiz: Quiz & { _count?: { questions: number } },
  questionCount?: number,
): QuizPublic {
  return {
    id: quiz.id,
    userId: quiz.userId,
    fileId: quiz.fileId,
    title: quiz.title,
    sourceName: quiz.sourceName,
    allowOutsideKnowledge: quiz.allowOutsideKnowledge,
    status: quiz.status,
    questionCount: questionCount ?? quiz._count?.questions ?? 0,
    createdAt: quiz.createdAt.toISOString(),
    updatedAt: quiz.updatedAt.toISOString(),
  };
}

export function toQuizQuestionPublic(
  question: QuizQuestion,
  sourceName: string,
): QuizQuestionPublic {
  return {
    id: question.id,
    type: question.type,
    question: question.question,
    options: Array.isArray(question.options) ? (question.options as string[]) : null,
    answer: question.answer,
    explanation: question.explanation,
    topic: question.topic,
    sourceRef: {
      fileName: sourceName,
      page: question.sourcePage,
      section: question.sourceSection,
    },
    excerpt: question.excerpt,
    outsideKnowledge: question.outsideKnowledge,
    order: question.order,
  };
}

export function toQuizAttemptPublic(attempt: QuizAttempt): QuizAttemptPublic {
  return {
    id: attempt.id,
    quizId: attempt.quizId,
    mode: attempt.mode,
    startedAt: attempt.startedAt.toISOString(),
    submittedAt: attempt.submittedAt?.toISOString() ?? null,
    score: attempt.score,
    answers: (attempt.answers as Record<string, string> | null) ?? null,
  };
}

// ---------------------------------------------------------------------------
// Uploaded files
// ---------------------------------------------------------------------------

export async function getOwnedFile(
  db: PrismaClient,
  userId: string,
  fileId: string,
): Promise<UploadedFile> {
  const file = await db.uploadedFile.findFirst({ where: { id: fileId, userId } });
  if (!file) throw notFound(`No file with id "${fileId}".`);
  return file;
}

export interface StoreUploadInput {
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}

export interface StoreUploadResult {
  fileId: string;
  fileName: string;
  pageCount: number | null;
  extractedChars: number;
  ocrAvailable: boolean;
  warning?: string;
}

export async function storeUpload(
  db: PrismaClient,
  userId: string,
  input: StoreUploadInput,
): Promise<StoreUploadResult> {
  if (!isAcceptedUpload(input.fileName, input.mimeType)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Unsupported file type.");
  }
  if (input.buffer.length > MAX_FILE_BYTES) {
    throw new ApiError(413, "FILE_TOO_LARGE", "File exceeds the 20 MB limit.");
  }
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  const today = await db.uploadedFile.aggregate({
    where: { userId, createdAt: { gte: dayStart } },
    _sum: { sizeBytes: true },
  });
  if ((today._sum.sizeBytes ?? 0) + input.buffer.length > MAX_DAILY_UPLOAD_BYTES) {
    throw new ApiError(429, "UPLOAD_DAILY_QUOTA_EXCEEDED", "Daily upload quota (50 MB) exceeded.");
  }
  const extracted = await extractText(input.buffer, input.mimeType, input.fileName);
  const id = randomUUID();
  const storagePath = path.join(UPLOAD_DIR, userId, `${id}-${sanitiseFileName(input.fileName)}`);
  await fs.promises.mkdir(path.dirname(storagePath), { recursive: true });
  await fs.promises.writeFile(storagePath, input.buffer);
  await db.uploadedFile.create({
    data: {
      id,
      userId,
      fileName: input.fileName,
      mimeType: input.mimeType,
      sizeBytes: input.buffer.length,
      storagePath,
      extractedText: extracted.text,
      pageCount: extracted.pageCount,
    },
  });
  return {
    fileId: id,
    fileName: input.fileName,
    pageCount: extracted.pageCount,
    extractedChars: extracted.text?.length ?? 0,
    ocrAvailable: extracted.ocrAvailable,
    ...(extracted.ocrAvailable
      ? {}
      : { warning: "OCR is not available in this build; upload a PDF or text file instead" }),
  };
}

export async function listUploadedFiles(db: PrismaClient, userId: string) {
  const files = await db.uploadedFile.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
  return files.map((file) => ({
    id: file.id,
    fileName: file.fileName,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    pageCount: file.pageCount,
    extractedChars: file.extractedText?.length ?? 0,
    ocrAvailable: file.mimeType.startsWith("image/") ? false : true,
    createdAt: file.createdAt.toISOString(),
  }));
}

// ---------------------------------------------------------------------------
// Quiz generation (grounded)
// ---------------------------------------------------------------------------

export interface GenerateQuizOptions {
  fileId: string;
  count: number;
  types?: Array<"MCQ" | "TRUE_FALSE" | "FILL_BLANK" | "SHORT_ANSWER">;
  allowOutsideKnowledge: boolean;
}

export function pagesFromExtractedText(text: string): ExtractedPage[] {
  return [{ page: 1, text }];
}

export async function generateQuiz(
  db: PrismaClient,
  userId: string,
  config: AppConfig,
  options: GenerateQuizOptions,
): Promise<QuizGenerationResult> {
  const file = await getOwnedFile(db, userId, options.fileId);
  const sourceText = file.extractedText ?? "";
  const insufficient =
    sourceText.length < MIN_SOURCE_CHARS
      ? `Source text is only ${sourceText.length} characters; fewer questions could be grounded in it.`
      : undefined;
  const pages: ExtractedPage[] = [{ page: 1, text: sourceText }];
  const output = await generateQuizQuestions(
    db,
    userId,
    config,
    {
      fileId: file.id,
      count: options.count,
      types: options.types,
      allowOutsideKnowledge: options.allowOutsideKnowledge,
      pages,
    },
    createProvider(config),
  );

  // POST-VALIDATE every question: verbatim excerpt, non-empty answer,
  // MCQ needs >= 2 options. Drop failures and count them.
  const warnings: string[] = [];
  if (output.shortfall) warnings.push(output.shortfall);
  if (insufficient) warnings.push(insufficient);
  const kept: Array<{
    type: "MCQ" | "TRUE_FALSE" | "FILL_BLANK" | "SHORT_ANSWER";
    question: string;
    options?: string[];
    answer: string;
    explanation?: string;
    topic?: string;
    sourcePage?: number;
    sourceSection?: string;
    excerpt: string;
    outsideKnowledge: boolean;
  }> = [];
  let droppedCount = 0;
  for (const question of output.questions.slice(0, options.count)) {
    const excerptOk = excerptAppearsInSource(question.excerpt, sourceText);
    const answerOk = question.answer.trim().length > 0;
    const optionsOk =
      question.type !== "MCQ" || (question.options !== undefined && question.options.length >= 2);
    if (!excerptOk || !answerOk || !optionsOk) {
      droppedCount += 1;
      warnings.push(
        `Dropped a ${question.type} question: ` +
          (!excerptOk
            ? "its excerpt does not appear verbatim in the source."
            : !answerOk
              ? "its answer is empty."
              : "an MCQ needs at least 2 options."),
      );
      continue;
    }
    kept.push({
      type: question.type,
      question: question.question,
      options: question.options,
      answer: question.answer,
      explanation: question.explanation,
      topic: question.topic,
      sourcePage: question.sourcePage,
      sourceSection: question.sourceSection,
      excerpt: question.excerpt,
      outsideKnowledge: question.outsideKnowledge ?? false,
    });
  }

  const quiz = await db.quiz.create({
    data: {
      userId,
      fileId: file.id,
      title: `Quiz — ${file.fileName}`,
      sourceName: file.fileName,
      allowOutsideKnowledge: options.allowOutsideKnowledge,
      status: "DRAFT",
      questions: {
        create: kept.map((question, index) => ({ ...question, order: index })),
      },
    },
    include: { _count: { select: { questions: true } } },
  });
  return {
    quizId: quiz.id,
    generatedCount: kept.length,
    requestedCount: options.count,
    droppedCount,
    warnings,
    ...(insufficient ? { insufficientSource: insufficient } : {}),
  };
}

// ---------------------------------------------------------------------------
// Quiz CRUD (owner-only, human-review step)
// ---------------------------------------------------------------------------

export async function getOwnedQuiz(
  db: PrismaClient,
  userId: string,
  quizId: string,
): Promise<Quiz> {
  const quiz = await db.quiz.findFirst({ where: { id: quizId, userId } });
  if (!quiz) throw notFound(`No quiz with id "${quizId}".`);
  return quiz;
}

export async function listQuizzes(db: PrismaClient, userId: string): Promise<QuizPublic[]> {
  const quizzes = await db.quiz.findMany({
    where: { userId },
    include: { _count: { select: { questions: true } } },
    orderBy: { createdAt: "desc" },
  });
  return quizzes.map((quiz) => toQuizPublic(quiz));
}

export async function getQuizWithQuestions(
  db: PrismaClient,
  userId: string,
  quizId: string,
): Promise<{ quiz: QuizPublic; questions: QuizQuestionPublic[] }> {
  const quiz = await getOwnedQuiz(db, userId, quizId);
  const questions = await db.quizQuestion.findMany({
    where: { quizId: quiz.id },
    orderBy: { order: "asc" },
  });
  const count = questions.length;
  return {
    quiz: toQuizPublic(quiz, count),
    questions: questions.map((q) => toQuizQuestionPublic(q, quiz.sourceName)),
  };
}

export interface UpdateQuizInput {
  title?: string;
  status?: "DRAFT" | "READY";
  questions?: Array<{
    id?: string;
    type: "MCQ" | "TRUE_FALSE" | "FILL_BLANK" | "SHORT_ANSWER";
    question: string;
    options?: string[];
    answer: string;
    explanation?: string;
    topic?: string;
    sourcePage?: number;
    sourceSection?: string;
    excerpt: string;
    outsideKnowledge: boolean;
  }>;
}

export async function updateQuiz(
  db: PrismaClient,
  userId: string,
  quizId: string,
  input: UpdateQuizInput,
): Promise<{ quiz: QuizPublic; questions: QuizQuestionPublic[] }> {
  const quiz = await getOwnedQuiz(db, userId, quizId);
  await db.$transaction(async (tx) => {
    if (input.title !== undefined || input.status !== undefined) {
      await tx.quiz.update({
        where: { id: quiz.id },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
        },
      });
    }
    if (input.questions !== undefined) {
      const seenIds = new Set<string>();
      for (const [index, question] of input.questions.entries()) {
        const data: {
          type: "MCQ" | "TRUE_FALSE" | "FILL_BLANK" | "SHORT_ANSWER";
          question: string;
          options?: string[];
          answer: string;
          explanation: string | null;
          topic: string | null;
          sourcePage: number | null;
          sourceSection: string | null;
          excerpt: string;
          outsideKnowledge: boolean;
          order: number;
        } = {
          type: question.type,
          question: question.question,
          answer: question.answer,
          explanation: question.explanation ?? null,
          topic: question.topic ?? null,
          sourcePage: question.sourcePage ?? null,
          sourceSection: question.sourceSection ?? null,
          excerpt: question.excerpt,
          outsideKnowledge: question.outsideKnowledge,
          order: index,
        };
        if (question.options !== undefined) data.options = question.options;
        if (question.id) {
          const existing = await tx.quizQuestion.findFirst({
            where: { id: question.id, quizId: quiz.id },
          });
          if (!existing) throw notFound(`No question with id "${question.id}".`);
          seenIds.add(question.id);
          await tx.quizQuestion.update({ where: { id: question.id }, data });
        } else {
          const created = await tx.quizQuestion.create({
            data: { quizId: quiz.id, ...data },
          });
          seenIds.add(created.id);
        }
      }
      // Delete questions absent from the replacement list (review step).
      await tx.quizQuestion.deleteMany({
        where: { quizId: quiz.id, id: { notIn: [...seenIds] } },
      });
    }
  });
  return getQuizWithQuestions(db, userId, quizId);
}

export async function deleteQuiz(db: PrismaClient, userId: string, quizId: string): Promise<void> {
  const quiz = await getOwnedQuiz(db, userId, quizId);
  await db.quiz.delete({ where: { id: quiz.id } });
}

// ---------------------------------------------------------------------------
// Attempts + grading
// ---------------------------------------------------------------------------

export function normaliseAnswer(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function gradeAnswer(
  question: QuizQuestion,
  answer: string,
): { correct: boolean; shortAnswerAutoGraded: boolean } {
  const given = normaliseAnswer(answer);
  const expected = normaliseAnswer(question.answer);
  switch (question.type) {
    case "MCQ":
    case "TRUE_FALSE":
      return { correct: given === expected, shortAnswerAutoGraded: false };
    case "FILL_BLANK":
      return { correct: given === expected, shortAnswerAutoGraded: false };
    case "SHORT_ANSWER":
      // Normalised exact/contains match ONLY, labelled as such. The AI
      // never grades short answers; a non-match is "needs review".
      return {
        correct:
          given === expected ||
          (given.length > 0 && expected.includes(given)) ||
          (expected.length > 0 && given.includes(expected)),
        shortAnswerAutoGraded: true,
      };
    default:
      return { correct: false, shortAnswerAutoGraded: false };
  }
}

export async function getOwnedAttempt(
  db: PrismaClient,
  userId: string,
  quizId: string,
  attemptId: string,
): Promise<QuizAttempt> {
  const attempt = await db.quizAttempt.findFirst({
    where: { id: attemptId, quizId, userId },
  });
  if (!attempt) throw notFound(`No attempt with id "${attemptId}".`);
  return attempt;
}

export async function startAttempt(
  db: PrismaClient,
  userId: string,
  quizId: string,
  mode: "PRACTICE" | "TIMED" | "EXAM",
): Promise<QuizAttemptPublic> {
  const quiz = await getOwnedQuiz(db, userId, quizId);
  if (quiz.status !== "READY") {
    throw new ApiError(400, "VALIDATION_ERROR", "Only READY quizzes can be attempted.");
  }
  const attempt = await db.quizAttempt.create({
    data: { quizId: quiz.id, userId, mode, answers: {} },
  });
  return toQuizAttemptPublic(attempt);
}

export interface AnswerResult {
  ok: boolean;
  correct?: boolean;
  explanation?: string | null;
}

export async function answerQuestion(
  db: PrismaClient,
  userId: string,
  quizId: string,
  attemptId: string,
  questionId: string,
  answer: string,
): Promise<AnswerResult> {
  const attempt = await getOwnedAttempt(db, userId, quizId, attemptId);
  if (attempt.submittedAt) {
    throw new ApiError(400, "VALIDATION_ERROR", "This attempt was already submitted.");
  }
  const question = await db.quizQuestion.findFirst({ where: { id: questionId, quizId } });
  if (!question) throw notFound(`No question with id "${questionId}".`);
  const answers = { ...((attempt.answers as Record<string, string> | null) ?? {}) };
  answers[questionId] = answer;
  await db.quizAttempt.update({ where: { id: attempt.id }, data: { answers } });
  if (attempt.mode === "PRACTICE") {
    const graded = gradeAnswer(question, answer);
    return { ok: true, correct: graded.correct, explanation: question.explanation };
  }
  // TIMED / EXAM: store silently, no feedback until submit.
  return { ok: true };
}

export async function submitAttempt(
  db: PrismaClient,
  userId: string,
  quizId: string,
  attemptId: string,
): Promise<QuizResult> {
  const attempt = await getOwnedAttempt(db, userId, quizId, attemptId);
  if (attempt.submittedAt) {
    throw new ApiError(400, "VALIDATION_ERROR", "This attempt was already submitted.");
  }
  if (attempt.mode === "TIMED") {
    const deadline = attempt.startedAt.getTime() + TIMED_ATTEMPT_MINUTES * 60 * 1000;
    if (Date.now() > deadline) {
      throw new ApiError(422, "ATTEMPT_EXPIRED", "The 60-minute timed limit has expired.");
    }
  }
  const quiz = await getOwnedQuiz(db, userId, quizId);
  const questions = await db.quizQuestion.findMany({
    where: { quizId: quiz.id },
    orderBy: { order: "asc" },
  });
  const answers = (attempt.answers as Record<string, string> | null) ?? {};
  let score = 0;
  const missedQuestionIds: string[] = [];
  const shortAnswerAutoGradedIds: string[] = [];
  const perTopicMap = new Map<string, { correct: number; total: number }>();
  for (const question of questions) {
    const topic = question.topic ?? "General";
    const entry = perTopicMap.get(topic) ?? { correct: 0, total: 0 };
    entry.total += 1;
    const given = answers[question.id];
    const graded =
      given === undefined
        ? { correct: false, shortAnswerAutoGraded: false }
        : gradeAnswer(question, given);
    if (question.type === "SHORT_ANSWER") shortAnswerAutoGradedIds.push(question.id);
    if (graded.correct) {
      score += 1;
      entry.correct += 1;
    } else {
      missedQuestionIds.push(question.id);
    }
    perTopicMap.set(topic, entry);
  }
  const result: QuizResult = {
    score,
    total: questions.length,
    perTopic: [...perTopicMap.entries()]
      .map(([topic, counts]) => ({ topic, ...counts }))
      .sort((a, b) => a.topic.localeCompare(b.topic)),
    missedQuestionIds,
    shortAnswerAutoGradedIds,
  };
  await db.quizAttempt.update({
    where: { id: attempt.id },
    data: { submittedAt: new Date(), score },
  });
  return result;
}

// ---------------------------------------------------------------------------
// Missed questions → flashcards
// ---------------------------------------------------------------------------

export async function missedToFlashcards(
  db: PrismaClient,
  userId: string,
  quizId: string,
  attemptId: string,
  deckId?: string,
): Promise<{ created: number; deckId: string }> {
  const attempt = await getOwnedAttempt(db, userId, quizId, attemptId);
  if (!attempt.submittedAt) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Submit the attempt before converting missed questions.",
    );
  }
  const quiz = await getOwnedQuiz(db, userId, quizId);
  const questions = await db.quizQuestion.findMany({
    where: { quizId: quiz.id },
    orderBy: { order: "asc" },
  });
  const answers = (attempt.answers as Record<string, string> | null) ?? {};
  const missed = questions.filter((question) => {
    const given = answers[question.id];
    return given === undefined || !gradeAnswer(question, given).correct;
  });
  let deck: { id: string };
  if (deckId) {
    const owned = await db.deck.findFirst({ where: { id: deckId, userId } });
    if (!owned) throw notFound(`No deck with id "${deckId}".`);
    deck = owned;
  } else {
    deck = await db.deck.create({
      data: { userId, name: `Quiz: ${quiz.title}`, description: null, tags: [] },
    });
  }
  for (const question of missed) {
    const back = question.explanation
      ? `${question.answer}\n${question.explanation}`
      : question.answer;
    await db.card.create({
      data: {
        deckId: deck.id,
        front: question.question,
        back,
        tags: question.topic ? [question.topic] : [],
        easeFactor: 2.5,
        intervalDays: 0,
        repetitions: 0,
        dueAt: new Date(),
      },
    });
  }
  return { created: missed.length, deckId: deck.id };
}
