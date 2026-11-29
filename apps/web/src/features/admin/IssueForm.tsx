/**
 * Admin issue form: category selector, batch names, program/date/place,
 * president signature block, editable citation, signature upload, live
 * certificate preview, issue single + issue batch.
 *
 * Templates are fetched from GET /api/v1/templates. If the api is
 * unreachable, the form falls back to the shared CATEGORIES list and the
 * verbatim prototype citations (copied from the CATS object of the original
 * prototype — the same text the api seeds from apps/api/prisma/seed-data.ts).
 */
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CATEGORIES,
  CERT_EVENT_CODE,
  buildVerifyUrl,
  formatCertificateNumber,
} from "@lomi-study/shared";
import type { CategoryKey, TemplatePublic } from "@lomi-study/shared";
import { config } from "../../config";
import {
  downloadBatchZip,
  issueCertificate,
  issueCertificateBatch,
  listTemplates,
} from "../../lib/api";
import type { BatchIssueResult } from "../../lib/api";
import { useLanguage } from "../../lib/i18n";
import { CertificatePreview } from "../certificates/CertificatePreview";
import type { CertificateViewData } from "../certificates/types";
import { readFileAsDataUrl, validateSignatureFile } from "./signatureValidation";
import type { SignatureValidationError } from "./signatureValidation";

/** Verbatim prototype citations — fallback only, when /templates is unreachable. */
const FALLBACK_CITATIONS: Record<CategoryKey, string> = {
  coordinator:
    "In recognition of outstanding leadership as a Coordinator of the Freshman Welcoming Program — overseeing every liaison connection, directing the allocation of resources, and carrying the greatest responsibility so that our new students were received with care, order and excellence.",
  supervisor:
    "In recognition of dedicated service as a Supervisor of the Freshman Welcoming Program — serving as the bridge between the coordinators and the volunteers, taking charge of the place assigned to them, and answering for everything that happened around it.",
  volunteer:
    "In recognition of selfless service as a Volunteer of the Freshman Welcoming Program — helping our new students purely from goodwill, from carrying their luggage on arrival to showing them to their dormitories, and making AASTU feel like home from the very first day.",
};

const FALLBACK_SAMPLES: Record<CategoryKey, string> = {
  coordinator: "Yared Arega",
  supervisor: "Adonay Solomon",
  volunteer: "Ribka Tewodros",
};

