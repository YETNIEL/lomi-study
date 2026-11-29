/**
 * Take quiz — three modes.
 *
 * PRACTICE: instant feedback per answer with the explanation, then next.
 * TIMED: a 60-minute countdown (aria-live polite), no feedback until
 * submit, auto-submit at 0:00. EXAM: no feedback and no timer shown.
 * Answers persist within the attempt. After submit: score, per-topic
 * breakdown with a plain-language note on the weakest topic, the missed
 * questions with correct answers and source excerpts, and a button to
 * turn the missed questions into flashcards.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useLanguage } from "../../lib/i18n";
import {
  answerQuestion,
  getQuiz,
  missedToFlashcards,
  startAttempt,
  submitAttempt,
} from "./quizApi";
import {
  formatCountdown,
  type QuizAnswerResult,
  type QuizMode,
  type QuizPublic,
  type QuizQuestionPublic,
  type QuizSubmitResult,
} from "./types";
import { SkeletonList } from "../../components/Skeleton";

const TIMED_SECONDS = 60 * 60;

const inputClass =
  "min-h-[44px] w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-2 focus:outline-slate-900";
const buttonClass =
  "min-h-[44px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 focus:outline-2 focus:outline-offset-2 focus:outline-slate-900 disabled:opacity-50";
const secondaryButtonClass =
  "min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-slate-400 focus:outline-2 focus:outline-offset-2 focus:outline-slate-900 disabled:opacity-50";

function modeHelpKey(mode: QuizMode): string {
  switch (mode) {
    case "PRACTICE":
      return "quiz.practiceModeHelp";
    case "TIMED":
      return "quiz.timedModeHelp";
    case "EXAM":
      return "quiz.examModeHelp";
  }
}

function modeLabelKey(mode: QuizMode): string {
  switch (mode) {
    case "PRACTICE":
      return "quiz.practiceMode";
    case "TIMED":
      return "quiz.timedMode";
    case "EXAM":
      return "quiz.examMode";
  }
}

export function QuizTakePage() {
  const { t } = useLanguage();
  const { id } = useParams<{ id: string }>();
  const [quiz, setQuiz] = useState<QuizPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [mode, setMode] = useState<QuizMode>("PRACTICE");
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<Record<string, QuizAnswerResult>>({});
  const [secondsLeft, setSecondsLeft] = useState(TIMED_SECONDS);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<QuizSubmitResult | null>(null);
  const [timeUp, setTimeUp] = useState(false);
  const [flashcards, setFlashcards] = useState<{ created: number; deckId: string } | null>(null);
  const [flashcardsError, setFlashcardsError] = useState(false);
  const submittedRef = useRef(false);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    void getQuiz(id)
      .then((loaded) => {
        if (!cancelled) setQuiz(loaded);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const questions = quiz?.questions ?? [];
  const current = questions[index];
  const started = attemptId !== null;

  const doSubmit = async () => {
    if (!quiz || !attemptId || submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    try {
      setResult(await submitAttempt(quiz.id, attemptId));
    } catch {
      submittedRef.current = false;
      setError(true);
    } finally {
      setSubmitting(false);
    }
  };

  // Timed countdown: ticks once a second, auto-submits at 0:00.
  useEffect(() => {
    if (!started || mode !== "TIMED" || result) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((currentSeconds) => {
        if (currentSeconds <= 1) {
          window.clearInterval(timer);
          setTimeUp(true);
          void doSubmit();
          return 0;
        }
        return currentSeconds - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [started, mode, result]);

  const handleStart = async () => {
    if (!quiz) return;
    setStarting(true);
    setError(false);
    try {
      const attempt = await startAttempt(quiz.id, mode);
      setAttemptId(attempt.id);
      setIndex(0);
      setAnswers({});
      setFeedback({});
      setSecondsLeft(TIMED_SECONDS);
      submittedRef.current = false;
    } catch {
      setError(true);
    } finally {
      setStarting(false);
    }
  };

  const handleAnswer = async (question: QuizQuestionPublic, value: string) => {
    if (!quiz || !attemptId) return;
    setAnswers((currentAnswers) => ({ ...currentAnswers, [question.id]: value }));
    try {
      const outcome = await answerQuestion(quiz.id, attemptId, question.id, value);
      if (mode === "PRACTICE") {
        setFeedback((currentFeedback) => ({ ...currentFeedback, [question.id]: outcome }));
      }
    } catch {
      setError(true);
    }
  };

  const handleMissedToFlashcards = async () => {
    if (!quiz || !attemptId) return;
    setFlashcardsError(false);
    try {
      setFlashcards(await missedToFlashcards(quiz.id, attemptId));
    } catch {
      setFlashcardsError(true);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-10" role="status">
        <SkeletonList rows={2} rowClassName="h-16" label={t("common.loading")} />
      </div>
    );
  }
  if (error && !quiz) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10 text-center">
        <p className="text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
          {t("quiz.failedToLoad")}
        </p>
        <Link
          to="/quizzes"
          className="mt-4 inline-block min-h-[44px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
        >
          {t("quiz.backToList")}
        </Link>
      </div>
    );
  }
  if (!quiz) return null;

  // ---- Results ------------------------------------------------------------
  if (result) {
    const missed = questions.filter((question) => result.missedQuestionIds.includes(question.id));
    const weakest = [...result.perTopic].sort(
      (a, b) => a.correct / a.total - b.correct / b.total,
    )[0];
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-10">
        <Link
          to="/quizzes"
          className="text-sm font-semibold text-slate-700 dark:text-slate-200 underline"
        >
          {t("quiz.backToList")}
        </Link>
        <h1 className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">
          {t("quiz.resultsTitle")}
        </h1>
        {timeUp ? (
          <p
            className="mt-2 text-sm font-semibold text-amber-800 dark:text-amber-200"
            role="status"
          >
            {t("quiz.timeUp")}
          </p>
        ) : null}
        <p className="mt-2 text-lg font-bold text-slate-900 dark:text-white" role="status">
          {t("quiz.score")}: {result.score} / {result.total}
        </p>
        <h2 className="mt-6 text-lg font-bold text-slate-900 dark:text-white">
          {t("quiz.weakestTopic")}
        </h2>
        {result.perTopic.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            {t("quiz.noFeedbackYet")}
          </p>
        ) : (
          <>
            <ul className="mt-2 space-y-2">
              {result.perTopic.map((entry) => (
                <li
                  key={entry.topic}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-sm text-slate-800 dark:text-slate-100"
                >
                  <span className="font-semibold">{entry.topic}:</span> {entry.correct} /{" "}
                  {entry.total}
                </li>
              ))}
            </ul>
            {weakest ? (
              <p className="mt-3 rounded-lg bg-amber-100 dark:bg-amber-900/40 p-3 text-sm font-semibold text-amber-900 dark:text-amber-200">
                {t("quiz.weakestTopic")}: {weakest.topic} ({weakest.correct}/{weakest.total}).{" "}
                {t("quiz.weakestTopicNote")}
              </p>
            ) : null}
          </>
        )}

        <h2 className="mt-6 text-lg font-bold text-slate-900 dark:text-white">
          {t("quiz.incorrect")}
        </h2>
        {missed.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t("quiz.correct")}</p>
        ) : (
          <ol className="mt-3 space-y-3">
            {missed.map((question) => (
              <li
                key={question.id}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
              >
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {question.question}
                </p>
                <p className="mt-2 text-sm text-slate-800 dark:text-slate-100">
                  <span className="font-semibold">{t("quiz.answer")}: </span>
                  {question.answer}
                </p>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                  <span className="font-semibold">{t("quiz.yourAnswer")}: </span>
                  {answers[question.id] ?? "—"}
                </p>
                <figure className="mt-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3">
                  <figcaption className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {t("quiz.excerpt")} — {question.sourceRef.fileName}
                    {question.sourceRef.page != null ? ` · p. ${question.sourceRef.page}` : ""}
                  </figcaption>
                  <blockquote className="mt-1 text-sm text-slate-800 dark:text-slate-100">
                    “{question.excerpt}”
                  </blockquote>
                </figure>
              </li>
            ))}
          </ol>
        )}

        {missed.length > 0 ? (
          <div className="mt-6">
            <button
              type="button"
              className={buttonClass}
              onClick={() => void handleMissedToFlashcards()}
              disabled={flashcards !== null}
            >
              {t("quiz.turnMissedIntoFlashcards")}
            </button>
            {flashcards ? (
              <p
                className="mt-3 text-sm font-semibold text-emerald-800 dark:text-emerald-200"
                role="status"
              >
                {flashcards.created} {t("quiz.flashcardsCreated")} —{" "}
                <Link to="/flashcards" className="underline">
                  {t("quiz.viewDeck")}
                </Link>
              </p>
            ) : null}
            {flashcardsError ? (
              <p className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
                {t("quiz.flashcardsError")}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  // ---- Mode picker --------------------------------------------------------
  if (!started) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-10">
        <Link
          to="/quizzes"
          className="text-sm font-semibold text-slate-700 dark:text-slate-200 underline"
        >
          {t("quiz.backToList")}
        </Link>
        <h1 className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">
          {t("quiz.takeTitle")}
        </h1>
        <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{quiz.title}</p>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          {questions.length} {t("quiz.questionCount")} · {quiz.sourceName}
        </p>
        {error ? (
          <p className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
            {t("common.error")}
          </p>
        ) : null}
        <fieldset className="mt-6">
          <legend className="text-sm font-bold text-slate-900 dark:text-white">
            {t("quiz.mode")}
          </legend>
          <div className="mt-2 space-y-3">
            {(["PRACTICE", "TIMED", "EXAM"] as QuizMode[]).map((candidate) => (
              <label
                key={candidate}
                className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-lg border border-slate-300 dark:border-slate-600 p-3"
              >
                <input
                  type="radio"
                  name="quiz-mode"
                  value={candidate}
                  checked={mode === candidate}
                  onChange={() => setMode(candidate)}
                  className="mt-1 h-5 w-5"
                  aria-label={t(modeLabelKey(candidate))}
                />
                <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  {t(modeLabelKey(candidate))}
                  <span className="mt-1 block text-xs font-normal text-slate-500 dark:text-slate-400">
                    {t(modeHelpKey(candidate))}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <button
          type="button"
          className={`${buttonClass} mt-6`}
          disabled={starting || questions.length === 0}
          onClick={() => void handleStart()}
        >
          {t("quiz.startQuiz")}
        </button>
      </div>
    );
  }

  // ---- Taking -------------------------------------------------------------
  if (!current) return null;
  const currentFeedback = feedback[current.id];
  const currentAnswer = answers[current.id] ?? "";

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-bold text-slate-900 dark:text-white" aria-live="polite">
          {t("quiz.question")} {index + 1} {t("quiz.of")} {questions.length}
        </p>
        {mode === "TIMED" ? (
          <p
            className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-bold text-white"
            role="timer"
            aria-live="polite"
            aria-label={t("quiz.timeLeft")}
          >
            {t("quiz.timeLeft")}: {formatCountdown(secondsLeft)}
          </p>
        ) : null}
      </div>

      {mode !== "PRACTICE" ? (
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t("quiz.noFeedbackYet")}</p>
      ) : null}

      <div className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
        <p className="text-base font-bold text-slate-900 dark:text-white">{current.question}</p>
        {current.type === "MCQ" && current.options ? (
          <div className="mt-4 space-y-2" role="radiogroup" aria-label={t("quiz.answerQuestion")}>
            {current.options.map((option) => (
              <label
                key={option}
                className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm text-slate-800 dark:text-slate-100"
              >
                <input
                  type="radio"
                  name={`answer-${current.id}`}
                  value={option}
                  checked={currentAnswer === option}
                  onChange={() => void handleAnswer(current, option)}
                  className="h-5 w-5"
                />
                {option}
              </label>
            ))}
          </div>
        ) : current.type === "TRUE_FALSE" ? (
          <div className="mt-4 space-y-2" role="radiogroup" aria-label={t("quiz.answerQuestion")}>
            {["True", "False"].map((option) => (
              <label
                key={option}
                className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm text-slate-800 dark:text-slate-100"
              >
                <input
                  type="radio"
                  name={`answer-${current.id}`}
                  value={option}
                  checked={currentAnswer === option}
                  onChange={() => void handleAnswer(current, option)}
                  className="h-5 w-5"
                />
                {option}
              </label>
            ))}
          </div>
        ) : (
          <label className="mt-4 block text-sm font-semibold text-slate-800 dark:text-slate-100">
            {t("quiz.yourAnswer")}
            <input
              className={inputClass}
              value={currentAnswer}
              onChange={(event) =>
                setAnswers((prev) => ({ ...prev, [current.id]: event.target.value }))
              }
              onBlur={() => {
                if (currentAnswer.trim() !== "") void handleAnswer(current, currentAnswer);
              }}
              placeholder={t("quiz.answerPlaceholder")}
              aria-label={t("quiz.answerQuestion")}
            />
          </label>
        )}

        {mode === "PRACTICE" && currentFeedback ? (
          <div
            className={`mt-4 rounded-lg p-3 text-sm font-semibold ${
              currentFeedback.correct
                ? "bg-emerald-100 text-emerald-900 "
                : "bg-red-100 dark:bg-red-900/40 text-red-900 dark:text-red-200"
            }`}
            role="status"
          >
            {currentFeedback.correct ? t("quiz.correct") : t("quiz.incorrect")}
            {currentFeedback.correct === false ? (
              <span className="mt-1 block font-normal">
                {t("quiz.answer")}: {current.answer}
              </span>
            ) : null}
            {currentFeedback.explanation ? (
              <span className="mt-1 block font-normal">{currentFeedback.explanation}</span>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          className={secondaryButtonClass}
          disabled={index === 0}
          onClick={() => setIndex(index - 1)}
        >
          {t("quiz.previous")}
        </button>
        {index < questions.length - 1 ? (
          <button type="button" className={buttonClass} onClick={() => setIndex(index + 1)}>
            {t("quiz.next")}
          </button>
        ) : (
          <button
            type="button"
            className={buttonClass}
            disabled={submitting}
            onClick={() => void doSubmit()}
          >
            {t("quiz.submit")}
          </button>
        )}
      </div>
    </div>
  );
}
