/**
 * Announcements page — list + create/edit/delete, template picker with a
 * different default body hint per template, dual Gregorian/Ethiopian
 * date display with a primary-calendar toggle, and PNG / PDF / copy-text
 * exports.
 *
 * AI drafting: Phase 4 — the "Draft with AI" button calls
 * POST /api/v1/ai/draft-announcement and puts the draft into the body
 * field for the human to edit. The draft is never final copy: a
 * check-everything note is shown with it. When the API reports AI is
 * not configured (503) the honest message is shown and the button is
 * disabled again with that note.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useLanguage } from "../../lib/i18n";
import { ApiError } from "../../lib/api";
import {
  createAnnouncement,
  deleteAnnouncement,
  downloadAnnouncementPdf,
  downloadAnnouncementPng,
  draftAnnouncement,
  fetchAnnouncementText,
  listAnnouncements,
  updateAnnouncement,
} from "./announcementsApi";
import { formatEthiopian, formatGregorian, gregorianToEthiopian } from "./ethiopian";
import {
  ANNOUNCEMENT_TEMPLATES,
  type AiLanguage,
  type AiTone,
  type AnnouncementInput,
  type AnnouncementPublic,
  type AnnouncementTemplate,
} from "./types";
import { SkeletonList } from "../../components/Skeleton";

const inputClass =
  "min-h-[44px] w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-2 focus:outline-slate-900";
const buttonClass =
  "min-h-[44px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 focus:outline-2 focus:outline-offset-2 focus:outline-slate-900 disabled:opacity-50";
const secondaryButtonClass =
  "min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-slate-400 focus:outline-2 focus:outline-offset-2 focus:outline-slate-900 disabled:opacity-50";

function templateKey(template: AnnouncementTemplate): string {
  return `announcements.template${template
    .split("_")
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join("")}`;
}

function templateHintKey(template: AnnouncementTemplate): string {
  return `announcements.hint${template
    .split("_")
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join("")}`;
}

/** Both calendars for an ISO date-time, with the chosen one first. */
export function DualDate({
  dateTime,
  primary,
}: {
  dateTime?: string;
  primary: "gregorian" | "ethiopian";
}) {
  const { t } = useLanguage();
  if (!dateTime) return null;
  const date = new Date(dateTime);
  if (Number.isNaN(date.getTime())) return null;
  const gregorian = formatGregorian(date);
  const ethiopian = formatEthiopian(gregorianToEthiopian(date));
  const first = primary === "gregorian" ? gregorian : ethiopian;
  const second = primary === "gregorian" ? ethiopian : gregorian;
  const firstLabel =
    primary === "gregorian" ? t("announcements.gregorian") : t("announcements.ethiopian");
  const secondLabel =
    primary === "gregorian" ? t("announcements.ethiopian") : t("announcements.gregorian");
  return (
    <p className="text-sm text-slate-600 dark:text-slate-300">
      <span>
        {firstLabel}: {first}
      </span>
      {" · "}
      <span>
        {secondLabel}: {second}
      </span>
    </p>
  );
}

