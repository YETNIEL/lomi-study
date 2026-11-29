/**
 * Local Dexie database (offline store + sync queue).
 *
 * Phase 1: `syncQueue` + `enqueueSync()` skeleton.
 * Phase 2: focus sessions queued through the same queue.
 * Phase 3: offline-first tables for GPA courses, decks, cards and notes,
 * plus a real `processSyncQueue()` that pushes queued operations to
 * POST /api/v1/sync/push and `pullSyncChanges()` that applies
 * GET /api/v1/sync/pull. Sync is last-write-wins on the server: when the
 * server reports a conflict for an item, the queued local change is kept
 * in the queue (with a bumped attempt count) and the server version is
 * kept locally — the UI surfaces which items came from the server via
 * the conflicts list returned here.
 */
import Dexie, { type Table } from "dexie";
import { pullSync, pushSync } from "../features/flashcards/flashcardsApi";
import type { CardPublic, DeckPublic, NotePublic } from "../features/flashcards/types";
import type { GpaCoursePublic } from "../features/gpa/types";

export type SyncOperation = "create" | "update" | "delete";

export interface SyncQueueEntry {
  id?: number;
  entityType: string;
  entityId: string;
  operation: SyncOperation;
  payload: Record<string, unknown>;
  createdAt: number;
  attempts: number;
}

export interface MetaEntry {
  key: string;
  value: string;
}

export interface LocalGpaCourse extends GpaCoursePublic {
  pendingSync: boolean;
}

export interface LocalDeck extends DeckPublic {
  pendingSync: boolean;
}

export interface LocalCard extends CardPublic {
  pendingSync: boolean;
}

export interface LocalNote extends NotePublic {
  pendingSync: boolean;
}

const LAST_SYNC_KEY = "lastSyncAt";
const CONFLICTS_KEY = "syncConflicts";

export class LomiStudyDatabase extends Dexie {
  syncQueue!: Table<SyncQueueEntry, number>;
  meta!: Table<MetaEntry, string>;
  gpaCourses!: Table<LocalGpaCourse, string>;
  decks!: Table<LocalDeck, string>;
  cards!: Table<LocalCard, string>;
  notes!: Table<LocalNote, string>;

  constructor() {
    super("lomi-study");
    this.version(1).stores({
      syncQueue: "++id, entityType, entityId, operation, createdAt",
      meta: "key",
    });
    this.version(2).stores({
      syncQueue: "++id, entityType, entityId, operation, createdAt",
      meta: "key",
      gpaCourses: "id, semester, updatedAt",
      decks: "id, updatedAt",
      cards: "id, deckId, dueAt, updatedAt",
      notes: "id, deckId, updatedAt",
    });
  }
}

export const db = new LomiStudyDatabase();

/** Queue a mutation for later sync (Phase 3). Returns the queue row id. */
export async function enqueueSync(
  entry: Omit<SyncQueueEntry, "id" | "createdAt" | "attempts">,
): Promise<number> {
  return db.syncQueue.add({
    ...entry,
    createdAt: Date.now(),
    attempts: 0,
  });
}

export async function pendingSyncCount(): Promise<number> {
  return db.syncQueue.count();
}

export async function getStoredConflicts(): Promise<string[]> {
  const entry = await db.meta.get(CONFLICTS_KEY);
  if (!entry) return [];
  try {
    const parsed: unknown = JSON.parse(entry.value);
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
}

/**
 * Push every queued operation to the server. Applied entries are removed
 * from the queue; conflicting entries stay queued with a bumped attempt
 * count and their client ids are stored under meta `syncConflicts` so
 * the UI can say which items were kept from the server. Nothing is
 * dropped silently: a failed push leaves the whole queue intact.
 */
export async function processSyncQueue(): Promise<{
  pending: number;
  processed: number;
  conflicts: string[];
}> {
  const entries = await db.syncQueue.toArray();
  if (entries.length === 0) {
    return { pending: 0, processed: 0, conflicts: await getStoredConflicts() };
  }
  const result = await pushSync(
    entries.map((entry) => ({
      entityType: entry.entityType,
      clientId: entry.entityId,
      data: entry.payload,
      updatedAt: new Date(entry.createdAt).toISOString(),
      deleted: entry.operation === "delete" ? true : undefined,
    })),
  );
  const applied = new Set(result.applied);
  const conflictIds = result.conflicts.map((conflict) => conflict.clientId);
  for (const entry of entries) {
    if (entry.id === undefined) continue;
    if (applied.has(entry.entityId)) {
      await db.syncQueue.delete(entry.id);
    }
  }
  for (const entry of entries) {
    if (entry.id === undefined) continue;
    if (conflictIds.includes(entry.entityId)) {
      await db.syncQueue.update(entry.id, { attempts: entry.attempts + 1 });
    }
  }
  await db.meta.put({ key: CONFLICTS_KEY, value: JSON.stringify(conflictIds) });
  const pending = await db.syncQueue.count();
  return { pending, processed: applied.size, conflicts: conflictIds };
}

/**
 * Pull server changes since the last successful pull and apply them
 * locally (server wins). Returns how many changes were applied.
 */
export async function pullSyncChanges(): Promise<{ applied: number }> {
  const last = await db.meta.get(LAST_SYNC_KEY);
  const since = last?.value ?? new Date(0).toISOString();
  const result = await pullSync(since);
  let applied = 0;
  for (const change of result.changes) {
    const data = change.data as Record<string, unknown>;
    const id = typeof data.id === "string" ? data.id : change.clientId;
    const table =
      change.entityType === "course"
        ? db.gpaCourses
        : change.entityType === "deck"
          ? db.decks
          : change.entityType === "card"
            ? db.cards
            : change.entityType === "note"
              ? db.notes
              : null;
    if (!table) continue;
    if (change.deleted === true) {
      await table.delete(id);
    } else {
      await table.put({ ...(data as object), id, pendingSync: false } as never);
    }
    applied += 1;
  }
  await db.meta.put({ key: LAST_SYNC_KEY, value: result.since });
  return { applied };
}

/** Push then pull; used when the browser comes back online. */
export async function syncNow(): Promise<{
  pending: number;
  processed: number;
  conflicts: string[];
  pulled: number;
}> {
  const pushed = await processSyncQueue();
  const pulled = await pullSyncChanges();
  return { ...pushed, pulled: pulled.applied };
}
