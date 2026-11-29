/**
 * Quizzes page tests: file-type validation, OCR warning, upload success
 * details, generate controls (switch OFF by default), insufficient-source
 * and dropped-count summary, and the quiz list.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../../lib/i18n";
import { QuizzesPage } from "./QuizzesPage";
import type { QuizPublic, QuizUploadResult } from "./types";

vi.mock("./quizApi", () => ({
  generateQuiz: vi.fn(),
  listQuizzes: vi.fn(),
  uploadQuizFile: vi.fn(),
  deleteQuiz: vi.fn(),
}));

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "u1", email: "student@example.com", role: "STUDENT" },
    isLoading: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  }),
}));

import { generateQuiz, listQuizzes, uploadQuizFile } from "./quizApi";

const mockedList = vi.mocked(listQuizzes);
const mockedUpload = vi.mocked(uploadQuizFile);
const mockedGenerate = vi.mocked(generateQuiz);

const quiz: QuizPublic = {
  id: "q1",
  title: "Discrete Ch.1 quiz",
  sourceName: "discrete-ch1.pdf",
  allowOutsideKnowledge: false,
  status: "DRAFT",
  createdAt: "2026-11-28T00:00:00.000Z",
  updatedAt: "2026-11-28T00:00:00.000Z",
  questions: [],
};

function renderPage() {
  return render(
    <LanguageProvider>
      <MemoryRouter>
        <QuizzesPage />
      </MemoryRouter>
    </LanguageProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedList.mockResolvedValue([quiz]);
});

async function uploadFile(name: string, result: QuizUploadResult) {
  mockedUpload.mockResolvedValue(result);
  const input = document.querySelector("#quiz-file-input") as HTMLInputElement;
  const file = new File(["content"], name, { type: "application/pdf" });
  fireEvent.change(input, { target: { files: [file] } });
  await waitFor(() => expect(mockedUpload).toHaveBeenCalled());
}

describe("QuizzesPage", () => {
  it("shows the quiz list with status and source", async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("Discrete Ch.1 quiz")).toBeInTheDocument();
      expect(screen.getByText(/discrete-ch1\.pdf/)).toBeInTheDocument();
      expect(screen.getByText("DRAFT")).toBeInTheDocument();
    });
  });

  it("rejects an unsupported file type", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Discrete Ch.1 quiz")).toBeInTheDocument());
    const input = document.querySelector("#quiz-file-input") as HTMLInputElement;
    const file = new File(["x"], "notes.zip", { type: "application/zip" });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => {
      expect(
        screen.getByText(
          "That file type is not supported. Use a PDF, Word, PowerPoint, text file or image.",
        ),
      ).toBeInTheDocument();
    });
    expect(mockedUpload).not.toHaveBeenCalled();
  });

  it("upload success shows page count and extracted chars; image without OCR shows the warning", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Discrete Ch.1 quiz")).toBeInTheDocument());
    await uploadFile("photo.png", {
      fileId: "f1",
      fileName: "photo.png",
      pageCount: 1,
      extractedChars: 0,
      ocrAvailable: false,
    });
    await waitFor(() => {
      expect(screen.getByText(/Uploaded: photo\.png/)).toBeInTheDocument();
      expect(screen.getByText(/1 pages — 0 characters extracted/)).toBeInTheDocument();
      expect(
        screen.getByText(
          "Text could not be read from this image automatically. For better questions, upload a PDF or a text file instead.",
        ),
      ).toBeInTheDocument();
    });
  });

  it("generate controls render with the outside-knowledge switch OFF by default", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Discrete Ch.1 quiz")).toBeInTheDocument());
    await uploadFile("notes.pdf", {
      fileId: "f2",
      fileName: "notes.pdf",
      pageCount: 4,
      extractedChars: 12000,
      ocrAvailable: true,
    });
    await waitFor(() => {
      expect(screen.getByLabelText("Number of questions")).toBeInTheDocument();
      expect(screen.getByLabelText("Multiple choice")).toBeInTheDocument();
      const outsideSwitch = screen.getByRole("switch", {
        name: "Allow questions from outside knowledge",
      });
      expect(outsideSwitch).not.toBeChecked();
      expect(
        screen.getByText(/Those questions are labelled as outside knowledge/),
      ).toBeInTheDocument();
    });
  });

  it("generate result shows dropped count and the insufficient-source note", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Discrete Ch.1 quiz")).toBeInTheDocument());
    await uploadFile("notes.pdf", {
      fileId: "f2",
      fileName: "notes.pdf",
      pageCount: 2,
      extractedChars: 800,
      ocrAvailable: true,
    });
    mockedGenerate.mockResolvedValue({
      quizId: "q2",
      generatedCount: 3,
      requestedCount: 10,
      droppedCount: 2,
      warnings: ["Two questions were dropped for missing source text."],
      insufficientSource: "short file",
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate quiz" }));
    await waitFor(() => {
      expect(screen.getByText(/Generated: 3/)).toBeInTheDocument();
      expect(screen.getByText(/Dropped: 2/)).toBeInTheDocument();
      expect(
        screen.getByText(
          "Not enough usable text was found in the file to make the number of questions you asked for.",
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText("Two questions were dropped for missing source text."),
      ).toBeInTheDocument();
    });
  });
});
