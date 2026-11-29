import { useEffect, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { PRODUCT_NAME } from "@lomi-study/shared";
import { config } from "../config";
import { useAuth } from "../features/auth/AuthContext";
import { LOCALES, useLanguage } from "../lib/i18n";
import { useTheme } from "../lib/theme";

function OnlineIndicator() {
  const { t } = useLanguage();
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

  return (
    <span
      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
        online
          ? "bg-emerald-100 text-emerald-800 "
          : "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200"
      }`}
      role="status"
      aria-label={online ? t("common.online") : t("common.offline")}
    >
      <span className={`h-2 w-2 rounded-full ${online ? "bg-emerald-600" : "bg-amber-600"}`} />
      {online ? t("common.online") : t("common.offline")}
    </span>
  );
}

function LanguageSwitcher() {
  const { locale, setLocale, t } = useLanguage();
  return (
    <label className="flex min-h-[44px] items-center gap-1.5 text-sm">
      <span className="sr-only">{t("common.language")}</span>
      <select
        value={locale}
        onChange={(event) => setLocale(event.target.value as (typeof LOCALES)[number]["code"])}
        className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm font-semibold text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
        aria-label={t("common.language")}
      >
        {LOCALES.map((entry) => (
          <option key={entry.code} value={entry.code}>
            {entry.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function ThemeToggle() {
  const { t } = useLanguage();
  const { effective, toggleTheme } = useTheme();
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={t("theme.toggleLabel")}
      aria-pressed={effective === "dark"}
      title={effective === "dark" ? t("theme.light") : t("theme.dark")}
      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:border-slate-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
    >
      <span aria-hidden="true">{effective === "dark" ? "☀" : "☾"}</span>
      <span className="ml-2 sm:hidden">
        {effective === "dark" ? t("theme.light") : t("theme.dark")}
      </span>
    </button>
  );
}

export function Header() {
  const { t } = useLanguage();
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    void logout().then(() => navigate("/"));
  };

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `rounded-lg px-3 py-2 text-sm font-semibold ${
      isActive
        ? "bg-slate-900 text-white dark:bg-white dark:bg-white "
        : "text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-700"
    }`;

  return (
    <header className="border-b border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
        <Link to="/" className="flex min-h-[44px] items-center gap-2">
          <span
            className="flex h-9 w-9 items-center justify-center rounded-lg text-lg font-bold text-white"
            style={{ background: "#16233f" }}
            aria-hidden="true"
          >
            L
          </span>
          <span className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
            {PRODUCT_NAME}
          </span>
        </Link>
        <nav className="flex flex-wrap items-center gap-1" aria-label={t("nav.main")}>
          <NavLink to="/" end className={linkClass}>
            {t("nav.home")}
          </NavLink>
          <NavLink to="/about" className={linkClass}>
            {t("nav.about")}
          </NavLink>
          {user ? (
            <>
              <NavLink to="/focus" className={linkClass}>
                {t("nav.focus")}
              </NavLink>
              <NavLink to="/gpa" className={linkClass}>
                {t("nav.gpa")}
              </NavLink>
              <NavLink to="/announcements" className={linkClass}>
                {t("nav.announcements")}
              </NavLink>
              <NavLink to="/flashcards" className={linkClass}>
                {t("nav.flashcards")}
              </NavLink>
              <NavLink to="/quizzes" className={linkClass}>
                {t("nav.quizzes")}
              </NavLink>
              <NavLink to="/rooms" className={linkClass}>
                {t("nav.rooms")}
              </NavLink>
              <NavLink to="/games" className={linkClass}>
                {t("nav.games")}
              </NavLink>
            </>
          ) : null}
          {user?.role === "ADMIN" ? (
            <NavLink to="/admin" className={linkClass}>
              {t("nav.admin")}
            </NavLink>
          ) : null}
        </nav>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <OnlineIndicator />
          <ThemeToggle />
          <LanguageSwitcher />
          {user ? (
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:border-slate-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            >
              {t("nav.logout")}
            </button>
          ) : (
            <>
              <Link
                to="/login"
                className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:border-slate-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
              >
                {t("nav.login")}
              </Link>
              <Link
                to="/register"
                className="inline-flex min-h-[44px] items-center rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white dark:bg-white dark:text-slate-900"
              >
                {t("nav.register")}
              </Link>
            </>
          )}
        </div>
      </div>
      {config.officialDraft ? (
        <div className="bg-amber-100 px-4 py-1.5 text-center text-xs font-semibold text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
          {t("admin.draftBanner")}
        </div>
      ) : null}
    </header>
  );
}
