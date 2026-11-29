import { Link } from "react-router-dom";
import { AUTHOR, FOOTER_TEXT, PRODUCT_NAME } from "@lomi-study/shared";
import { useLanguage } from "../lib/i18n";

/**
 * Site footer — a normal component reading FOOTER_TEXT from branding.ts,
 * rendered on every page. It never carries a "Made by" DOM-guard footer;
 * the prototype's maker mark is not reproduced anywhere in this app.
 */
export function Footer() {
  const { t } = useLanguage();
  return (
    <footer className="mt-auto border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
      <div className="mx-auto max-w-6xl px-4 py-6 text-center">
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
          {PRODUCT_NAME} — {FOOTER_TEXT}
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {t("footer.tagline")} {t("footer.notOfficial")}
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          <Link to="/about" className="underline">
            {t("nav.about")}
          </Link>
          {" · "}
          {AUTHOR}
        </p>
      </div>
    </footer>
  );
}
