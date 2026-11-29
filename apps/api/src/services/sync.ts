/**
 * Offline sync (Phase 3): push applies client operations by clientId with
 * last-write-wins on updatedAt; pull returns changed rows since a timestamp
 * plus tombstones for deleted rows. Deletes are hard deletes with a
 * SyncTombstone row (pruned after 30 days) so other clients learn of them.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { cardSchema, deckSchema, gpaCourseSchema, noteSchema } from "@lomi-study/shared";
import type {
  SyncChange,
  SyncEntityType,
  SyncOperation,
  SyncPullResult,
  SyncPushResult,
} from "@lomi-study/shared";
import { getOrCreateProfile, toGpaCoursePublic } from "./gpa.js";
import { toCardPublic, toDeckPublic, toNotePublic } from "./study.js";

const TOMBSTONE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

async function resolveDeckServerId(
  db: PrismaClient,
  userId: string,
  deckRef: unknown,
): Promise<string | null> {
  if (typeof deckRef !== "string" || deckRef.length === 0) return null;
  const byClient = await db.deck.findFirst({ where: { userId, clientId: deckRef } });
  if (byClient) return byClient.id;
  const byId = await db.deck.findFirst({ where: { userId, id: deckRef } });
  return byId?.id ?? null;
}

async function resolveNoteDeckId(
  db: PrismaClient,
  userId: string,
  deckRef: unknown,
): Promise<string | null> {
  return resolveDeckServerId(db, userId, deckRef);
}

interface ExistingRow {
  id: string;
  updatedAt: Date;
}

async function findExisting(
  db: PrismaClient,
  userId: string,
  entityType: SyncEntityType,
  clientId: string,
): Promise<(ExistingRow & { deckId?: string | null }) | null> {
  if (entityType === "course") {
    const profile = await db.gpaProfile.findUnique({ where: { userId } });
    if (!profile) return null;
    return db.course.findFirst({ where: { profileId: profile.id, clientId } });
  }
  if (entityType === "deck") {
    return db.deck.findFirst({ where: { userId, clientId } });
  }
  if (entityType === "card") {
    return db.card.findFirst({ where: { clientId, deck: { userId } } });
  }
  return db.note.findFirst({ where: { userId, clientId } });
}

async function createRow(
  db: PrismaClient,
  userId: string,
  entityType: SyncEntityType,
  clientId: string,
  data: unknown,
  updatedAt: Date,
): Promise<boolean> {
  if (entityType === "course") {
    const parsed = gpaCourseSchema.safeParse(data);
    if (!parsed.success) return false;
    const profile = await getOrCreateProfile(db, userId);
    await db.course.create({
      data: {
        profileId: profile.id,
        name: parsed.data.name,
        code: parsed.data.code ?? null,
        creditHours: parsed.data.creditHours,
        grade: parsed.data.grade ?? null,
        semester: parsed.data.semester,
        isPlanned: parsed.data.isPlanned,
        clientId,
        updatedAt,
      },
    });
    return true;
  }
  if (entityType === "deck") {
    const parsed = deckSchema.safeParse(data);
    if (!parsed.success) return false;
    await db.deck.create({
      data: {
        userId,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        tags: parsed.data.tags,
        clientId,
        updatedAt,
      },
    });
    return true;
  }
  if (entityType === "card") {
    const parsed = cardSchema.safeParse(data);
    if (!parsed.success) return false;
    const record = data as Record<string, unknown>;
    const deckId = await resolveDeckServerId(db, userId, record.deckId);
    if (!deckId) return false;
    await db.card.create({
      data: {
        deckId,
        front: parsed.data.front,
        back: parsed.data.back,
        imageUrl: parsed.data.imageUrl ?? null,
        tags: parsed.data.tags,
        clientId,
        updatedAt,
      },
    });
    return true;
  }
  const parsed = noteSchema.safeParse(data);
  if (!parsed.success) return false;
  const record = data as Record<string, unknown>;
  const deckId = await resolveNoteDeckId(db, userId, record.deckId);
  await db.note.create({
    data: {
      userId,
      title: parsed.data.title,
      bodyMarkdown: parsed.data.bodyMarkdown,
      tags: parsed.data.tags,
      deckId,
      clientId,
      updatedAt,
    },
  });
  return true;
}

async function updateRow(
  db: PrismaClient,
  userId: string,
  entityType: SyncEntityType,
  existingId: string,
  data: unknown,
  updatedAt: Date,
): Promise<boolean> {
  if (entityType === "course") {
    const parsed = gpaCourseSchema.safeParse(data);
    if (!parsed.success) return false;
    await db.course.update({
      where: { id: existingId },
      data: {
        name: parsed.data.name,
        code: parsed.data.code ?? null,
        creditHours: parsed.data.creditHours,
        grade: parsed.data.grade ?? null,
        semester: parsed.data.semester,
        isPlanned: parsed.data.isPlanned,
        updatedAt,
      },
    });
    return true;
  }
  if (entityType === "deck") {
    const parsed = deckSchema.safeParse(data);
    if (!parsed.success) return false;
    await db.deck.update({
      where: { id: existingId },
      data: {
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        tags: parsed.data.tags,
        updatedAt,
      },
    });
    return true;
  }
  if (entityType === "card") {
    const parsed = cardSchema.safeParse(data);
    if (!parsed.success) return false;
    const record = data as Record<string, unknown>;
    const deckId = await resolveDeckServerId(db, userId, record.deckId);
    await db.card.update({
      where: { id: existingId },
      data: {
        front: parsed.data.front,
        back: parsed.data.back,
        imageUrl: parsed.data.imageUrl ?? null,
        tags: parsed.data.tags,
        ...(deckId ? { deckId } : {}),
        updatedAt,
      },
    });
    return true;
  }
  const parsed = noteSchema.safeParse(data);
  if (!parsed.success) return false;
  const record = data as Record<string, unknown>;
  const deckId = await resolveNoteDeckId(db, userId, record.deckId);
  await db.note.update({
    where: { id: existingId },
    data: {
      title: parsed.data.title,
      bodyMarkdown: parsed.data.bodyMarkdown,
      tags: parsed.data.tags,
      deckId,
      updatedAt,
    },
  });
  return true;
}

async function deleteRow(
  db: PrismaClient | Prisma.TransactionClient,
  entityType: SyncEntityType,
  existingId: string,
): Promise<void> {
  if (entityType === "course") await db.course.delete({ where: { id: existingId } });
  else if (entityType === "deck") await db.deck.delete({ where: { id: existingId } });
  else if (entityType === "card") await db.card.delete({ where: { id: existingId } });
  else await db.note.delete({ where: { id: existingId } });
}

async function writeTombstone(
  db: PrismaClient | Prisma.TransactionClient,
  userId: string,
  entityType: string,
  clientId: string,
): Promise<void> {
  await db.syncTombstone.upsert({
    where: { userId_entityType_clientId: { userId, entityType, clientId } },
    create: { userId, entityType, clientId },
    update: { deletedAt: new Date() },
  });
}

export async function pushSync(
  db: PrismaClient,
  userId: string,
  operations: SyncOperation[],
): Promise<SyncPushResult> {
  const applied: string[] = [];
  const conflicts: Array<{ clientId: string; serverUpdatedAt: string }> = [];
  for (const operation of operations) {
    const clientUpdatedAt = new Date(operation.updatedAt);
    const existing = await findExisting(db, userId, operation.entityType, operation.clientId);
    if (!existing) {
      if (operation.deleted) {
        await writeTombstone(db, userId, operation.entityType, operation.clientId);
        applied.push(operation.clientId);
        continue;
      }
      const created = await createRow(
        db,
        userId,
        operation.entityType,
        operation.clientId,
        operation.data,
        clientUpdatedAt,
      );
      if (created) applied.push(operation.clientId);
      else
        conflicts.push({ clientId: operation.clientId, serverUpdatedAt: new Date().toISOString() });
      continue;
    }
    if (clientUpdatedAt <= existing.updatedAt) {
      conflicts.push({
        clientId: operation.clientId,
        serverUpdatedAt: existing.updatedAt.toISOString(),
      });
      continue;
    }
    if (operation.deleted) {
      await db.$transaction(async (tx) => {
        await deleteRow(tx, operation.entityType, existing.id);
        await writeTombstone(tx, userId, operation.entityType, operation.clientId);
      });
      applied.push(operation.clientId);
      continue;
    }
    const updated = await updateRow(
      db,
      userId,
      operation.entityType,
      existing.id,
      operation.data,
      clientUpdatedAt,
    );
    if (updated) applied.push(operation.clientId);
    else
      conflicts.push({
        clientId: operation.clientId,
        serverUpdatedAt: existing.updatedAt.toISOString(),
      });
  }
  return { applied, conflicts };
}

export async function pullSync(
  db: PrismaClient,
  userId: string,
  since: string,
): Promise<SyncPullResult> {
  const sinceDate = new Date(since);
  // Prune tombstones older than 30 days on every pull.
  await db.syncTombstone.deleteMany({
    where: { userId, deletedAt: { lt: new Date(Date.now() - TOMBSTONE_RETENTION_MS) } },
  });
  const profile = await db.gpaProfile.findUnique({ where: { userId } });
  const [courses, decks, cards, notes, tombstones] = await Promise.all([
    profile
      ? db.course.findMany({
          where: { profileId: profile.id, updatedAt: { gt: sinceDate }, clientId: { not: null } },
        })
      : Promise.resolve([]),
    db.deck.findMany({
      where: { userId, updatedAt: { gt: sinceDate }, clientId: { not: null } },
    }),
    db.card.findMany({
      where: { deck: { userId }, updatedAt: { gt: sinceDate }, clientId: { not: null } },
      include: { deck: { select: { clientId: true } } },
    }),
    db.note.findMany({
      where: { userId, updatedAt: { gt: sinceDate }, clientId: { not: null } },
    }),
    db.syncTombstone.findMany({
      where: { userId, deletedAt: { gt: sinceDate } },
    }),
  ]);
  const deckClientById = new Map(decks.map((d) => [d.id, d.clientId as string]));
  // Decks pulled above only cover changed decks; resolve card deck clientIds directly.
  const changes: SyncChange[] = [];
  for (const course of courses) {
    changes.push({
      entityType: "course",
      clientId: course.clientId as string,
      data: toGpaCoursePublic(course),
      updatedAt: course.updatedAt.toISOString(),
      deleted: false,
    });
  }
  for (const deck of decks) {
    const cardCount = await db.card.count({ where: { deckId: deck.id } });
    changes.push({
      entityType: "deck",
      clientId: deck.clientId as string,
      data: toDeckPublic(deck, cardCount),
      updatedAt: deck.updatedAt.toISOString(),
      deleted: false,
    });
  }
  for (const card of cards) {
    const data = toCardPublic(card);
    changes.push({
      entityType: "card",
      clientId: card.clientId as string,
      data: {
        ...data,
        deckId: card.deck.clientId ?? deckClientById.get(card.deckId) ?? card.deckId,
      },
      updatedAt: card.updatedAt.toISOString(),
      deleted: false,
    });
  }
  for (const note of notes) {
    changes.push({
      entityType: "note",
      clientId: note.clientId as string,
      data: toNotePublic(note),
      updatedAt: note.updatedAt.toISOString(),
      deleted: false,
    });
  }
  for (const tombstone of tombstones) {
    changes.push({
      entityType: tombstone.entityType as SyncEntityType,
      clientId: tombstone.clientId,
      data: null,
      updatedAt: tombstone.deletedAt.toISOString(),
      deleted: true,
    });
  }
  changes.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  return { since, changes };
}
