/**
 * Zod contracts for every API input in lomi-study.
 *
 * These schemas are the single source of truth for request validation: the
 * api worker imports them in route handlers and the web worker may import
 * them for client-side validation. The matching TypeScript shapes live in
 * types.ts; the two are kept in sync by the `satisfies z.ZodType<...>` checks
 * on issueCertificateSchema and batchIssueSchema.
 */

import { z } from "zod";
import { CATEGORY_KEYS } from "./constants.js";
import type { BatchIssueInput, IssueCertificateInput } from "./types.js";

const emailSchema = z.string().trim().toLowerCase().email().max(254);

const passwordSchema = z.string().min(12, "Password must be at least 12 characters long.").max(128);

const optionalText = (max: number) => z.string().trim().min(1).max(max).optional();

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: z.string().trim().min(1).max(120).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const requestPasswordResetSchema = z.object({
  email: emailSchema,
});

export type RequestPasswordResetInput = z.infer<typeof requestPasswordResetSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(1).max(256),
  newPassword: passwordSchema,
});

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const issueCertificateSchema = z.object({
  templateKey: z.enum(CATEGORY_KEYS),
  recipientName: z.string().trim().min(1).max(200),
  programLine: z.string().trim().min(1).max(200).default("Freshman Welcoming Program"),
  dateText: optionalText(120),
  placeText: optionalText(120),
  presidentName: optionalText(120),
  presidentTitle: optionalText(120),
  citation: z.string().trim().min(1).max(2000).optional(),
  signatureImageUrl: z.string().trim().url().max(2048).optional(),
}) satisfies z.ZodType<IssueCertificateInput>;

export const batchRecipientSchema = z.object({
  recipientName: z.string().trim().min(1).max(200),
  programLine: z.string().trim().min(1).max(200).optional(),
  dateText: optionalText(120),
  placeText: optionalText(120),
  presidentName: optionalText(120),
  presidentTitle: optionalText(120),
  citation: z.string().trim().min(1).max(2000).optional(),
  signatureImageUrl: z.string().trim().url().max(2048).optional(),
});

export const batchIssueSchema = z.object({
  templateKey: z.enum(CATEGORY_KEYS),
  recipients: z.array(batchRecipientSchema).min(1).max(500),
}) satisfies z.ZodType<BatchIssueInput>;

export const revokeCertificateSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});

export type RevokeCertificateInput = z.infer<typeof revokeCertificateSchema>;

/** Validates the `:token` path parameter of GET /verify/:token. */
export const verifyTokenSchema = z.object({
  token: z.string().trim().min(1).max(128),
});

export type VerifyTokenParams = z.infer<typeof verifyTokenSchema>;

// ---------------------------------------------------------------------------
// Focus Suite (Phase 2)
// ---------------------------------------------------------------------------

export const startFocusSessionSchema = z.object({
  kind: z.enum(["FOCUS", "SHORT_BREAK", "LONG_BREAK"]).default("FOCUS"),
  taskLabel: z.string().trim().min(1).max(120).optional(),
  plannedMinutes: z.number().int().min(1).max(240),
});

export type StartFocusSessionInput = z.infer<typeof startFocusSessionSchema>;

export const completeFocusSessionSchema = z.object({
  endedAt: z.string().datetime({ offset: true }).optional(),
});

export type CompleteFocusSessionInput = z.infer<typeof completeFocusSessionSchema>;

export const abandonFocusSessionSchema = z.object({});

export type AbandonFocusSessionInput = z.infer<typeof abandonFocusSessionSchema>;

export const focusSettingsSchema = z.object({
  focusMinutes: z.number().int().min(1).max(240),
  shortBreakMinutes: z.number().int().min(1).max(60),
  longBreakMinutes: z.number().int().min(1).max(60),
  cyclesBeforeLongBreak: z.number().int().min(2).max(8),
  streakThresholdMinutes: z.number().int().min(1).max(240),
});

export type FocusSettingsInput = z.infer<typeof focusSettingsSchema>;

export const updateLeaderboardProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(40).optional(),
  optIn: z.boolean(),
  anonymous: z.boolean(),
});

export type UpdateLeaderboardProfileInput = z.infer<typeof updateLeaderboardProfileSchema>;

export const createFocusGroupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(["CLASS", "DORM", "CLUB"]),
});

export type CreateFocusGroupInput = z.infer<typeof createFocusGroupSchema>;

