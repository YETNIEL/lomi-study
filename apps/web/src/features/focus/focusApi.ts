/**
 * Focus API client.
 *
 * Lives in the focus feature (rather than lib/api.ts, which the API worker
 * owns in parallel) so the web half of Phase 2 stays self-contained. It
 * mirrors lib/api.ts exactly: same-origin base from config.apiBase,
 * credentials "include" (httpOnly session cookie), and the x-csrf-token
 * header when a lomi_csrf cookie exists.
 */
import { ApiError } from "../../lib/api";
import { config } from "../../config";
import type {
  FocusGroup,
  FocusSession,
  FocusSettings,
  LeaderboardResponse,
  MyFocusGroupsResponse,
  MyFocusSessionsResponse,
  StreakInfo,
} from "./types";

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1] ?? "") : null;
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (method !== "GET" && method !== "HEAD") {
    const csrf = readCookie("lomi_csrf");
    if (csrf) {
      headers["x-csrf-token"] = csrf;
    }
  }
  const response = await fetch(`${config.apiBase}${path}`, {
    method,
    headers,
    credentials: "include",
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  const data: unknown = text.length > 0 ? (JSON.parse(text) as unknown) : null;
  if (!response.ok) {
    const message =
      data !== null &&
      typeof data === "object" &&
      "message" in data &&
      typeof data.message === "string"
        ? data.message
        : `Request failed with status ${response.status}`;
    throw new ApiError(response.status, message, data);
  }
  return data as T;
}

export async function startSession(input: {
  kind: "FOCUS" | "SHORT_BREAK" | "LONG_BREAK";
  taskLabel?: string;
  plannedMinutes: number;
}): Promise<FocusSession> {
  return request<FocusSession>("/focus/sessions/start", { method: "POST", body: input });
}

export async function pauseSession(id: string): Promise<FocusSession> {
  return request<FocusSession>(`/focus/sessions/${encodeURIComponent(id)}/pause`, {
    method: "POST",
  });
}

export async function resumeSession(id: string): Promise<FocusSession> {
  return request<FocusSession>(`/focus/sessions/${encodeURIComponent(id)}/resume`, {
    method: "POST",
  });
}

export async function abandonSession(id: string): Promise<FocusSession> {
  return request<FocusSession>(`/focus/sessions/${encodeURIComponent(id)}/abandon`, {
    method: "POST",
  });
}

export async function completeSession(id: string, endedAt: string): Promise<FocusSession> {
  return request<FocusSession>(`/focus/sessions/${encodeURIComponent(id)}/complete`, {
    method: "POST",
    body: { endedAt },
  });
}

export async function listMySessions(limit = 20): Promise<FocusSession[]> {
  const data = await request<MyFocusSessionsResponse>(`/focus/sessions/me?limit=${limit}`);
  return data.sessions;
}

export async function fetchStreak(): Promise<StreakInfo> {
  return request<StreakInfo>("/focus/streak/me");
}

export async function fetchLeaderboard(
  period: "weekly" | "all_time",
  groupId?: string,
): Promise<LeaderboardResponse> {
  const query = new URLSearchParams({ period });
  if (groupId) query.set("groupId", groupId);
  return request<LeaderboardResponse>(`/focus/leaderboard?${query.toString()}`);
}

export async function fetchSettings(): Promise<FocusSettings> {
  return request<FocusSettings>("/focus/settings");
}

export async function updateSettings(input: FocusSettings): Promise<FocusSettings> {
  return request<FocusSettings>("/focus/settings", { method: "PUT", body: input });
}

export async function updateProfile(input: {
  displayName?: string;
  optIn: boolean;
  anonymous: boolean;
}): Promise<void> {
  await request<void>("/focus/profile", { method: "PUT", body: input });
}

export async function listMyGroups(): Promise<FocusGroup[]> {
  const data = await request<MyFocusGroupsResponse>("/focus/groups/me");
  return data.groups;
}

export async function createGroup(input: {
  name: string;
  type: "CLASS" | "DORM" | "CLUB";
}): Promise<FocusGroup> {
  return request<FocusGroup>("/focus/groups", { method: "POST", body: input });
}

export async function joinGroup(inviteCode: string): Promise<FocusGroup> {
  return request<FocusGroup>("/focus/groups/join", { method: "POST", body: { inviteCode } });
}

export async function leaveGroup(id: string): Promise<void> {
  await request<void>(`/focus/groups/${encodeURIComponent(id)}/leave`, { method: "POST" });
}
