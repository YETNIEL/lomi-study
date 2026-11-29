/**
 * Rooms tests: SSE event parsing + reconnect backoff (pure), RoomsPage
 * create/join flows against a mocked API, and RoomPage rendering the
 * SERVER timer state, chat char counter, rate-limit error, and live
 * messages arriving over a mocked EventSource.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api";
import { LanguageProvider } from "../../lib/i18n";
import { RoomPage } from "./RoomPage";
import { RoomsPage } from "./RoomsPage";
import { parseRoomEvent, reconnectDelayMs } from "./useRoomEvents";
import type { RoomMessage, RoomPublic } from "./types";

vi.mock("./roomsApi", () => ({
  createRoom: vi.fn(),
  joinRoom: vi.fn(),
  listMyRooms: vi.fn(),
  getRoom: vi.fn(),
  getRoomTimer: vi.fn(),
  listSharedContent: vi.fn(),
  leaveRoom: vi.fn(),
  listMessages: vi.fn(),
  sendMessage: vi.fn(),
  reportMessage: vi.fn(),
  controlTimer: vi.fn(),
  muteMember: vi.fn(),
  unmuteMember: vi.fn(),
  removeMember: vi.fn(),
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

import {
  createRoom,
  getRoom,
  getRoomTimer,
  joinRoom,
  listMessages,
  listMyRooms,
  listSharedContent,
  sendMessage,
} from "./roomsApi";

const mockedList = vi.mocked(listMyRooms);
const mockedCreate = vi.mocked(createRoom);
const mockedJoin = vi.mocked(joinRoom);
const mockedGetRoom = vi.mocked(getRoom);
const mockedGetRoomTimer = vi.mocked(getRoomTimer);
const mockedListShared = vi.mocked(listSharedContent);
const mockedListMessages = vi.mocked(listMessages);
const mockedSend = vi.mocked(sendMessage);

class MockEventSource {
  static instances: MockEventSource[] = [];
  url: string;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  private listeners = new Map<string, Array<(event: MessageEvent) => void>>();

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  addEventListener(name: string, fn: (event: MessageEvent) => void): void {
    const list = this.listeners.get(name) ?? [];
    list.push(fn);
    this.listeners.set(name, list);
  }

  close(): void {}

  open(): void {
    this.onopen?.(new Event("open"));
  }

  emit(data: string): void {
    const event = { data } as MessageEvent;
    this.onmessage?.(event);
    for (const fn of this.listeners.get("message") ?? []) fn(event);
  }
}

function sampleRoom(overrides: Partial<RoomPublic> = {}): RoomPublic {
  return {
    id: "r1",
    name: "Discrete Maths group",
    inviteCode: "ABCD-1234",
    hostId: "u1",
    members: [
      { id: "m1", userId: "u1", name: "Nebiyu", role: "HOST", online: true, muted: false },
      { id: "m2", userId: "u2", name: "Meklit", role: "MEMBER", online: false, muted: false },
    ],
    memberCount: 2,
    timer: {
      state: "FOCUS",
      endsAt: new Date(Date.now() + 25 * 60 * 1000).toISOString(),
      durationSeconds: 1500,
      remainingSeconds: 1500,
      paused: false,
      durationMinutes: 25,
    },
    sharedDecks: [],
    sharedNotes: [],
    createdAt: "2026-11-29T00:00:00.000Z",
    updatedAt: "2026-11-29T00:00:00.000Z",
    ...overrides,
  };
}

function renderRoomsPage() {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={["/rooms"]}>
        <RoomsPage />
      </MemoryRouter>
    </LanguageProvider>,
  );
}

function renderRoomPage() {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={["/rooms/r1"]}>
        <Routes>
          <Route path="/rooms/:id" element={<RoomPage />} />
        </Routes>
      </MemoryRouter>
    </LanguageProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  MockEventSource.instances = [];
  vi.stubGlobal("EventSource", MockEventSource as unknown as typeof EventSource);
  mockedList.mockResolvedValue([sampleRoom()]);
  mockedListMessages.mockResolvedValue([]);
  mockedGetRoom.mockResolvedValue(sampleRoom());
  mockedGetRoomTimer.mockResolvedValue(sampleRoom().timer);
  mockedListShared.mockResolvedValue({ decks: [], notes: [] });
});

describe("parseRoomEvent", () => {
  it("parses a shared-envelope timer event", () => {
    const event = parseRoomEvent(
      JSON.stringify({
        id: 1,
        type: "timer",
        data: {
          roomId: "r1",
          state: "BREAK",
          remainingSeconds: 300,
          durationMinutes: 5,
          cycle: 1,
          endsAt: "2026-11-29T01:00:00.000Z",
          paused: false,
          updatedAt: "2026-11-29T00:00:00.000Z",
        },
      }),
    );
    expect(event).toEqual({
      type: "timer",
      timer: {
        state: "BREAK",
        endsAt: "2026-11-29T01:00:00.000Z",
        durationSeconds: 300,
        remainingSeconds: 300,
        paused: false,
        durationMinutes: 5,
      },
    });
  });
  it("parses an inline timer event and a message event", () => {
    const timer = parseRoomEvent(
      JSON.stringify({ type: "timer", timer: { state: "IDLE", endsAt: null, durationSeconds: 0 } }),
    );
    expect(timer.type).toBe("timer");
    const message = parseRoomEvent(
      JSON.stringify({
        id: 2,
        type: "message",
        data: {
          id: "msg1",
          roomId: "r1",
          userId: "u2",
          displayName: "Meklit",
          body: "Hello",
          createdAt: "2026-11-29T00:00:00.000Z",
        },
      }),
    );
    expect(message.type).toBe("message");
    if (message.type === "message") {
      expect(message.message.body).toBe("Hello");
      expect(message.message.authorName).toBe("Meklit");
    }
  });
  it("parses a presence event and a heartbeat", () => {
    const presence = parseRoomEvent(
      JSON.stringify({
        id: 3,
        type: "presence",
        data: {
          roomId: "r1",
          members: [{ userId: "u2", displayName: "Meklit", online: true }],
        },
      }),
    );
    expect(presence.type).toBe("presence");
    if (presence.type === "presence") {
      expect(presence.members[0]?.name).toBe("Meklit");
      expect(presence.members[0]?.online).toBe(true);
    }
    expect(parseRoomEvent(JSON.stringify({ id: 4, type: "heartbeat", data: null })).type).toBe(
      "heartbeat",
    );
  });
  it("parses an SSE snapshot into timer + presence + messages", () => {
    const event = parseRoomEvent(
      JSON.stringify({
        type: "snapshot",
        data: {
          timer: {
            roomId: "r1",
            state: "FOCUS",
            remainingSeconds: 1200,
            durationMinutes: 25,
            cycle: 1,
            endsAt: "2026-11-29T01:00:00.000Z",
            paused: false,
            updatedAt: "2026-11-29T00:00:00.000Z",
          },
          presence: {
            roomId: "r1",
            members: [{ userId: "u2", displayName: "Meklit", online: true }],
          },
          messages: [
            {
              id: "msg1",
              roomId: "r1",
              userId: "u2",
              displayName: "Meklit",
              body: "snapshot hello",
              createdAt: "2026-11-29T00:00:00.000Z",
            },
          ],
        },
      }),
    );
    expect(event.type).toBe("snapshot");
    if (event.type === "snapshot") {
      expect(event.timer.state).toBe("FOCUS");
      expect(event.timer.remainingSeconds).toBe(1200);
      expect(event.members[0]?.name).toBe("Meklit");
      expect(event.members[0]?.online).toBe(true);
      expect(event.messages[0]?.body).toBe("snapshot hello");
    }
  });
  it("parses the landed wire shape: bare payload + SSE event type", () => {
    // The real routes send `event: timer` on the wire with a bare
    // RoomTimerPublic as the JSON — no `type` field inside it. Without
    // the SSE type the parser must NOT guess: it returns unknown.
    const wireTimer = JSON.stringify({
      roomId: "r1",
      state: "FOCUS",
      remainingSeconds: 1400,
      durationMinutes: 25,
      cycle: 1,
      endsAt: "2026-11-29T01:00:00.000Z",
      paused: false,
      updatedAt: "2026-11-29T00:00:00.000Z",
    });
    expect(parseRoomEvent(wireTimer).type).toBe("unknown");
    const timer = parseRoomEvent(wireTimer, "timer");
    expect(timer.type).toBe("timer");
    if (timer.type === "timer") {
      expect(timer.timer.state).toBe("FOCUS");
      expect(timer.timer.remainingSeconds).toBe(1400);
    }
    const message = parseRoomEvent(
      JSON.stringify({
        id: "msg1",
        roomId: "r1",
        userId: "u2",
        displayName: "Meklit",
        body: "wire hello",
        createdAt: "2026-11-29T00:00:00.000Z",
      }),
      "message",
    );
    expect(message.type).toBe("message");
    if (message.type === "message") expect(message.message.body).toBe("wire hello");
    const presence = parseRoomEvent(
      JSON.stringify({
        roomId: "r1",
        members: [{ userId: "u2", displayName: "Meklit", online: true }],
      }),
      "presence",
    );
    expect(presence.type).toBe("presence");
    const snapshot = parseRoomEvent(
      JSON.stringify({
        timer: {
          roomId: "r1",
          state: "IDLE",
          remainingSeconds: null,
          durationMinutes: null,
          cycle: 0,
          endsAt: null,
          paused: false,
          updatedAt: "2026-11-29T00:00:00.000Z",
        },
        presence: { roomId: "r1", members: [] },
        messages: [],
      }),
      "snapshot",
    );
    expect(snapshot.type).toBe("snapshot");
    expect(
      parseRoomEvent(JSON.stringify({ ts: "2026-11-29T00:00:00.000Z" }), "heartbeat").type,
    ).toBe("heartbeat");
  });
  it("returns unknown for bad JSON and unknown types", () => {
    expect(parseRoomEvent("not json").type).toBe("unknown");
    expect(parseRoomEvent(JSON.stringify({ type: "nope" })).type).toBe("unknown");
  });
});

describe("reconnectDelayMs", () => {
  it("backs off exponentially and caps at 30s", () => {
    expect(reconnectDelayMs(0)).toBe(1000);
    expect(reconnectDelayMs(1)).toBe(2000);
    expect(reconnectDelayMs(2)).toBe(4000);
    expect(reconnectDelayMs(10)).toBe(30000);
  });
});

describe("RoomsPage", () => {
  it("lists my rooms with the invite code for copying", async () => {
    renderRoomsPage();
    expect(await screen.findByText("Discrete Maths group")).toBeInTheDocument();
    expect(screen.getByText("ABCD-1234")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy invite code" })).toBeInTheDocument();
  });

  it("shows the empty state when there are no rooms", async () => {
    mockedList.mockResolvedValue([]);
    renderRoomsPage();
    expect(await screen.findByText(/not in any room yet/)).toBeInTheDocument();
  });

  it("creates a room with the typed name", async () => {
    mockedCreate.mockResolvedValue(sampleRoom({ id: "r2", name: "New room" }));
    renderRoomsPage();
    await screen.findByText("Discrete Maths group");
    fireEvent.change(screen.getByLabelText("Room name"), { target: { value: "New room" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(mockedCreate).toHaveBeenCalledWith("New room"));
  });

  it("joins a room with the typed invite code", async () => {
    mockedJoin.mockResolvedValue(sampleRoom());
    renderRoomsPage();
    await screen.findByText("Discrete Maths group");
    fireEvent.change(screen.getByLabelText("Invite code"), { target: { value: "ABCD-1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    await waitFor(() => expect(mockedJoin).toHaveBeenCalledWith("ABCD-1234"));
  });
});

describe("RoomPage", () => {
  it("renders the server timer state with remaining time from endsAt", async () => {
    renderRoomPage();
    expect(await screen.findByText("Discrete Maths group")).toBeInTheDocument();
    // FOCUS with ~25 minutes left: 24:xx or 25:00.
    expect(screen.getByText(/2[45]:[0-5][0-9]/)).toBeInTheDocument();
    expect(screen.getByText("Focus")).toBeInTheDocument();
  });

  it("shows host timer controls to the host and members with presence", async () => {
    renderRoomPage();
    expect(await screen.findByRole("button", { name: "Pause" })).toBeInTheDocument();
    expect(screen.getByText(/Nebiyu/)).toBeInTheDocument();
    expect(screen.getByText("Meklit")).toBeInTheDocument();
    expect(screen.getByText("Host")).toBeInTheDocument();
  });

  it("shows the character counter and sends a message", async () => {
    const sent: RoomMessage = {
      id: "msg1",
      roomId: "r1",
      userId: "u1",
      authorName: "Nebiyu",
      body: "hello",
      createdAt: "2026-11-29T00:00:00.000Z",
    };
    mockedSend.mockResolvedValue(sent);
    renderRoomPage();
    await screen.findByText("Discrete Maths group");
    const box = screen.getByPlaceholderText("Write a message…");
    fireEvent.change(box, { target: { value: "hello" } });
    expect(screen.getByText("5 / 500")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(mockedSend).toHaveBeenCalledWith("r1", "hello"));
    expect(await screen.findByText("hello")).toBeInTheDocument();
  });

  it("shows the rate-limit error honestly on a 429", async () => {
    mockedSend.mockRejectedValue(new ApiError(429, "Too many requests"));
    renderRoomPage();
    await screen.findByText("Discrete Maths group");
    fireEvent.change(screen.getByPlaceholderText("Write a message…"), {
      target: { value: "spam" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText(/sending messages too fast/)).toBeInTheDocument();
  });

  it("appends a message arriving over SSE", async () => {
    renderRoomPage();
    await screen.findByText("Discrete Maths group");
    const source = MockEventSource.instances[0];
    expect(source).toBeDefined();
    source?.open();
    expect(await screen.findByText("Live")).toBeInTheDocument();
    source?.emit(
      JSON.stringify({
        id: 5,
        type: "message",
        data: {
          id: "msg9",
          roomId: "r1",
          userId: "u2",
          displayName: "Meklit",
          body: "live hello",
          createdAt: "2026-11-29T00:00:00.000Z",
        },
      }),
    );
    expect(await screen.findByText("live hello")).toBeInTheDocument();
  });

  it("updates the timer from an SSE timer event", async () => {
    renderRoomPage();
    await screen.findByText("Discrete Maths group");
    const source = MockEventSource.instances[0];
    source?.open();
    source?.emit(
      JSON.stringify({
        id: 6,
        type: "timer",
        data: {
          roomId: "r1",
          state: "IDLE",
          remainingSeconds: null,
          durationMinutes: null,
          cycle: 0,
          endsAt: null,
          paused: false,
          updatedAt: "2026-11-29T00:00:00.000Z",
        },
      }),
    );
    expect(await screen.findByText("Idle")).toBeInTheDocument();
    expect(screen.getByText("--:--")).toBeInTheDocument();
  });

  it("shows the frozen remaining time while the timer is paused", async () => {
    renderRoomPage();
    await screen.findByText("Discrete Maths group");
    const source = MockEventSource.instances[0];
    source?.open();
    source?.emit(
      JSON.stringify({
        id: 7,
        type: "timer",
        data: {
          roomId: "r1",
          state: "FOCUS",
          remainingSeconds: 600,
          durationMinutes: 25,
          cycle: 1,
          endsAt: new Date(Date.now() + 25 * 60 * 1000).toISOString(),
          paused: true,
          updatedAt: "2026-11-29T00:00:00.000Z",
        },
      }),
    );
    expect(await screen.findByText("10:00")).toBeInTheDocument();
    expect(screen.getByText(/Paused/)).toBeInTheDocument();
  });

  it("shows a member as muted when a presence event carries mutedUntil", async () => {
    renderRoomPage();
    await screen.findByText("Discrete Maths group");
    const source = MockEventSource.instances[0];
    source?.open();
    source?.emit(
      JSON.stringify({
        id: 8,
        type: "presence",
        data: {
          roomId: "r1",
          members: [
            { userId: "u1", displayName: "Nebiyu", online: true, mutedUntil: null },
            {
              userId: "u2",
              displayName: "Meklit",
              online: true,
              mutedUntil: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
            },
          ],
        },
      }),
    );
    expect(await screen.findByText("Muted")).toBeInTheDocument();
  });

  it("applies the SSE snapshot timer + presence + messages", async () => {
    renderRoomPage();
    await screen.findByText("Discrete Maths group");
    const source = MockEventSource.instances[0];
    source?.open();
    source?.emit(
      JSON.stringify({
        type: "snapshot",
        data: {
          timer: {
            roomId: "r1",
            state: "BREAK",
            remainingSeconds: 300,
            durationMinutes: 5,
            cycle: 1,
            endsAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
            paused: false,
            updatedAt: "2026-11-29T00:00:00.000Z",
          },
          presence: {
            roomId: "r1",
            members: [
              { userId: "u1", displayName: "Nebiyu", online: true },
              { userId: "u2", displayName: "Meklit", online: true },
            ],
          },
          messages: [
            {
              id: "msg-snap",
              roomId: "r1",
              userId: "u2",
              displayName: "Meklit",
              body: "snapshot hello",
              createdAt: "2026-11-29T00:00:00.000Z",
            },
          ],
        },
      }),
    );
    expect(await screen.findByText("Break")).toBeInTheDocument();
    expect(screen.getByText(/04:[0-5][0-9]|05:00/)).toBeInTheDocument();
    expect(screen.getByText("snapshot hello")).toBeInTheDocument();
  });

  it("lists shared decks from the room decks endpoint", async () => {
    mockedListShared.mockResolvedValue({
      decks: [{ id: "d1", name: "Discrete Ch.1", userId: "u1", cardCount: 12 }],
      notes: [{ id: "n1", title: "Exam tips", userId: "u2" }],
    });
    renderRoomPage();
    expect(await screen.findByText("Discrete Ch.1")).toBeInTheDocument();
    expect(screen.getByText("Exam tips")).toBeInTheDocument();
    expect(screen.getByText("12 cards")).toBeInTheDocument();
    // Owner names resolve from the member list.
    expect(screen.getAllByText("Nebiyu").length).toBeGreaterThanOrEqual(1);
  });
});
