/**
 * GPA page tests: UNVERIFIED label, what-if toggling, target-solver
 * validation, and the offline path (API mocked offline — adding a
 * course writes to Dexie and queues a sync op).
 *
 * The API client and the Dexie module are mocked, not the network.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../../lib/i18n";
import { GpaPage } from "./GpaPage";
import type { GpaCoursePublic } from "./types";

vi.mock("./gpaApi", () => ({
  fetchGpaProfile: vi.fn(),
  listGpaCourses: vi.fn(),
  createGpaCourse: vi.fn(),
  updateGpaCourse: vi.fn(),
  deleteGpaCourse: vi.fn(),
  calculateGpa: vi.fn(),
  solveTargetGpa: vi.fn(),
  updateGpaProfile: vi.fn(),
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

const putMock = vi.fn();
const deleteMock = vi.fn();
const toArrayMock = vi.fn();
const bulkPutMock = vi.fn();

vi.mock("../../lib/db", () => ({
  db: {
    gpaCourses: {
      toArray: (...args: unknown[]) => toArrayMock(...args),
      bulkPut: (...args: unknown[]) => bulkPutMock(...args),
      put: (...args: unknown[]) => putMock(...args),
      delete: (...args: unknown[]) => deleteMock(...args),
    },
    decks: { toArray: async () => [], bulkPut: vi.fn(), put: vi.fn(), delete: vi.fn() },
    cards: { toArray: async () => [], bulkPut: vi.fn(), put: vi.fn(), delete: vi.fn() },
    notes: { toArray: async () => [], bulkPut: vi.fn(), put: vi.fn(), delete: vi.fn() },
  },
  enqueueSync: vi.fn().mockResolvedValue(1),
  pendingSyncCount: vi.fn().mockResolvedValue(0),
  processSyncQueue: vi.fn().mockResolvedValue({ pending: 0, processed: 0, conflicts: [] }),
  getStoredConflicts: vi.fn().mockResolvedValue([]),
}));

import { enqueueSync } from "../../lib/db";
import { createGpaCourse, fetchGpaProfile, listGpaCourses } from "./gpaApi";

const mockedFetchProfile = vi.mocked(fetchGpaProfile);
const mockedListCourses = vi.mocked(listGpaCourses);
const mockedCreateCourse = vi.mocked(createGpaCourse);
const mockedEnqueueSync = vi.mocked(enqueueSync);

function course(partial: Partial<GpaCoursePublic> & { name: string }): GpaCoursePublic {
  const { name, ...rest } = partial;
  return {
    id: name,
    name,
    creditHours: 3,
    semester: "2026/27 S1",
    isPlanned: false,
    createdAt: "2026-11-28T00:00:00.000Z",
    updatedAt: "2026-11-28T00:00:00.000Z",
    ...rest,
  };
}

const serverCourses = [
  course({ name: "Discrete", grade: "A", creditHours: 3 }),
  course({ name: "Programming", grade: "B", creditHours: 3 }),
  course({ name: "History", grade: "A", creditHours: 3, isPlanned: true }),
];

function renderPage() {
  return render(
    <LanguageProvider>
      <GpaPage />
    </LanguageProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedFetchProfile.mockResolvedValue({ id: "p1", gradingScaleKey: "aastu-placeholder" });
  mockedListCourses.mockResolvedValue(serverCourses);
  toArrayMock.mockResolvedValue(serverCourses);
  bulkPutMock.mockResolvedValue(undefined);
  putMock.mockResolvedValue(undefined);
  deleteMock.mockResolvedValue(undefined);
});

describe("GpaPage", () => {
  it("shows the UNVERIFIED scale label next to the scale", async () => {
    renderPage();
    await waitFor(() => {
      expect(
        screen.getByText(
          "AASTU grading scale — UNVERIFIED, confirm with the registrar (aastu-placeholder)",
        ),
      ).toBeInTheDocument();
    });
  });

  it("what-if toggling planned courses changes the displayed GPA", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByTestId("gpa-value")).toHaveTextContent("3.50"));
    fireEvent.click(screen.getByLabelText("Include planned courses in the calculation (what-if)"));
    await waitFor(() => expect(screen.getByTestId("gpa-value")).toHaveTextContent("3.67"));
  });

  it("shows a per-semester GPA", async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("2026/27 S1")).toBeInTheDocument();
      expect(screen.getByText(/Semester GPA/)).toBeInTheDocument();
    });
  });

  it("rejects an out-of-range target GPA in the solver", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByTestId("gpa-value")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Current GPA"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Credits already earned"), { target: { value: "30" } });
    fireEvent.change(screen.getByLabelText("Target GPA"), { target: { value: "3.5" } });
    fireEvent.change(screen.getByLabelText("Remaining credits"), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Solve" }));
    expect(
      screen.getByText(
        "Check the numbers: GPAs must be between 0 and 4, earned credits 0 or more, and remaining credits greater than 0.",
      ),
    ).toBeInTheDocument();
  });

  it("solves a feasible target and names the achieving grades", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByTestId("gpa-value")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Current GPA"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Credits already earned"), { target: { value: "30" } });
    fireEvent.change(screen.getByLabelText("Target GPA"), { target: { value: "3.5" } });
    fireEvent.change(screen.getByLabelText("Remaining credits"), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Solve" }));
    await waitFor(() => {
      expect(screen.getByText("Feasible — this target can be reached.")).toBeInTheDocument();
      expect(screen.getByText("Letter grades that achieve it:")).toBeInTheDocument();
    });
  });

  it("offline: adding a course while the API fails writes to Dexie and queues a sync op", async () => {
    mockedCreateCourse.mockRejectedValue(new Error("offline"));
    renderPage();
    await waitFor(() => expect(screen.getByTestId("gpa-value")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Course name"), { target: { value: "History" } });
    fireEvent.change(screen.getByLabelText("Credit hours"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Semester"), { target: { value: "2026/27 S1" } });
    fireEvent.click(screen.getByRole("button", { name: "Add course" }));
    await waitFor(() => {
      expect(putMock).toHaveBeenCalled();
      expect(mockedEnqueueSync).toHaveBeenCalledWith(
        expect.objectContaining({ entityType: "course", operation: "create" }),
      );
    });
    expect(screen.getAllByText("Pending sync").length).toBeGreaterThan(0);
  });
});
