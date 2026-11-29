/**
 * Quiz take page tests: practice mode shows immediate feedback, timed
 * mode shows the countdown and hides feedback, exam mode hides the
 * timer, submit shows score + per-topic breakdown + missed list, and
 * missed-to-flashcards reports the created count.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../../lib/i18n";
import { QuizTakePage } from "./QuizTakePage";
import type { QuizPublic } from "./types";

vi.mock("./quizApi", () => ({
  getQuiz: vi.fn(),
  startAttempt: vi.fn(),
  answerQuestion: vi.fn(),
  submitAttempt: vi.fn(),
  missedToFlashcards: vi.fn(),
}));

import {
  answerQuestion,
  getQuiz,
  missedToFlashcards,
  startAttempt,
  submitAttempt,
} from "./quizApi";

const mockedGet = vi.mocked(getQuiz);
const mockedStart = vi.mocked(startAttempt);
const mockedAnswer = vi.mocked(answerQuestion);
const mockedSubmit = vi.mocked(submitAttempt);
const mockedMissed = vi.mocked(missedToFlashcards);

const quiz: QuizPublic = {
  id: "q1",
  title: "Discrete Ch.1 quiz",
  sourceName: "discrete-ch1.pdf",
  allowOutsideKnowledge: false,
  status: "READY",
  createdAt: "2026-11-28T00:00:00.000Z",
  updatedAt: "2026-11-28T00:00:00.000Z",
  questions: [
    {
      id: "qq1",
      type: "MCQ",
      question: "How many ways can 3 books be arranged?",
      options: ["3", "6", "9"],
      answer: "6",
      explanation: "3! = 6.",
      topic: "Counting",
      sourceRef: { fileName: "discrete-ch1.pdf", page: 3 },
      excerpt: "The number of permutations of 3 distinct objects is 3! = 6.",
      outsideKnowledge: false,
      order: 0,
    },
    {
      id: "qq2",
      type: "FILL_BLANK",
      question: "0! equals ___.",
      answer: "1",
      topic: "Factorials",
      sourceRef: { fileName: "discrete-ch1.pdf", page: 2 },
      excerpt: "By definition, 0! = 1.",
      outsideKnowledge: false,
      order: 1,
    },
  ],
};

function renderPage() {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={["/quizzes/q1/take"]}>
        <Routes>
          <Route path="/quizzes/:id/take" element={<QuizTakePage />} />
        </Routes>
      </MemoryRouter>
    </LanguageProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedGet.mockResolvedValue(quiz);
  mockedStart.mockResolvedValue({
    id: "a1",
    quizId: "q1",
    mode: "PRACTICE",
    startedAt: "2026-11-28T00:00:00.000Z",
    submittedAt: null,
    score: null,
  });
  mockedAnswer.mockResolvedValue({ correct: true, explanation: "3! = 6." });
  mockedSubmit.mockResolvedValue({
    score: 1,
    total: 2,
    perTopic: [
      { topic: "Counting", correct: 1, total: 1 },
      { topic: "Factorials", correct: 0, total: 1 },
    ],
    missedQuestionIds: ["qq2"],
    shortAnswerAutoGradedIds: [],
  });
  mockedMissed.mockResolvedValue({ created: 1, deckId: "d1" });
});

async function startWithMode(modeLabel: string) {
  renderPage();
  await waitFor(() => expect(screen.getByText("Discrete Ch.1 quiz")).toBeInTheDocument());
  fireEvent.click(screen.getByLabelText(modeLabel));
  fireEvent.click(screen.getByRole("button", { name: "Start quiz" }));
  await waitFor(() => expect(mockedStart).toHaveBeenCalled());
}

describe("QuizTakePage", () => {
  it("practice mode shows immediate feedback after an answer", async () => {
    await startWithMode("Practice");
    await waitFor(() => {
      expect(screen.getByText("How many ways can 3 books be arranged?")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByLabelText("6"));
    await waitFor(() => {
      expect(screen.getByText("Correct")).toBeInTheDocument();
      expect(screen.getByText("3! = 6.")).toBeInTheDocument();
    });
  });

  it("timed mode shows the countdown and hides feedback", async () => {
    await startWithMode("Timed");
    await waitFor(() => {
      expect(screen.getByRole("timer")).toBeInTheDocument();
      expect(screen.getByText(/Time left: 60:00/)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByLabelText("6"));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalled());
    expect(screen.queryByText("Correct")).not.toBeInTheDocument();
  });

  it("exam mode hides the timer", async () => {
    await startWithMode("Exam");
    await waitFor(() => {
      expect(screen.getByText("How many ways can 3 books be arranged?")).toBeInTheDocument();
    });
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
  });

  it("submit shows score, per-topic breakdown, missed list and flashcards creation", async () => {
    await startWithMode("Practice");
    await waitFor(() => {
      expect(screen.getByText("How many ways can 3 books be arranged?")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByLabelText("6"));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => {
      expect(screen.getByText("0! equals ___.")).toBeInTheDocument();
    });
    const input = screen.getByLabelText("Answer this question");
    fireEvent.change(input, { target: { value: "2" } });
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole("button", { name: "Submit quiz" }));
    await waitFor(() => {
      expect(screen.getByText(/Score: 1 \/ 2/)).toBeInTheDocument();
      expect(screen.getByText(/Counting:/)).toBeInTheDocument();
      expect(screen.getByText(/Factorials:/)).toBeInTheDocument();
      expect(screen.getByText(/Weakest topic: Factorials/)).toBeInTheDocument();
      expect(screen.getByText("0! equals ___.")).toBeInTheDocument();
      expect(screen.getByText(/By definition, 0! = 1\./)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Turn missed questions into flashcards" }));
    await waitFor(() => {
      expect(screen.getByText(/1 flashcards created/)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "View deck" })).toBeInTheDocument();
    });
  });
});
