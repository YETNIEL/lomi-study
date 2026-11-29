/**
 * Theme tests: stored choice wins, "system" follows prefers-color-scheme,
 * the toggle persists an explicit choice, and the `.dark` class lands on
 * <html> (what Tailwind's class-based dark variant keys off).
 */
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, resolveTheme, useTheme } from "./theme";

function mockMatchMedia(dark: boolean) {
  const listeners = new Set<(event: { matches: boolean }) => void>();
  const query = {
    matches: dark,
    media: "(prefers-color-scheme: dark)",
    addEventListener: vi.fn((_type: string, fn: (event: { matches: boolean }) => void) => {
      listeners.add(fn);
    }),
    removeEventListener: vi.fn(),
    dispatch: (matches: boolean) => {
      query.matches = matches;
      for (const fn of listeners) fn({ matches });
    },
  };
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => query),
  );
  return query;
}

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.classList.remove("dark");
  vi.unstubAllGlobals();
});

describe("resolveTheme", () => {
  it("returns the explicit choice", () => {
    mockMatchMedia(true);
    expect(resolveTheme("dark")).toBe("dark");
    expect(resolveTheme("light")).toBe("light");
  });

  it("follows prefers-color-scheme for 'system'", () => {
    mockMatchMedia(true);
    expect(resolveTheme("system")).toBe("dark");
    mockMatchMedia(false);
    expect(resolveTheme("system")).toBe("light");
  });
});

describe("ThemeProvider", () => {
  it("defaults to the OS preference when nothing is stored", () => {
    mockMatchMedia(true);
    renderHook(() => useTheme(), { wrapper: ThemeProvider });
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("uses the stored choice over the OS preference", () => {
    mockMatchMedia(true);
    window.localStorage.setItem("lomi-study-theme", "light");
    const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });
    expect(result.current.effective).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("toggle flips the theme and persists it", () => {
    mockMatchMedia(false);
    const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });
    expect(result.current.effective).toBe("light");
    act(() => {
      result.current.toggleTheme();
    });
    expect(result.current.effective).toBe("dark");
    expect(window.localStorage.getItem("lomi-study-theme")).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    act(() => {
      result.current.toggleTheme();
    });
    expect(result.current.effective).toBe("light");
    expect(window.localStorage.getItem("lomi-study-theme")).toBe("light");
  });

  it("follows live OS changes while the choice is 'system'", () => {
    const query = mockMatchMedia(false);
    const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });
    expect(result.current.effective).toBe("light");
    act(() => {
      query.dispatch(true);
    });
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});
