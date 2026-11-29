import { CREDITS } from "@lomi-study/shared";
import { useLanguage } from "../lib/i18n";

export function AboutPage() {
  const { t } = useLanguage();
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t("about.title")}</h1>
      <p className="mt-3 leading-relaxed text-slate-600 dark:text-slate-300">{t("about.intro")}</p>

      <section className="mt-8 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          {t("about.creditsTitle")}
        </h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {CREDITS.map((credit) => (
            <li key={credit.text}>{credit.text}</li>
          ))}
        </ul>
      </section>

      <section className="mt-6 rounded-2xl border border-amber-200 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/30 p-6">
        <h2 className="text-lg font-bold text-amber-900 dark:text-amber-200">
          {t("about.notOfficialTitle")}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-amber-900 dark:text-amber-200">
          {t("about.notOfficialText")}
        </p>
      </section>

      <section className="mt-6 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          {t("about.privacyTitle")}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {t("about.privacyText")}
        </p>
      </section>
    </div>
  );
}
