/**
 * Flashcards, notes and import/export service (Phase 3).
 *
 * Ownership is always via the deck (cards) or the user (decks, notes).
 * A missing row and another user's row both answer 404, so ids cannot be
 * probed. Deleting a deck deletes its cards (Prisma cascade) and leaves a
 * sync tombstone per syncable clientId.
 */
import { sm2Review } from "@lomi-study/shared";
import type { Card, Deck, Note, PrismaClient } from "@prisma/client";
import { notFound } from "../errors.js";
import type { CardPublic, DeckPublic, NotePublic, ReviewResult } from "@lomi-study/shared";

export function toDeckPublic(deck: Deck, cardCount: number): DeckPublic {
  return {
    id: deck.id,
    userId: deck.userId,
    name: deck.name,
    description: deck.description,
    tags: [...deck.tags],
    cardCount,
    clientId: deck.clientId,
    createdAt: deck.createdAt.toISOString(),
    updatedAt: deck.updatedAt.toISOString(),
  };
}

export function toCardPublic(card: Card): CardPublic {
  return {
    id: card.id,
    deckId: card.deckId,
    front: card.front,
    back: card.back,
    imageUrl: card.imageUrl,
    tags: [...card.tags],
    easeFactor: card.easeFactor,
    intervalDays: card.intervalDays,
    repetitions: card.repetitions,
    dueAt: card.dueAt.toISOString(),
    clientId: card.clientId,
    createdAt: card.createdAt.toISOString(),
    updatedAt: card.updatedAt.toISOString(),
  };
}

export function toNotePublic(note: Note): NotePublic {
  return {
    id: note.id,
    userId: note.userId,
    title: note.title,
    bodyMarkdown: note.bodyMarkdown,
    tags: [...note.tags],
    deckId: note.deckId,
    clientId: note.clientId,
    createdAt: note.createdAt.toISOString(),
    updatedAt: note.updatedAt.toISOString(),
  };
}

async function writeTombstone(
  tx: {
    syncTombstone: PrismaClient["syncTombstone"];
  },
  userId: string,
  entityType: string,
  clientId: string | null | undefined,
): Promise<void> {
  if (!clientId) return;
  await tx.syncTombstone.upsert({
    where: { userId_entityType_clientId: { userId, entityType, clientId } },
    create: { userId, entityType, clientId },
    update: { deletedAt: new Date() },
  });
}

// ---------------------------------------------------------------------------
// Decks
// ---------------------------------------------------------------------------

export interface DeckInput {
  name: string;
  description?: string;
  tags: string[];
  clientId?: string;
}

export async function listDecks(db: PrismaClient, userId: string): Promise<DeckPublic[]> {
  const decks = await db.deck.findMany({
    where: { userId },
    include: { _count: { select: { cards: true } } },
    orderBy: { updatedAt: "desc" },
  });
  return decks.map((deck) => toDeckPublic(deck, deck._count.cards));
}

export async function createDeck(
  db: PrismaClient,
  userId: string,
  input: DeckInput,
): Promise<DeckPublic> {
  const deck = await db.deck.create({
    data: {
      userId,
      name: input.name,
      description: input.description ?? null,
      tags: input.tags,
      clientId: input.clientId ?? null,
    },
  });
  return toDeckPublic(deck, 0);
}

export async function getOwnedDeck(
  db: PrismaClient,
  userId: string,
  deckId: string,
): Promise<Deck> {
  const deck = await db.deck.findFirst({ where: { id: deckId, userId } });
  if (!deck) throw notFound(`No deck with id "${deckId}".`);
  return deck;
}

export async function getDeckPublic(
  db: PrismaClient,
  userId: string,
  deckId: string,
): Promise<DeckPublic> {
  const deck = await getOwnedDeck(db, userId, deckId);
  const cardCount = await db.card.count({ where: { deckId: deck.id } });
  return toDeckPublic(deck, cardCount);
}

