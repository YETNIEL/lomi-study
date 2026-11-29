/**
 * Pure game logic (no DOM, no network) — unit-tested in gameLogic.test.ts.
 */
import type { CardPublic } from "../flashcards/types";
import type { QuizQuestionPublic } from "../quiz/types";

/** Fisher–Yates shuffle; `random` is injectable so tests are deterministic. */
export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy;
}

/** Shuffle the letters of a word; retries so the result differs when possible. */
export function scrambleWord(word: string, random: () => number = Math.random): string {
  const letters = word.split("");
  if (letters.length < 2) return word;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const scrambled = shuffle(letters, random).join("");
    if (scrambled.toLowerCase() !== word.toLowerCase()) return scrambled;
  }
  return letters.reverse().join("");
}

// --- Memory Match ---
export interface MemoryTile {
  key: string;
  cardId: string;
  kind: "term" | "definition";
  text: string;
}

/** One tile per side of each card: term ↔ definition. */
export function buildMemoryTiles(
  cards: CardPublic[],
  random: () => number = Math.random,
): MemoryTile[] {
  const tiles: MemoryTile[] = [];
  for (const card of cards) {
    tiles.push({ key: `${card.id}-term`, cardId: card.id, kind: "term", text: card.front });
    tiles.push({ key: `${card.id}-def`, cardId: card.id, kind: "definition", text: card.back });
  }
  return shuffle(tiles, random);
}

/** Two flipped tiles match when they belong to the same card, opposite sides. */
export function tilesMatch(a: MemoryTile, b: MemoryTile): boolean {
  return a.cardId === b.cardId && a.kind !== b.kind;
}

/** Memory Match score: 1000 base, minus 10 per move and 2 per second, floor 0. */
export function memoryScore(moves: number, seconds: number): number {
  return Math.max(0, 1000 - moves * 10 - seconds * 2);
}

// --- Speed Quiz ---
/**
 * A correct answer scores 50 base + up to 20 time bonus + 5 per combo
 * step. The formula is capped by design: a perfect 10-question run
 * scores at most 10*70 + 5*(0+…+9) = 925, inside the server's
 * SPEED_QUIZ cap of 1000 (packages/shared/src/games.ts).
 */
export function speedQuizPoints(
  correct: boolean,
  secondsLeft: number,
  comboBefore: number,
): number {
  if (!correct) return 0;
  return 50 + Math.min(20, Math.max(0, Math.floor(secondsLeft))) + comboBefore * 5;
}

/**
 * Check an answer. MCQ / TRUE_FALSE compare against the stored answer
 * (case-insensitive, trimmed); FILL_BLANK / SHORT_ANSWER accept any
 * answer that matches after trimming and lower-casing.
 */
export function isCorrectAnswer(question: QuizQuestionPublic, answer: string): boolean {
  const expected = question.answer.trim().toLowerCase();
  const given = answer.trim().toLowerCase();
  if (question.type === "TRUE_FALSE") {
    return given === expected;
  }
  return given === expected;
}

/** Pick up to `count` usable questions (MCQ or TRUE_FALSE with options). */
export function pickSpeedQuizQuestions(
  questions: QuizQuestionPublic[],
  count: number,
  random: () => number = Math.random,
): QuizQuestionPublic[] {
  const usable = questions.filter(
    (question) =>
      question.type === "MCQ" || question.type === "TRUE_FALSE" || question.type === "FILL_BLANK",
  );
  return shuffle(usable, random).slice(0, count);
}

// --- Catch game ---
export const CATCH_COLUMNS = 5;
export const CATCH_LIVES = 3;
export const CATCH_POINTS = 10;

export interface CatchItem {
  id: number;
  column: number;
  row: number;
}

/** Advance every falling item one row; returns items still on the board. */
export function advanceCatchItems(items: CatchItem[], rows: number): CatchItem[] {
  return items.map((item) => ({ ...item, row: item.row + 1 })).filter((item) => item.row < rows);
}
