/**
 * Shared AI + quiz contract tests (Phase 4).
 *
 * Covers the Zod schemas the AI must satisfy (including the MCQ-options
 * rule and the generation-output `shortfall` field) and the cost estimate.
 */
import { describe, expect, it } from "vitest";
import {
  AiError,
  DEFAULT_AI_COST_CONFIG,
  estimateCostUsd,
  quizGenerateSchema,
  quizGenerationOutputSchema,
  quizQuestionSchema,
} from "./index.js";

describe("AI cost config", () => {
  it("estimates Sonnet-class cost: 1M in + 1M out = $18", () => {
    expect(estimateCostUsd(1_000_000, 1_000_000, DEFAULT_AI_COST_CONFIG)).toBe(18);
    expect(DEFAULT_AI_COST_CONFIG.dailyCapUsd).toBe(5);
    expect(DEFAULT_AI_COST_CONFIG.perUserDailyCapUsd).toBe(1);
    expect(DEFAULT_AI_COST_CONFIG.perUserRequestsPerHour).toBe(30);
  });

  it("AiError carries its code and mapped HTTP status", () => {
    expect(new AiError("AI_NOT_CONFIGURED", "no key").status).toBe(503);
    expect(new AiError("AI_DAILY_CAP_EXCEEDED", "cap").status).toBe(429);
    expect(new AiError("AI_INVALID_OUTPUT", "bad json").status).toBe(502);
  });
});

describe("quiz schemas", () => {
  it("quizGenerateSchema defaults count 10 and allowOutsideKnowledge false", () => {
    const parsed = quizGenerateSchema.parse({ fileId: "abc" });
    expect(parsed.count).toBe(10);
    expect(parsed.allowOutsideKnowledge).toBe(false);
    expect(quizGenerateSchema.safeParse({ fileId: "abc", count: 31 }).success).toBe(false);
    expect(quizGenerateSchema.safeParse({ fileId: "abc", count: 0 }).success).toBe(false);
  });

  it("MCQ without options is rejected; other types may omit them", () => {
    const base = {
      question: "What is 2+2?",
      answer: "4",
      excerpt: "2+2 is 4.",
    };
    expect(quizQuestionSchema.safeParse({ ...base, type: "MCQ" }).success).toBe(false);
    expect(
      quizQuestionSchema.safeParse({ ...base, type: "MCQ", options: ["3", "4"] }).success,
    ).toBe(true);
    expect(quizQuestionSchema.safeParse({ ...base, type: "TRUE_FALSE" }).success).toBe(true);
  });

  it("generation output accepts an empty list plus a shortfall", () => {
    const parsed = quizGenerationOutputSchema.parse({
      questions: [],
      shortfall: "Source text is too short to write questions from.",
    });
    expect(parsed.questions).toEqual([]);
    expect(parsed.shortfall).toContain("too short");
    expect(
      quizGenerationOutputSchema.safeParse({
        questions: Array.from({ length: 31 }, () => ({
          type: "TRUE_FALSE",
          question: "Q?",
          answer: "True",
          excerpt: "x",
        })),
      }).success,
    ).toBe(false);
  });
});
