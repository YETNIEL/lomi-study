/**
 * Quiz API client tests: the real API returns GET/PUT /quizzes/:id as
 * the envelope { quiz, questions } (not a flat quiz with embedded
 * questions), and PUT takes questions in the flat schema shape
 * (sourcePage/sourceSection, no nested sourceRef). The client
 * normalises both directions.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getQuiz, updateQuiz } from "./quizApi";
import type { QuizPublic, QuizQuestionPublic } from "./types";

const question: QuizQuestionPublic = {
  id: "qq1",
  type: "MCQ",
  question: "How many ways can 3 books be arranged?",
  options: ["3", "6"],
  answer: "6",
  explanation: "3! = 6.",
  topic: "Counting",
  sourceRef: { fileName: "discrete-ch1.pdf", page: 3, section: "1.3" },
  excerpt: "The number of permutations of 3 distinct objects is 3! = 6.",
  outsideKnowledge: false,
  order: 0,
};

const quiz: QuizPublic = {
  id: "q1",
  title: "Discrete Ch.1 quiz",
  sourceName: "discrete-ch1.pdf",
  allowOutsideKnowledge: false,
  status: "DRAFT",
  createdAt: "2026-11-28T00:00:00.000Z",
  updatedAt: "2026-11-28T00:00:00.000Z",
  questionCount: 1,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("quizApi envelopes", () => {
  it("getQuiz flattens the { quiz, questions } envelope", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({ quiz, questions: [question] }));
    const result = await getQuiz("q1");
    expect(result.id).toBe("q1");
    expect(result.questions).toHaveLength(1);
    expect(result.questions?.[0]?.sourceRef.page).toBe(3);
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toContain("/quizzes/q1");
  });

  it("getQuiz also accepts a flat quiz with embedded questions", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({ ...quiz, questions: [question] }));
    const result = await getQuiz("q1");
    expect(result.questions).toHaveLength(1);
  });

  it("updateQuiz sends flat sourcePage/sourceSection and flattens the response", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ quiz: { ...quiz, status: "READY" }, questions: [question] }),
    );
    const result = await updateQuiz("q1", { status: "READY", questions: [question] });
    const [, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.status).toBe("READY");
    const sent = (body.questions as Array<Record<string, unknown>>)[0];
    expect(sent).toMatchObject({ sourcePage: 3, sourceSection: "1.3" });
    expect(sent).not.toHaveProperty("sourceRef");
    expect(result.status).toBe("READY");
    expect(result.questions).toHaveLength(1);
  });
});
