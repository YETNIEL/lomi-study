/**
 * Theme: light / dark / system.
 *
 * - Default is "system": the OS `prefers-color-scheme` decides until the
 *   user picks explicitly.
 * - The choice persists in localStorage ("lomi-study-theme").
 * - The effective theme is applied as a `.dark` class on
 *   `document.documentElement`, which is what Tailwind's class-based dark
 *   variant (`@custom-variant dark` in index.css) keys off. Tailwind's
 *   default media-query dark variant is NOT used, so the toggle and the
 *   OS preference agree instead of fighting.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

export type ThemeChoice = "light" | "dark" | "system";
export type EffectiveTheme = "light" | "dark";

const STORAGE_KEY = "lomi-study-theme";

function storedChoice(): ThemeChoice {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") {
      return stored;
    }
  } catch {
    // Storage unavailable — fall through to system.
  }
  return "system";
}

function systemIsDark(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  );
}

export function resolveTheme(choice: ThemeChoice): EffectiveTheme {
  return choice === "system" ? (systemIsDark() ? "dark" : "light") : choice;
}

interface ThemeContextValue {
  /** The user's stored choice ("system" until they pick). */
  choice: ThemeChoice;
  /** The theme actually applied right now. */
  effective: EffectiveTheme;
  setTheme: (choice: ThemeChoice) => void;
  /** Flip between light and dark, persisting the explicit choice. */
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  choice: "system",
  effective: "light",
  setTheme: () => undefined,
  toggleTheme: () => undefined,
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoiceState] = useState<ThemeChoice>(storedChoice);

  const setTheme = useCallback((next: ThemeChoice) => {
    setChoiceState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage failures.
    }
  }, []);

  const effective = resolveTheme(choice);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", effective === "dark");
  }, [effective]);

  // While the choice is "system", follow live OS changes.
  useEffect(() => {
    if (choice !== "system" || typeof window.matchMedia !== "function") {
      return;
    }
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      document.documentElement.classList.toggle("dark", query.matches);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [choice]);

  const toggleTheme = useCallback(() => {
    setTheme(resolveTheme(choice) === "dark" ? "light" : "dark");
  }, [choice, setTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({ choice, effective, setTheme, toggleTheme }),
    [choice, effective, setTheme, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
