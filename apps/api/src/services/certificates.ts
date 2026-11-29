/**
 * Certificate issuing, listing, revocation and public verification.
 *
 * Numbering (docs/RULES.md §1): the sequence comes ONLY from
 * CertificateCounter.nextSequence for the (eventCode, templateId) pair,
 * read and incremented inside the same transaction that inserts the
 * Certificate row. The counter row is locked with SELECT ... FOR UPDATE so
 * two concurrent issues can never take the same sequence; the sequence is
 * never derived from COUNT(*) or MAX(sequence)+1.
 *
 * Batch choice (documented as the task requires): ONE transaction for the
 * whole batch, one sequence per recipient in recipient order, all sharing
 * one batchId. A failure inside the batch aborts the whole batch (no
 * partial numbering, no gaps). Per-recipient validation errors are reported
 * before the transaction starts, so a bad name never silently disappears.
 *
 * Concurrency note on the FIRST issue for a template: the counter row does
 * not exist yet, so the transaction creates it (nextSequence = 2, taking
 * sequence 1). If two first-issues race, the loser's INSERT hits the
 * primary key and its transaction aborts (Postgres aborts a transaction on
 * any error, so it cannot be retried inside the same transaction); the
 * service-level retry loop below re-runs the whole transaction, and the
 * retry then finds the row and locks it. Retries are capped at 3.
 */
import crypto from "node:crypto";
import { CERT_EVENT_CODE, formatCertificateNumber, type CategoryKey } from "@lomi-study/shared";
import type { Certificate, CertificateTemplate, Prisma, PrismaClient } from "@prisma/client";
import { ApiError, conflict, isUniqueViolation, notFound } from "../errors.js";
import { writeAuditLog } from "./audit.js";

export type CertificateWithTemplate = Certificate & { template: CertificateTemplate };

export interface CertificatePublicRow {
  id: string;
  number: string;
  publicToken: string;
  eventCode: string;
  sequence: number;
  batchId: string | null;
  recipientName: string;
  programLine: string;
  dateText: string | null;
  placeText: string | null;
  presidentName: string | null;
  presidentTitle: string | null;
  citation: string;
  signatureImageUrl: string | null;
  status: "VALID" | "REVOKED";
  issuedAt: string;
  revokedAt: string | null;
  revokeReason: string | null;
  templateKey: CategoryKey;
  issuedById: string;
}

export function toCertificatePublic(row: CertificateWithTemplate): CertificatePublicRow {
  return {
    id: row.id,
    number: row.number,
    publicToken: row.publicToken,
    eventCode: row.eventCode,
    sequence: row.sequence,
    batchId: row.batchId,
    recipientName: row.recipientName,
    programLine: row.programLine,
    dateText: row.dateText,
    placeText: row.placeText,
    presidentName: row.presidentName,
    presidentTitle: row.presidentTitle,
    citation: row.citation,
    signatureImageUrl: row.signatureImageUrl,
    status: row.status,
    issuedAt: row.issuedAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    revokeReason: row.revokeReason,
    templateKey: row.template.key as CategoryKey,
    issuedById: row.issuedById,
  };
}

export function toTemplatePublic(template: CertificateTemplate): {
  id: string;
  key: CategoryKey;
  label: string;
  code: string;
  citation: string;
  design: unknown;
} {
  return {
    id: template.id,
    key: template.key as CategoryKey,
    label: template.label,
    code: template.code,
    citation: template.citation,
    design: template.designJson,
  };
}

export function generatePublicToken(): string {
  // 256 bits of cryptographic randomness, hex-encoded (64 chars).
  return crypto.randomBytes(32).toString("hex");
}

export async function findTemplateByKey(
  db: PrismaClient | Prisma.TransactionClient,
  key: CategoryKey,
): Promise<CertificateTemplate> {
  const template = await db.certificateTemplate.findUnique({ where: { key } });
  if (!template) {
    throw notFound(`No certificate template with key "${key}".`);
  }
  return template;
}

/**
 * Take the next sequence for (eventCode, templateId) inside `tx`.
 * Must be called inside an interactive transaction; the FOR UPDATE lock is
 * held until that transaction commits, serialising concurrent issues.
 */
async function allocateSequence(
  tx: Prisma.TransactionClient,
  eventCode: string,
  templateId: string,
): Promise<number> {
  const locked = await tx.$queryRaw<Array<{ nextSequence: number }>>`
    SELECT "nextSequence" FROM "CertificateCounter"
    WHERE "eventCode" = ${eventCode} AND "templateId" = ${templateId}
    FOR UPDATE`;
  if (locked.length === 1) {
    const sequence = locked[0]?.nextSequence;
    if (typeof sequence !== "number") {
      throw new ApiError(500, "INTERNAL_ERROR", "Counter row has no sequence.");
    }
    await tx.$executeRaw`
      UPDATE "CertificateCounter" SET "nextSequence" = ${sequence + 1}
      WHERE "eventCode" = ${eventCode} AND "templateId" = ${templateId}`;
    return sequence;
  }
  // First issue for this template: create the counter row, taking sequence 1.
  await tx.certificateCounter.create({
    data: { eventCode, templateId, nextSequence: 2 },
  });
  return 1;
}

export interface IssueOneInput {
  templateKey: CategoryKey;
  recipientName: string;
  programLine?: string;
  dateText?: string;
  placeText?: string;
  presidentName?: string;
  presidentTitle?: string;
  citation?: string;
  signatureImageUrl?: string;
  batchId?: string | null;
}

