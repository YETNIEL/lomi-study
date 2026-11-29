/**
 * Flashcards + Notes — local types matching the Phase 3 API contract.
 * (Shared Phase 3 types have not landed yet; see gpa/types.ts.)
 */
export interface DeckPublic {
  id: string;
  name: string;
  description?: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CardPublic {
  id: string;
  deckId: string;
  front: string;
  back: string;
  imageUrl?: string;
  tags: string[];
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  dueAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotePublic {
  id: string;
  title: string;
  bodyMarkdown: string;
  tags: string[];
  deckId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeckInput {
  name: string;
  description?: string;
  tags: string[];
}

export interface CardInput {
  front: string;
  back: string;
  imageUrl?: string;
  tags: string[];
}

export interface NoteInput {
  title: string;
  bodyMarkdown: string;
  tags: string[];
  deckId?: string;
}

export interface ReviewResult {
  card: CardPublic;
  nextDueAt: string;
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
}

export interface ImportResult {
  imported: number;
  skipped: number;
  errors: string[];
}

export interface SyncConflict {
  clientId: string;
  serverUpdatedAt: string;
}

/** SM-2 self-grade qualities shown in study mode. */
export const SM2_QUALITIES = [
  { quality: 0, labelKey: "flashcards.quality0" },
  { quality: 1, labelKey: "flashcards.quality1" },
  { quality: 2, labelKey: "flashcards.quality2" },
  { quality: 3, labelKey: "flashcards.quality3" },
  { quality: 4, labelKey: "flashcards.quality4" },
  { quality: 5, labelKey: "flashcards.quality5" },
] as const;
