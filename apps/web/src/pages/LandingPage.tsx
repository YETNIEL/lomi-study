import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLanguage } from "../lib/i18n";

/** Extract the token from a bare token or a full verify URL. */
export function extractToken(input: string): string {
  const trimmed = input.trim();
  const match = /\/verify\/([^/?#]+)/.exec(trimmed);
  if (match?.[1]) {
    return decodeURIComponent(match[1]);
  }
  return trimmed;
}

export function LandingPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [input, setInput] = useState("");

  const handleVerify = (event: FormEvent) => {
    event.preventDefault();
    const token = extractToken(input);
    if (token) {
      navigate(`/verify/${encodeURIComponent(token)}`);
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10">
      <section className="text-center">
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
          {t("landing.heroTitle")}
        </h1>
        <p className="mx-auto mt-3 max-w-2xl text-base leading-relaxed text-slate-600 dark:text-slate-300">
          {t("landing.heroSubtitle")}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <a
            href="#verify"
            className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white"
          >
            {t("landing.heroVerifyCta")}
          </a>
          <Link
            to="/about"
            className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100"
          >
            {t("landing.heroAboutCta")}
          </Link>
        </div>
      </section>

      <section
        id="verify"
        className="mx-auto mt-10 max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 shadow-sm"
      >
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          {t("landing.verifyTitle")}
        </h2>
        <form onSubmit={handleVerify} className="mt-4">
          <label
            htmlFor="verify-input"
            className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            {t("landing.verifyLabel")}
          </label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              id="verify-input"
              type="text"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={t("landing.verifyPlaceholder")}
              className="min-w-0 flex-1 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2.5 text-sm"
              autoComplete="off"
            />
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white"
            >
              {t("landing.verifyButton")}
            </button>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {t("landing.verifyHint")}
          </p>
        </form>
      </section>

      <section className="mt-12">
        <h2 className="text-center text-xl font-bold text-slate-900 dark:text-white">
          {t("landing.featuresTitle")}
        </h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          {[
            {
              title: t("landing.featureCertificatesTitle"),
              text: t("landing.featureCertificatesText"),
            },
            { title: t("landing.featureVerifyTitle"), text: t("landing.featureVerifyText") },
            { title: t("landing.featureOfflineTitle"), text: t("landing.featureOfflineText") },
          ].map((feature) => (
            <article
              key={feature.title}
              className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-sm"
            >
              <h3 className="font-bold text-slate-900 dark:text-white">{feature.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {feature.text}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section className="mx-auto mt-12 max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          {t("landing.howTitle")}
        </h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          <li>{t("landing.howStep1")}</li>
          <li>{t("landing.howStep2")}</li>
          <li>{t("landing.howStep3")}</li>
        </ol>
      </section>
    </div>
  );
}
