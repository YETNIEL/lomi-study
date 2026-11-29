import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import type { CertificatePublic } from "@lomi-study/shared";
import { CATEGORIES } from "@lomi-study/shared";
import { verifyCertificate } from "../../lib/api";
import { useLanguage } from "../../lib/i18n";
import { config } from "../../config";
import { CertificatePreview, toCertificateViewData } from "../certificates/CertificatePreview";

function categoryLabel(templateKey: string): string {
  return CATEGORIES.find((category) => category.key === templateKey)?.label ?? templateKey;
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-slate-100 py-3 last:border-b-0 sm:flex-row sm:justify-between">
      <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">{label}</span>
      <span className="text-sm font-medium text-slate-900 dark:text-white">{value}</span>
    </div>
  );
}

function CertificateDetails({ cert }: { cert: CertificatePublic }) {
  const { t } = useLanguage();
  const issued = new Date(cert.issuedAt);
  const issuedText = Number.isNaN(issued.getTime())
    ? cert.issuedAt
    : issued.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5">
      <DetailRow label={t("verify.recipient")} value={cert.recipientName} />
      <DetailRow label={t("verify.category")} value={categoryLabel(cert.templateKey)} />
      <DetailRow label={t("verify.program")} value={cert.programLine} />
      <DetailRow label={t("verify.number")} value={cert.number} />
      <DetailRow label={t("verify.issued")} value={issuedText} />
      {cert.status === "REVOKED" && cert.revokeReason ? (
        <DetailRow label={t("verify.revokedReasonLabel")} value={cert.revokeReason} />
      ) : null}
    </div>
  );
}

export function VerifyPage() {
  const { token } = useParams<{ token: string }>();
  const { t } = useLanguage();

  const query = useQuery({
    queryKey: ["verify", token],
    queryFn: () => verifyCertificate(token ?? ""),
    enabled: Boolean(token),
    retry: false,
  });

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      {config.officialDraft ? (
        <p className="mb-4 rounded-lg bg-amber-100 dark:bg-amber-900/40 px-4 py-2 text-center text-sm font-semibold text-amber-900 dark:text-amber-200">
          {t("verify.draftNotice")}
        </p>
      ) : null}

      {query.isPending ? (
        <div
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center"
          role="status"
        >
          <p className="text-slate-700 dark:text-slate-200">{t("verify.loading")}</p>
        </div>
      ) : query.isError ? (
        <div
          className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/30 p-8 text-center"
          role="alert"
        >
          <h1 className="text-xl font-bold text-red-900 dark:text-red-200">
            {t("verify.errorTitle")}
          </h1>
          <p className="mt-2 text-sm text-red-800 dark:text-red-200">{t("verify.errorText")}</p>
          <button
            type="button"
            onClick={() => void query.refetch()}
            className="mt-4 rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white"
          >
            {t("common.retry")}
          </button>
        </div>
      ) : query.data?.valid === true && query.data.certificate ? (
        <div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-900/30 p-6 text-center">
            <span className="inline-block rounded-full bg-emerald-600 px-4 py-1.5 text-sm font-bold text-white">
              <span aria-hidden="true">✓ </span>
              {t("verify.validTitle")}
            </span>
            <h1 className="mt-3 text-2xl font-extrabold text-emerald-950">
              {query.data.certificate.recipientName}
            </h1>
          </div>
          <div className="mt-4">
            <CertificateDetails cert={query.data.certificate} />
          </div>
          <div className="mt-6">
            <CertificatePreview data={toCertificateViewData(query.data.certificate)} />
          </div>
        </div>
      ) : query.data?.reason === "revoked" && query.data.certificate ? (
        <div>
          <div
            className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/30 p-6 text-center"
            role="alert"
          >
            <h1 className="text-xl font-bold text-red-900 dark:text-red-200">
              {t("verify.revokedTitle")}
            </h1>
            <p className="mt-2 text-sm text-red-800 dark:text-red-200">
              {query.data.certificate.recipientName}
            </p>
          </div>
          <div className="mt-4">
            <CertificateDetails cert={query.data.certificate} />
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center">
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            {t("verify.notFoundTitle")}
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            {t("verify.notFoundText")}
          </p>
          <Link
            to="/"
            className="mt-4 inline-block rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
          >
            {t("common.backHome")}
          </Link>
        </div>
      )}
    </div>
  );
}
