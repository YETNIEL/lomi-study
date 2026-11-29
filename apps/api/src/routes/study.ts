/**
 * Flashcard / note routes (Phase 3), mounted under /api/v1.
 * All require auth and are owner-only (via deck ownership for cards).
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { cardSchema, deckSchema, importSchema, noteSchema, reviewSchema } from "@lomi-study/shared";
import { unauthenticated } from "../errors.js";
import { requireAuth } from "../plugins/auth.js";
import { writeAuditLog } from "../services/audit.js";
import {
  createCard,
  createDeck,
  createNote,
  deleteCard,
  deleteDeck,
  deleteNote,
  exportCards,
  getDeckPublic,
  getOwnedCard,
  getOwnedNote,
  importCards,
  listDeckCards,
  listDecks,
  listDueCards,
  listNotes,
  reviewCard,
  toCardPublic,
  toNotePublic,
  updateCard,
  updateDeck,
  updateNote,
} from "../services/study.js";
import { parseBody, parseParams, parseQuery } from "./helpers.js";

const idParamsSchema = z.object({ id: z.string().trim().min(1).max(64) });
const deckIdParamsSchema = z.object({ deckId: z.string().trim().min(1).max(64) });

const dueQuerySchema = z.object({
  deckId: z.string().trim().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const notesQuerySchema = z.object({
  search: z.string().trim().min(1).max(200).optional(),
  tag: z.string().trim().min(1).max(40).optional(),
});

const exportQuerySchema = z.object({
  format: z.enum(["csv", "json"]).default("json"),
  deckId: z.string().trim().min(1).max(64).optional(),
});

function requireUserId(request: { user?: { id: string } }): string {
  const userId = request.user?.id;
  if (!userId) throw unauthenticated();
  return userId;
}

export async function studyRoutes(fastify: FastifyInstance): Promise<void> {
  // Decks
  fastify.get("/decks", { preHandler: [requireAuth] }, async (request) => {
    const decks = await listDecks(fastify.db, requireUserId(request));
    return { decks, total: decks.length };
  });

  fastify.post("/decks", { preHandler: [requireAuth] }, async (request, reply) => {
    const input = parseBody(deckSchema, request.body);
    const deck = await createDeck(fastify.db, requireUserId(request), input);
    await writeAuditLog(fastify.db, {
      actorId: request.user?.id ?? null,
      action: "deck.create",
      entityType: "Deck",
      entityId: deck.id,
      detail: { name: deck.name },
    });
    reply.status(201);
    return deck;
  });

  fastify.get("/decks/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    return getDeckPublic(fastify.db, requireUserId(request), params.id);
  });

  fastify.put("/decks/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    const input = parseBody(deckSchema, request.body);
    return updateDeck(fastify.db, requireUserId(request), params.id, input);
  });

  fastify.delete("/decks/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    await deleteDeck(fastify.db, requireUserId(request), params.id);
    return { ok: true };
  });

  // Cards within a deck
  fastify.get("/decks/:deckId/cards", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(deckIdParamsSchema, request.params);
    const cards = await listDeckCards(fastify.db, requireUserId(request), params.deckId);
    return { cards, total: cards.length };
  });

  fastify.post("/decks/:deckId/cards", { preHandler: [requireAuth] }, async (request, reply) => {
    const params = parseParams(deckIdParamsSchema, request.params);
    const input = parseBody(cardSchema, request.body);
    const card = await createCard(fastify.db, requireUserId(request), params.deckId, input);
    reply.status(201);
    return card;
  });

  // Single cards
  fastify.get("/cards/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    return toCardPublic(await getOwnedCard(fastify.db, requireUserId(request), params.id));
  });

  fastify.put("/cards/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    const input = parseBody(cardSchema, request.body);
    return updateCard(fastify.db, requireUserId(request), params.id, input);
  });

  fastify.delete("/cards/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    await deleteCard(fastify.db, requireUserId(request), params.id);
    return { ok: true };
  });

  fastify.post("/cards/:id/review", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    const input = parseBody(reviewSchema, request.body);
    const result = await reviewCard(fastify.db, requireUserId(request), params.id, input.quality);
    await writeAuditLog(fastify.db, {
      actorId: request.user?.id ?? null,
      action: "card.review",
      entityType: "Card",
      entityId: params.id,
      detail: { quality: input.quality, intervalDays: result.intervalDays },
    });
    return result;
  });

  fastify.get("/cards/due", { preHandler: [requireAuth] }, async (request) => {
    const query = parseQuery(dueQuerySchema, request.query);
    const cards = await listDueCards(fastify.db, requireUserId(request), query.deckId, query.limit);
    return { cards, total: cards.length };
  });

  // Notes
  fastify.get("/notes", { preHandler: [requireAuth] }, async (request) => {
    const query = parseQuery(notesQuerySchema, request.query);
    const notes = await listNotes(fastify.db, requireUserId(request), query.search, query.tag);
    return { notes, total: notes.length };
  });

  fastify.post("/notes", { preHandler: [requireAuth] }, async (request, reply) => {
    const input = parseBody(noteSchema, request.body);
    const note = await createNote(fastify.db, requireUserId(request), input);
    reply.status(201);
    return note;
  });

  fastify.get("/notes/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    return toNotePublic(await getOwnedNote(fastify.db, requireUserId(request), params.id));
  });

  fastify.put("/notes/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    const input = parseBody(noteSchema, request.body);
    return updateNote(fastify.db, requireUserId(request), params.id, input);
  });

  fastify.delete("/notes/:id", { preHandler: [requireAuth] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    await deleteNote(fastify.db, requireUserId(request), params.id);
    return { ok: true };
  });

  // Import / export
  fastify.post("/import", { preHandler: [requireAuth] }, async (request) => {
    const input = parseBody(importSchema, request.body);
    return importCards(
      fastify.db,
      requireUserId(request),
      input.format,
      input.deckId,
      input.payload,
    );
  });

  fastify.get("/export", { preHandler: [requireAuth] }, async (request, reply) => {
    const query = parseQuery(exportQuerySchema, request.query);
    const result = await exportCards(
      fastify.db,
      requireUserId(request),
      query.format,
      query.deckId,
    );
    reply
      .header("Content-Type", result.contentType)
      .header("Content-Disposition", `attachment; filename="${result.filename}"`);
    return reply.send(result.body);
  });
}
