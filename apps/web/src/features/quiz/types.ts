/**
 * Quiz feature — types.
 *
 * Canonical shapes live in @lomi-study/shared (Phase 4) and are
 * re-exported here so the pages import from one place. Only the
 * web-side views stay local:
 * - QuizPublic is the merged list+detail view the pages use (the API
 *   returns the envelope { quiz, questions } for detail and a bare
 *   list item carrying questionCount for lists), so userId/fileId/
 *   questionCount are optional here even though the shared list shape
 *   requires them.
 * - QuizUploadResult is the upload endpoint's response (fileId, not
 *   the list shape's id).
 * - QuizAnswerResult / MissedToFlashcardsResult have no shared
 *   counterpart yet (route-response shapes).
 */
import type {
  AttemptMode,
  QuizAttemptPublic,
  QuizGenerateInput,
  QuizGenerationResult,
  QuizQuestionPublic,
  QuizQuestionType,
  QuizResult,
  QuizStatus,
} from "@lomi-study/shared";
import { QUIZ_QUESTION_TYPES } from "@lomi-study/shared";

export type {
  AttemptMode,
  QuizAttemptPublic,
  QuizGenerateInput,
  QuizGenerationResult,
  QuizQuestionPublic,
  QuizQuestionType,
  QuizResult,
  QuizStatus,
};
export { QUIZ_QUESTION_TYPES };

/** Attempt mode, as the pages call it. */
export type QuizMode = AttemptMode;

/** Generation result, as the pages call it. */
export type QuizGenerateResult = QuizGenerationResult;

/** Submit result, as the pages call it. */
export type QuizSubmitResult = QuizResult;

export type QuizSourceRef = QuizQuestionPublic["sourceRef"];

export type QuizTopicScore = QuizResult["perTopic"][number];

export interface QuizPublic {
  id: string;
  title: string;
  sourceName: string;
  allowOutsideKnowledge: boolean;
  status: QuizStatus;
  createdAt: string;
  updatedAt: string;
  /** Question count on list responses (which carry no questions array). */
  questionCount?: number;
  questions?: QuizQuestionPublic[];
}

export interface QuizUploadResult {
  fileId: string;
  fileName: string;
  pageCount: number;
  extractedChars: number;
  ocrAvailable: boolean;
}

export interface QuizAnswerResult {
  correct: boolean | null;
  explanation?: string;
  ok?: boolean;
}

export interface MissedToFlashcardsResult {
  created: number;
  deckId: string;
}

export const QUIZ_ACCEPTED_EXTENSIONS = [
  ".pdf",
  ".docx",
  ".pptx",
  ".txt",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
] as const;

export const QUIZ_IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp", ".gif"] as const;

export function isImageFileName(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return QUIZ_IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function isAcceptedQuizFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return QUIZ_ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** "mm:ss" countdown display; never negative. */
export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