async function insertCertificate(
  tx: Prisma.TransactionClient,
  template: CertificateTemplate,
  input: IssueOneInput,
  issuedById: string,
): Promise<CertificateWithTemplate> {
  const sequence = await allocateSequence(tx, CERT_EVENT_CODE, template.id);
  const number = formatCertificateNumber(CERT_EVENT_CODE, template.code, sequence);
  return tx.certificate.create({
    data: {
      number,
      publicToken: generatePublicToken(),
      eventCode: CERT_EVENT_CODE,
      sequence,
      batchId: input.batchId ?? null,
      recipientName: input.recipientName,
      programLine: input.programLine ?? "Freshman Welcoming Program",
      dateText: input.dateText ?? null,
      placeText: input.placeText ?? null,
      presidentName: input.presidentName ?? null,
      presidentTitle: input.presidentTitle ?? null,
      // Citation defaults to the template's citation when not supplied.
      citation: input.citation ?? template.citation,
      signatureImageUrl: input.signatureImageUrl ?? null,
      templateId: template.id,
      issuedById,
    },
    include: { template: true },
  });
}

const MAX_TX_ATTEMPTS = 3;

export async function issueCertificate(
  db: PrismaClient,
  input: IssueOneInput,
  issuedById: string,
): Promise<CertificatePublicRow> {
  const template = await findTemplateByKey(db, input.templateKey);
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_TX_ATTEMPTS; attempt += 1) {
    try {
      const created = await db.$transaction(
        async (tx) => {
          const cert = await insertCertificate(tx, template, input, issuedById);
          await writeAuditLog(tx, {
            actorId: issuedById,
            action: "certificate.issue",
            entityType: "Certificate",
            entityId: cert.id,
            detail: { number: cert.number, templateKey: template.key },
          });
          return cert;
        },
        { timeout: 10_000 },
      );
      return toCertificatePublic(created);
    } catch (error) {
      lastError = error;
      if (!isUniqueViolation(error) || attempt === MAX_TX_ATTEMPTS) throw error;
      // Lost the first-issue counter race; retry the whole transaction.
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Certificate issue failed.");
}

export interface BatchIssueResult {
  batchId: string;
  created: CertificatePublicRow[];
}

export async function issueCertificateBatch(
  db: PrismaClient,
  templateKey: CategoryKey,
  recipients: IssueOneInput[],
  issuedById: string,
): Promise<BatchIssueResult> {
  const template = await findTemplateByKey(db, templateKey);
  const batchId = crypto.randomUUID();
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_TX_ATTEMPTS; attempt += 1) {
    try {
      const created = await db.$transaction(
        async (tx) => {
          const rows: CertificateWithTemplate[] = [];
          for (const recipient of recipients) {
            rows.push(await insertCertificate(tx, template, { ...recipient, batchId }, issuedById));
          }
          await writeAuditLog(tx, {
            actorId: issuedById,
            action: "certificate.batch_issue",
            entityType: "CertificateBatch",
            entityId: batchId,
            detail: {
              templateKey: template.key,
              count: rows.length,
              numbers: rows.map((row) => row.number),
            },
          });
          return rows;
        },
        { timeout: 30_000 },
      );
      return { batchId, created: created.map(toCertificatePublic) };
    } catch (error) {
      lastError = error;
      if (!isUniqueViolation(error) || attempt === MAX_TX_ATTEMPTS) throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Batch issue failed.");
}

export async function listCertificates(
  db: PrismaClient,
  filters: { templateKey?: CategoryKey; status?: "VALID" | "REVOKED"; search?: string },
  page: number,
  limit: number,
): Promise<{
  certificates: CertificatePublicRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}> {
  const where: Prisma.CertificateWhereInput = {};
  if (filters.templateKey) {
    const template = await db.certificateTemplate.findUnique({
      where: { key: filters.templateKey },
      select: { id: true },
    });
    if (!template) return { certificates: [], total: 0, page, limit, totalPages: 0 };
    where.templateId = template.id;
  }
  if (filters.status) where.status = filters.status;
  if (filters.search) {
    where.recipientName = { contains: filters.search, mode: "insensitive" };
  }
  const [total, rows] = await Promise.all([
    db.certificate.count({ where }),
    db.certificate.findMany({
      where,
      include: { template: true },
      orderBy: [{ issuedAt: "desc" }, { sequence: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return {
    certificates: rows.map(toCertificatePublic),
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getCertificateById(
  db: PrismaClient,
  id: string,
): Promise<CertificateWithTemplate> {
  const cert = await db.certificate.findUnique({
    where: { id },
    include: { template: true },
  });
  if (!cert) throw notFound(`No certificate with id "${id}".`);
  return cert;
}

export async function revokeCertificate(
  db: PrismaClient,
  id: string,
  reason: string,
  actorId: string,
): Promise<CertificatePublicRow> {
  const existing = await getCertificateById(db, id);
  if (existing.status === "REVOKED") {
    throw conflict("ALREADY_REVOKED", `Certificate ${existing.number} is already revoked.`);
  }
  const updated = await db.$transaction(async (tx) => {
    const revoked = await tx.certificate.update({
      where: { id },
      data: { status: "REVOKED", revokedAt: new Date(), revokeReason: reason },
      include: { template: true },
    });
    await writeAuditLog(tx, {
      actorId,
      action: "certificate.revoke",
      entityType: "Certificate",
      entityId: revoked.id,
      detail: { number: revoked.number, reason },
    });
    return revoked;
  });
  return toCertificatePublic(updated);
}

export async function getCertificateByToken(
  db: PrismaClient,
  token: string,
): Promise<CertificateWithTemplate | null> {
  return db.certificate.findUnique({
    where: { publicToken: token },
    include: { template: true },
  });
}

export async function listBatchCertificates(
  db: PrismaClient,
  batchId: string,
): Promise<CertificateWithTemplate[]> {
  return db.certificate.findMany({
    where: { batchId },
    include: { template: true },
    orderBy: { sequence: "asc" },
  });
}
