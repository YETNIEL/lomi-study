/**
 * Accept-invite page (public).
 *
 * An invited issuer opens the link the admin shared
 * (/accept-invite?token=...), sets a password (and optionally a name),
 * and is logged in as an ISSUER. Without a token the page says so
 * plainly instead of guessing.
 */
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useLanguage } from "../../lib/i18n";
import { acceptInvite } from "./adminApi";

export function AcceptInvitePage() {
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [sending, setSending] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password.length < 12) {
      setError(t("auth.passwordHint"));
      return;
    }
    setError(null);
    setSending(true);
    try {
      await acceptInvite({ token, password, name: name.trim() === "" ? undefined : name.trim() });
      setDone(true);
    } catch {
      setError(t("admin.acceptInviteError"));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
        {t("admin.acceptInviteTitle")}
      </h1>
      {token === "" ? (
        <p
          className="mt-4 rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/30 p-4 text-sm font-semibold text-red-800 dark:text-red-200"
          role="alert"
        >
          {t("admin.acceptInviteNoToken")}
        </p>
      ) : done ? (
        <div
          className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-900/30 p-4"
          role="status"
        >
          <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
            {t("admin.acceptInviteDone")}
          </p>
          <Link
            to="/admin"
            className="mt-3 inline-block min-h-[44px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
          >
            {t("admin.acceptInviteContinue")}
          </Link>
        </div>
      ) : (
        <form
          onSubmit={(e) => void submit(e)}
          className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
        >
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {t("admin.acceptInviteIntro")}
          </p>
          <div className="mt-4 grid gap-3">
            <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t("auth.nameOptional")}
              <input
                className="min-h-[44px] w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-2 focus:outline-slate-900"
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-label={t("auth.nameOptional")}
              />
            </label>
            <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t("auth.password")}
              <input
                className="min-h-[44px] w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-2 focus:outline-slate-900"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                aria-label={t("auth.password")}
              />
              <span className="mt-1 block text-xs font-normal text-slate-500 dark:text-slate-400">
                {t("auth.passwordHint")}
              </span>
            </label>
          </div>
          {error ? (
            <p className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={sending}
            className="mt-4 min-h-[44px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 focus:outline-2 focus:outline-offset-2 focus:outline-slate-900 disabled:opacity-50"
          >
            {sending ? t("common.saving") : t("admin.acceptInviteButton")}
          </button>
        </form>
      )}
    </div>
  );
}
