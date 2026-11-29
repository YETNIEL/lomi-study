/**
 * Speed Quiz: answer up to 10 questions against a 15-second clock per
 * question. Correct answers score 100 + a time bonus + a combo bonus
 * (see gameLogic.speedQuizPoints). Questions come from the user's
 * quizzes when available, otherwise from the labelled sample set.
 */
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../lib/i18n";
import type { QuizQuestionPublic } from "../quiz/types";
import { getBestScore, recordGameScore, type GameSyncStatus } from "./bestScores";
import { isCorrectAnswer, pickSpeedQuizQuestions, speedQuizPoints } from "./gameLogic";
import { ScorePanel } from "./ScorePanel";

const SECONDS_PER_QUESTION = 15;
const QUESTION_COUNT = 10;

type Phase = "ready" | "playing" | "done";

export function SpeedQuiz({ questions }: { questions: QuizQuestionPublic[] }) {
  const { t } = useLanguage();
  const [picked, setPicked] = useState<QuizQuestionPublic[]>([]);
  const [index, setIndex] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(SECONDS_PER_QUESTION);
  const [combo, setCombo] = useState(0);
  const [score, setScore] = useState(0);
  const [feedback, setFeedback] = useState<"correct" | "wrong" | null>(null);
  const [answered, setAnswered] = useState(false);
  const [phase, setPhase] = useState<Phase>("ready");
  const [best, setBest] = useState<number | null>(() => getBestScore("SPEED_QUIZ"));
  const [syncStatus, setSyncStatus] = useState<GameSyncStatus>("none");
  const [syncReason, setSyncReason] = useState<string | undefined>(undefined);
  const startedAtRef = useRef<number | null>(null);

  const current = picked[index];

  const start = () => {
    const selected = pickSpeedQuizQuestions(questions, QUESTION_COUNT);
    startedAtRef.current = Date.now();
    setPicked(selected);
    setIndex(0);
    setSecondsLeft(SECONDS_PER_QUESTION);
    setCombo(0);
    setScore(0);
    setFeedback(null);
    setAnswered(false);
    setSyncStatus("none");
    setSyncReason(undefined);
    setPhase(selected.length > 0 ? "playing" : "done");
  };

  const finish = (finalScore: number) => {
    setPhase("done");
    const durationSeconds =
      startedAtRef.current === null
        ? 1
        : Math.max(1, Math.floor((Date.now() - startedAtRef.current) / 1000));
    void recordGameScore("SPEED_QUIZ", finalScore, { durationSeconds }).then((result) => {
      setBest(getBestScore("SPEED_QUIZ"));
      setSyncStatus(result.status);
      setSyncReason(result.reason);
    });
  };

  const advance = (nextScore: number) => {
    const nextIndex = index + 1;
    if (nextIndex >= picked.length) {
      finish(nextScore);
      return;
    }
    setIndex(nextIndex);
    setSecondsLeft(SECONDS_PER_QUESTION);
    setAnswered(false);
    setFeedback(null);
  };

  const answer = (given: string) => {
    if (!current || phase !== "playing" || answered) return;
    const correct = isCorrectAnswer(current, given);
    const points = speedQuizPoints(correct, secondsLeft, combo);
    const nextScore = score + points;
    setScore(nextScore);
    setCombo(correct ? combo + 1 : 0);
    setFeedback(correct ? "correct" : "wrong");
    setAnswered(true);
    window.setTimeout(() => advance(nextScore), 900);
  };

  useEffect(() => {
    if (phase !== "playing" || answered) return;
    if (secondsLeft <= 0) {
      // Time ran out: counts as a wrong answer, combo resets.
      setCombo(0);
      setFeedback("wrong");
      setAnswered(true);
      const timer = window.setTimeout(() => advance(score), 900);
      return () => window.clearTimeout(timer);
    }
    const interval = window.setInterval(() => setSecondsLeft((current) => current - 1), 1000);
    return () => window.clearInterval(interval);
    // advance/score are read at call time; the effect only drives the clock.
  }, [phase, answered, secondsLeft]);

  return (
    <section
      aria-label={t("games.quizTitle")}
      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
    >
      <h3 className="text-base font-bold text-slate-900 dark:text-white">{t("games.quizTitle")}</h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t("games.quizDesc")}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <span>
          {t("games.score")}: <strong>{score}</strong>
        </span>
        <span>
          {t("games.combo")}: <strong>{combo}</strong>
        </span>
        {phase === "playing" && current ? (
          <span aria-live="off">
            {t("games.time")}: <strong>{secondsLeft}s</strong>
          </span>
        ) : null}
      </div>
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
      {phase === "done" && picked.length === 0 ? (
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{t("games.noQuestions")}</p>
      ) : null}
      {phase === "done" && picked.length > 0 ? (
        <p role="status" className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
          {t("games.finished")}: {score}
        </p>
      ) : null}
      {phase === "playing" && current ? (
        <div className="mt-4">
          <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
            {t("games.questionOf")
              .replace("{current}", String(index + 1))
              .replace("{total}", String(picked.length))}
          </p>
          <p className="mt-1 text-base font-bold text-slate-900 dark:text-white">
            {current.question}
          </p>
          <div className="mt-3 grid gap-2">
            {current.type === "TRUE_FALSE" ? (
              <>
                <button
                  type="button"
                  onClick={() => answer("True")}
                  disabled={answered}
                  className="min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-2.5 text-left text-sm font-semibold text-slate-800 dark:text-slate-100 disabled:opacity-60"
                >
                  True
                </button>
                <button
                  type="button"
                  onClick={() => answer("False")}
                  disabled={answered}
                  className="min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-2.5 text-left text-sm font-semibold text-slate-800 dark:text-slate-100 disabled:opacity-60"
                >
                  False
                </button>
              </>
            ) : current.options ? (
              current.options.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => answer(option)}
                  disabled={answered}
                  className="min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-2.5 text-left text-sm font-semibold text-slate-800 dark:text-slate-100 disabled:opacity-60"
                >
                  {option}
                </button>
              ))
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = event.target as HTMLFormElement;
                  const input = form.elements.namedItem("answer") as HTMLInputElement | null;
                  if (input) answer(input.value);
                }}
                className="flex flex-wrap gap-2"
              >
                <label htmlFor="speed-answer" className="sr-only">
                  {t("quiz.yourAnswer")}
                </label>
                <input
                  id="speed-answer"
                  name="answer"
                  type="text"
                  autoComplete="off"
                  className="min-h-11 flex-1 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={answered}
                  className="min-h-11 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {t("quiz.answer")}
                </button>
              </form>
            )}
          </div>
          {feedback === "correct" ? (
            <p
              role="status"
              className="mt-2 text-sm font-bold text-emerald-800 dark:text-emerald-200"
            >
              {t("games.correct")}
            </p>
          ) : null}
          {feedback === "wrong" ? (
            <p role="status" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">
              {t("games.wrong")} — {t("quiz.answer")}: {current.answer}
            </p>
          ) : null}
        </div>
      ) : null}
      <ScorePanel
        score={phase === "done" && picked.length > 0 ? score : null}
        best={best}
        syncStatus={syncStatus}
        syncReason={syncReason}
      />
    </section>
  );
}
