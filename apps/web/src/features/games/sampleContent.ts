/**
 * Built-in sample content for games.
 *
 * Used ONLY when the user has no decks or quizzes of their own — the
 * UI always labels it as sample content, never as the user's data.
 * These are ordinary general-knowledge study terms, not fabricated
 * user data.
 */
import type { CardPublic } from "../flashcards/types";
import type { QuizQuestionPublic } from "../quiz/types";

const now = "2026-11-29T00:00:00.000Z";

/**
 * Sentinel deck id for the built-in sample cards. It is a local label
 * only — never a real deck — so games played on sample content must
 * NOT send it as deckId (the server would 404 a reference that does
 * not exist, and the score could never sync).
 */
export const SAMPLE_DECK_ID = "sample";

function sampleCard(id: string, front: string, back: string): CardPublic {
  return {
    id,
    deckId: SAMPLE_DECK_ID,
    front,
    back,
    tags: ["sample"],
    easeFactor: 2.5,
    intervalDays: 0,
    repetitions: 0,
    dueAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

export const SAMPLE_DECK_NAME = "Sample deck";

export const SAMPLE_CARDS: CardPublic[] = [
  sampleCard("s1", "Pomodoro", "A focus method: 25 minutes of work, then a 5-minute break."),
  sampleCard("s2", "Spaced repetition", "Reviewing material at growing intervals so it sticks."),
  sampleCard("s3", "Binary", "A number system that uses only 0 and 1."),
  sampleCard("s4", "Algorithm", "A step-by-step set of instructions to solve a problem."),
  sampleCard("s5", "Variable", "A named place in memory that holds a value."),
  sampleCard("s6", "Function", "A reusable block of code that takes inputs and returns a result."),
  sampleCard(
    "s7",
    "CPU",
    "The central processing unit — the part of a computer that runs instructions.",
  ),
  sampleCard("s8", "Bit", "The smallest unit of data: a single 0 or 1."),
];

function sampleQuestion(
  id: string,
  question: string,
  options: string[],
  answer: string,
): QuizQuestionPublic {
  return {
    id,
    type: "MCQ",
    question,
    options,
    answer,
    explanation: null,
    topic: "Sample",
    sourceRef: { fileName: "sample", page: null, section: null },
    excerpt: "Sample content",
    outsideKnowledge: true,
    order: 0,
  };
}

export const SAMPLE_QUIZ_QUESTIONS: QuizQuestionPublic[] = [
  sampleQuestion(
    "sq1",
    "How many minutes is one Pomodoro focus session?",
    ["15", "25", "45", "60"],
    "25",
  ),
  sampleQuestion(
    "sq2",
    "What does CPU stand for?",
    [
      "Central Processing Unit",
      "Computer Personal Unit",
      "Central Program Utility",
      "Core Processing Utility",
    ],
    "Central Processing Unit",
  ),
  sampleQuestion(
    "sq3",
    "Which number system uses only 0 and 1?",
    ["Decimal", "Hexadecimal", "Binary", "Octal"],
    "Binary",
  ),
  sampleQuestion("sq4", "What is 2 to the power of 3?", ["6", "8", "9", "12"], "8"),
  sampleQuestion(
    "sq5",
    "Which of these is a programming language?",
    ["HTML table", "Python", "JPEG", "Wi-Fi"],
    "Python",
  ),
  sampleQuestion("sq6", "How many bits are in one byte?", ["4", "6", "8", "16"], "8"),
];