export async function updateDeck(
  db: PrismaClient,
  userId: string,
  deckId: string,
  input: DeckInput,
): Promise<DeckPublic> {
  const deck = await getOwnedDeck(db, userId, deckId);
  const updated = await db.deck.update({
    where: { id: deck.id },
    data: {
      name: input.name,
      description: input.description ?? null,
      tags: input.tags,
      ...(input.clientId !== undefined ? { clientId: input.clientId } : {}),
    },
  });
  const cardCount = await db.card.count({ where: { deckId: deck.id } });
  return toDeckPublic(updated, cardCount);
}

export async function deleteDeck(db: PrismaClient, userId: string, deckId: string): Promise<void> {
  const deck = await getOwnedDeck(db, userId, deckId);
  const cards = await db.card.findMany({
    where: { deckId: deck.id },
    select: { clientId: true },
  });
  await db.$transaction(async (tx) => {
    await writeTombstone(tx, userId, "deck", deck.clientId);
    for (const card of cards) {
      await writeTombstone(tx, userId, "card", card.clientId);
    }
    await tx.deck.delete({ where: { id: deck.id } });
  });
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

export interface CardInput {
  front: string;
  back: string;
  imageUrl?: string;
  tags: string[];
  clientId?: string;
}

export async function listDeckCards(
  db: PrismaClient,
  userId: string,
  deckId: string,
): Promise<CardPublic[]> {
  const deck = await getOwnedDeck(db, userId, deckId);
  const cards = await db.card.findMany({
    where: { deckId: deck.id },
    orderBy: { createdAt: "asc" },
  });
  return cards.map(toCardPublic);
}

export async function createCard(
  db: PrismaClient,
  userId: string,
  deckId: string,
  input: CardInput,
): Promise<CardPublic> {
  const deck = await getOwnedDeck(db, userId, deckId);
  const card = await db.card.create({
    data: {
      deckId: deck.id,
      front: input.front,
      back: input.back,
      imageUrl: input.imageUrl ?? null,
      tags: input.tags,
      clientId: input.clientId ?? null,
    },
  });
  return toCardPublic(card);
}

export async function getOwnedCard(
  db: PrismaClient,
  userId: string,
  cardId: string,
): Promise<Card> {
  const card = await db.card.findFirst({
    where: { id: cardId, deck: { userId } },
  });
  if (!card) throw notFound(`No card with id "${cardId}".`);
  return card;
}

export async function updateCard(
  db: PrismaClient,
  userId: string,
  cardId: string,
  input: CardInput,
): Promise<CardPublic> {
  const card = await getOwnedCard(db, userId, cardId);
  const updated = await db.card.update({
    where: { id: card.id },
    data: {
      front: input.front,
      back: input.back,
      imageUrl: input.imageUrl ?? null,
      tags: input.tags,
      ...(input.clientId !== undefined ? { clientId: input.clientId } : {}),
    },
  });
  return toCardPublic(updated);
}

export async function deleteCard(db: PrismaClient, userId: string, cardId: string): Promise<void> {
  const card = await getOwnedCard(db, userId, cardId);
  await db.$transaction(async (tx) => {
    await writeTombstone(tx, userId, "card", card.clientId);
    await tx.card.delete({ where: { id: card.id } });
  });
}

export async function reviewCard(
  db: PrismaClient,
  userId: string,
  cardId: string,
  quality: number,
): Promise<ReviewResult> {
  const card = await getOwnedCard(db, userId, cardId);
  const next = sm2Review(quality, card.easeFactor, card.intervalDays, card.repetitions);
  const dueAt = new Date(Date.now() + next.dueInDays * 24 * 60 * 60 * 1000);
  const updated = await db.$transaction(async (tx) => {
    const row = await tx.card.update({
      where: { id: card.id },
      data: {
        easeFactor: next.easeFactor,
        intervalDays: next.intervalDays,
        repetitions: next.repetitions,
        dueAt,
      },
    });
    await tx.reviewLog.create({
      data: {
        cardId: card.id,
        userId,
        quality,
        intervalDays: next.intervalDays,
        easeFactor: next.easeFactor,
        repetitions: next.repetitions,
      },
    });
    return row;
  });
  return {
    card: toCardPublic(updated),
    nextDueAt: dueAt.toISOString(),
    intervalDays: next.intervalDays,
    easeFactor: next.easeFactor,
    repetitions: next.repetitions,
  };
}

export async function listDueCards(
  db: PrismaClient,
  userId: string,
  deckId: string | undefined,
  limit: number,
): Promise<CardPublic[]> {
  const where: { deck: { userId: string; id?: string }; dueAt: { lte: Date } } = {
    deck: { userId },
    dueAt: { lte: new Date() },
  };
  if (deckId) {
    await getOwnedDeck(db, userId, deckId);
    where.deck.id = deckId;
  }
  const cards = await db.card.findMany({
    where,
    orderBy: { dueAt: "asc" },
    take: limit,
  });
  return cards.map(toCardPublic);
}

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

export interface NoteInput {
  title: string;
  bodyMarkdown: string;
  tags: string[];
  deckId?: string;
  clientId?: string;
}

export async function listNotes(
  db: PrismaClient,
  userId: string,
  search?: string,
  tag?: string,
): Promise<NotePublic[]> {
  const where: {
    userId: string;
    tags?: { has: string };
    OR?: Array<Record<string, unknown>>;
  } = { userId };
  if (tag) where.tags = { has: tag };
  if (search) {
    where.OR = [
      { title: { contains: search, mode: "insensitive" } },
      { bodyMarkdown: { contains: search, mode: "insensitive" } },
      { tags: { has: search } },
    ];
  }
  const notes = await db.note.findMany({ where, orderBy: { updatedAt: "desc" } });
  return notes.map(toNotePublic);
}

export async function createNote(
  db: PrismaClient,
  userId: string,
  input: NoteInput,
): Promise<NotePublic> {
  if (input.deckId) await getOwnedDeck(db, userId, input.deckId);
  const note = await db.note.create({
    data: {
      userId,
      title: input.title,
      bodyMarkdown: input.bodyMarkdown,
      tags: input.tags,
      deckId: input.deckId ?? null,
      clientId: input.clientId ?? null,
    },
  });
  return toNotePublic(note);
}

export async function getOwnedNote(
  db: PrismaClient,
  userId: string,
  noteId: string,
): Promise<Note> {
  const note = await db.note.findFirst({ where: { id: noteId, userId } });
  if (!note) throw notFound(`No note with id "${noteId}".`);
  return note;
}

export async function updateNote(
  db: PrismaClient,
  userId: string,
  noteId: string,
  input: NoteInput,
): Promise<NotePublic> {
  const note = await getOwnedNote(db, userId, noteId);
  if (input.deckId) await getOwnedDeck(db, userId, input.deckId);
  const updated = await db.note.update({
    where: { id: note.id },
    data: {
      title: input.title,
      bodyMarkdown: input.bodyMarkdown,
      tags: input.tags,
      deckId: input.deckId ?? null,
      ...(input.clientId !== undefined ? { clientId: input.clientId } : {}),
    },
  });
  return toNotePublic(updated);
}

export async function deleteNote(db: PrismaClient, userId: string, noteId: string): Promise<void> {
  const note = await getOwnedNote(db, userId, noteId);
  await db.$transaction(async (tx) => {
    await writeTombstone(tx, userId, "note", note.clientId);
    await tx.note.delete({ where: { id: note.id } });
  });
}

// ---------------------------------------------------------------------------
// Import / export
// ---------------------------------------------------------------------------

export interface ImportRow {
  front: string;
  back: string;
  tags: string[];
}

export interface ImportResult {
  imported: number;
  skipped: number;
  errors: Array<{ row: number; message: string }>;
}

/** Minimal CSV parser: handles quoted fields, embedded commas and newlines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldStarted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] as string;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"' && !fieldStarted && field === "") {
      inQuotes = true;
      fieldStarted = true;
      continue;
    }
    if (ch === ",") {
      row.push(field);
      field = "";
      fieldStarted = false;
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      fieldStarted = false;
      continue;
    }
    field += ch;
    fieldStarted = true;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && (r[0] ?? "").trim() === ""));
}

function parseImportRows(format: "csv" | "json", payload: string): ImportRow[] {
  if (format === "json") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload) as unknown;
    } catch {
      throw new Error("Payload is not valid JSON.");
    }
    if (!Array.isArray(parsed)) throw new Error("JSON payload must be an array of cards.");
    return parsed.map((entry, index) => {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
        throw new Error(`Row ${index + 1} is not an object.`);
      }
      const record = entry as Record<string, unknown>;
      const tags = record.tags;
      return {
        front: typeof record.front === "string" ? record.front : "",
        back: typeof record.back === "string" ? record.back : "",
        tags: Array.isArray(tags) ? tags.filter((t): t is string => typeof t === "string") : [],
      };
    });
  }
  const rows = parseCsv(payload);
  if (rows.length === 0) return [];
  const header = rows[0] ?? [];
  const hasHeader =
    (header[0] ?? "").trim().toLowerCase() === "front" &&
    (header[1] ?? "").trim().toLowerCase() === "back";
  const dataRows = hasHeader ? rows.slice(1) : rows;
  return dataRows.map((row) => ({
    front: row[0] ?? "",
    back: row[1] ?? "",
    tags: (row[2] ?? "")
      .split(";")
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0),
  }));
}

export async function importCards(
  db: PrismaClient,
  userId: string,
  format: "csv" | "json",
  deckId: string | undefined,
  payload: string,
): Promise<ImportResult> {
  const deck = deckId ? await getOwnedDeck(db, userId, deckId) : null;
  let rows: ImportRow[];
  try {
    rows = parseImportRows(format, payload);
  } catch (error) {
    return {
      imported: 0,
      skipped: 0,
      errors: [{ row: 0, message: error instanceof Error ? error.message : "Invalid payload." }],
    };
  }
  if (rows.length > 500) {
    return {
      imported: 0,
      skipped: rows.length,
      errors: [{ row: 0, message: "Import is limited to 500 rows per call." }],
    };
  }
  let targetDeck = deck;
  if (!targetDeck) {
    targetDeck = await db.deck.create({
      data: { userId, name: "Imported cards", description: null, tags: [] },
    });
  }
  const errors: Array<{ row: number; message: string }> = [];
  let imported = 0;
  let skipped = 0;
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index] as ImportRow;
    if (!row.front.trim() || !row.back.trim()) {
      skipped += 1;
      errors.push({ row: index + 1, message: "front and back are required." });
      continue;
    }
    if (row.front.length > 2000 || row.back.length > 4000) {
      skipped += 1;
      errors.push({ row: index + 1, message: "front or back exceeds the length limit." });
      continue;
    }
    await db.card.create({
      data: {
        deckId: (targetDeck as Deck).id,
        front: row.front.trim(),
        back: row.back.trim(),
        tags: row.tags.slice(0, 30),
      },
    });
    imported += 1;
  }
  return { imported, skipped, errors };
}

function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export async function exportCards(
  db: PrismaClient,
  userId: string,
  format: "csv" | "json",
  deckId: string | undefined,
): Promise<{ body: string; filename: string; contentType: string }> {
  let where: { deck: { userId: string; id?: string } } = { deck: { userId } };
  if (deckId) {
    await getOwnedDeck(db, userId, deckId);
    where = { deck: { userId, id: deckId } };
  }
  const cards = await db.card.findMany({ where, orderBy: { createdAt: "asc" } });
  if (format === "json") {
    return {
      body: JSON.stringify(
        cards.map((card) => ({
          front: card.front,
          back: card.back,
          tags: card.tags,
          clientId: card.clientId,
        })),
        null,
        2,
      ),
      filename: "cards.json",
      contentType: "application/json",
    };
  }
  const lines = ["front,back,tags"];
  for (const card of cards) {
    lines.push(
      [csvEscape(card.front), csvEscape(card.back), csvEscape(card.tags.join(";"))].join(","),
    );
  }
  return { body: lines.join("\n") + "\n", filename: "cards.csv", contentType: "text/csv" };
}
