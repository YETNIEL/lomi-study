/**
 * Quiz review screen — human review before a quiz is marked READY.
 *
 * Every question shows its type, question text, options/answer, topic,
 * source reference (file + page/section) and the verbatim excerpt it was
 * generated from. The human can edit text inline or delete a question;
 * the outside-knowledge label is server-set and read-only. "Mark ready"
 * is only enabled when at least one question remains.
 */
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useLanguage } from "../../lib/i18n";
import { getQuiz, updateQuiz } from "./quizApi";
import type { QuizPublic, QuizQuestionPublic, QuizQuestionType } from "./types";
import { SkeletonList } from "../../components/Skeleton";

const inputClass =
  "min-h-[44px] w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-2 focus:outline-slate-900";
const buttonClass =
  "min-h-[44px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 focus:outline-2 focus:outline-offset-2 focus:outline-slate-900 disabled:opacity-50";
const secondaryButtonClass =
  "min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-slate-400 focus:outline-2 focus:outline-offset-2 focus:outline-slate-900 disabled:opacity-50";

function typeLabelKey(type: QuizQuestionType): string {
  switch (type) {
    case "MCQ":
      return "quiz.mcq";
    case "TRUE_FALSE":
      return "quiz.trueFalse";
    case "FILL_BLANK":
      return "quiz.fillBlank";
    case "SHORT_ANSWER":
      return "quiz.shortAnswer";
  }
}

function sourceRefText(question: QuizQuestionPublic): string {
  const parts = [question.sourceRef.fileName];
  if (question.sourceRef.page != null) parts.push(`p. ${question.sourceRef.page}`);
  if (question.sourceRef.section) parts.push(question.sourceRef.section);
  return parts.join(" · ");
}

