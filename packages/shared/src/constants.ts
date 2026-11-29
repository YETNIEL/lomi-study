/**
 * Platform-wide constants for lomi-study.
 */

/** Event code stamped on every certificate number for the 2026 Freshman Welcoming. */
export const CERT_EVENT_CODE = "AASTU-FW26";

export interface CertificateCategory {
  key: string;
  label: string;
  code: string;
}

/**
 * The three certificate categories, ported from the CATS object of the
 * original single-file prototype. `code` is the two-letter segment of the
 * certificate number (see formatCertificateNumber in utils.ts).
 */
export const CATEGORIES: readonly CertificateCategory[] = [
  { key: "coordinator", label: "Coordinator", code: "CO" },
  { key: "supervisor", label: "Supervisor", code: "SU" },
  { key: "volunteer", label: "Volunteer", code: "VO" },
];

export const CATEGORY_KEYS = ["coordinator", "supervisor", "volunteer"] as const;

export type CategoryKey = (typeof CATEGORY_KEYS)[number];

/** Roles that exist in Phase 3 (ISSUER added; see docs/RULES.md §6). */
export const ROLES = ["STUDENT", "ADMIN", "ISSUER"] as const;

export type Role = (typeof ROLES)[number];

/**
 * The dedicated certificate-issuer role (Phase 3). Issuers may issue
 * certificates but may not revoke them, manage users, or recompute the
 * leaderboard — those stay ADMIN-only.
 */
export const ISSUER_ROLE = "ISSUER" as const;

/**
 * Draft-not-official flag. While true (the default), certificates issued by
 * lomi-study are drafts and must be labelled as such in the UI and on the
 * rendered certificate; they are not official AASTU documents. Flip to false
 * only when the platform has written authorisation to issue on AASTU's behalf.
 */
export const OFFICIAL_DRAFT = true;

// ---------------------------------------------------------------------------
// Focus Suite (Phase 2)
// ---------------------------------------------------------------------------

/** Default length of a focus block, in minutes. */
export const DEFAULT_FOCUS_MINUTES = 25;
/** Default length of a short break, in minutes. */
export const DEFAULT_SHORT_BREAK_MINUTES = 5;
/** Default length of a long break, in minutes. */
export const DEFAULT_LONG_BREAK_MINUTES = 15;
/** Default number of focus blocks before a long break. */
export const DEFAULT_CYCLES_BEFORE_LONG_BREAK = 4;
/** Default minutes of focus in one EAT day needed for the day to count. */
export const DEFAULT_STREAK_THRESHOLD_MINUTES = 25;
/** Hard cap on one focus session's planned length, in minutes. */
export const MAX_SESSION_MINUTES = 240;
/** Hard cap on credited focus minutes in one EAT day. */
export const MAX_DAILY_FOCUSED_MINUTES = 960;
/** Max session starts per user per rolling hour (anti-cheat). */
export const SESSION_START_RATE_LIMIT_PER_HOUR = 10;
/** Minutes a completed session may exceed its planned length and still count. */
export const FOCUS_SESSION_GRACE_MINUTES = 10;
