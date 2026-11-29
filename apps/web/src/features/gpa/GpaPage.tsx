/**
 * GPA page — semester + cumulative GPA, course CRUD, what-if mode with
 * planned courses, and a target-GPA solver.
 *
 * Offline-first: courses are written to Dexie first (instant UI) and
 * queued via the sync queue; the server is contacted when online. A
 * "pending sync" badge marks rows the server has not confirmed, and a
 * retry button re-runs the queue. Failed syncs stay queued — a course
 * is never lost silently.
 *
 * The grading scale is a PLACEHOLDER: the UNVERIFIED label is shown
 * next to the scale everywhere it appears, and it is never presented
 * as official AASTU policy.
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { db, enqueueSync, pendingSyncCount, processSyncQueue } from "../../lib/db";
import { ProgressRing } from "../../components/ProgressRing";
import { useLanguage } from "../../lib/i18n";
import {
  createGpaCourse,
  deleteGpaCourse,
  fetchGpaProfile,
  listGpaCourses,
  updateGpaCourse,
} from "./gpaApi";
import {
  GPA_FORMULA,
  computeGpa,
  groupBySemester,
  solveTarget,
  validateTargetInput,
} from "./gpaMath";
import {
  GRADE_LETTERS,
  GRADING_SCALE_KEY,
  type GpaCourseInput,
  type GpaCoursePublic,
  type GradeLetter,
  type LocalGpaCourse,
} from "./types";
import { SkeletonList } from "../../components/Skeleton";

const inputClass =
  "min-h-[44px] w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-2 focus:outline-slate-900";
const buttonClass =
  "min-h-[44px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 focus:outline-2 focus:outline-offset-2 focus:outline-slate-900 disabled:opacity-50";
const secondaryButtonClass =
  "min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-slate-400 focus:outline-2 focus:outline-offset-2 focus:outline-slate-900 disabled:opacity-50";

function toLocal(course: GpaCoursePublic, pendingSync: boolean): LocalGpaCourse {
  return { ...course, pendingSync };
}

function newTempCourse(input: GpaCourseInput): LocalGpaCourse {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    ...input,
    createdAt: now,
    updatedAt: now,
    pendingSync: true,
  };
}

function CourseForm({
  initial,
  onSubmit,
  onCancel,
}: {
  initial?: GpaCoursePublic;
  onSubmit: (input: GpaCourseInput) => void;
  onCancel?: () => void;
}) {
  const { t } = useLanguage();
  const [name, setName] = useState(initial?.name ?? "");
  const [code, setCode] = useState(initial?.code ?? "");
  const [creditHours, setCreditHours] = useState(String(initial?.creditHours ?? ""));
  const [grade, setGrade] = useState<GradeLetter | "">(initial?.grade ?? "");
  const [semester, setSemester] = useState(initial?.semester ?? "");
  const [isPlanned, setIsPlanned] = useState(initial?.isPlanned ?? false);
  const [error, setError] = useState<string | null>(null);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const credits = Number(creditHours);
    if (name.trim().length === 0) {
      setError(t("gpa.errorName"));
      return;
    }
    if (semester.trim().length === 0) {
      setError(t("gpa.errorSemester"));
      return;
    }
    if (!Number.isFinite(credits) || credits <= 0) {
      setError(t("gpa.errorCredits"));
      return;
    }
    if (grade !== "" && !GRADE_LETTERS.includes(grade)) {
      setError(t("gpa.errorGrade"));
      return;
    }
    setError(null);
    onSubmit({
      name: name.trim(),
      code: code.trim() === "" ? undefined : code.trim(),
      creditHours: credits,
      grade: grade === "" ? undefined : grade,
      semester: semester.trim(),
      isPlanned,
    });
    if (!initial) {
      setName("");
      setCode("");
      setCreditHours("");
      setGrade("");
      setSemester("");
      setIsPlanned(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
      aria-label={t("gpa.addCourse")}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
          {t("gpa.courseName")}
          <input
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            aria-label={t("gpa.courseName")}
          />
        </label>
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
          {t("gpa.courseCode")}
          <input
            className={inputClass}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            aria-label={t("gpa.courseCode")}
          />
        </label>
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
          {t("gpa.creditHours")}
          <input
            className={inputClass}
            type="number"
            step="0.5"
            value={creditHours}
            onChange={(e) => setCreditHours(e.target.value)}
            required
            aria-label={t("gpa.creditHours")}
          />
        </label>
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
          {t("gpa.grade")}
          <select
            className={inputClass}
            value={grade}
            onChange={(e) => setGrade(e.target.value as GradeLetter | "")}
            aria-label={t("gpa.grade")}
          >
            <option value="">{t("gpa.noGradeYet")}</option>
            {GRADE_LETTERS.map((letter) => (
              <option key={letter} value={letter}>
                {letter}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
          {t("gpa.semester")}
          <input
            className={inputClass}
            value={semester}
            onChange={(e) => setSemester(e.target.value)}
            placeholder={t("gpa.semesterPlaceholder")}
            required
            aria-label={t("gpa.semester")}
          />
        </label>
        <label className="flex min-h-[44px] items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
          <input
            type="checkbox"
            checked={isPlanned}
            onChange={(e) => setIsPlanned(e.target.checked)}
            className="h-5 w-5"
          />
          {t("gpa.plannedCourse")}
        </label>
      </div>
      {error ? (
        <p className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
          {error}
        </p>
      ) : null}
      <div className="mt-4 flex gap-2">
        <button type="submit" className={buttonClass}>
          {initial ? t("common.save") : t("gpa.addCourse")}
        </button>
        {onCancel ? (
          <button type="button" className={secondaryButtonClass} onClick={onCancel}>
            {t("common.cancel")}
          </button>
        ) : null}
      </div>
    </form>
  );
}

function TargetSolver() {
  const { t } = useLanguage();
  const [currentGpa, setCurrentGpa] = useState("");
  const [earnedCredits, setEarnedCredits] = useState("");
  const [targetGpa, setTargetGpa] = useState("");
  const [remainingCredits, setRemainingCredits] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ReturnType<typeof solveTarget> | null>(null);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const input = {
      currentGpa: Number(currentGpa),
      earnedCredits: Number(earnedCredits),
      targetGpa: Number(targetGpa),
      remainingCredits: Number(remainingCredits),
    };
    if (
      [input.currentGpa, input.earnedCredits, input.targetGpa, input.remainingCredits].some(
        (value) => !Number.isFinite(value),
      ) ||
      validateTargetInput(input) !== null
    ) {
      setError(t("gpa.targetError"));
      setResult(null);
      return;
    }
    setError(null);
    setResult(solveTarget(input));
  };

  return (
    <section
      className="mt-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
      aria-labelledby="target-heading"
    >
      <h2 id="target-heading" className="text-lg font-bold text-slate-900 dark:text-white">
        {t("gpa.targetTitle")}
      </h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t("gpa.targetIntro")}</p>
      <form onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
          {t("gpa.currentGpa")}
          <input
            className={inputClass}
            type="number"
            step="0.01"
            value={currentGpa}
            onChange={(e) => setCurrentGpa(e.target.value)}
            required
            aria-label={t("gpa.currentGpa")}
          />
        </label>
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
          {t("gpa.earnedCredits")}
          <input
            className={inputClass}
            type="number"
            step="1"
            value={earnedCredits}
            onChange={(e) => setEarnedCredits(e.target.value)}
            required
            aria-label={t("gpa.earnedCredits")}
          />
        </label>
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
          {t("gpa.targetGpa")}
          <input
            className={inputClass}
            type="number"
            step="0.01"
            value={targetGpa}
            onChange={(e) => setTargetGpa(e.target.value)}
            required
            aria-label={t("gpa.targetGpa")}
          />
        </label>
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
          {t("gpa.remainingCredits")}
          <input
            className={inputClass}
            type="number"
            step="1"
            value={remainingCredits}
            onChange={(e) => setRemainingCredits(e.target.value)}
            required
            aria-label={t("gpa.remainingCredits")}
          />
        </label>
        <div className="sm:col-span-2">
          <button type="submit" className={buttonClass}>
            {t("gpa.solveTarget")}
          </button>
        </div>
      </form>
      {error ? (
        <p className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
          {error}
        </p>
      ) : null}
      {result ? (
        <div className="mt-4 rounded-lg bg-slate-50 dark:bg-slate-800 p-4" role="status">
          {result.requiredAveragePoints === null ? (
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t("gpa.targetNoRemaining")}
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-4">
                <ProgressRing
                  size={120}
                  stroke={10}
                  progress={Number(targetGpa) > 0 ? Number(currentGpa) / Number(targetGpa) : 0}
                  label={`${t("gpa.currentGpa")}: ${currentGpa}, ${t("gpa.targetGpa")}: ${targetGpa}`}
                  arcClassName={
                    result.feasible
                      ? "stroke-emerald-600 dark:stroke-emerald-400"
                      : "stroke-red-600 dark:stroke-red-400"
                  }
                >
                  <span className="text-xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                    {Number(currentGpa).toFixed(2)}
                  </span>
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    / {Number(targetGpa).toFixed(2)}
                  </span>
                </ProgressRing>
                <div>
                  <p className="text-sm text-slate-800 dark:text-slate-100">
                    {t("gpa.requiredAverage")}:{" "}
                    <strong>{result.requiredAveragePoints.toFixed(2)}</strong>
                  </p>
                  <p
                    className={`mt-1 text-sm font-semibold ${result.feasible ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300"}`}
                  >
                    {result.feasible ? t("gpa.targetFeasible") : t("gpa.targetInfeasible")}
                  </p>
                  {result.feasible && result.achievingGrades.length > 0 ? (
                    <p className="mt-1 text-sm text-slate-800 dark:text-slate-100">
                      {t("gpa.achievingGrades")}:{" "}
                      <strong>{result.achievingGrades.join(", ")}</strong>
                    </p>
                  ) : null}
                </div>
              </div>
            </>
          )}
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{GPA_FORMULA}</p>
          <p className="mt-1 text-xs font-semibold text-amber-800 dark:text-amber-200">
            {t("gpa.unverifiedScale")}
          </p>
        </div>
      ) : null}
    </section>
  );
}

export function GpaPage() {
  const { t } = useLanguage();
  const { user, isLoading: authLoading } = useAuth();
  const [courses, setCourses] = useState<LocalGpaCourse[]>([]);
  const [scaleKey, setScaleKey] = useState(GRADING_SCALE_KEY);
  const [includePlanned, setIncludePlanned] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncError, setSyncError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  const refreshPending = useCallback(() => {
    void pendingSyncCount()
      .then(setPendingCount)
      .catch(() => undefined);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const local = await db.gpaCourses.toArray();
      setCourses(local);
    } catch {
      // Local store unavailable — the server list below still loads.
    }
    try {
      const [profile, serverCourses] = await Promise.all([fetchGpaProfile(), listGpaCourses()]);
      setScaleKey(profile.gradingScaleKey);
      const merged = serverCourses.map((course) => toLocal(course, false));
      await db.gpaCourses.bulkPut(merged);
      // Keep locally-created rows the server has not seen yet.
      const local = await db.gpaCourses.toArray();
      setCourses(local);
      setSyncError(false);
    } catch {
      setSyncError(true);
    } finally {
      setLoading(false);
      refreshPending();
    }
  }, [refreshPending]);

  const isLoggedIn = user !== null;

  useEffect(() => {
    if (isLoggedIn) void load();
    else setLoading(false);
  }, [isLoggedIn, load]);

  const retrySync = async () => {
    try {
      await processSyncQueue();
      setSyncError(false);
      await load();
    } catch {
      setSyncError(true);
      refreshPending();
    }
  };

  const addCourse = async (input: GpaCourseInput) => {
    const temp = newTempCourse(input);
    await db.gpaCourses.put(temp);
    setCourses((prev) => [...prev, temp]);
    await enqueueSync({
      entityType: "course",
      entityId: temp.id,
      operation: "create",
      payload: { ...input, clientId: temp.id },
    }).catch(() => undefined);
    refreshPending();
    try {
      const saved = await createGpaCourse(input);
      await db.gpaCourses.delete(temp.id);
      await db.gpaCourses.put(toLocal(saved, false));
      setCourses((prev) => [...prev.filter((c) => c.id !== temp.id), toLocal(saved, false)]);
      refreshPending();
    } catch {
      setSyncError(true);
    }
  };

  const saveEdit = async (id: string, input: GpaCourseInput) => {
    const existing = courses.find((c) => c.id === id);
    if (!existing) return;
    const updated: LocalGpaCourse = {
      ...existing,
      ...input,
      updatedAt: new Date().toISOString(),
      pendingSync: true,
    };
    await db.gpaCourses.put(updated);
    setCourses((prev) => prev.map((c) => (c.id === id ? updated : c)));
    await enqueueSync({
      entityType: "course",
      entityId: id,
      operation: "update",
      payload: { ...input },
    }).catch(() => undefined);
    refreshPending();
    setEditingId(null);
    try {
      const saved = await updateGpaCourse(id, input);
      await db.gpaCourses.put(toLocal(saved, false));
      setCourses((prev) => prev.map((c) => (c.id === id ? toLocal(saved, false) : c)));
      refreshPending();
    } catch {
      setSyncError(true);
    }
  };

  const removeCourse = async (course: LocalGpaCourse) => {
    await db.gpaCourses.delete(course.id);
    setCourses((prev) => prev.filter((c) => c.id !== course.id));
    await enqueueSync({
      entityType: "course",
      entityId: course.id,
      operation: "delete",
      payload: { id: course.id },
    }).catch(() => undefined);
    refreshPending();
    if (!course.pendingSync) {
      try {
        await deleteGpaCourse(course.id);
        refreshPending();
      } catch {
        setSyncError(true);
      }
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
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t("gpa.title")}</h1>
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

  const visibleCourses = includePlanned ? courses : courses.filter((c) => !c.isPlanned);
  const summary = computeGpa(visibleCourses);
  const semesters = groupBySemester(visibleCourses);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10">
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t("gpa.title")}</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t("gpa.subtitle")}</p>
      <p
        className="mt-2 inline-block rounded-lg bg-amber-100 dark:bg-amber-900/40 px-3 py-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200"
        role="note"
      >
        {t("gpa.unverifiedScale")} ({scaleKey})
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3" role="status">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${online ? "bg-emerald-100 text-emerald-800 " : "bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200"}`}
        >
          {online ? t("common.online") : t("common.offline")}
        </span>
        {pendingCount > 0 ? (
          <>
            <span className="rounded-full bg-amber-100 dark:bg-amber-900/40 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-200">
              {t("gpa.pendingSyncCount").replace("{count}", String(pendingCount))}
            </span>
            <button type="button" className={secondaryButtonClass} onClick={() => void retrySync()}>
              {t("common.retry")}
            </button>
          </>
        ) : null}
        {syncError ? (
          <span className="text-sm font-semibold text-red-700 dark:text-red-300">
            {t("gpa.syncError")}
          </span>
        ) : null}
      </div>

      <section
        className="mt-6 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
        aria-labelledby="gpa-result"
      >
        <h2 id="gpa-result" className="text-lg font-bold text-slate-900 dark:text-white">
          {t("gpa.resultTitle")}
        </h2>
        {loading ? (
          <div className="mt-3">
            <SkeletonList rows={2} rowClassName="h-12" label={t("common.loading")} />
          </div>
        ) : (
          <>
            <p
              className="mt-2 text-3xl font-extrabold text-slate-900 dark:text-white"
              data-testid="gpa-value"
            >
              {summary.gpa === null ? t("gpa.noGpaYet") : summary.gpa.toFixed(2)}
            </p>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              {t("gpa.totalCredits")}: {summary.totalCredits}
              {summary.excludedCount > 0
                ? ` · ${t("gpa.excludedCount").replace("{count}", String(summary.excludedCount))}`
                : ""}
            </p>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{GPA_FORMULA}</p>
            <label className="mt-3 flex min-h-[44px] items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
              <input
                type="checkbox"
                checked={includePlanned}
                onChange={(e) => setIncludePlanned(e.target.checked)}
                className="h-5 w-5"
              />
              {t("gpa.includePlanned")}
            </label>
          </>
        )}
      </section>

      {semesters.length > 0 ? (
        <section className="mt-6" aria-label={t("gpa.perSemester")}>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            {t("gpa.perSemester")}
          </h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {semesters.map((group) => {
              const groupSummary = computeGpa(group.courses);
              return (
                <div
                  key={group.semester}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
                >
                  <h3 className="font-bold text-slate-900 dark:text-white">{group.semester}</h3>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                    {t("gpa.semesterGpa")}:{" "}
                    <strong>
                      {groupSummary.gpa === null ? t("gpa.noGpaYet") : groupSummary.gpa.toFixed(2)}
                    </strong>
                    {` · ${group.courses.length} ${t("gpa.coursesCount")}`}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <h2 className="mt-8 text-lg font-bold text-slate-900 dark:text-white">
        {t("gpa.coursesTitle")}
      </h2>
      <CourseForm onSubmit={(input) => void addCourse(input)} />

      {courses.length === 0 && !loading ? (
        <p className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 text-sm text-slate-600 dark:text-slate-300">
          {t("gpa.emptyCourses")}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {courses.map((course) => (
            <li
              key={course.id}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
            >
              {editingId === course.id ? (
                <CourseForm
                  initial={course}
                  onSubmit={(input) => void saveEdit(course.id, input)}
                  onCancel={() => setEditingId(null)}
                />
              ) : (
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">
                      {course.name}
                      {course.code ? ` (${course.code})` : ""}
                    </p>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                      {course.semester} · {course.creditHours} {t("gpa.creditHoursShort")}
                      {course.grade
                        ? ` · ${t("gpa.grade")}: ${course.grade}`
                        : ` · ${t("gpa.noGradeYet")}`}
                      {course.isPlanned ? ` · ${t("gpa.plannedCourse")}` : ""}
                    </p>
                    {course.pendingSync ? (
                      <span className="mt-2 inline-block rounded-full bg-amber-100 dark:bg-amber-900/40 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-200">
                        {t("gpa.pendingSync")}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={secondaryButtonClass}
                      onClick={() => setEditingId(course.id)}
                      aria-label={`${t("common.edit")} ${course.name}`}
                    >
                      {t("common.edit")}
                    </button>
                    <button
                      type="button"
                      className={secondaryButtonClass}
                      onClick={() => void removeCourse(course)}
                      aria-label={`${t("common.delete")} ${course.name}`}
                    >
                      {t("common.delete")}
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <TargetSolver />
    </div>
  );
}