export const joinFocusGroupSchema = z.object({
  inviteCode: z.string().trim().min(1).max(32),
});

export type JoinFocusGroupInput = z.infer<typeof joinFocusGroupSchema>;

// ---------------------------------------------------------------------------
// GPA, announcements, flashcards, notes, sync, issuer invites (Phase 3)
// ---------------------------------------------------------------------------

const tagsSchema = z.array(z.string().trim().min(1).max(40)).max(30).default([]);

export const gpaCourseSchema = z.object({
  name: z.string().trim().min(1).max(120),
  code: z.string().trim().min(1).max(20).optional(),
  creditHours: z.number().gt(0).lte(30),
  grade: z.string().trim().min(1).max(4).optional(),
  semester: z.string().trim().min(1).max(40),
  isPlanned: z.boolean().default(false),
  clientId: z.string().trim().min(1).max(64).optional(),
});

export type GpaCourseSchemaInput = z.infer<typeof gpaCourseSchema>;

export const gpaProfileSchema = z.object({
  gradingScaleKey: z.string().trim().min(1).max(64),
});

export type GpaProfileInput = z.infer<typeof gpaProfileSchema>;

export const gpaCalculateSchema = z.object({
  courses: z
    .array(
      z.object({
        creditHours: z.number().gt(0).lte(30),
        grade: z.string().trim().min(1).max(4).nullable().optional(),
        isPlanned: z.boolean().optional(),
      }),
    )
    .max(500),
  includePlanned: z.boolean().optional(),
  gradingScaleKey: z.string().trim().min(1).max(64).optional(),
});

export type GpaCalculateInput = z.infer<typeof gpaCalculateSchema>;

export const targetGpaSchema = z.object({
  currentGpa: z.number().min(0).max(4),
  earnedCredits: z.number().min(0),
  targetGpa: z.number().min(0).max(4),
  remainingCredits: z.number().gt(0),
});

export type TargetGpaInput = z.infer<typeof targetGpaSchema>;

export const ANNOUNCEMENT_TEMPLATES = [
  "EVENT",
  "DEADLINE",
  "CLASS_CANCELLATION",
  "CLUB_CALL",
  "EXAM_NOTICE",
  "GENERAL",
] as const;

export const announcementSchema = z.object({
  template: z.enum(ANNOUNCEMENT_TEMPLATES),
  title: z.string().trim().min(1).max(140),
  body: z.string().trim().min(1).max(4000),
  dateTime: z.string().datetime({ offset: true }).optional(),
  place: z.string().trim().min(1).max(200).optional(),
  audience: z.string().trim().min(1).max(200).optional(),
  contact: z.string().trim().min(1).max(200).optional(),
  callToAction: z.string().trim().min(1).max(200).optional(),
});

export type AnnouncementInput = z.infer<typeof announcementSchema>;

export const deckSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(500).optional(),
  tags: tagsSchema,
  clientId: z.string().trim().min(1).max(64).optional(),
});

export type DeckInput = z.infer<typeof deckSchema>;

export const cardSchema = z.object({
  front: z.string().trim().min(1).max(2000),
  back: z.string().trim().min(1).max(4000),
  imageUrl: z.string().trim().url().max(500).optional(),
  tags: tagsSchema,
  clientId: z.string().trim().min(1).max(64).optional(),
});

export type CardInput = z.infer<typeof cardSchema>;

export const reviewSchema = z.object({
  quality: z.number().int().min(0).max(5),
});

export type ReviewInput = z.infer<typeof reviewSchema>;

export const noteSchema = z.object({
  title: z.string().trim().min(1).max(140),
  bodyMarkdown: z.string().min(1).max(20000),
  tags: tagsSchema,
  deckId: z.string().trim().min(1).max(64).optional(),
  clientId: z.string().trim().min(1).max(64).optional(),
});

export type NoteInput = z.infer<typeof noteSchema>;

export const importSchema = z.object({
  format: z.enum(["csv", "json"]),
  deckId: z.string().trim().min(1).max(64).optional(),
  payload: z.string().min(1).max(1_000_000),
});

export type ImportInput = z.infer<typeof importSchema>;