function parseNames(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

export function IssueForm() {
  const { t } = useLanguage();
  const queryClient = useQueryClient();

  const templatesQuery = useQuery({
    queryKey: ["templates"],
    queryFn: listTemplates,
    retry: false,
    staleTime: 5 * 60_000,
  });

  const templates: TemplatePublic[] | null = templatesQuery.data ?? null;

  const [templateKey, setTemplateKey] = useState<CategoryKey>("coordinator");
  const [namesText, setNamesText] = useState("");
  const [singleName, setSingleName] = useState("");
  const [programLine, setProgramLine] = useState("Freshman Welcoming Program");
  const [dateText, setDateText] = useState("November 2026");
  const [placeText, setPlaceText] = useState("Addis Ababa");
  const [presidentName, setPresidentName] = useState("");
  const [presidentTitle, setPresidentTitle] = useState("University President");
  const [citation, setCitation] = useState(FALLBACK_CITATIONS.coordinator);
  const [citationEdited, setCitationEdited] = useState(false);
  const [signatureName, setSignatureName] = useState<string | null>(null);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const [signatureError, setSignatureError] = useState<SignatureValidationError | null>(null);
  const [issueError, setIssueError] = useState(false);
  const [batchResult, setBatchResult] = useState<BatchIssueResult | null>(null);

  const category = CATEGORIES.find((entry) => entry.key === templateKey) ?? CATEGORIES[0];
  if (!category) {
    throw new Error("No certificate categories are defined.");
  }

  // Prefill the citation from the selected template (until the admin edits it).
  useEffect(() => {
    if (citationEdited) {
      return;
    }
    const template = templates?.find((entry) => entry.key === templateKey);
    setCitation(template?.citation ?? FALLBACK_CITATIONS[templateKey]);
  }, [templateKey, templates, citationEdited]);

  const names = useMemo(() => parseNames(namesText), [namesText]);
  const previewName = singleName.trim() || names[0] || FALLBACK_SAMPLES[templateKey] || "";

  const previewData: CertificateViewData = {
    templateKey,
    recipientName: previewName,
    number: formatCertificateNumber(CERT_EVENT_CODE, category.code, 1),
    programLine: programLine.trim() || "Freshman Welcoming Program",
    citation,
    dateText,
    placeText,
    presidentName,
    presidentTitle,
    signatureImageUrl: signatureDataUrl,
    verifyUrl: buildVerifyUrl(config.appUrl, "preview"),
  };

  const issueSingleMutation = useMutation({
    mutationFn: () =>
      issueCertificate({
        templateKey,
        recipientName: previewName,
        programLine: previewData.programLine,
        dateText: dateText.trim() || undefined,
        placeText: placeText.trim() || undefined,
        presidentName: presidentName.trim() || undefined,
        presidentTitle: presidentTitle.trim() || undefined,
        citation,
      }),
    onSuccess: (cert) => {
      setBatchResult({ certificates: [cert], errors: [] });
      setIssueError(false);
      void queryClient.invalidateQueries({ queryKey: ["certificates"] });
    },
    onError: () => setIssueError(true),
  });

  const issueBatchMutation = useMutation({
    mutationFn: () =>
      issueCertificateBatch({
        templateKey,
        recipients: names.map((recipientName) => ({
          recipientName,
          programLine: previewData.programLine,
          dateText: dateText.trim() || undefined,
          placeText: placeText.trim() || undefined,
          presidentName: presidentName.trim() || undefined,
          presidentTitle: presidentTitle.trim() || undefined,
          citation,
        })),
      }),
    onSuccess: (result) => {
      setBatchResult(result);
      setIssueError(false);
      void queryClient.invalidateQueries({ queryKey: ["certificates"] });
    },
    onError: () => setIssueError(true),
  });

  const handleSignatureChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setSignatureError(null);
    if (!file) {
      setSignatureName(null);
      setSignatureDataUrl(null);
      return;
    }
    validateSignatureFile(file)
      .then((result) => {
        if (!result.ok) {
          setSignatureError(result.error ?? "read");
          setSignatureName(null);
          setSignatureDataUrl(null);
          return;
        }
        return readFileAsDataUrl(file).then((dataUrl) => {
          setSignatureName(file.name);
          setSignatureDataUrl(dataUrl);
        });
      })
      .catch(() => setSignatureError("read"));
  };

  const signatureErrorMessage =
    signatureError === "type"
      ? t("admin.signatureErrorType")
      : signatureError === "size"
        ? t("admin.signatureErrorSize")
        : signatureError === "magic"
          ? t("admin.signatureErrorMagic")
          : signatureError === "read"
            ? t("admin.signatureErrorRead")
            : null;

  const busy = issueSingleMutation.isPending || issueBatchMutation.isPending;

  return (
    <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
      <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-sm">
        <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {t("admin.issueTitle")}
        </h2>

        <div className="mt-4">
          <label
            htmlFor="issue-category"
            className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            {t("admin.category")}
          </label>
          <div
            className="mt-1 grid grid-cols-3 gap-2"
            role="tablist"
            aria-label={t("admin.category")}
          >
            {CATEGORIES.map((entry) => (
              <button
                key={entry.key}
                type="button"
                role="tab"
                aria-selected={templateKey === entry.key}
                onClick={() => {
                  setTemplateKey(entry.key as CategoryKey);
                  setCitationEdited(false);
                }}
                className={`rounded-lg border-2 px-2 py-2 text-sm font-bold ${
                  templateKey === entry.key
                    ? "border-amber-600 bg-amber-50 text-slate-900 "
                    : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                }`}
              >
                {entry.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4">
          <label
            htmlFor="issue-names"
            className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            {t("admin.names")}
          </label>
          <textarea
            id="issue-names"
            rows={6}
            value={namesText}
            onChange={(event) => setNamesText(event.target.value)}
            placeholder={t("admin.namesPlaceholder")}
            className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
          />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {names.length} {t("admin.namesHint")}
          </p>
        </div>

        <div className="mt-4">
          <label
            htmlFor="issue-single"
            className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            {t("admin.singleName")}
          </label>
          <input
            id="issue-single"
            type="text"
            value={singleName}
            onChange={(event) => setSingleName(event.target.value)}
            placeholder={t("admin.singleNamePlaceholder")}
            className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
            autoComplete="off"
          />
        </div>

        <div className="mt-4">
          <label
            htmlFor="issue-program"
            className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            {t("admin.programLine")}
          </label>
          <input
            id="issue-program"
            type="text"
            value={programLine}
            onChange={(event) => setProgramLine(event.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
          />
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="issue-date"
              className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
            >
              {t("admin.date")}
            </label>
            <input
              id="issue-date"
              type="text"
              value={dateText}
              onChange={(event) => setDateText(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="issue-place"
              className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
            >
              {t("admin.place")}
            </label>
            <input
              id="issue-place"
              type="text"
              value={placeText}
              onChange={(event) => setPlaceText(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="mt-4">
          <label
            htmlFor="issue-president"
            className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            {t("admin.presidentName")}
          </label>
          <input
            id="issue-president"
            type="text"
            value={presidentName}
            onChange={(event) => setPresidentName(event.target.value)}
            placeholder={t("admin.presidentNamePlaceholder")}
            className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
            autoComplete="off"
          />
        </div>

        <div className="mt-4">
          <label
            htmlFor="issue-title"
            className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            {t("admin.presidentTitle")}
          </label>
          <input
            id="issue-title"
            type="text"
            value={presidentTitle}
            onChange={(event) => setPresidentTitle(event.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
            autoComplete="off"
          />
        </div>

        <div className="mt-4">
          <label
            htmlFor="issue-signature"
            className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            {t("admin.signature")}
          </label>
          <input
            id="issue-signature"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleSignatureChange}
            className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
          />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {t("admin.signatureHint")}
          </p>
          {signatureName ? (
            <p className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span className="truncate">{signatureName}</span>
              <button
                type="button"
                onClick={() => {
                  setSignatureName(null);
                  setSignatureDataUrl(null);
                }}
                className="shrink-0 rounded border border-slate-300 dark:border-slate-600 px-2 py-1 font-semibold"
              >
                {t("admin.signatureRemove")}
              </button>
            </p>
          ) : null}
          {signatureErrorMessage ? (
            <p
              className="mt-1 rounded bg-red-50 dark:bg-red-900/30 px-2 py-1 text-xs text-red-800 dark:text-red-200"
              role="alert"
            >
              {signatureErrorMessage}
            </p>
          ) : null}
        </div>

        <div className="mt-4">
          <label
            htmlFor="issue-citation"
            className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            {t("admin.citation")}
          </label>
          <textarea
            id="issue-citation"
            rows={5}
            value={citation}
            onChange={(event) => {
              setCitation(event.target.value);
              setCitationEdited(true);
            }}
            className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
          />
        </div>

        <div className="mt-5 space-y-2">
          <button
            type="button"
            disabled={busy || !previewName}
            onClick={() => issueSingleMutation.mutate()}
            className="w-full rounded-lg bg-amber-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? t("admin.issuing") : t("admin.issueSingle")}
          </button>
          <button
            type="button"
            disabled={busy || names.length === 0}
            onClick={() => issueBatchMutation.mutate()}
            className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? t("admin.issuing") : `${t("admin.issueBatch")} (${names.length})`}
          </button>
        </div>

        {issueError ? (
          <p
            className="mt-3 rounded-lg bg-red-50 dark:bg-red-900/30 px-3 py-2 text-sm text-red-800 dark:text-red-200"
            role="alert"
          >
            {t("admin.issueError")}
          </p>
        ) : null}
        {batchResult ? (
          <div className="mt-3 rounded-lg bg-emerald-50 dark:bg-emerald-900/30 px-3 py-2 text-sm text-emerald-900 dark:text-emerald-200">
            <p className="font-semibold">
              {t("admin.issuedTitle")} — {batchResult.certificates.length} {t("admin.issuedCount")}
            </p>
            <ul className="mt-1 list-disc pl-5">
              {batchResult.certificates.map((cert) => (
                <li key={cert.id}>
                  {cert.recipientName} — {cert.number}
                </li>
              ))}
            </ul>
            {batchResult.errors.length > 0 ? (
              <>
                <p className="mt-2 font-semibold text-red-800 dark:text-red-200">
                  {t("admin.issueErrors")}
                </p>
                <ul className="list-disc pl-5 text-red-800 dark:text-red-200">
                  {batchResult.errors.map((entry) => (
                    <li key={entry.recipientName}>
                      {entry.recipientName}: {entry.error}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {batchResult.batchId ? (
              <button
                type="button"
                onClick={() => void downloadBatchZip(batchResult.batchId as string)}
                className="mt-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
              >
                {t("admin.downloadZip")}
              </button>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-sm">
        <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {t("admin.previewTitle")} — {category.label}
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {t("admin.singleName")}: {previewName} · {previewData.number}
        </p>
        <div className="mt-4">
          <CertificatePreview data={previewData} />
        </div>
      </section>
    </div>
  );
}
