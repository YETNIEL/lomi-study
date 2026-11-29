/**
 * Games tests: Memory Match flip/match/win, Word Scramble solve,
 * Speed Quiz scoring + combo, Catch game start/move/game-over, score
 * sync (success and honest 422 rejection), and the GamesPage list.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../../lib/i18n";
import {
  getBestScore,
  getPendingScores,
  getRejectedScores,
  recordGameScore,
  syncPendingScores,
} from "./bestScores";
import { CatchGame } from "./CatchGame";
import { buildMemoryTiles, pickSpeedQuizQuestions, shuffle } from "./gameLogic";
import { GamesPage } from "./GamesPage";
import { MemoryMatch } from "./MemoryMatch";
import { SAMPLE_CARDS, SAMPLE_QUIZ_QUESTIONS } from "./sampleContent";
import { SpeedQuiz } from "./SpeedQuiz";
import { WordScramble } from "./WordScramble";

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "u1", email: "student@example.com", role: "STUDENT" },
    isLoading: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock("./useGameData", () => ({
  useGameData: () => ({
    loading: false,
    cards: SAMPLE_CARDS,
    questions: SAMPLE_QUIZ_QUESTIONS,
    usingSample: true,
    loadError: false,
  }),
}));

vi.mock("./gamesApi", async (importOriginal) => {
  const original = await importOriginal<typeof import("./gamesApi")>();
  return {
    ...original,
    fetchGameLeaderboard: vi.fn(),
  };
});

import { fetchGameLeaderboard } from "./gamesApi";

function renderWithLanguage(ui: React.ReactElement) {
  return render(<LanguageProvider>{ui}</LanguageProvider>);
}

/**
 * Match an element by its full rendered text. Needed where a label and
 * its value are split across a text node and a <strong> (Testing
 * Library's default matcher only sees direct text nodes).
 */
function byFullText(text: string) {
  return (_content: string, element: Element | null) => element?.textContent === text;
}

function okFetch(body: unknown) {
  return vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  });
}

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    okFetch({
      id: "s1",
      userId: "u1",
      game: "MEMORY_MATCH",
      score: 0,
      deckId: null,
      quizId: null,
      durationSeconds: 30,
      clientTimestamp: null,
      createdAt: "2026-11-29T00:00:00.000Z",
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("recordGameScore sync", () => {
  it("saves the local best and reports synced on success", async () => {
    const result = await recordGameScore("MEMORY_MATCH", 500, { durationSeconds: 30 });
    expect(result).toEqual({ isNewBest: true, status: "synced" });
    expect(getBestScore("MEMORY_MATCH")).toBe(500);
  });

  it("keeps the local score and records the rejection on a 422", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 422,
        text: async () => JSON.stringify({ message: "Score is not plausible" }),
      }),
    );
    const result = await recordGameScore("MEMORY_MATCH", 700, { durationSeconds: 30 });
    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("Score is not plausible");
    // Local best is kept, never silently dropped.
    expect(getBestScore("MEMORY_MATCH")).toBe(700);
    expect(getRejectedScores()).toHaveLength(1);
    expect(getRejectedScores()[0]?.game).toBe("MEMORY_MATCH");
  });

  it("keeps a lower score from overwriting a better local best", async () => {
    await recordGameScore("MEMORY_MATCH", 800, { durationSeconds: 30 });
    const result = await recordGameScore("MEMORY_MATCH", 100, { durationSeconds: 30 });
    expect(result.isNewBest).toBe(false);
    expect(getBestScore("MEMORY_MATCH")).toBe(800);
  });

  it("does not double-submit a pending score from concurrent flushes", async () => {
    // StrictMode double-mounts the GamesPage flush effect and the
    // "online" event can race it: two flushes snapshotting the same
    // queue must still submit the entry once (observed live as 3
    // identical rows for one offline win).
    window.localStorage.setItem(
      "lomi-study-game-pending",
      JSON.stringify([
        {
          game: "MEMORY_MATCH",
          score: 400,
          durationSeconds: 30,
          clientTimestamp: "2026-11-29T00:00:00.000Z",
          createdAt: "2026-11-29T00:00:00.000Z",
        },
      ]),
    );
    const fetchMock = vi.mocked(globalThis.fetch);
    fetchMock.mockClear();
    await Promise.all([syncPendingScores(), syncPendingScores()]);
    const scoreCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes("/games/scores"),
    );
    expect(scoreCalls).toHaveLength(1);
    expect(getPendingScores()).toHaveLength(0);
  });
});