export function QuizReviewPage() {
  const { t } = useLanguage();
  const { id } = useParams<{ id: string }>();
  const [quiz, setQuiz] = useState<QuizPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<QuizQuestionPublic | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);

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

  const persist = async (nextQuestions: QuizQuestionPublic[], status?: "READY") => {
    if (!quiz) return;
    setSaving(true);
    setSaveError(false);
    try {
      const updated = await updateQuiz(quiz.id, {
        questions: nextQuestions,
        ...(status ? { status } : {}),
      });
      setQuiz(updated);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  const saveDraft = () => {
    if (!draft) return;
    const next = questions.map((question) => (question.id === draft.id ? draft : question));
    setEditingId(null);
    setDraft(null);
    void persist(next);
  };

  const removeQuestion = (questionId: string) => {
    const next = questions.filter((question) => question.id !== questionId);
    void persist(next);
  };

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-10" role="status">
        <SkeletonList rows={2} rowClassName="h-16" label={t("common.loading")} />
      </div>
    );
  }
  if (error || !quiz) {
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

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10">
      <Link
        to="/quizzes"
        className="text-sm font-semibold text-slate-700 dark:text-slate-200 underline"
      >
        {t("quiz.backToList")}
      </Link>
      <h1 className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">
        {t("quiz.reviewTitle")}
      </h1>
      <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{quiz.title}</p>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        {quiz.sourceName} · {questions.length} {t("quiz.questionCount")} · {quiz.status}
      </p>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t("quiz.reviewHelp")}</p>

      {saveError ? (
        <p className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
          {t("common.error")}
        </p>
      ) : null}

      <div className="mt-6 flex flex-wrap gap-2">
        <button
          type="button"
          className={buttonClass}
          disabled={questions.length === 0 || saving || quiz.status === "READY"}
          onClick={() => void persist(questions, "READY")}
        >
          {t("quiz.markReady")}
        </button>
        <Link
          to={`/quizzes/${quiz.id}/take`}
          className={`${secondaryButtonClass} inline-flex items-center`}
        >
          {t("quiz.takeTitle")}
        </Link>
      </div>

      {questions.length === 0 ? (
        <p className="mt-6 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 text-sm text-slate-600 dark:text-slate-300">
          {t("quiz.empty")}
        </p>
      ) : (
        <ol className="mt-6 space-y-4">
          {questions.map((question, index) => (
            <li
              key={question.id}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  {index + 1}. {t("quiz.question")}
                </span>
                <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {t(typeLabelKey(question.type))}
                </span>
                {question.topic ? (
                  <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {question.topic}
                  </span>
                ) : null}
                {question.outsideKnowledge ? (
                  <span className="rounded-full bg-amber-100 dark:bg-amber-900/40 px-2.5 py-1 text-xs font-semibold text-amber-900 dark:text-amber-200">
                    {t("quiz.outsideKnowledge")}
                  </span>
                ) : null}
              </div>

              {editingId === question.id && draft ? (
                <div className="mt-3 space-y-3">
                  <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {t("quiz.question")}
                    <textarea
                      className={`${inputClass} min-h-[80px]`}
                      value={draft.question}
                      onChange={(event) => setDraft({ ...draft, question: event.target.value })}
                      aria-label={t("quiz.question")}
                    />
                  </label>
                  {draft.options ? (
                    <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                      {t("quiz.options")}
                      <textarea
                        className={`${inputClass} min-h-[80px]`}
                        value={draft.options.join("\n")}
                        onChange={(event) =>
                          setDraft({
                            ...draft,
                            options: event.target.value
                              .split("\n")
                              .filter((line) => line.trim() !== ""),
                          })
                        }
                        aria-label={t("quiz.options")}
                      />
                    </label>
                  ) : null}
                  <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {t("quiz.answer")}
                    <input
                      className={inputClass}
                      value={draft.answer}
                      onChange={(event) => setDraft({ ...draft, answer: event.target.value })}
                      aria-label={t("quiz.answer")}
                    />
                  </label>
                  <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {t("quiz.explanation")}
                    <textarea
                      className={`${inputClass} min-h-[80px]`}
                      value={draft.explanation ?? ""}
                      onChange={(event) => setDraft({ ...draft, explanation: event.target.value })}
                      aria-label={t("quiz.explanation")}
                    />
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={saving}
                      onClick={saveDraft}
                    >
                      {t("quiz.saveEdits")}
                    </button>
                    <button
                      type="button"
                      className={secondaryButtonClass}
                      onClick={() => {
                        setEditingId(null);
                        setDraft(null);
                      }}
                    >
                      {t("common.cancel")}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="mt-2 text-sm text-slate-900 dark:text-white">{question.question}</p>
                  {question.options ? (
                    <ul className="mt-2 list-disc pl-5 text-sm text-slate-800 dark:text-slate-100">
                      {question.options.map((option) => (
                        <li key={option}>{option}</li>
                      ))}
                    </ul>
                  ) : null}
                  <p className="mt-2 text-sm text-slate-800 dark:text-slate-100">
                    <span className="font-semibold">{t("quiz.answer")}: </span>
                    {question.answer}
                  </p>
                  {question.explanation ? (
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                      <span className="font-semibold">{t("quiz.explanation")}: </span>
                      {question.explanation}
                    </p>
                  ) : null}
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      className={secondaryButtonClass}
                      onClick={() => {
                        setEditingId(question.id);
                        setDraft({ ...question });
                      }}
                      aria-label={`${t("quiz.editQuestion")} ${index + 1}`}
                    >
                      {t("common.edit")}
                    </button>
                    <button
                      type="button"
                      className={secondaryButtonClass}
                      onClick={() => removeQuestion(question.id)}
                      aria-label={`${t("quiz.removeQuestion")} ${index + 1}`}
                    >
                      {t("common.delete")}
                    </button>
                  </div>
                </>
              )}

              {question.outsideKnowledge ? (
                <p className="mt-3 rounded-lg bg-amber-100 dark:bg-amber-900/40 p-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
                  {t("quiz.outsideKnowledgeLabel")}
                </p>
              ) : null}
              <figure className="mt-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3">
                <figcaption className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {t("quiz.excerpt")} — {sourceRefText(question)}
                </figcaption>
                <blockquote className="mt-1 text-sm text-slate-800 dark:text-slate-100">
                  “{question.excerpt}”
                </blockquote>
              </figure>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