export const syncPushSchema = z.object({
  operations: z
    .array(
      z.object({
        entityType: z.enum(["course", "deck", "card", "note"]),
        clientId: z.string().trim().min(1).max(64),
        data: z.unknown(),
        updatedAt: z.string().datetime({ offset: true }),
        deleted: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(200),
});

export type SyncPushSchemaInput = z.infer<typeof syncPushSchema>;

export const inviteIssuerSchema = z.object({
  email: emailSchema,
});

export type InviteIssuerInput = z.infer<typeof inviteIssuerSchema>;

export const acceptInviteSchema = z.object({
  token: z.string().trim().min(1).max(256),
  password: passwordSchema,
  name: z.string().trim().min(1).max(120).optional(),
});

export type AcceptInviteSchemaInput = z.infer<typeof acceptInviteSchema>;

// ---------------------------------------------------------------------------
// AI + quizzes (Phase 4)
// ---------------------------------------------------------------------------

export const QUIZ_QUESTION_TYPES = ["MCQ", "TRUE_FALSE", "FILL_BLANK", "SHORT_ANSWER"] as const;

export const quizGenerateSchema = z.object({
  fileId: z.string().trim().min(1).max(64),
  count: z.number().int().min(1).max(30).default(10),
  types: z.array(z.enum(QUIZ_QUESTION_TYPES)).min(1).max(4).optional(),
  allowOutsideKnowledge: z.boolean().default(false),
});

export type QuizGenerateInput = z.infer<typeof quizGenerateSchema>;

export const quizQuestionSchema = z
  .object({
    type: z.enum(QUIZ_QUESTION_TYPES),
    question: z.string().trim().min(3).max(1000),
    options: z.array(z.string().trim().min(1).max(500)).min(2).max(6).optional(),
    answer: z.string().trim().min(1).max(2000),
    explanation: z.string().trim().min(1).max(2000).optional(),
    topic: z.string().trim().min(1).max(80).optional(),
    sourcePage: z.number().int().min(1).optional(),
    sourceSection: z.string().trim().min(1).max(120).optional(),
    excerpt: z.string().trim().min(1).max(2000),
    outsideKnowledge: z.boolean().default(false),
  })
  .refine((q) => q.type !== "MCQ" || (q.options !== undefined && q.options.length >= 2), {
    message: "MCQ questions require at least 2 options.",
    path: ["options"],
  });

export type QuizQuestionSchemaInput = z.infer<typeof quizQuestionSchema>;

/**
 * What the AI must return for quiz generation. `shortfall` is how the
 * model says the source was insufficient instead of inventing questions.
 */
export const quizGenerationOutputSchema = z.object({
  questions: z.array(quizQuestionSchema).min(0).max(30),
  shortfall: z.string().trim().min(1).max(1000).optional(),
});

export type QuizGenerationOutput = z.infer<typeof quizGenerationOutputSchema>;

export const announcementDraftSchema = z.object({
  draft: z.string().trim().min(1).max(4000),
  language: z.enum(["en", "am"]),
});

export type AnnouncementDraft = z.infer<typeof announcementDraftSchema>;

export const draftAnnouncementSchema = z.object({
  announcementId: z.string().trim().min(1).max(64).optional(),
  title: z.string().trim().min(1).max(140),
  body: z.string().trim().min(1).max(4000),
  facts: z.string().trim().min(1).max(4000).optional(),
  tone: z.enum(["formal", "friendly", "urgent"]),
  language: z.enum(["en", "am"]),
});

export type DraftAnnouncementInput = z.infer<typeof draftAnnouncementSchema>;

export const answerSchema = z.object({
  questionId: z.string().trim().min(1).max(64),
  answer: z.string().min(1).max(5000),
});

export type AnswerInput = z.infer<typeof answerSchema>;

export const updateQuizSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  status: z.enum(["DRAFT", "READY"]).optional(),
  /**
   * Full replacement list for the quiz's questions when present: entries
   * with an `id` update that question, entries without one are created,
   * and existing questions absent from the list are deleted (human review).
   */
  questions: z
    .array(quizQuestionSchema.extend({ id: z.string().trim().min(1).max(64).optional() }))
    .max(30)
    .optional(),
});

export type UpdateQuizInput = z.infer<typeof updateQuizSchema>;

export const createAttemptSchema = z.object({
  mode: z.enum(["PRACTICE", "TIMED", "EXAM"]).default("PRACTICE"),
});

export type CreateAttemptInput = z.infer<typeof createAttemptSchema>;

export const missedToFlashcardsSchema = z.object({
  attemptId: z.string().trim().min(1).max(64),
  deckId: z.string().trim().min(1).max(64).optional(),
});

export type MissedToFlashcardsInput = z.infer<typeof missedToFlashcardsSchema>;