describe("MemoryMatch", () => {
  it("flips, matches a pair, and wins when all pairs match", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const expectedTiles = buildMemoryTiles(SAMPLE_CARDS.slice(0, 8), () => 0.5);
    renderWithLanguage(<MemoryMatch cards={SAMPLE_CARDS} />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    const buttons = screen.getAllByRole("button", { name: "Flip card:" });
    expect(buttons).toHaveLength(16);
    // Match every pair in the deterministic order.
    const done = new Set<string>();
    for (let i = 0; i < expectedTiles.length; i += 1) {
      const tile = expectedTiles[i]!;
      if (done.has(tile.cardId)) continue;
      const pairIndex = expectedTiles.findIndex(
        (entry) => entry.cardId === tile.cardId && entry.kind !== tile.kind,
      );
      fireEvent.click(buttons[i]!);
      fireEvent.click(buttons[pairIndex]!);
      done.add(tile.cardId);
    }
    expect(await screen.findByText("You matched them all — well done!")).toBeInTheDocument();
    expect(screen.getByText("Games never add focus minutes.")).toBeInTheDocument();
    expect(await screen.findByText("Score synced.")).toBeInTheDocument();
  });

  it("does not send the sample deck id with the score", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const expectedTiles = buildMemoryTiles(SAMPLE_CARDS.slice(0, 8), () => 0.5);
    renderWithLanguage(<MemoryMatch cards={SAMPLE_CARDS} />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    const buttons = screen.getAllByRole("button", { name: "Flip card:" });
    const done = new Set<string>();
    for (let i = 0; i < expectedTiles.length; i += 1) {
      const tile = expectedTiles[i]!;
      if (done.has(tile.cardId)) continue;
      const pairIndex = expectedTiles.findIndex(
        (entry) => entry.cardId === tile.cardId && entry.kind !== tile.kind,
      );
      fireEvent.click(buttons[i]!);
      fireEvent.click(buttons[pairIndex]!);
      done.add(tile.cardId);
    }
    expect(await screen.findByText("Score synced.")).toBeInTheDocument();
    const fetchMock = vi.mocked(globalThis.fetch);
    const scoreCall = fetchMock.mock.calls.find(([url]) => String(url).includes("/games/scores"));
    expect(scoreCall).toBeDefined();
    const init = scoreCall?.[1] as { body?: unknown } | undefined;
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    // The sample deck id is a local sentinel, not a real deck: sending
    // it would 404 and the score could never sync.
    expect(body).not.toHaveProperty("deckId");
  });
});

