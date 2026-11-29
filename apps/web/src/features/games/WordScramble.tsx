/**
 * Word Scramble: unscramble a term from the user's deck. The hint is
 * the card's definition. Three wrong guesses reveal the word and move
 * on. 100 points per solved word; the score is saved locally then
 * synced (see ScorePanel).
 */
import { useRef, useState } from "react";
import { useLanguage } from "../../lib/i18n";
import type { CardPublic } from "../flashcards/types";
import { getBestScore, recordGameScore, type GameSyncStatus } from "./bestScores";
import { scrambleWord, shuffle } from "./gameLogic";
import { SAMPLE_DECK_ID } from "./sampleContent";
import { ScorePanel } from "./ScorePanel";

type Phase = "ready" | "playing" | "done";

export function WordScramble({ cards }: { cards: CardPublic[] }) {
  const { t } = useLanguage();
  const [order, setOrder] = useState<CardPublic[]>([]);
  const [index, setIndex] = useState(0);
  const [scrambled, setScrambled] = useState("");
  const [guess, setGuess] = useState("");
  const [wrongGuesses, setWrongGuesses] = useState(0);
  const [feedback, setFeedback] = useState<"correct" | "wrong" | "revealed" | null>(null);
  const [solved, setSolved] = useState(0);
  const [phase, setPhase] = useState<Phase>("ready");
  const [score, setScore] = useState<number | null>(null);
  const [best, setBest] = useState<number | null>(() => getBestScore("WORD_SCRAMBLE"));
  const [syncStatus, setSyncStatus] = useState<GameSyncStatus>("none");
  const [syncReason, setSyncReason] = useState<string | undefined>(undefined);
  const startedAtRef = useRef<number | null>(null);

  const current = order[index];

  const start = () => {
    const shuffled = shuffle(cards.filter((card) => card.front.trim().length > 1)).slice(0, 8);
    startedAtRef.current = Date.now();
    setOrder(shuffled);
    setIndex(0);
    setScrambled(shuffled[0] ? scrambleWord(shuffled[0].front) : "");
    setGuess("");
    setWrongGuesses(0);
    setFeedback(null);
    setSolved(0);
    setScore(null);
    setSyncStatus("none");
    setSyncReason(undefined);
    setPhase(shuffled.length > 0 ? "playing" : "done");
  };

  const finish = (finalSolved: number) => {
    const finalScore = finalSolved * 100;
    setScore(finalScore);
    setPhase("done");
    const durationSeconds =
      startedAtRef.current === null
        ? 1
        : Math.max(1, Math.floor((Date.now() - startedAtRef.current) / 1000));
    void recordGameScore("WORD_SCRAMBLE", finalScore, {
      durationSeconds,
      // Sample cards carry the local SAMPLE_DECK_ID sentinel, not a real
      // deck — sending it would 404 and the score could never sync.
      deckId: order[0]?.deckId === SAMPLE_DECK_ID ? undefined : order[0]?.deckId,
    }).then((result) => {
      setBest(getBestScore("WORD_SCRAMBLE"));
      setSyncStatus(result.status);
      setSyncReason(result.reason);
    });
  };

  const nextWord = (solvedCount: number) => {
    const nextIndex = index + 1;
    setGuess("");
    setWrongGuesses(0);
    setFeedback(null);
    if (nextIndex >= order.length) {
      finish(solvedCount);
      return;
    }
    setIndex(nextIndex);
    setScrambled(scrambleWord(order[nextIndex]?.front ?? ""));
  };

  const check = () => {
    if (!current || phase !== "playing") return;
    if (guess.trim().toLowerCase() === current.front.trim().toLowerCase()) {
      const nextSolved = solved + 1;
      setSolved(nextSolved);
      setFeedback("correct");
      window.setTimeout(() => nextWord(nextSolved), 600);
    } else {
      const nextWrong = wrongGuesses + 1;
      setWrongGuesses(nextWrong);
      if (nextWrong >= 3) {
        setFeedback("revealed");
        window.setTimeout(() => nextWord(solved), 1200);
      } else {
        setFeedback("wrong");
      }
    }
  };

  return (
    <section
      aria-label={t("games.scrambleTitle")}
      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
    >
      <h3 className="text-base font-bold text-slate-900 dark:text-white">
        {t("games.scrambleTitle")}
      </h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t("games.scrambleDesc")}</p>
      <p className="mt-2 text-sm">
        {t("games.scrambleSolved")}: <strong>{solved}</strong>
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {phase === "ready" || phase === "done" ? (
          <button
            type="button"
            onClick={start}
            className="min-h-11 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white"
          >
            {phase === "done" ? t("games.restart") : t("games.start")}
          </button>
        ) : null}
      </div>
      {phase === "playing" && current ? (
        <div className="mt-4">
          <p
            className="text-center text-3xl font-extrabold tracking-[0.2em] text-slate-900 dark:text-white"
            aria-label={scrambled}
          >
            {scrambled}
          </p>
          <p className="mt-2 text-center text-sm text-slate-600 dark:text-slate-300">
            {t("games.scrambleHint")}: {current.back}
          </p>
          <form
            className="mt-3 flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              check();
            }}
          >
            <label htmlFor="scramble-guess" className="sr-only">
              {t("games.scrambleGuess")}
            </label>
            <input
              id="scramble-guess"
              type="text"
              value={guess}
              onChange={(event) => setGuess(event.target.value)}
              placeholder={t("games.scrambleGuessPlaceholder")}
              autoComplete="off"
              className="min-h-11 flex-1 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="min-h-11 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white"
            >
              {t("games.scrambleCheck")}
            </button>
          </form>
          {feedback === "correct" ? (
            <p
              role="status"
              className="mt-2 text-sm font-bold text-emerald-800 dark:text-emerald-200"
            >
              {t("games.scrambleCorrect")}
            </p>
          ) : null}
          {feedback === "wrong" ? (
            <p role="status" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">
              {t("games.scrambleWrong")}
            </p>
          ) : null}
          {feedback === "revealed" ? (
            <p
              role="status"
              className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200"
            >
              {t("games.scrambleReveal").replace("{word}", current.front)}
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => nextWord(solved)}
            className="mt-3 min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100"
          >
            {t("games.scrambleNext")}
          </button>
        </div>
      ) : null}
      <ScorePanel score={score} best={best} syncStatus={syncStatus} syncReason={syncReason} />
    </section>
  );
}
