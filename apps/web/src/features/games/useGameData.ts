/**
 * Game content hook: the user's own data first.
 *
 * Cards come from the local Dexie store (decks + cards, already synced
 * by the Flashcards page). Quiz questions come from the user's quizzes
 * via the API when online. When the user has no decks/quizzes, the
 * games fall back to built-in sample content — and the UI labels it
 * as sample content, never as the user's data.
 */
import { useEffect, useState } from "react";
import { db } from "../../lib/db";
import type { CardPublic } from "../flashcards/types";
import { listCards, listDecks } from "../flashcards/flashcardsApi";
import { getQuiz, listQuizzes } from "../quiz/quizApi";
import type { QuizQuestionPublic } from "../quiz/types";
import { SAMPLE_CARDS, SAMPLE_QUIZ_QUESTIONS } from "./sampleContent";

export interface GameData {
  loading: boolean;
  /** Cards from the user's decks (or sample cards when they have none). */
  cards: CardPublic[];
  /** Questions from the user's quizzes (or sample questions). */
  questions: QuizQuestionPublic[];
  /** True when the fallback sample content is in use. */
  usingSample: boolean;
  loadError: boolean;
}

export function useGameData(): GameData {
  const [data, setData] = useState<GameData>({
    loading: true,
    cards: [],
    questions: [],
    usingSample: false,
    loadError: false,
  });

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      let cards: CardPublic[] = [];
      const questions: QuizQuestionPublic[] = [];
      let loadError = false;
      try {
        const localCards = await db.cards.toArray();
        cards = localCards.map((card) => ({ ...card }));
        if (cards.length === 0 && navigator.onLine) {
          // No local copy yet: try the server decks once (best-effort).
          const decks = await listDecks();
          for (const deck of decks.slice(0, 3)) {
            const deckCards = await listCards(deck.id);
            cards.push(...deckCards);
          }
        }
      } catch {
        loadError = true;
      }
      try {
        if (navigator.onLine) {
          const quizzes = await listQuizzes();
          for (const quiz of quizzes.slice(0, 3)) {
            const full = await getQuiz(quiz.id);
            if (full.questions) questions.push(...full.questions);
          }
        }
      } catch {
        loadError = true;
      }
      if (cancelled) return;
      const usingSample = cards.length === 0 && questions.length === 0;
      setData({
        loading: false,
        cards: cards.length > 0 ? cards : SAMPLE_CARDS,
        questions: questions.length > 0 ? questions : SAMPLE_QUIZ_QUESTIONS,
        usingSample,
        loadError,
      });
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  return data;
}