function AnnouncementForm({
  initial,
  onSubmit,
  onCancel,
}: {
  initial?: AnnouncementPublic;
  onSubmit: (input: AnnouncementInput) => void;
  onCancel?: () => void;
}) {
  const { t } = useLanguage();
  const [template, setTemplate] = useState<AnnouncementTemplate>(initial?.template ?? "GENERAL");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const [dateTime, setDateTime] = useState(initial?.dateTime ? initial.dateTime.slice(0, 16) : "");
  const [place, setPlace] = useState(initial?.place ?? "");
  const [audience, setAudience] = useState(initial?.audience ?? "");
  const [contact, setContact] = useState(initial?.contact ?? "");
  const [callToAction, setCallToAction] = useState(initial?.callToAction ?? "");
  const [tone, setTone] = useState<AiTone>("formal");
  const [aiLanguage, setAiLanguage] = useState<AiLanguage>("en");
  const [error, setError] = useState<string | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [draftNote, setDraftNote] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [aiUnavailable, setAiUnavailable] = useState(false);

  const handleDraft = async () => {
    if (title.trim().length === 0) {
      setError(t("announcements.errorTitle"));
      return;
    }
    if (body.trim().length === 0) {
      setError(t("announcements.errorBody"));
      return;
    }
    setDrafting(true);
    setDraftNote(null);
    setDraftError(null);
    const facts = [dateTime, place, audience, contact, callToAction]
      .filter((value) => value.trim() !== "")
      .join("\n");
    try {
      const result = await draftAnnouncement({
        announcementId: initial?.id,
        title,
        body,
        facts: facts === "" ? undefined : facts,
        tone,
        language: aiLanguage,
      });
      setBody(result.draft);
      setDraftNote(t("announcements.aiDraftCheckNote"));
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 503) {
        setDraftError(t("announcements.aiDraftNotConfigured"));
        setAiUnavailable(true);
      } else if (caught instanceof ApiError && caught.status === 429) {
        setDraftError(t("announcements.aiDraftRateLimited"));
      } else {
        setDraftError(t("announcements.aiDraftFailed"));
      }
    } finally {
      setDrafting(false);
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (title.trim().length === 0) {
      setError(t("announcements.errorTitle"));
      return;
    }
    if (body.trim().length === 0) {
      setError(t("announcements.errorBody"));
      return;
    }
    setError(null);
    onSubmit({
      template,
      title: title.trim(),
      body: body.trim(),
      dateTime: dateTime === "" ? undefined : new Date(dateTime).toISOString(),
      place: place.trim() === "" ? undefined : place.trim(),
      audience: audience.trim() === "" ? undefined : audience.trim(),
      contact: contact.trim() === "" ? undefined : contact.trim(),
      callToAction: callToAction.trim() === "" ? undefined : callToAction.trim(),
    });
    if (!initial) {
      setTitle("");
      setBody("");
      setDateTime("");
      setPlace("");
      setAudience("");
      setContact("");
      setCallToAction("");
    }
  };

  return (
    <form
      onSubmit={submit}
      className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
      aria-label={t("announcements.createTitle")}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
          {t("announcements.template")}
          <select
            className={inputClass}
            value={template}
            onChange={(e) => setTemplate(e.target.value as AnnouncementTemplate)}
            aria-label={t("announcements.template")}
          >
            {ANNOUNCEMENT_TEMPLATES.map((value) => (
              <option key={value} value={value}>
                {t(templateKey(value))}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
          {t("announcements.fieldTitle")}
          <input
            className={inputClass}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            aria-label={t("announcements.fieldTitle")}
          />
        </label>
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
          {t("announcements.dateTime")}
          <input
            className={inputClass}
            type="datetime-local"
            value={dateTime}
            onChange={(e) => setDateTime(e.target.value)}
            aria-label={t("announcements.dateTime")}
          />
        </label>
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
          {t("announcements.place")}
          <input
            className={inputClass}
            value={place}
            onChange={(e) => setPlace(e.target.value)}
            aria-label={t("announcements.place")}
          />
        </label>
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
          {t("announcements.audience")}
          <input
            className={inputClass}
            value={audience}
            onChange={(e) => setAudience(e.target.value)}
            aria-label={t("announcements.audience")}
          />
        </label>
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
          {t("announcements.contact")}
          <input
            className={inputClass}
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            aria-label={t("announcements.contact")}
          />
        </label>
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100 sm:col-span-2">
          {t("announcements.callToAction")}
          <input
            className={inputClass}
            value={callToAction}
            onChange={(e) => setCallToAction(e.target.value)}
            aria-label={t("announcements.callToAction")}
          />
        </label>
        <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100 sm:col-span-2">
          {t("announcements.body")}
          <textarea
            className={`${inputClass} min-h-[120px]`}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={t(templateHintKey(template))}
            required
            aria-label={t("announcements.body")}
          />
          <span className="mt-1 block text-xs font-normal text-slate-500 dark:text-slate-400">
            {t(templateHintKey(template))}
          </span>
        </label>
      </div>

      <fieldset className="mt-4 rounded-lg border border-slate-200 dark:border-slate-700 p-3">
        <legend className="px-1 text-sm font-bold text-slate-900 dark:text-white">
          {t("announcements.aiDraftTitle")}
        </legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
            {t("announcements.aiTone")}
            <select
              className={inputClass}
              value={tone}
              onChange={(e) => setTone(e.target.value as AiTone)}
              aria-label={t("announcements.aiTone")}
            >
              <option value="formal">{t("announcements.toneFormal")}</option>
              <option value="friendly">{t("announcements.toneFriendly")}</option>
              <option value="urgent">{t("announcements.toneUrgent")}</option>
            </select>
          </label>
          <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
            {t("announcements.aiLanguage")}
            <select
              className={inputClass}
              value={aiLanguage}
              onChange={(e) => setAiLanguage(e.target.value as AiLanguage)}
              aria-label={t("announcements.aiLanguage")}
            >
              <option value="en">{t("announcements.languageEnglish")}</option>
              <option value="am">{t("announcements.languageAmharic")}</option>
            </select>
          </label>
        </div>
        <button
          type="button"
          className={`${buttonClass} mt-3`}
          disabled={drafting || aiUnavailable}
          aria-disabled={drafting || aiUnavailable}
          onClick={() => void handleDraft()}
        >
          {drafting ? t("announcements.aiDraftGenerating") : t("announcements.draftWithAi")}
        </button>
        {draftNote ? (
          <p
            className="mt-2 rounded-lg bg-amber-100 dark:bg-amber-900/40 p-2 text-xs font-semibold text-amber-900 dark:text-amber-200"
            role="status"
          >
            {draftNote}
          </p>
        ) : null}
        {draftError ? (
          <p className="mt-2 text-xs font-semibold text-red-700 dark:text-red-300" role="alert">
            {draftError}
          </p>
        ) : null}
      </fieldset>

      {error ? (
        <p className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
          {error}
        </p>
      ) : null}
      <div className="mt-4 flex gap-2">
        <button type="submit" className={buttonClass}>
          {initial ? t("common.save") : t("announcements.create")}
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

export function AnnouncementsPage() {
  const { t } = useLanguage();
  const { user, isLoading: authLoading } = useAuth();
  const [items, setItems] = useState<AnnouncementPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [primary, setPrimary] = useState<"gregorian" | "ethiopian">(() => {
    try {
      return window.localStorage.getItem("lomi-study-primary-calendar") === "ethiopian"
        ? "ethiopian"
        : "gregorian";
    } catch {
      return "gregorian";
    }
  });

  const load = async () => {
    setLoading(true);
    try {
      setItems(await listAnnouncements());
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  const isLoggedIn = user !== null;

  useEffect(() => {
    if (isLoggedIn) void load();
    else setLoading(false);
  }, [isLoggedIn]);

  const setPrimaryCalendar = (next: "gregorian" | "ethiopian") => {
    setPrimary(next);
    try {
      window.localStorage.setItem("lomi-study-primary-calendar", next);
    } catch {
      // Storage unavailable — the toggle still works for this session.
    }
  };

  const copyText = async (item: AnnouncementPublic) => {
    try {
      const text = await fetchAnnouncementText(item.id);
      await navigator.clipboard.writeText(text);
      setCopiedId(item.id);
      window.setTimeout(
        () => setCopiedId((current) => (current === item.id ? null : current)),
        3000,
      );
    } catch {
      setError(true);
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
          {t("announcements.title")}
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
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
        {t("announcements.title")}
      </h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        {t("announcements.subtitle")}
      </p>

      <div
        className="mt-4 flex flex-wrap items-center gap-2"
        role="group"
        aria-label={t("announcements.primaryCalendar")}
      >
        <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
          {t("announcements.primaryCalendar")}:
        </span>
        <button
          type="button"
          className={primary === "gregorian" ? buttonClass : secondaryButtonClass}
          aria-pressed={primary === "gregorian"}
          onClick={() => setPrimaryCalendar("gregorian")}
        >
          {t("announcements.gregorian")}
        </button>
        <button
          type="button"
          className={primary === "ethiopian" ? buttonClass : secondaryButtonClass}
          aria-pressed={primary === "ethiopian"}
          onClick={() => setPrimaryCalendar("ethiopian")}
        >
          {t("announcements.ethiopian")}
        </button>
      </div>

      <AnnouncementForm
        onSubmit={(input) => {
          void createAnnouncement(input)
            .then(() => void load())
            .catch(() => setError(true));
        }}
      />

      {error ? (
        <p className="mt-4 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
          {t("announcements.errorLoad")}
        </p>
      ) : null}

      <h2 className="mt-8 text-lg font-bold text-slate-900 dark:text-white">
        {t("announcements.listTitle")}
      </h2>
      {loading ? (
        <div className="mt-3">
          <SkeletonList rows={2} rowClassName="h-20" label={t("common.loading")} />
        </div>
      ) : items.length === 0 ? (
        <p className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 text-sm text-slate-600 dark:text-slate-300">
          {t("announcements.empty")}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {items.map((item) => (
            <li
              key={item.id}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
            >
              {editingId === item.id ? (
                <AnnouncementForm
                  initial={item}
                  onSubmit={(input) => {
                    void updateAnnouncement(item.id, input)
                      .then(() => {
                        setEditingId(null);
                        void load();
                      })
                      .catch(() => setError(true));
                  }}
                  onCancel={() => setEditingId(null)}
                />
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{item.title}</p>
                      <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {t(templateKey(item.template))}
                      </p>
                      <DualDate dateTime={item.dateTime} primary={primary} />
                      {item.place ? (
                        <p className="text-sm text-slate-600 dark:text-slate-300">
                          {t("announcements.place")}: {item.place}
                        </p>
                      ) : null}
                      <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800 dark:text-slate-100">
                        {item.body}
                      </p>
                      {item.audience ? (
                        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                          {t("announcements.audience")}: {item.audience}
                        </p>
                      ) : null}
                      {item.contact ? (
                        <p className="text-sm text-slate-600 dark:text-slate-300">
                          {t("announcements.contact")}: {item.contact}
                        </p>
                      ) : null}
                      {item.callToAction ? (
                        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                          {item.callToAction}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className={secondaryButtonClass}
                        onClick={() => setEditingId(item.id)}
                        aria-label={`${t("common.edit")} ${item.title}`}
                      >
                        {t("common.edit")}
                      </button>
                      <button
                        type="button"
                        className={secondaryButtonClass}
                        onClick={() => {
                          void deleteAnnouncement(item.id)
                            .then(() => void load())
                            .catch(() => setError(true));
                        }}
                        aria-label={`${t("common.delete")} ${item.title}`}
                      >
                        {t("common.delete")}
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={secondaryButtonClass}
                      onClick={() => {
                        void downloadAnnouncementPng(item.id, `${item.id}.png`).catch(() =>
                          setError(true),
                        );
                      }}
                    >
                      {t("announcements.downloadPng")}
                    </button>
                    <button
                      type="button"
                      className={secondaryButtonClass}
                      onClick={() => {
                        void downloadAnnouncementPdf(item.id, `${item.id}.pdf`).catch(() =>
                          setError(true),
                        );
                      }}
                    >
                      {t("announcements.downloadPdf")}
                    </button>
                    <button
                      type="button"
                      className={secondaryButtonClass}
                      onClick={() => void copyText(item)}
                    >
                      {copiedId === item.id
                        ? t("announcements.copied")
                        : t("announcements.copyText")}
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
