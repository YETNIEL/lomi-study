/**
 * Flashcards page tests: study flow (reveal → grade → next card →
 * summary), SM-2 quality mapping shown, import result summary, and
 * notes search filtering.
 *
 * The API client and the Dexie module are mocked, not the network.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../../lib/i18n";
import { FlashcardsPage } from "./FlashcardsPage";
import type { CardPublic, DeckPublic, NotePublic } from "./types";

vi.mock("./flashcardsApi", () => ({
  listDecks: vi.fn(),
  createDeck: vi.fn(),
  updateDeck: vi.fn(),
  deleteDeck: vi.fn(),
  listCards: vi.fn(),
  createCard: vi.fn(),
  updateCard: vi.fn(),
  deleteCard: vi.fn(),
  reviewCard: vi.fn(),
  listDueCards: vi.fn(),
  listNotes: vi.fn(),
  createNote: vi.fn(),
  updateNote: vi.fn(),
  deleteNote: vi.fn(),
  importCards: vi.fn(),
  exportCards: vi.fn(),
  pushSync: vi.fn(),
  pullSync: vi.fn(),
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

const decksToArrayMock = vi.fn();
const notesToArrayMock = vi.fn();
const whereMock = vi.fn();

vi.mock("../../lib/db", () => ({
  db: {
    gpaCourses: { toArray: async () => [], bulkPut: vi.fn(), put: vi.fn(), delete: vi.fn() },
    decks: {
      toArray: (...args: unknown[]) => decksToArrayMock(...args),
      bulkPut: vi.fn().mockResolvedValue(undefined),
      put: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
    },
    cards: {
      toArray: async () => [],
      bulkPut: vi.fn().mockResolvedValue(undefined),
      put: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
      where: (...args: unknown[]) => whereMock(...args),
    },
    notes: {
      toArray: (...args: unknown[]) => notesToArrayMock(...args),
      bulkPut: vi.fn().mockResolvedValue(undefined),
      put: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
    },
  },
  enqueueSync: vi.fn().mockResolvedValue(1),
  pendingSyncCount: vi.fn().mockResolvedValue(0),
  processSyncQueue: vi.fn().mockResolvedValue({ pending: 0, processed: 0, conflicts: [] }),
  getStoredConflicts: vi.fn().mockResolvedValue([]),
}));

import { importCards, listDecks, listDueCards, listNotes, reviewCard } from "./flashcardsApi";

const mockedListDecks = vi.mocked(listDecks);
const mockedListNotes = vi.mocked(listNotes);
const mockedListDue = vi.mocked(listDueCards);
const mockedReview = vi.mocked(reviewCard);
const mockedImport = vi.mocked(importCards);

const deck: DeckPublic = {
  id: "d1",
  name: "Discrete Ch1",
  description: "Counting",
  tags: ["discrete"],
  createdAt: "2026-11-28T00:00:00.000Z",
  updatedAt: "2026-11-28T00:00:00.000Z",
};

function card(id: string, front: string, back: string): CardPublic {
  return {
    id,
    deckId: "d1",
    front,
    back,
    tags: [],
    easeFactor: 2.5,
    intervalDays: 0,
    repetitions: 0,
    dueAt: "2026-11-28T00:00:00.000Z",
    createdAt: "2026-11-28T00:00:00.000Z",
    updatedAt: "2026-11-28T00:00:00.000Z",
  };
}

const notes: NotePublic[] = [
  {
    id: "n1",
    title: "Discrete counting notes",
    bodyMarkdown: "Pigeonhole principle.",
    tags: ["discrete"],
    createdAt: "2026-11-28T00:00:00.000Z",
    updatedAt: "2026-11-28T00:00:00.000Z",
  },
  {
    id: "n2",
    title: "History outline",
    bodyMarkdown: "Aksum and the Zagwe.",
    tags: ["history"],
    createdAt: "2026-11-28T00:00:00.000Z",
    updatedAt: "2026-11-28T00:00:00.000Z",
  },
];

function renderPage() {
  return render(
    <LanguageProvider>
      <FlashcardsPage />
    </LanguageProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedListDecks.mockResolvedValue([deck]);
  mockedListNotes.mockResolvedValue(notes);
  mockedListDue.mockResolvedValue([
    card("c1", "What is 2 + 2?", "4"),
    card("c2", "What is 3 × 3?", "9"),
  ]);
  mockedReview.mockImplementation(async (id: string) => {
    const found = card(id, "", "");
    return {
      card: { ...found, front: id === "c1" ? "What is 2 + 2?" : "What is 3 × 3?" },
      nextDueAt: "2026-11-29T00:00:00.000Z",
      intervalDays: 1,
      easeFactor: 2.5,
      repetitions: 1,
    };
  });
  mockedImport.mockResolvedValue({ imported: 2, skipped: 1, errors: ["Row 3: missing back"] });
  decksToArrayMock.mockResolvedValue([deck]);
  notesToArrayMock.mockResolvedValue(notes);
  whereMock.mockReturnValue({ equals: () => ({ toArray: async () => [] }) });
});

describe("FlashcardsPage study flow", () => {
  it("reveal → grade → next card → summary, with SM-2 quality numbers shown", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Discrete Ch1")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("tab", { name: "Study" }));
    fireEvent.click(screen.getByRole("button", { name: "Start studying due cards" }));
    await waitFor(() => expect(screen.getByText("What is 2 + 2?")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Reveal answer" }));
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText(/SM-2 quality scale/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Good \(4\)/ }));
    await waitFor(() => expect(screen.getByText("What is 3 × 3?")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Reveal answer" }));
    fireEvent.click(screen.getByRole("button", { name: /Again \(0\)/ }));
    await waitFor(() => {
      expect(screen.getByText("Session summary")).toBeInTheDocument();
      expect(screen.getByText(/2 reviewed/)).toBeInTheDocument();
      expect(screen.getByText(/1 marked Again/)).toBeInTheDocument();
    });
    expect(mockedReview).toHaveBeenCalledWith("c1", 4);
    expect(mockedReview).toHaveBeenCalledWith("c2", 0);
  });

  it("import result summary renders imported, skipped and errors", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Discrete Ch1")).toBeInTheDocument());
    const file = new File(["front,back\nWhat?,Answer\n"], "cards.csv", { type: "text/csv" });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => {
      expect(screen.getByText(/2 imported/)).toBeInTheDocument();
      expect(screen.getByText(/1 skipped/)).toBeInTheDocument();
      expect(screen.getByText(/1 error\(s\)/)).toBeInTheDocument();
      expect(screen.getByText("Row 3: missing back")).toBeInTheDocument();
    });
  });

  it("search filters notes by title, body or tag", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Discrete Ch1")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("tab", { name: "Notes" }));
    await waitFor(() => {
      expect(screen.getByText("Discrete counting notes")).toBeInTheDocument();
      expect(screen.getByText("History outline")).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText("Search notes by title, text or tag…"), {
      target: { value: "pigeonhole" },
    });
    await waitFor(() => {
      expect(screen.getByText("Discrete counting notes")).toBeInTheDocument();
      expect(screen.queryByText("History outline")).not.toBeInTheDocument();
    });
  });
});
