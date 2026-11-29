/**
 * Focus Suite component tests: streak display, leaderboard rendering,
 * session history, and the Pomodoro hook's start/pause/resume/complete
 * flow against a mocked API with fake timers.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../../lib/i18n";
import { Leaderboard } from "./Leaderboard";
import { SessionHistory } from "./SessionHistory";
import { StreakFlame } from "./StreakFlame";
import { usePomodoro } from "./usePomodoro";
import type { FocusSession, LeaderboardResponse, StreakInfo } from "./types";

vi.mock("./focusApi", async (importOriginal) => {
  const original = await importOriginal<typeof import("./focusApi")>();
  return {
    ...original,
    startSession: vi.fn(),
    pauseSession: vi.fn(),
    resumeSession: vi.fn(),
    abandonSession: vi.fn(),
    completeSession: vi.fn(),
    listMySessions: vi.fn(),
  };
});

import {
  abandonSession,
  completeSession,
  pauseSession,
  resumeSession,
  startSession,
} from "./focusApi";

const mockedStart = vi.mocked(startSession);
const mockedPause = vi.mocked(pauseSession);
const mockedResume = vi.mocked(resumeSession);
const mockedAbandon = vi.mocked(abandonSession);
const mockedComplete = vi.mocked(completeSession);

function Providers({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <LanguageProvider>{children}</LanguageProvider>
    </QueryClientProvider>
  );
}

function sampleStreak(overrides: Partial<StreakInfo> = {}): StreakInfo {
  return {
    currentStreak: 5,
    longestStreak: 9,
    todayMinutes: 25,
    thresholdMinutes: 25,
    countedToday: true,
    days: [{ date: "2026-11-28", focusedMinutes: 25, counted: true }],
    ...overrides,
  };
}

function sampleSession(overrides: Partial<FocusSession> = {}): FocusSession {
  return {
    id: "sess-1",
    userId: "user-1",
    kind: "FOCUS",
    taskLabel: "Discrete Maths",
    status: "ACTIVE",
    plannedMinutes: 25,
    startedAt: "2026-11-28T08:00:00.000Z",
    endedAt: null,
    pausedSeconds: 0,
    pausedAt: null,
    focusedMinutes: null,
    createdAt: "2026-11-28T08:00:00.000Z",
    updatedAt: "2026-11-28T08:00:00.000Z",
    ...overrides,
  };
}

describe("StreakFlame", () => {
  it("shows the streak count and that today counted when the threshold is met", () => {
    render(<StreakFlame streak={sampleStreak()} />, { wrapper: Providers });
    expect(screen.getByText("5")).toBeInTheDocument();
    expect(screen.getByText("Today counts towards your streak.")).toBeInTheDocument();
    expect(screen.getByText("25 of 25 minutes")).toBeInTheDocument();
    expect(
      screen.getByText(/A day counts when your focused minutes reach 25 minutes/),
    ).toBeInTheDocument();
  });

  it("shows the not-counted state and the configured threshold when below it", () => {
    render(
      <StreakFlame
        streak={sampleStreak({ todayMinutes: 10, countedToday: false, thresholdMinutes: 30 })}
      />,
      { wrapper: Providers },
    );
    expect(
      screen.getByText("Today does not count yet — reach the threshold to count it."),
    ).toBeInTheDocument();
    expect(screen.getByText("10 of 30 minutes")).toBeInTheDocument();
    expect(screen.getByText(/reach 30 minutes/)).toBeInTheDocument();
  });
});

describe("Leaderboard", () => {
  const rowsResponse = (rows: LeaderboardResponse["rows"]): LeaderboardResponse => ({
    period: "WEEKLY",
    periodKey: "2026-W48",
    rows,
  });

  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify(rowsResponse([])), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders an honest empty state when nobody has opted in", async () => {
    render(<Leaderboard groups={[]} />, { wrapper: Providers });
    expect(await screen.findByText("Nobody is on the leaderboard yet.")).toBeInTheDocument();
  });

  it("renders anonymous rows as Anonymous with no profile link", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify(
          rowsResponse([
            { rank: 1, displayName: "Anonymous", focusedMinutes: 300, streak: 6, anonymous: true },
            {
              rank: 2,
              displayName: "Yared Arega",
              focusedMinutes: 240,
              streak: 4,
              anonymous: false,
              userId: "u-2",
            },
          ]),
        ),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    render(<Leaderboard groups={[]} />, { wrapper: Providers });
    expect(await screen.findByText("Anonymous")).toBeInTheDocument();
    expect(screen.getByText("Yared Arega")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("switching tabs changes the requested period", async () => {
    render(<Leaderboard groups={[]} />, { wrapper: Providers });
    await screen.findByText("Nobody is on the leaderboard yet.");
    const calls = vi.mocked(fetch).mock.calls.map((call) => String(call[0]));
    expect(calls[0]).toContain("period=weekly");
    await act(async () => {
      screen.getByRole("tab", { name: "All time" }).click();
    });
    await waitFor(() => {
      const urls = vi.mocked(fetch).mock.calls.map((call) => String(call[0]));
      expect(urls.some((url) => url.includes("period=all_time"))).toBe(true);
    });
  });

  it("group filter passes groupId to the API", async () => {
    render(
      <Leaderboard
        groups={[
          {
            id: "g-1",
            name: "Section 3",
            type: "CLASS",
            inviteCode: "ABC123",
            createdById: "user-1",
            createdAt: "2026-11-28T08:00:00.000Z",
            memberCount: 4,
            isHost: true,
          },
        ]}
      />,
      { wrapper: Providers },
    );
    await screen.findByText("Nobody is on the leaderboard yet.");
    const select = screen.getByLabelText("Filter by group") as HTMLSelectElement;
    await act(async () => {
      // Drive the controlled select through the native setter so React sees it.
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLSelectElement.prototype,
        "value",
      )?.set;
      setter?.call(select, "g-1");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await waitFor(() => {
      const urls = vi.mocked(fetch).mock.calls.map((call) => String(call[0]));
      expect(urls.some((url) => url.includes("groupId=g-1"))).toBe(true);
    });
  });
});

describe("SessionHistory", () => {
  it("lists kind, label, minutes and status", () => {
    render(
      <SessionHistory
        sessions={[
          sampleSession({ status: "COMPLETED", focusedMinutes: 25 }),
          sampleSession({
            id: "sess-2",
            kind: "SHORT_BREAK",
            taskLabel: null,
            status: "ABANDONED",
            focusedMinutes: null,
            plannedMinutes: 5,
          }),
        ]}
      />,
      { wrapper: Providers },
    );
    expect(screen.getByText("Discrete Maths")).toBeInTheDocument();
    expect(screen.getByText("No task label")).toBeInTheDocument();
    expect(screen.getByText("25 min")).toBeInTheDocument();
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getByText("Abandoned")).toBeInTheDocument();
  });

  it("shows an empty state with no sessions", () => {
    render(<SessionHistory sessions={[]} />, { wrapper: Providers });
    expect(screen.getByText(/No sessions yet/)).toBeInTheDocument();
  });
});

describe("usePomodoro with fake timers", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(mockedStart).mockReset();
    vi.mocked(mockedPause).mockReset();
    vi.mocked(mockedResume).mockReset();
    vi.mocked(mockedAbandon).mockReset();
    vi.mocked(mockedComplete).mockReset();
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("completes after 25 wall-clock minutes without tick counting", async () => {
    const session = sampleSession();
    mockedStart.mockResolvedValue(session);
    mockedComplete.mockResolvedValue({ ...session, status: "COMPLETED", focusedMinutes: 25 });
    const { result } = renderHook(() => usePomodoro({ cyclesBeforeLongBreak: 4 }), {
      wrapper: Providers,
    });
    await act(async () => {
      await result.current.start("FOCUS", 25, "Discrete Maths");
    });
    expect(result.current.phase).toBe("running");
    expect(mockedStart).toHaveBeenCalledWith({
      kind: "FOCUS",
      taskLabel: "Discrete Maths",
      plannedMinutes: 25,
    });
    // Jump the wall clock 25 minutes in one step: no ticks were counted.
    // (No waitFor here: under fake timers its polling interval never fires.)
    await act(async () => {
      vi.advanceTimersByTime(25 * 60_000);
    });
    expect(mockedComplete).toHaveBeenCalled();
    expect(result.current.phase).toBe("idle");
    expect(result.current.kind).toBe("SHORT_BREAK");
    expect(result.current.cyclesCompleted).toBe(1);
  });

  it("pause freezes the remainder and resume builds a fresh deadline from it", async () => {
    const session = sampleSession();
    mockedStart.mockResolvedValue(session);
    mockedPause.mockResolvedValue({
      ...session,
      status: "ACTIVE",
      pausedAt: "2026-11-28T08:05:00.000Z",
    });
    mockedResume.mockResolvedValue({ ...session, status: "ACTIVE" });
    mockedComplete.mockResolvedValue({ ...session, status: "COMPLETED", focusedMinutes: 25 });
    const { result } = renderHook(() => usePomodoro({ cyclesBeforeLongBreak: 4 }), {
      wrapper: Providers,
    });
    await act(async () => {
      await result.current.start("FOCUS", 25);
    });
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    const remainingBeforePause = result.current.remainingMs;
    expect(remainingBeforePause).toBeLessThan(25 * 60_000);
    await act(async () => {
      await result.current.pause();
    });
    expect(result.current.phase).toBe("paused");
    expect(mockedPause).toHaveBeenCalledWith("sess-1");
    const frozen = result.current.remainingMs;
    // Ten minutes pass while paused: the frozen remainder must not shrink.
    await act(async () => {
      vi.advanceTimersByTime(10 * 60_000);
    });
    expect(result.current.remainingMs).toBe(frozen);
    await act(async () => {
      await result.current.resume();
    });
    expect(result.current.phase).toBe("running");
    expect(mockedResume).toHaveBeenCalledWith("sess-1");
    // Advancing by exactly the frozen remainder completes the session.
    await act(async () => {
      vi.advanceTimersByTime(frozen);
    });
    expect(mockedComplete).toHaveBeenCalled();
  });

  it("queues completion offline and reports pending sync instead of confirmed", async () => {
    const session = sampleSession();
    mockedStart.mockResolvedValue(session);
    mockedComplete.mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => usePomodoro({ cyclesBeforeLongBreak: 4 }), {
      wrapper: Providers,
    });
    await act(async () => {
      await result.current.start("FOCUS", 25);
    });
    await act(async () => {
      vi.advanceTimersByTime(25 * 60_000);
    });
    expect(result.current.pendingSync).toBe(true);
    expect(result.current.lastCompleted?.status).toBe("COMPLETED");
    expect(result.current.noticeKey).toBe("focus.offlineComplete");
  });
});
