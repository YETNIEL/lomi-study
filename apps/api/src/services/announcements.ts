/**
 * Announcement service (Phase 3): CRUD plus the copy-ready plain-text
 * version (title, date/time in BOTH Gregorian and Ethiopian, place,
 * audience, contact, call-to-action) for Telegram/WhatsApp.
 */
import {
  ethiopianFromGregorian,
  ethiopianMonthNameAm,
  ethiopianMonthNameEn,
  type AnnouncementPublic,
  type AnnouncementTemplate,
} from "@lomi-study/shared";
import type { Announcement, PrismaClient } from "@prisma/client";
import { notFound } from "../errors.js";

export function toAnnouncementPublic(row: Announcement): AnnouncementPublic {
  return {
    id: row.id,
    userId: row.userId,
    template: row.template as AnnouncementTemplate,
    title: row.title,
    body: row.body,
    dateTime: row.dateTime?.toISOString() ?? null,
    place: row.place,
    audience: row.audience,
    contact: row.contact,
    callToAction: row.callToAction,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface AnnouncementInput {
  template: AnnouncementTemplate;
  title: string;
  body: string;
  dateTime?: string;
  place?: string;
  audience?: string;
  contact?: string;
  callToAction?: string;
}

export async function listAnnouncements(
  db: PrismaClient,
  userId: string,
  page: number,
  limit: number,
): Promise<{ announcements: AnnouncementPublic[]; total: number; page: number; limit: number }> {
  const where = { userId };
  const [total, rows] = await Promise.all([
    db.announcement.count({ where }),
    db.announcement.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return { announcements: rows.map(toAnnouncementPublic), total, page, limit };
}

export async function createAnnouncement(
  db: PrismaClient,
  userId: string,
  input: AnnouncementInput,
): Promise<AnnouncementPublic> {
  const row = await db.announcement.create({
    data: {
      userId,
      template: input.template,
      title: input.title,
      body: input.body,
      dateTime: input.dateTime ? new Date(input.dateTime) : null,
      place: input.place ?? null,
      audience: input.audience ?? null,
      contact: input.contact ?? null,
      callToAction: input.callToAction ?? null,
    },
  });
  return toAnnouncementPublic(row);
}

export async function getOwnedAnnouncement(
  db: PrismaClient,
  userId: string,
  id: string,
): Promise<Announcement> {
  const row = await db.announcement.findFirst({ where: { id, userId } });
  if (!row) throw notFound(`No announcement with id "${id}".`);
  return row;
}

export async function updateAnnouncement(
  db: PrismaClient,
  userId: string,
  id: string,
  input: AnnouncementInput,
): Promise<AnnouncementPublic> {
  const row = await getOwnedAnnouncement(db, userId, id);
  const updated = await db.announcement.update({
    where: { id: row.id },
    data: {
      template: input.template,
      title: input.title,
      body: input.body,
      dateTime: input.dateTime ? new Date(input.dateTime) : null,
      place: input.place ?? null,
      audience: input.audience ?? null,
      contact: input.contact ?? null,
      callToAction: input.callToAction ?? null,
    },
  });
  return toAnnouncementPublic(updated);
}

export async function deleteAnnouncement(
  db: PrismaClient,
  userId: string,
  id: string,
): Promise<void> {
  const row = await getOwnedAnnouncement(db, userId, id);
  await db.announcement.delete({ where: { id: row.id } });
}

const gregorianFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** Gregorian date/time (UTC) plus the Ethiopian date for one announcement. */
export function formatAnnouncementDate(dateTime: Date): { gregorian: string; ethiopian: string } {
  const gregorian = `${gregorianFormatter.format(dateTime)} UTC`;
  const eth = ethiopianFromGregorian(dateTime);
  const ethiopian =
    `${eth.day} ${ethiopianMonthNameEn(eth.month)} ${eth.year} EC ` +
    `(${ethiopianMonthNameAm(eth.month)} ${eth.day}, ${eth.year} ዓ.ም.)`;
  return { gregorian, ethiopian };
}

export function buildAnnouncementText(row: Announcement): string {
  const lines = [row.title, ""];
  lines.push(row.body);
  if (row.dateTime) {
    const { gregorian, ethiopian } = formatAnnouncementDate(row.dateTime);
    lines.push("", `When: ${gregorian}`);
    lines.push(`Ethiopian date: ${ethiopian}`);
  }
  if (row.place) lines.push(`Where: ${row.place}`);
  if (row.audience) lines.push(`Who: ${row.audience}`);
  if (row.contact) lines.push(`Contact: ${row.contact}`);
  if (row.callToAction) lines.push("", row.callToAction);
  return lines.join("\n");
}
