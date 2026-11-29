/**
 * ForcePasswordChange — the blocking change-password screen.
 *
 * Shown by App.tsx when the logged-in user has mustChangePassword=true
 * (seed-admin first login, or an issuer whose admin flagged the
 * account). The app cannot be used until the password is changed.
 *
 * Contract (apps/api/src/routes/auth.ts):
 * - POST /auth/change-password takes { currentPassword?, newPassword }.
 * - currentPassword is OPTIONAL only when mustChangePassword is true
 *   (the session proves ownership); otherwise it is required.
 * - Success returns { ok: true } and clears the flag; the AuthContext
 *   then refetches /auth/me and the app unblocks.
 * - Errors are shown with the API's own message, never a generic one.
 *
 * The same form is reused for a voluntary change (forced=false): then
 * the current-password field is shown and required.
 */
import { useState } from "react";
import type { FormEvent } from "react";
import { ApiError } from "../../lib/api";
import { useLanguage } from "../../lib/i18n";
import { useAuth } from "./AuthContext";

export function ForcePasswordChange({
  forced,
  onChanged,
}: {
  forced: boolean;
  onChanged?: () => void;
}) {
  const { t } = useLanguage();
  const { changePassword } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (newPassword.length < 12) {
      setError(t("auth.passwordTooShort"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t("auth.passwordMismatch"));
      return;
    }
    setBusy(true);
    const input = forced ? { newPassword } : { currentPassword, newPassword };
    changePassword(input)
      .then(() => {
        setDone(true);
        onChanged?.();
      })
      .catch((err: unknown) => {
        // Honest error: the API's own message (e.g. "Current password
        // is incorrect."), not a generic failure line.
        setError(err instanceof ApiError ? err.message : t("common.error"));
      })
      .finally(() => setBusy(false));
  };

  if (done) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-10">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900">
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            {t("auth.changePasswordTitle")}
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300" role="status">
            {t("auth.changePasswordDone")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 py-10">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          {t("auth.changePasswordTitle")}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          {forced ? t("auth.mustChangeIntro") : t("auth.changePasswordIntro")}
        </p>
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {!forced ? (
            <div>
              <label
                htmlFor="change-current-password"
                className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
              >
                {t("auth.currentPassword")}
              </label>
              <input
                id="change-current-password"
                type="password"
                required
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white"
                autoComplete="current-password"
              />
            </div>
          ) : null}
          <div>
            <label
              htmlFor="change-new-password"
              className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
            >
              {t("auth.newPassword")}
            </label>
            <input
              id="change-new-password"
              type="password"
              required
              minLength={12}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white"
              autoComplete="new-password"
            />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {t("auth.passwordHint")}
            </p>
          </div>
          <div>
            <label
              htmlFor="change-confirm-password"
              className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
            >
              {t("auth.confirmPassword")}
            </label>
            <input
              id="change-confirm-password"
              type="password"
              required
              minLength={12}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white"
              autoComplete="new-password"
            />
          </div>
          {error ? (
            <p
              className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-800 dark:bg-red-900/30 dark:text-red-200"
              role="alert"
            >
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-slate-900"
          >
            {t("auth.changePasswordButton")}
          </button>
        </form>
      </div>
    </div>
  );
}
