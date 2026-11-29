/**
 * Announcements page tests: AI drafting is enabled in Phase 4 (success
 * puts the draft in the body with the check-everything note, 503 shows
 * the honest not-configured message, 429 shows the limit message), both
 * calendars render for a known date, and copy-text uses the text endpoint.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../../lib/i18n";
import { AnnouncementsPage } from "./AnnouncementsPage";
import type { AnnouncementPublic } from "./types";

vi.mock("./announcementsApi", () => ({
  listAnnouncements: vi.fn(),
  createAnnouncement: vi.fn(),
  updateAnnouncement: vi.fn(),
  deleteAnnouncement: vi.fn(),
  fetchAnnouncementText: vi.fn(),
  downloadAnnouncementPng: vi.fn(),
  downloadAnnouncementPdf: vi.fn(),
  draftAnnouncement: vi.fn(),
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

import { draftAnnouncement, fetchAnnouncementText, listAnnouncements } from "./announcementsApi";

const mockedList = vi.mocked(listAnnouncements);
const mockedFetchText = vi.mocked(fetchAnnouncementText);
const mockedDraft = vi.mocked(draftAnnouncement);

const item: AnnouncementPublic = {
  id: "a1",
  template: "EXAM_NOTICE",
  title: "Discrete midterm",
  body: "Online, 20 questions.",
  dateTime: "2026-11-30T08:30:00.000Z",
  place: "Online",
  audience: "Section 3",
  contact: "Mr. Emnet",
  callToAction: "Revise Chapter 1.",
  createdAt: "2026-11-28T00:00:00.000Z",
  updatedAt: "2026-11-28T00:00:00.000Z",
};

function renderPage() {
  return render(
    <LanguageProvider>
      <AnnouncementsPage />
    </LanguageProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedList.mockResolvedValue([item]);
  mockedFetchText.mockResolvedValue("Discrete midterm\nOnline, 20 questions.");
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    configurable: true,
  });
});

describe("AnnouncementsPage", () => {
  it("shows both calendars for a known date (30 Nov 2026 = 21 Hidar 2019)", async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/21 Hidar 2019/)).toBeInTheDocument();
      expect(screen.getByText(/30 November 2026/)).toBeInTheDocument();
    });
  });

  it("the AI draft button is enabled and puts the draft in the body with the check note", async () => {
    mockedDraft.mockResolvedValue({
      draft: "Drafted announcement body.",
      language: "en",
      tone: "formal",
    });
    renderPage();
    await waitFor(() => expect(screen.getByText("Discrete midterm")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Discrete midterm" },
    });
    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: "Online, 20 questions." },
    });
    const button = screen.getByRole("button", { name: "Draft with AI" });
    expect(button).not.toBeDisabled();
    fireEvent.click(button);
    await waitFor(() => {
      expect(mockedDraft).toHaveBeenCalled();
      expect(
        screen.getByText("AI draft — check every date, name and place before exporting."),
      ).toBeInTheDocument();
    });
    const body = screen.getByLabelText("Message");
    expect(body).toHaveValue("Drafted announcement body.");
  });

  it("503 from the draft endpoint shows the not-configured message and disables the button", async () => {
    const { ApiError } = await import("../../lib/api");
    mockedDraft.mockRejectedValue(new ApiError(503, "AI_NOT_CONFIGURED"));
    renderPage();
    await waitFor(() => expect(screen.getByText("Discrete midterm")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Discrete midterm" },
    });
    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: "Online, 20 questions." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Draft with AI" }));
    await waitFor(() => {
      expect(
        screen.getByText("AI is not configured yet — ask the admin to add the API key."),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Draft with AI" })).toBeDisabled();
  });

  it("429 from the draft endpoint shows the limit message", async () => {
    const { ApiError } = await import("../../lib/api");
    mockedDraft.mockRejectedValue(new ApiError(429, "RATE_LIMITED"));
    renderPage();
    await waitFor(() => expect(screen.getByText("Discrete midterm")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Discrete midterm" },
    });
    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: "Online, 20 questions." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Draft with AI" }));
    await waitFor(() => {
      expect(
        screen.getByText("The AI daily limit has been reached. Try again tomorrow."),
      ).toBeInTheDocument();
    });
  });

  it("copy-text uses the text endpoint and confirms", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Discrete midterm")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Copy text" }));
    await waitFor(() => {
      expect(mockedFetchText).toHaveBeenCalledWith("a1");
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        "Discrete midterm\nOnline, 20 questions.",
      );
      expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
    });
  });
});
