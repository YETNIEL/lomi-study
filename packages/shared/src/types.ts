/**
 * Public API shapes for lomi-study.
 *
 * These are the shapes the api returns and the web app consumes. Dates are
 * ISO 8601 strings. No field here is `any`; nullable fields use `| null`
 * (values coming back from the database) while input-only fields use `?`
 * (values the caller may omit).
 */

import type { CategoryKey, Role } from "./constants.js";

export type { CategoryKey, Role };

export type CertificateStatus = "VALID" | "REVOKED";

export interface UserPublic {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  emailVerified: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * The design payload stored as CertificateTemplate.designJson.
 * Colours are the exact hex values from the original prototype (verified
 * against its stylesheet, 2026-11-28). `bandGradient` is present only for
 * the supervisor design, whose teal band is a three-stop gradient.
 */
export interface CertificateDesign {
  design: CategoryKey;
  colors: {
    background: string;
    accent: string;
    frame: string;
    bandGradient?: readonly [string, string, string];
  };
  fonts: {
    display: string;
    body: string;
    alt: string;
    sans: string;
  };
}

export interface TemplatePublic {
  id: string;
  key: CategoryKey;
  label: string;
  code: string;
  citation: string;
  design: CertificateDesign;
}

export interface CertificatePublic {
  id: string;
  number: string;
  /** Public verification token; printed on the certificate (QR code) and used as /verify/:token. */
  publicToken: string;
  eventCode: string;
  sequence: number;
  batchId: string | null;
  recipientName: string;
  programLine: string;
  dateText: string | null;
  placeText: string | null;
  presidentName: string | null;
  presidentTitle: string | null;
  citation: string;
  signatureImageUrl: string | null;
  status: CertificateStatus;
  issuedAt: string;
  revokedAt: string | null;
  revokeReason: string | null;
  templateKey: CategoryKey;
  issuedById: string;
}

export interface VerifyResponse {
  valid: boolean;
  certificate: CertificatePublic | null;
  /**
   * Why verification failed, when it did. `null` when the certificate is
   * valid. Values: "not_found" (no certificate has this token) or "revoked"
   * (the certificate was revoked; see certificate.revokeReason).
   */
  reason: string | null;
}

export interface IssueCertificateInput {
  templateKey: CategoryKey;
  recipientName: string;
  /** Defaults to "Freshman Welcoming Program" when omitted. */
  programLine?: string;
  dateText?: string;
  placeText?: string;
  presidentName?: string;
  presidentTitle?: string;
  /** Overrides the template's default citation for this certificate only. */
  citation?: string;
  signatureImageUrl?: string;
}

export interface BatchRecipientInput {
  recipientName: string;
  programLine?: string;
  dateText?: string;
  placeText?: string;
  presidentName?: string;
  presidentTitle?: string;
  citation?: string;
  signatureImageUrl?: string;
}

export interface BatchIssueInput {
  templateKey: CategoryKey;
  recipients: BatchRecipientInput[];
}

// ---------------------------------------------------------------------------
// Focus Suite (Phase 2)
// ---------------------------------------------------------------------------

export type FocusKind = "FOCUS" | "SHORT_BREAK" | "LONG_BREAK";

export type FocusSessionStatus = "ACTIVE" | "COMPLETED" | "ABANDONED";

export interface FocusSessionPublic {
  id: string;
  userId: string;
  kind: FocusKind;
  taskLabel: string | null;
  status: FocusSessionStatus;
  plannedMinutes: number;
  startedAt: string;
  endedAt: string | null;
  pausedSeconds: number;
  pausedAt: string | null;
  focusedMinutes: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface FocusSettings {
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  cyclesBeforeLongBreak: number;
  streakThresholdMinutes: number;
}

export interface StreakDayInfo {
  date: string;
  focusedMinutes: number;
  counted: boolean;
}

export interface StreakInfo {
  currentStreak: number;
  longestStreak: number;
  todayMinutes: number;
  thresholdMinutes: number;
  countedToday: boolean;
  days: StreakDayInfo[];
}

export type LeaderboardPeriod = "WEEKLY" | "ALL_TIME";

export interface LeaderboardRow {
  rank: number;
  displayName: string;
  focusedMinutes: number;
  streak: number;
  anonymous: boolean;
  /** Present only for non-anonymous rows; never exposed for anonymous rows. */
  userId?: string;
}

export interface LeaderboardResponse {
  period: LeaderboardPeriod;
  periodKey: string;
  rows: LeaderboardRow[];
}

export type FocusGroupType = "CLASS" | "DORM" | "CLUB";

export interface FocusGroupMemberPublic {
  id: string;
  userId: string;
  displayName: string | null;
  isHost: boolean;
  joinedAt: string;
}

export interface FocusGroupPublic {
  id: string;
  name: string;
  type: FocusGroupType;
  inviteCode: string;
  createdById: string;
  createdAt: string;
  memberCount: number;
  members?: FocusGroupMemberPublic[];
}

/** Envelope for GET /focus/sessions/me (house style: lists return envelopes). */
export interface MyFocusSessionsResponse {
  sessions: FocusSessionPublic[];
  total: number;
}

/** Envelope for GET /focus/groups/me (house style: lists return envelopes). */
export interface MyFocusGroupsResponse {
  groups: FocusGroupPublic[];
  total: number;
}

// ---------------------------------------------------------------------------
// GPA, announcements, flashcards, notes, sync (Phase 3)
// ---------------------------------------------------------------------------

export interface GpaCoursePublic {
  id: string;
  name: string;
  code: string | null;
  creditHours: number;
  grade: string | null;
  semester: string;
  isPlanned: boolean;
  clientId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GpaProfilePublic {
  id: string;
  userId: string;
  gradingScaleKey: string;
  /** The UNVERIFIED label for the active grading scale; always shown with the GPA. */
  gradingScaleLabel: string;
  createdAt: string;
  updatedAt: string;
}

export interface GpaCalculationResult {
  gpa: number | null;
  totalCredits: number;
  excludedCount: number;
  formula: string;
  /** The UNVERIFIED label for the grading scale the calculation used. */
  gradingScaleLabel: string;
}

export interface TargetGpaResult {
  requiredAveragePoints: number | null;
  feasible: boolean;
  explanation: string;
}

export type AnnouncementTemplate =
  "EVENT" | "DEADLINE" | "CLASS_CANCELLATION" | "CLUB_CALL" | "EXAM_NOTICE" | "GENERAL";

export interface AnnouncementPublic {
  id: string;
  userId: string;
  template: AnnouncementTemplate;
  title: string;
  body: string;
  dateTime: string | null;
  place: string | null;
  audience: string | null;
  contact: string | null;
  callToAction: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeckPublic {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  tags: string[];
  cardCount: number;
  clientId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CardPublic {
  id: string;
  deckId: string;
  front: string;
  back: string;
  imageUrl: string | null;
  tags: string[];
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  dueAt: string;
  clientId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewResult {
  card: CardPublic;
  nextDueAt: string;
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
}

export interface NotePublic {
  id: string;
  userId: string;
  title: string;
  bodyMarkdown: string;
  tags: string[];
  deckId: string | null;
  clientId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type SyncEntityType = "course" | "deck" | "card" | "note";

export interface SyncOperation {
  entityType: SyncEntityType;
  clientId: string;
  data: unknown;
  updatedAt: string;
  deleted?: boolean;
}

export interface SyncPushInput {
  operations: SyncOperation[];
}

export interface SyncPushResult {
  applied: string[];
  conflicts: Array<{ clientId: string; serverUpdatedAt: string }>;
}

export interface SyncChange {
  entityType: SyncEntityType;
  clientId: string;
  data: unknown;
  updatedAt: string;
  deleted: boolean;
}

export interface SyncPullResult {
  since: string;
  changes: SyncChange[];
}

export interface AcceptInviteInput {
  token: string;
  password: string;
  name?: string;
}

// ---------------------------------------------------------------------------
// AI + quizzes (Phase 4)
// ---------------------------------------------------------------------------

export type QuizStatus = "DRAFT" | "READY";

export type QuizQuestionType = "MCQ" | "TRUE_FALSE" | "FILL_BLANK" | "SHORT_ANSWER";

export type AttemptMode = "PRACTICE" | "TIMED" | "EXAM";

export interface UploadedFilePublic {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number | null;
  extractedChars: number;
  ocrAvailable: boolean;
  createdAt: string;
}

export interface QuizPublic {
  id: string;
  userId: string;
  fileId: string | null;
  title: string;
  sourceName: string;
  allowOutsideKnowledge: boolean;
  status: QuizStatus;
  questionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface QuizQuestionPublic {
  id: string;
  type: QuizQuestionType;
  question: string;
  options?: string[] | null;
  /**
   * The correct answer. Returned ONLY to the quiz owner — after review, or
   * as practice feedback — never to other users (other users get 404 on
   * the quiz itself).
   */
  answer: string;
  explanation?: string | null;
  topic?: string | null;
  sourceRef: { fileName: string; page?: number | null; section?: string | null };
  excerpt: string;
  outsideKnowledge: boolean;
  order: number;
}

export interface QuizAttemptPublic {
  id: string;
  quizId: string;
  mode: AttemptMode;
  startedAt: string;
  submittedAt: string | null;
  score: number | null;
  answers?: Record<string, string> | null;
}

export interface QuizResult {
  score: number;
  total: number;
  perTopic: Array<{ topic: string; correct: number; total: number }>;
  missedQuestionIds: string[];
  /**
   * Short-answer questions are graded by normalised exact/contains match
   * only. Question ids in this list were auto-graded that way and should
   * be reviewed manually — the AI never "grades" them.
   */
  shortAnswerAutoGradedIds: string[];
}

export interface QuizGenerationResult {
  quizId: string;
  generatedCount: number;
  requestedCount: number;
  droppedCount: number;
  warnings: string[];
  /** Set when the source text was too short to support the request. */
  insufficientSource?: string;
}
