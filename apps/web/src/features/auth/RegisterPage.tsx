import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "./AuthContext";
import { useLanguage } from "../../lib/i18n";

export function RegisterPage() {
  const { t } = useLanguage();
  const { register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(false);
    setBusy(true);
    register({ email, password, name: name.trim() ? name.trim() : undefined })
      .then(() => navigate("/"))
      .catch(() => setError(true))
      .finally(() => setBusy(false));
  };

  return (
    <div className="mx-auto w-full max-w-md px-4 py-10">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          {t("auth.registerTitle")}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          {t("auth.registerSubtitle")}
        </p>
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="register-name"
              className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
            >
              {t("auth.nameOptional")}
            </label>
            <input
              id="register-name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2.5 text-sm"
              autoComplete="name"
            />
          </div>
          <div>
            <label
              htmlFor="register-email"
              className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
            >
              {t("auth.email")}
            </label>
            <input
              id="register-email"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2.5 text-sm"
              autoComplete="email"
            />
          </div>
          <div>
            <label
              htmlFor="register-password"
              className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
            >
              {t("auth.password")}
            </label>
            <input
              id="register-password"
              type="password"
              required
              minLength={12}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2.5 text-sm"
              autoComplete="new-password"
            />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {t("auth.passwordHint")}
            </p>
          </div>
          {error ? (
            <p
              className="rounded-lg bg-red-50 dark:bg-red-900/30 px-3 py-2 text-sm text-red-800 dark:text-red-200"
              role="alert"
            >
              {t("auth.registerError")}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {t("auth.registerButton")}
          </button>
        </form>
        <p className="mt-4 text-center text-sm">
          <Link to="/login" className="font-semibold text-slate-800 dark:text-slate-100 underline">
            {t("auth.haveAccount")}
          </Link>
        </p>
      </div>
    </div>
  );
}
