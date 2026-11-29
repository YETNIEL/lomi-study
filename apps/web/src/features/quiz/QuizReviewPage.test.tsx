/**
 * Quiz review page tests: excerpt + source reference under every
 * question, editing a question updates the list, "Mark ready" is
 * disabled with 0 questions.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../../lib/i18n";
import { QuizReviewPage } from "./QuizReviewPage";
import type { QuizPublic } from "./types";

vi.mock("./quizApi", () => ({
  getQuiz: vi.fn(),
  updateQuiz: vi.fn(),
}));

import { getQuiz, updateQuiz } from "./quizApi";

const mockedGet = vi.mocked(getQuiz);
const mockedUpdate = vi.mocked(updateQuiz);

const quiz: QuizPublic = {
  id: "q1",
  title: "Discrete Ch.1 quiz",
  sourceName: "discrete-ch1.pdf",
  allowOutsideKnowledge: false,
  status: "DRAFT",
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
      sourceRef: { fileName: "discrete-ch1.pdf", page: 3, section: "1.3" },
      excerpt: "The number of permutations of 3 distinct objects is 3! = 6.",
      outsideKnowledge: false,
      order: 0,
    },
    {
      id: "qq2",
      type: "TRUE_FALSE",
      question: "0! equals 1.",
      answer: "True",
      topic: "Counting",
      sourceRef: { fileName: "discrete-ch1.pdf", page: 2 },
      excerpt: "By definition, 0! = 1.",
      outsideKnowledge: true,
      order: 1,
    },
  ],
};

function renderPage(id = "q1") {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[`/quizzes/${id}/review`]}>
        <Routes>
          <Route path="/quizzes/:id/review" element={<QuizReviewPage />} />
        </Routes>
      </MemoryRouter>
    </LanguageProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedGet.mockResolvedValue(quiz);
  mockedUpdate.mockImplementation(async (_id, input) => ({
    ...quiz,
    ...(input.status ? { status: input.status } : {}),
    ...(input.questions ? { questions: input.questions } : {}),
  }));
});

describe("QuizReviewPage", () => {
  it("shows the excerpt and source reference under every question", async () => {
    renderPage();
    await waitFor(() => {
      expect(
        screen.getByText(/The number of permutations of 3 distinct objects is 3! = 6\./),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/From your file — discrete-ch1\.pdf · p\. 3 · 1\.3/),
      ).toBeInTheDocument();
      expect(screen.getByText(/By definition, 0! = 1\./)).toBeInTheDocument();
      expect(screen.getByText(/From your file — discrete-ch1\.pdf · p\. 2/)).toBeInTheDocument();
    });
  });

  it("labels outside-knowledge questions and shows the read-only label", async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("Outside knowledge")).toBeInTheDocument();
      expect(
        screen.getByText("This question uses knowledge from outside your file."),
      ).toBeInTheDocument();
    });
  });

  it("editing a question updates the list through updateQuiz", async () => {
    renderPage();
    await waitFor(() =>
      expect(screen.getByText("How many ways can 3 books be arranged?")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit question 1" }));
    const field = screen.getByLabelText("Question");
    fireEvent.change(field, { target: { value: "How many ways can 4 books be arranged?" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(mockedUpdate).toHaveBeenCalledWith(
        "q1",
        expect.objectContaining({
          questions: expect.arrayContaining([
            expect.objectContaining({ question: "How many ways can 4 books be arranged?" }),
          ]),
        }),
      );
    });
  });

  it("Mark ready is disabled with 0 questions", async () => {
    mockedGet.mockResolvedValue({ ...quiz, questions: [] });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("Review questions")).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Mark ready" })).toBeDisabled();
  });

  it("Mark ready sets status READY when questions remain", async () => {
    renderPage();
    await waitFor(() =>
      expect(screen.getByText("How many ways can 3 books be arranged?")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Mark ready" }));
    await waitFor(() => {
      expect(mockedUpdate).toHaveBeenCalledWith("q1", expect.objectContaining({ status: "READY" }));
    });
  });
});
