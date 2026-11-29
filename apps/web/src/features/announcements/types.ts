/**
 * Announcements feature — local types matching the Phase 3 API contract.
 * (Shared Phase 3 types have not landed yet; see gpa/types.ts.)
 */
export type AnnouncementTemplate =
  "EVENT" | "DEADLINE" | "CLASS_CANCELLATION" | "CLUB_CALL" | "EXAM_NOTICE" | "GENERAL";

export const ANNOUNCEMENT_TEMPLATES: AnnouncementTemplate[] = [
  "EVENT",
  "DEADLINE",
  "CLASS_CANCELLATION",
  "CLUB_CALL",
  "EXAM_NOTICE",
  "GENERAL",
];

export interface AnnouncementPublic {
  id: string;
  template: AnnouncementTemplate;
  title: string;
  body: string;
  dateTime?: string;
  place?: string;
  audience?: string;
  contact?: string;
  callToAction?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AnnouncementInput {
  template: AnnouncementTemplate;
  title: string;
  body: string;
  dateTime?: string;
  place?: string;
  audience?: string;
  contact?: string;
  callToAction?: string;
}

export type AiTone = "formal" | "friendly" | "urgent";
export type AiLanguage = "en" | "am";
