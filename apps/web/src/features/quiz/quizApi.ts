/**
 * Quiz API client. Mirrors lib/api.ts (same-origin base, session cookie,
 * x-csrf-token when present). Shapes match the Phase 4 contract in
 * ./types.ts. Upload uses multipart/form-data with the field "file".
 */
import { ApiError } from "../../lib/api";
import { config } from "../../config";
import type {
  MissedToFlashcardsResult,
  QuizAnswerResult,
  QuizAttemptPublic,
  QuizGenerateInput,
  QuizGenerateResult,
  QuizMode,
  QuizPublic,
  QuizQuestionPublic,
  QuizStatus,
  QuizSubmitResult,
  QuizUploadResult,
} from "./types";

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1] ?? "") : null;
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (method !== "GET" && method !== "HEAD") {
    const csrf = readCookie("lomi_csrf");
    if (csrf) {
      headers["x-csrf-token"] = csrf;
    }
  }
  const response = await fetch(`${config.apiBase}${path}`, {
    method,
    headers,
    credentials: "include",
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  const data: unknown = text.length > 0 ? (JSON.parse(text) as unknown) : null;
  if (!response.ok) {
    const message =
      data !== null &&
      typeof data === "object" &&
      "message" in data &&
      typeof data.message === "string"
        ? data.message
        : `Request failed with status ${response.status}`;
    throw new ApiError(response.status, message, data);
  }
  return data as T;
}

export async function uploadQuizFile(file: File): Promise<QuizUploadResult> {
  const form = new FormData();
  form.append("file", file);
  const headers: Record<string, string> = {};
  const csrf = readCookie("lomi_csrf");
  if (csrf) {
    headers["x-csrf-token"] = csrf;
  }
  const response = await fetch(`${config.apiBase}/quizzes/upload`, {
    method: "POST",
    headers,
    credentials: "include",
    body: form,
  });
  const text = await response.text();
  const data: unknown = text.length > 0 ? (JSON.parse(text) as unknown) : null;
  if (!response.ok) {
    const message =
      data !== null &&
      typeof data === "object" &&
      "message" in data &&
      typeof data.message === "string"
        ? data.message
        : `Request failed with status ${response.status}`;
    throw new ApiError(response.status, message, data);
  }
  return data as QuizUploadResult;
}

export async function generateQuiz(input: QuizGenerateInput): Promise<QuizGenerateResult> {
  return request<QuizGenerateResult>("/quizzes/generate", { method: "POST", body: input });
}

export async function listQuizzes(): Promise<QuizPublic[]> {
  const data = await request<QuizPublic[] | { quizzes: QuizPublic[] }>("/quizzes");
  return Array.isArray(data) ? data : data.quizzes;
}

export async function getQuiz(id: string): Promise<QuizPublic> {
  const data = await request<QuizPublic | { quiz: QuizPublic; questions: QuizQuestionPublic[] }>(
    `/quizzes/${encodeURIComponent(id)}`,
  );
  return normalizeQuizWithQuestions(data);
}

/**
 * The real API returns GET /quizzes/:id (and PUT) as the envelope
 * { quiz, questions } — the task brief described a flat QuizPublic with
 * embedded questions. Normalise both shapes to the flat form the pages
 * use, so either shape works.
 */
export function normalizeQuizWithQuestions(
  data: QuizPublic | { quiz: QuizPublic; questions: QuizQuestionPublic[] },
): QuizPublic {
  if (data !== null && typeof data === "object" && "quiz" in data && "questions" in data) {
    const envelope = data as { quiz: QuizPublic; questions: QuizQuestionPublic[] };
    return { ...envelope.quiz, questions: envelope.questions };
  }
  return data as QuizPublic;
}

export interface QuizUpdateInput {
  title?: string;
  status?: QuizStatus;
  questions?: QuizQuestionPublic[];
}

/**
 * The update endpoint takes questions in the flat schema shape
 * (sourcePage/sourceSection, not the nested sourceRef the read
 * endpoints return), so map them on the way out.
 */
export function toUpdateQuestion(question: QuizQuestionPublic): Record<string, unknown> {
  return {
    id: question.id,
    type: question.type,
    question: question.question,
    ...(question.options ? { options: question.options } : {}),
    answer: question.answer,
    ...(question.explanation ? { explanation: question.explanation } : {}),
    ...(question.topic ? { topic: question.topic } : {}),
    ...(question.sourceRef.page != null ? { sourcePage: question.sourceRef.page } : {}),
    ...(question.sourceRef.section ? { sourceSection: question.sourceRef.section } : {}),
    excerpt: question.excerpt,
    outsideKnowledge: question.outsideKnowledge,
  };
}

export async function updateQuiz(id: string, input: QuizUpdateInput): Promise<QuizPublic> {
  const body: Record<string, unknown> = {};
  if (input.title !== undefined) body.title = input.title;
  if (input.status !== undefined) body.status = input.status;
  if (input.questions !== undefined) {
    body.questions = input.questions.map((question) => toUpdateQuestion(question));
  }
  const data = await request<QuizPublic | { quiz: QuizPublic; questions: QuizQuestionPublic[] }>(
    `/quizzes/${encodeURIComponent(id)}`,
    { method: "PUT", body },
  );
  return normalizeQuizWithQuestions(data);
}

export async function deleteQuiz(id: string): Promise<void> {
  await request<void>(`/quizzes/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function startAttempt(quizId: string, mode: QuizMode): Promise<QuizAttemptPublic> {
  return request<QuizAttemptPublic>(`/quizzes/${encodeURIComponent(quizId)}/attempts`, {
    method: "POST",
    body: { mode },
  });
}

export async function answerQuestion(
  quizId: string,
  attemptId: string,
  questionId: string,
  answer: string,
): Promise<QuizAnswerResult> {
  return request<QuizAnswerResult>(
    `/quizzes/${encodeURIComponent(quizId)}/attempts/${encodeURIComponent(attemptId)}/answer`,
    { method: "POST", body: { questionId, answer } },
  );
}

export async function submitAttempt(quizId: string, attemptId: string): Promise<QuizSubmitResult> {
  return request<QuizSubmitResult>(
    `/quizzes/${encodeURIComponent(quizId)}/attempts/${encodeURIComponent(attemptId)}/submit`,
    { method: "POST" },
  );
}

export async function missedToFlashcards(
  quizId: string,
  attemptId: string,
  deckId?: string,
): Promise<MissedToFlashcardsResult> {
  return request<MissedToFlashcardsResult>(
    `/quizzes/${encodeURIComponent(quizId)}/missed-to-flashcards`,
    { method: "POST", body: { attemptId, deckId } },
  );
}
