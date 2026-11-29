/**
 * Admin certificate list: paginated, filterable by template / status /
 * search. Per-certificate actions: view (inline preview), revoke (reason
 * prompt), download PNG, download PDF. Batch ZIP download per batchId.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CATEGORIES } from "@lomi-study/shared";
import type { CertificatePublic } from "@lomi-study/shared";
import {
  downloadBatchZip,
  downloadCertificatePdf,
  downloadCertificatePng,
  listCertificates,
  revokeCertificate,
} from "../../lib/api";
import { useLanguage } from "../../lib/i18n";
import { CertificatePreview, toCertificateViewData } from "../certificates/CertificatePreview";

const PAGE_SIZE = 20;

export function CertificateList() {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [templateFilter, setTemplateFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [viewedId, setViewedId] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ["certificates", page, templateFilter, statusFilter, search],
    queryFn: () =>
      listCertificates({
        page,
        limit: PAGE_SIZE,
        templateKey: templateFilter || undefined,
        status: statusFilter || undefined,
        search: search.trim() || undefined,
      }),
    retry: false,
  });

  const revokeMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => revokeCertificate(id, reason),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["certificates"] });
    },
  });

  const handleRevoke = (cert: CertificatePublic) => {
    const reason = window.prompt(t("admin.revokeReasonPrompt"));
    if (reason === null || reason.trim().length === 0) {
      return;
    }
    revokeMutation.mutate({ id: cert.id, reason: reason.trim() });
  };

  const items = listQuery.data?.items ?? [];
  const total = listQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const viewed = items.find((cert) => cert.id === viewedId) ?? null;

  return (
    <section className="mt-6 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-sm">
      <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {t("admin.listTitle")}
      </h2>

      <div className="mt-4 flex flex-wrap gap-2">
        <input
          type="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          placeholder={t("admin.searchPlaceholder")}
          aria-label={t("admin.searchPlaceholder")}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
        />
        <select
          value={templateFilter}
          onChange={(event) => {
            setTemplateFilter(event.target.value);
            setPage(1);
          }}
          aria-label={t("admin.filterTemplate")}
          className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-2 text-sm"
        >
          <option value="">
            {t("admin.filterTemplate")}: {t("admin.all")}
          </option>
          {CATEGORIES.map((entry) => (
            <option key={entry.key} value={entry.key}>
              {entry.label}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value);
            setPage(1);
          }}
          aria-label={t("admin.filterStatus")}
          className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-2 text-sm"
        >
          <option value="">
            {t("admin.filterStatus")}: {t("admin.all")}
          </option>
          <option value="VALID">{t("admin.statusValid")}</option>
          <option value="REVOKED">{t("admin.statusRevoked")}</option>
        </select>
      </div>

      {listQuery.isPending ? (
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400" role="status">
          {t("admin.loadingList")}
        </p>
      ) : listQuery.isError ? (
        <p
          className="mt-4 rounded-lg bg-red-50 dark:bg-red-900/30 px-3 py-2 text-sm text-red-800 dark:text-red-200"
          role="alert"
        >
          {t("admin.errorList")}
        </p>
      ) : items.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">{t("admin.emptyList")}</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-700 text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-3">{t("verify.recipient")}</th>
                <th className="py-2 pr-3">{t("verify.number")}</th>
                <th className="py-2 pr-3">{t("verify.category")}</th>
                <th className="py-2 pr-3">{t("admin.filterStatus")}</th>
                <th className="py-2">{t("common.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((cert) => (
                <tr key={cert.id} className="border-b border-slate-100 align-top">
                  <td className="py-2 pr-3 font-medium">{cert.recipientName}</td>
                  <td className="py-2 pr-3 font-mono text-xs">{cert.number}</td>
                  <td className="py-2 pr-3">
                    {CATEGORIES.find((entry) => entry.key === cert.templateKey)?.label ??
                      cert.templateKey}
                  </td>
                  <td className="py-2 pr-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                        cert.status === "VALID"
                          ? "bg-emerald-100 text-emerald-800 "
                          : "bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-200"
                      }`}
                    >
                      {cert.status === "VALID" ? t("admin.statusValid") : t("admin.statusRevoked")}
                    </span>
                  </td>
                  <td className="py-2">
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        onClick={() => setViewedId(viewedId === cert.id ? null : cert.id)}
                        className="rounded border border-slate-300 dark:border-slate-600 px-2 py-1 text-xs font-semibold"
                      >
                        {t("admin.view")}
                      </button>
                      <button
                        type="button"
                        onClick={() => void downloadCertificatePng(cert)}
                        className="rounded border border-slate-300 dark:border-slate-600 px-2 py-1 text-xs font-semibold"
                      >
                        {t("admin.downloadPng")}
                      </button>
                      <button
                        type="button"
                        onClick={() => void downloadCertificatePdf(cert)}
                        className="rounded border border-slate-300 dark:border-slate-600 px-2 py-1 text-xs font-semibold"
                      >
                        {t("admin.downloadPdf")}
                      </button>
                      {cert.batchId ? (
                        <button
                          type="button"
                          onClick={() => void downloadBatchZip(cert.batchId as string)}
                          className="rounded border border-slate-300 dark:border-slate-600 px-2 py-1 text-xs font-semibold"
                        >
                          ZIP
                        </button>
                      ) : null}
                      {cert.status === "VALID" ? (
                        <button
                          type="button"
                          disabled={revokeMutation.isPending}
                          onClick={() => handleRevoke(cert)}
                          className="rounded border border-red-300 dark:border-red-700 px-2 py-1 text-xs font-semibold text-red-700 dark:text-red-300 disabled:opacity-50"
                        >
                          {t("admin.revoke")}
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {viewed ? (
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              {viewed.recipientName} — {viewed.number}
            </p>
            <button
              type="button"
              onClick={() => setViewedId(null)}
              className="rounded border border-slate-300 dark:border-slate-600 px-2 py-1 text-xs font-semibold"
            >
              {t("common.close")}
            </button>
          </div>
          <CertificatePreview data={toCertificateViewData(viewed)} />
        </div>
      ) : null}

      <div className="mt-4 flex items-center justify-between text-sm">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => setPage((current) => Math.max(1, current - 1))}
          className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 font-semibold disabled:opacity-50"
        >
          {t("admin.prevPage")}
        </button>
        <span className="text-slate-600 dark:text-slate-300">
          {t("admin.pageOf")} {page} / {totalPages} ({total})
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => setPage((current) => current + 1)}
          className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 font-semibold disabled:opacity-50"
        >
          {t("admin.nextPage")}
        </button>
      </div>
    </section>
  );
}
