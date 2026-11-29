/**
 * Announcements API client. Mirrors lib/api.ts (same-origin base, session
 * cookie, x-csrf-token when present). Shapes match the Phase 3 contract.
 */
import { ApiError } from "../../lib/api";
import { config } from "../../config";
import type { AnnouncementInput, AnnouncementPublic } from "./types";

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1] ?? "") : null;
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; blob?: boolean } = {},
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
  if (options.blob === true) {
    if (!response.ok) {
      throw new ApiError(response.status, `Request failed with status ${response.status}`);
    }
    return (await response.blob()) as T;
  }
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

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function listAnnouncements(): Promise<AnnouncementPublic[]> {
  const data = await request<AnnouncementPublic[] | { announcements: AnnouncementPublic[] }>(
    "/announcements",
  );
  return Array.isArray(data) ? data : data.announcements;
}

export async function createAnnouncement(input: AnnouncementInput): Promise<AnnouncementPublic> {
  return request<AnnouncementPublic>("/announcements", { method: "POST", body: input });
}

export async function updateAnnouncement(
  id: string,
  input: Partial<AnnouncementInput>,
): Promise<AnnouncementPublic> {
  return request<AnnouncementPublic>(`/announcements/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: input,
  });
}

export async function deleteAnnouncement(id: string): Promise<void> {
  await request<void>(`/announcements/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function fetchAnnouncementText(id: string): Promise<string> {
  // The endpoint returns text/plain, not JSON, so it needs a raw-text
  // fetch rather than the JSON request helper above.
  const response = await fetch(`${config.apiBase}/announcements/${encodeURIComponent(id)}/text`, {
    credentials: "include",
  });
  if (!response.ok) {
    throw new ApiError(response.status, `Request failed with status ${response.status}`);
  }
  return response.text();
}

export async function downloadAnnouncementPng(id: string, filename: string): Promise<void> {
  const blob = await request<Blob>(`/announcements/${encodeURIComponent(id)}/png`, { blob: true });
  downloadBlob(blob, filename);
}

export async function downloadAnnouncementPdf(id: string, filename: string): Promise<void> {
  const blob = await request<Blob>(`/announcements/${encodeURIComponent(id)}/pdf`, { blob: true });
  downloadBlob(blob, filename);
}

export interface DraftAnnouncementInput {
  announcementId?: string;
  title: string;
  body: string;
  /** A single block of facts text (the API schema takes a string, not a list). */
  facts?: string;
  tone: "formal" | "friendly" | "urgent";
  language: "en" | "am";
}

export interface AiDraftResult {
  draft: string;
  language: "en" | "am";
  tone: "formal" | "friendly" | "urgent";
}

/** Phase 4: POST /api/v1/ai/draft-announcement. Throws ApiError(503) when AI is not configured. */
export async function draftAnnouncement(input: DraftAnnouncementInput): Promise<AiDraftResult> {
  return request<AiDraftResult>("/ai/draft-announcement", { method: "POST", body: input });
}
