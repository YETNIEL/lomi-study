/**
 * Quizzes page — list, upload, and generate.
 *
 * Upload a file (PDF, Word, PowerPoint, text or image), then generate
 * questions from it. Every generated question keeps its source excerpt,
 * shown on the review screen. The "allow outside knowledge" switch
 * defaults OFF and questions made from outside knowledge are labelled.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useLanguage } from "../../lib/i18n";
import { ApiError } from "../../lib/api";
import { generateQuiz, listQuizzes, uploadQuizFile, deleteQuiz } from "./quizApi";
import {
  QUIZ_QUESTION_TYPES,
  isAcceptedQuizFile,
  isImageFileName,
  type QuizGenerateResult,
  type QuizPublic,
  type QuizQuestionType,
  type QuizUploadResult,
} from "./types";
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

export function QuizzesPage() {
  const { t } = useLanguage();
  const { user, isLoading: authLoading } = useAuth();
  const [quizzes, setQuizzes] = useState<QuizPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [upload, setUpload] = useState<QuizUploadResult | null>(null);
  const [count, setCount] = useState(10);
  const [types, setTypes] = useState<QuizQuestionType[]>([...QUIZ_QUESTION_TYPES]);
  const [allowOutsideKnowledge, setAllowOutsideKnowledge] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [generateResult, setGenerateResult] = useState<QuizGenerateResult | null>(null);
  const [deleteError, setDeleteError] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      setQuizzes(await listQuizzes());
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  const isLoggedIn = user !== null;

  useEffect(() => {
    if (isLoggedIn) void load();
    else setLoading(false);
  }, [isLoggedIn]);

  const handleFile = async (file: File) => {
    setFileError(null);
    setGenerateResult(null);
    if (!isAcceptedQuizFile(file.name)) {
      setFileError(t("quiz.fileTypeError"));
      return;
    }
    setUploading(true);
    try {
      setUpload(await uploadQuizFile(file));
    } catch {
      setFileError(t("quiz.uploadError"));
    } finally {
      setUploading(false);
    }
  };

  const toggleType = (type: QuizQuestionType) => {
    setTypes((current) =>
      current.includes(type) ? current.filter((entry) => entry !== type) : [...current, type],
    );
  };

  const handleGenerate = async () => {
    if (!upload) return;
    setGenerating(true);
    setGenerateError(null);
    setGenerateResult(null);
    try {
      const result = await generateQuiz({
        fileId: upload.fileId,
        count,
        types,
        allowOutsideKnowledge,
      });
      setGenerateResult(result);
      await load();
    } catch (error) {
      if (error instanceof ApiError && error.status === 503) {
        setGenerateError(t("announcements.aiDraftNotConfigured"));
      } else {
        setGenerateError(t("common.error"));
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm(t("quiz.deleteConfirm"))) return;
    try {
      await deleteQuiz(id);
      setDeleteError(false);
      await load();
    } catch {
      setDeleteError(true);
    }
  };

  if (authLoading) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-10" role="status">
        <p className="text-slate-600 dark:text-slate-300">{t("common.loading")}</p>
      </div>
    );
  }
  if (!user) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10 text-center">
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
          {t("quiz.title")}
        </h1>
        <p className="mt-2 text-slate-600 dark:text-slate-300">{t("auth.loginRequired")}</p>
        <Link
          to="/login"
          className="mt-4 inline-block min-h-[44px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
        >
          {t("nav.login")}
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10">
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t("quiz.title")}</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t("quiz.subtitle")}</p>

      <section
        aria-label={t("quiz.createTitle")}
        className="mt-6 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
      >
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          {t("quiz.createTitle")}
        </h2>
        <div
          className={`mt-3 rounded-xl border-2 border-dashed p-6 text-center ${
            dragOver
              ? "border-slate-900 bg-slate-100 dark:bg-slate-800"
              : "border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800"
          }`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragOver(false);
            const file = event.dataTransfer.files?.[0];
            if (file) void handleFile(file);
          }}
        >
          <p className="text-sm text-slate-600 dark:text-slate-300">{t("quiz.uploadHelp")}</p>
          <label
            htmlFor="quiz-file-input"
            className={`${secondaryButtonClass} mt-3 inline-flex cursor-pointer items-center`}
          >
            {t("quiz.selectFile")}
          </label>
          <input
            id="quiz-file-input"
            type="file"
            accept=".pdf,.docx,.pptx,.txt,.png,.jpg,.jpeg,.webp,.gif"
            className="sr-only"
            disabled={uploading}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void handleFile(file);
              event.target.value = "";
            }}
          />
          {uploading ? (
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300" role="status">
              {t("common.loading")}
            </p>
          ) : null}
        </div>

        {fileError ? (
          <p className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
            {fileError}
          </p>
        ) : null}

        {upload ? (
          <div
            className="mt-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3"
            role="status"
          >
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {t("quiz.uploadSuccess")}: {upload.fileName}
            </p>
            <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">
              {upload.pageCount} {t("quiz.pageCount")} — {upload.extractedChars}{" "}
              {t("quiz.extractedChars")}
            </p>
            {!upload.ocrAvailable && isImageFileName(upload.fileName) ? (
              <p
                className="mt-2 rounded-lg bg-amber-100 dark:bg-amber-900/40 p-2 text-sm font-semibold text-amber-900 dark:text-amber-200"
                role="alert"
              >
                {t("quiz.ocrWarning")}
              </p>
            ) : null}
          </div>
        ) : null}

        {upload ? (
          <div className="mt-4 space-y-4">
            <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t("quiz.count")}
              <input
                className={inputClass}
                type="number"
                min={1}
                max={30}
                value={count}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isFinite(value)) setCount(Math.min(30, Math.max(1, value)));
                }}
                aria-label={t("quiz.count")}
              />
              <span className="mt-1 block text-xs font-normal text-slate-500 dark:text-slate-400">
                {t("quiz.countHelp")}
              </span>
            </label>

            <fieldset>
              <legend className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                {t("quiz.questionTypes")}
              </legend>
              <div className="mt-2 flex flex-wrap gap-3">
                {QUIZ_QUESTION_TYPES.map((type) => (
                  <label
                    key={type}
                    className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100"
                  >
                    <input
                      type="checkbox"
                      checked={types.includes(type)}
                      onChange={() => toggleType(type)}
                      aria-label={t(typeLabelKey(type))}
                      className="h-5 w-5"
                    />
                    {t(typeLabelKey(type))}
                  </label>
                ))}
              </div>
            </fieldset>

            <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-lg border border-slate-300 dark:border-slate-600 p-3">
              <input
                type="checkbox"
                role="switch"
                checked={allowOutsideKnowledge}
                onChange={(event) => setAllowOutsideKnowledge(event.target.checked)}
                aria-label={t("quiz.allowOutsideKnowledge")}
                className="mt-1 h-5 w-5"
              />
              <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                {t("quiz.allowOutsideKnowledge")}
                <span className="mt-1 block text-xs font-normal text-slate-500 dark:text-slate-400">
                  {t("quiz.allowOutsideKnowledgeHelp")}
                </span>
              </span>
            </label>

            <button
              type="button"
              className={buttonClass}
              disabled={generating || types.length === 0}
              onClick={() => void handleGenerate()}
            >
              {generating ? t("quiz.generating") : t("quiz.generate")}
            </button>
            {generating ? (
              <p className="text-sm text-slate-600 dark:text-slate-300" role="status">
                {t("quiz.generating")}
              </p>
            ) : null}
            {generateError ? (
              <p className="text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
                {generateError}
              </p>
            ) : null}

            {generateResult ? (
              <div
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3"
                role="status"
              >
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {t("quiz.generated")}: {generateResult.generatedCount} · {t("quiz.requested")}:{" "}
                  {generateResult.requestedCount} · {t("quiz.dropped")}:{" "}
                  {generateResult.droppedCount}
                </p>
                {generateResult.insufficientSource ? (
                  <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">
                    {t("quiz.insufficientSource")}
                  </p>
                ) : null}
                {generateResult.warnings.length > 0 ? (
                  <div className="mt-2">
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                      {t("quiz.warnings")}:
                    </p>
                    <ul className="mt-1 list-disc pl-5 text-sm text-slate-700 dark:text-slate-200">
                      {generateResult.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <Link
                  to={`/quizzes/${generateResult.quizId}/review`}
                  className="mt-3 inline-block min-h-[44px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
                >
                  {t("quiz.reviewTitle")}
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <h2 className="mt-8 text-lg font-bold text-slate-900 dark:text-white">
        {t("quiz.listTitle")}
      </h2>
      {deleteError ? (
        <p className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
          {t("common.error")}
        </p>
      ) : null}
      {loadError ? (
        <p className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
          {t("quiz.failedToLoad")}
        </p>
      ) : null}
      {loading ? (
        <div className="mt-3">
          <SkeletonList rows={2} rowClassName="h-20" label={t("common.loading")} />
        </div>
      ) : quizzes.length === 0 ? (
        <p className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 text-sm text-slate-600 dark:text-slate-300">
          {t("quiz.empty")}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {quizzes.map((quiz) => (
            <li
              key={quiz.id}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">{quiz.title}</p>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                    {quiz.sourceName} · {quiz.questionCount ?? (quiz.questions ?? []).length}{" "}
                    {t("quiz.questionCount")}
                  </p>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    {t("quiz.created")}: {new Date(quiz.createdAt).toLocaleDateString()}
                  </p>
                  <p className="mt-1">
                    <span
                      className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${
                        quiz.status === "READY"
                          ? "bg-emerald-100 text-emerald-800 "
                          : "bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200"
                      }`}
                    >
                      {quiz.status === "READY" ? t("quiz.ready") : quiz.status}
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    to={`/quizzes/${quiz.id}/review`}
                    className={`${secondaryButtonClass} inline-flex items-center`}
                  >
                    {t("quiz.reviewTitle")}
                  </Link>
                  <Link
                    to={`/quizzes/${quiz.id}/take`}
                    className={`${secondaryButtonClass} inline-flex items-center`}
                  >
                    {t("quiz.takeTitle")}
                  </Link>
                  <button
                    type="button"
                    className={secondaryButtonClass}
                    onClick={() => void handleDelete(quiz.id)}
                    aria-label={`${t("quiz.delete")} ${quiz.title}`}
                  >
                    {t("common.delete")}
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
