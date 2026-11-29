/**
 * Pure game-logic tests: shuffle, scramble, memory tiles/matching/score,
 * speed-quiz points and answer checks, catch-game item advance.
 */
import { describe, expect, it } from "vitest";
import {
  advanceCatchItems,
  buildMemoryTiles,
  isCorrectAnswer,
  memoryScore,
  pickSpeedQuizQuestions,
  scrambleWord,
  shuffle,
  speedQuizPoints,
  tilesMatch,
} from "./gameLogic";
import { SAMPLE_CARDS, SAMPLE_QUIZ_QUESTIONS } from "./sampleContent";

describe("shuffle", () => {
  it("keeps every element and changes order with a seeded random", () => {
    const input = [1, 2, 3, 4, 5];
    const shuffled = shuffle(input, () => 0.1);
    expect([...shuffled].sort()).toEqual(input);
    expect(shuffled).not.toEqual(input);
    expect(input).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("scrambleWord", () => {
  it("returns the same letters in a different order", () => {
    const scrambled = scrambleWord("Pomodoro", () => 0.3);
    expect([...scrambled].sort().join("")).toBe([..."Pomodoro"].sort().join(""));
    expect(scrambled.toLowerCase()).not.toBe("pomodoro");
  });
  it("leaves one-letter words alone", () => {
    expect(scrambleWord("a")).toBe("a");
  });
});

describe("memory tiles", () => {
  it("builds one term and one definition tile per card", () => {
    const tiles = buildMemoryTiles(SAMPLE_CARDS.slice(0, 2), () => 0.5);
    expect(tiles).toHaveLength(4);
    expect(tiles.filter((tile) => tile.kind === "term")).toHaveLength(2);
    expect(tiles.filter((tile) => tile.kind === "definition")).toHaveLength(2);
  });
  it("matches term with its own definition only", () => {
    const [a, b] = buildMemoryTiles(SAMPLE_CARDS.slice(0, 1), () => 0.5);
    expect(tilesMatch(a as never, b as never)).toBe(true);
    expect(tilesMatch(a as never, a as never)).toBe(false);
  });
  it("scores 1000 minus moves and seconds, floored at 0", () => {
    expect(memoryScore(0, 0)).toBe(1000);
    expect(memoryScore(10, 30)).toBe(1000 - 100 - 60);
    expect(memoryScore(200, 500)).toBe(0);
  });
});

describe("speed quiz scoring", () => {
  it("awards base + time bonus + combo on a correct answer", () => {
    expect(speedQuizPoints(true, 12, 0)).toBe(62);
    expect(speedQuizPoints(true, 60, 2)).toBe(50 + 20 + 10);
    expect(speedQuizPoints(false, 12, 3)).toBe(0);
  });
  it("keeps a perfect 10-question run inside the server cap of 1000", () => {
    let total = 0;
    for (let combo = 0; combo < 10; combo += 1) {
      total += speedQuizPoints(true, 15, combo);
    }
    expect(total).toBeLessThanOrEqual(1000);
  });
  it("checks answers case-insensitively", () => {
    const question = SAMPLE_QUIZ_QUESTIONS[0]!;
    expect(isCorrectAnswer(question, "25")).toBe(true);
    expect(isCorrectAnswer(question, " 25 ")).toBe(true);
    expect(isCorrectAnswer(question, "15")).toBe(false);
  });
  it("picks at most the requested number of usable questions", () => {
    const picked = pickSpeedQuizQuestions(SAMPLE_QUIZ_QUESTIONS, 3, () => 0.5);
    expect(picked).toHaveLength(3);
    expect(picked.every((q) => q.type === "MCQ")).toBe(true);
  });
});

describe("catch game advance", () => {
  it("moves items down one row and drops landed ones", () => {
    const items = [
      { id: 1, column: 0, row: 0 },
      { id: 2, column: 1, row: 5 },
    ];
    const next = advanceCatchItems(items, 6);
    expect(next).toEqual([{ id: 1, column: 0, row: 1 }]);
  });
});
