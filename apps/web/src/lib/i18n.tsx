/**
 * Tiny i18n helper: LanguageContext + t(key).
 *
 * Locales live in src/locales/{en,am,om}.json. English is the fallback for
 * every missing key. The `om` (Afan Oromo) locale is an intentionally empty
 * scaffold ({}): every key falls back to English until real translations
 * land — the switcher still lists it so the language is visible.
 *
 * No external i18n library is used in Phase 1.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import am from "../locales/am.json";
import en from "../locales/en.json";
import om from "../locales/om.json";

export type Locale = "en" | "am" | "om";

export const LOCALES: Array<{ code: Locale; label: string }> = [
  { code: "en", label: "English" },
  { code: "am", label: "አማርኛ" },
  { code: "om", label: "Afaan Oromoo" },
];

type Messages = Record<string, string>;

const MESSAGES: Record<Locale, Messages> = {
  en: en as Messages,
  am: am as Messages,
  om: om as Messages,
};

const STORAGE_KEY = "lomi-study-locale";

function initialLocale(): Locale {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "am" || stored === "om") {
      return stored;
    }
  } catch {
    // Storage unavailable (private mode, etc.) — fall through to default.
  }
  return "en";
}

interface LanguageContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  /** Translate a key; falls back to English, then to the key itself. */
  t: (key: string) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  locale: "en",
  setLocale: () => undefined,
  // Outside a provider (e.g. a certificate preview rendered standalone
  // in tests), fall back to the English messages, not the raw key.
  t: (key: string) => (MESSAGES.en[key] as string | undefined) ?? key,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage failures.
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const t = useCallback(
    (key: string): string => {
      const messages = MESSAGES[locale];
      if (messages[key] !== undefined) {
        return messages[key] as string;
      }
      // Fallback: English, then the raw key (never render undefined).
      return (MESSAGES.en[key] as string | undefined) ?? key;
    },
    [locale],
  );

  const value = useMemo<LanguageContextValue>(
    () => ({ locale, setLocale, t }),
    [locale, setLocale, t],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}

/** Translate a key outside React (tests, helpers). Defaults to English. */
export function translate(key: string, locale: Locale = "en"): string {
  const messages = MESSAGES[locale];
  if (messages[key] !== undefined) {
    return messages[key] as string;
  }
  return (MESSAGES.en[key] as string | undefined) ?? key;
}