describe("WordScramble", () => {
  it("solves a word with the correct answer", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const order = shuffle(
      SAMPLE_CARDS.filter((card) => card.front.trim().length > 1),
      () => 0.5,
    ).slice(0, 8);
    const first = order[0]!;
    renderWithLanguage(<WordScramble cards={SAMPLE_CARDS} />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(screen.getByText(byFullText(`Hint: ${first.back}`))).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Type the word"), {
      target: { value: first.front },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText("Correct!")).toBeInTheDocument();
    expect(await screen.findByText(byFullText("Words solved: 1"))).toBeInTheDocument();
  });

  it("shows a wrong-guess message for a wrong answer", async () => {
    renderWithLanguage(<WordScramble cards={SAMPLE_CARDS} />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    fireEvent.change(screen.getByPlaceholderText("Type the word"), {
      target: { value: "zzzz" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText("Not quite — try again.")).toBeInTheDocument();
  });
});

describe("SpeedQuiz", () => {
  it("scores a correct answer with combo and advances", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const picked = pickSpeedQuizQuestions(SAMPLE_QUIZ_QUESTIONS, 10, () => 0.5);
    const first = picked[0]!;
    const second = picked[1]!;
    renderWithLanguage(<SpeedQuiz questions={SAMPLE_QUIZ_QUESTIONS} />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(screen.getByText(first.question)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: first.answer }));
    expect(screen.getByText("Correct")).toBeInTheDocument();
    expect(screen.getByText(byFullText("Combo: 1"))).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText(second.question)).toBeInTheDocument();
  });
});

describe("CatchGame", () => {
  it("starts, moves the basket with the arrow key, and ends the game", async () => {
    vi.useFakeTimers();
    // Always spawn (0.1 < 0.5) in column 0; the basket starts at column 2
    // and never catches, so lives run out.
    vi.spyOn(Math, "random").mockReturnValue(0.1);
    const { container } = renderWithLanguage(<CatchGame />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
    const basketIndex = () =>
      [...container.querySelectorAll(".catch-board > div")].findIndex((cell) =>
        // Token match: empty cells carry dark:bg-slate-900, which a
        // substring check would also match.
        cell.className.split(" ").includes("bg-slate-900"),
      );
    expect(basketIndex()).toBe(27);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    });
    expect(basketIndex()).toBe(28);
    // Advance one tick per act() so React re-renders between ticks and
    // the refs the tick reads stay current (a real browser renders
    // between 450ms ticks; a single advanceTimersByTime burst does not).
    for (let tick = 0; tick < 40; tick += 1) {
      act(() => {
        vi.advanceTimersByTime(450);
      });
    }
    expect(screen.getByText(/Game over/)).toBeInTheDocument();
    expect(screen.getByText("Games never add focus minutes.")).toBeInTheDocument();
  });
});

describe("GamesPage", () => {
  it("lists the games with best scores and a leaderboard", async () => {
    vi.mocked(fetchGameLeaderboard).mockResolvedValue([
      {
        rank: 1,
        displayName: "Meklit",
        score: 900,
        anonymous: false,
        achievedAt: "2026-11-29T00:00:00.000Z",
      },
    ]);
    renderWithLanguage(<GamesPage />);
    expect(screen.getByText("Memory Match")).toBeInTheDocument();
    expect(screen.getByText("Word Scramble")).toBeInTheDocument();
    expect(screen.getByText("Speed Quiz")).toBeInTheDocument();
    expect(screen.getByText("Catch the Falling Items")).toBeInTheDocument();
    expect(screen.getByText(/Sample content/)).toBeInTheDocument();
    expect(screen.getByText(/Games never add focus minutes/)).toBeInTheDocument();
    const playButtons = screen.getAllByRole("button", { name: "Play" });
    fireEvent.click(playButtons[0]!);
    expect(await screen.findByText(/Meklit/)).toBeInTheDocument();
    expect(screen.getByText("900")).toBeInTheDocument();
  });

  it("flushes scores queued while offline when the page loads", async () => {
    // A game finished while offline leaves a pending entry; the page
    // load must retry it against the server (fetch is stubbed 200).
    window.localStorage.setItem(
      "lomi-study-game-pending",
      JSON.stringify([
        {
          game: "MEMORY_MATCH",
          score: 400,
          durationSeconds: 30,
          clientTimestamp: "2026-11-29T00:00:00.000Z",
          createdAt: "2026-11-29T00:00:00.000Z",
        },
      ]),
    );
    renderWithLanguage(<GamesPage />);
    await waitFor(() => expect(getPendingScores()).toHaveLength(0));
  });
});
