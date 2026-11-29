/**
 * Flashcards / Notes API client. Mirrors lib/api.ts (same-origin base,
 * session cookie, x-csrf-token when present). Shapes match the contract.
 */
import { ApiError } from "../../lib/api";
import { config } from "../../config";
import type {
  CardInput,
  CardPublic,
  DeckInput,
  DeckPublic,
  ImportResult,
  NoteInput,
  NotePublic,
  ReviewResult,
  SyncConflict,
} from "./types";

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

function asList<T>(
  data: T[] | { items: T[] } | { decks: T[] } | { cards: T[] } | { notes: T[] },
): T[] {
  if (Array.isArray(data)) return data;
  const record = data as { items?: T[]; decks?: T[]; cards?: T[]; notes?: T[] };
  return record.items ?? record.decks ?? record.cards ?? record.notes ?? [];
}

// --- Decks ---
export async function listDecks(): Promise<DeckPublic[]> {
  return asList(await request<DeckPublic[] | { decks: DeckPublic[] }>("/decks"));
}
export async function createDeck(input: DeckInput): Promise<DeckPublic> {
  return request<DeckPublic>("/decks", { method: "POST", body: input });
}
export async function updateDeck(id: string, input: Partial<DeckInput>): Promise<DeckPublic> {
  return request<DeckPublic>(`/decks/${encodeURIComponent(id)}`, { method: "PUT", body: input });
}
export async function deleteDeck(id: string): Promise<void> {
  await request<void>(`/decks/${encodeURIComponent(id)}`, { method: "DELETE" });
}

// --- Cards ---
export async function listCards(deckId: string): Promise<CardPublic[]> {
  return asList(
    await request<CardPublic[] | { cards: CardPublic[] }>(
      `/decks/${encodeURIComponent(deckId)}/cards`,
    ),
  );
}
export async function createCard(deckId: string, input: CardInput): Promise<CardPublic> {
  return request<CardPublic>(`/decks/${encodeURIComponent(deckId)}/cards`, {
    method: "POST",
    body: input,
  });
}
export async function updateCard(id: string, input: Partial<CardInput>): Promise<CardPublic> {
  return request<CardPublic>(`/cards/${encodeURIComponent(id)}`, { method: "PUT", body: input });
}
export async function deleteCard(id: string): Promise<void> {
  await request<void>(`/cards/${encodeURIComponent(id)}`, { method: "DELETE" });
}
export async function reviewCard(id: string, quality: number): Promise<ReviewResult> {
  return request<ReviewResult>(`/cards/${encodeURIComponent(id)}/review`, {
    method: "POST",
    body: { quality },
  });
}
export async function listDueCards(deckId?: string, limit = 50): Promise<CardPublic[]> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (deckId) query.set("deckId", deckId);
  const data = await request<CardPublic[] | { cards: CardPublic[] }>(
    `/cards/due?${query.toString()}`,
  );
  return asList(data);
}

// --- Notes ---
export async function listNotes(search?: string, tag?: string): Promise<NotePublic[]> {
  const query = new URLSearchParams();
  if (search) query.set("search", search);
  if (tag) query.set("tag", tag);
  const suffix = query.toString().length > 0 ? `?${query.toString()}` : "";
  return asList(await request<NotePublic[] | { notes: NotePublic[] }>(`/notes${suffix}`));
}
export async function createNote(input: NoteInput): Promise<NotePublic> {
  return request<NotePublic>("/notes", { method: "POST", body: input });
}
export async function updateNote(id: string, input: Partial<NoteInput>): Promise<NotePublic> {
  return request<NotePublic>(`/notes/${encodeURIComponent(id)}`, { method: "PUT", body: input });
}
export async function deleteNote(id: string): Promise<void> {
  await request<void>(`/notes/${encodeURIComponent(id)}`, { method: "DELETE" });
}

// --- Import / export ---
/**
 * The API returns import errors as objects ({row, message}) while the
 * brief's contract says string[]. Normalise both shapes to strings so
 * the UI can always render them.
 */
export function normalizeImportResult(data: unknown): ImportResult {
  const record = (data ?? {}) as { imported?: unknown; skipped?: unknown; errors?: unknown };
  const rawErrors = Array.isArray(record.errors) ? record.errors : [];
  const errors = rawErrors.map((entry) => {
    if (typeof entry === "string") return entry;
    if (entry !== null && typeof entry === "object") {
      const obj = entry as { row?: unknown; message?: unknown };
      const message = typeof obj.message === "string" ? obj.message : JSON.stringify(entry);
      return typeof obj.row === "number" ? `Row ${obj.row}: ${message}` : message;
    }
    return String(entry);
  });
  return {
    imported: typeof record.imported === "number" ? record.imported : 0,
    skipped: typeof record.skipped === "number" ? record.skipped : 0,
    errors,
  };
}

export async function importCards(input: {
  format: "csv" | "json";
  deckId?: string;
  payload: string;
}): Promise<ImportResult> {
  const data = await request<unknown>("/import", { method: "POST", body: input });
  return normalizeImportResult(data);
}
export async function exportCards(format: "csv" | "json", deckId?: string): Promise<void> {
  const query = new URLSearchParams({ format });
  if (deckId) query.set("deckId", deckId);
  const blob = await request<Blob>(`/export?${query.toString()}`, { blob: true });
  downloadBlob(blob, `flashcards.${format}`);
}

// --- Sync ---
export interface SyncPushResult {
  applied: string[];
  conflicts: SyncConflict[];
}
export async function pushSync(
  operations: Array<{
    entityType: string;
    clientId: string;
    data: Record<string, unknown>;
    updatedAt: string;
    deleted?: boolean;
  }>,
): Promise<SyncPushResult> {
  return request<SyncPushResult>("/sync/push", { method: "POST", body: { operations } });
}
export interface SyncPullResult {
  since: string;
  changes: Array<{
    entityType: string;
    clientId: string;
    data: Record<string, unknown>;
    updatedAt: string;
    deleted?: boolean;
  }>;
}
export async function pullSync(since: string): Promise<SyncPullResult> {
  return request<SyncPullResult>(`/sync/pull?since=${encodeURIComponent(since)}`);
}
