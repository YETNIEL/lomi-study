/**
 * Issuer invite form (admin only).
 *
 * The admin enters an email and receives an invite URL to share with
 * the new issuer. The link expires in 7 days. There is no list
 * endpoint in the Phase 3 contract, so only the form + success state
 * are shown — no invite list is invented.
 */
import { useState } from "react";
import { useLanguage } from "../../lib/i18n";
import { inviteIssuer } from "./adminApi";

export function InviteIssuerForm() {
  const { t } = useLanguage();
  const [email, setEmail] = useState("");
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError(t("admin.inviteErrorEmail"));
      return;
    }
    setError(null);
    setSending(true);
    try {
      const result = await inviteIssuer(trimmed);
      setInviteUrl(result.inviteUrl);
      setCopied(false);
    } catch {
      setError(t("admin.inviteError"));
    } finally {
      setSending(false);
    }
  };

  const copyUrl = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      setError(t("admin.inviteCopyError"));
    }
  };

  return (
    <section
      className="mt-6 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
      aria-labelledby="invite-issuer-heading"
    >
      <h2 id="invite-issuer-heading" className="text-lg font-bold text-slate-900 dark:text-white">
        {t("admin.inviteIssuerTitle")}
      </h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        {t("admin.inviteIssuerIntro")}
      </p>
      <form onSubmit={(e) => void submit(e)} className="mt-4 flex flex-wrap gap-2">
        <label className="min-w-64 flex-1 text-sm font-semibold text-slate-800 dark:text-slate-100">
          <span className="sr-only">{t("auth.email")}</span>
          <input
            className="min-h-[44px] w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-2 focus:outline-slate-900"
            type="text"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t("admin.inviteEmailPlaceholder")}
            required
            aria-label={t("auth.email")}
          />
        </label>
        <button
          type="submit"
          disabled={sending}
          className="min-h-[44px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 focus:outline-2 focus:outline-offset-2 focus:outline-slate-900 disabled:opacity-50"
        >
          {sending ? t("common.saving") : t("admin.inviteIssuerButton")}
        </button>
      </form>
      {error ? (
        <p className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
          {error}
        </p>
      ) : null}
      {inviteUrl ? (
        <div className="mt-4 rounded-lg bg-emerald-50 dark:bg-emerald-900/30 p-4" role="status">
          <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
            {t("admin.inviteCreated")}
          </p>
          <p className="mt-2 break-all text-sm text-slate-800 dark:text-slate-100">{inviteUrl}</p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            {t("admin.inviteExpiresNote")}
          </p>
          <button
            type="button"
            onClick={() => void copyUrl()}
            className="mt-3 min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-slate-400 focus:outline-2 focus:outline-offset-2 focus:outline-slate-900"
          >
            {copied ? t("focus.copied") : t("admin.inviteCopy")}
          </button>
        </div>
      ) : null}
    </section>
  );
}
