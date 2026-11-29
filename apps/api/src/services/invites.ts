/**
 * Issuer invites (Phase 3).
 *
 * An admin invites an email address as ISSUER. The raw invite token is
 * generated once, emailed (or logged server-side when SMTP is not
 * configured), and returned to the admin as an inviteUrl; only its
 * SHA-256 hash is stored, with a 7-day expiry. Accepting the invite sets
 * the password, marks the token used, and creates a session.
 */
import crypto from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { badRequest, conflict, notFound } from "../errors.js";
import { SESSION_TTL_MS, createSessionToken, hashPassword } from "./auth.js";

export const INVITE_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export function hashInviteToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function buildInviteUrl(appUrl: string, token: string): string {
  return `${appUrl.replace(/\/+$/, "")}/accept-invite?token=${encodeURIComponent(token)}`;
}

export async function inviteIssuer(
  db: PrismaClient,
  email: string,
  appUrl: string,
): Promise<{ inviteUrl: string; email: string }> {
  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    throw conflict("EMAIL_TAKEN", "An account with this email already exists.");
  }
  const token = crypto.randomBytes(24).toString("hex");
  const inviteUrl = buildInviteUrl(appUrl, token);
  await db.$transaction(async (tx) => {
    // The invited user cannot log in until they accept: the password hash
    // is a random value nobody knows, replaced on acceptance.
    const placeholderHash = await hashPassword(crypto.randomBytes(32).toString("hex"));
    await tx.user.create({
      data: {
        email,
        passwordHash: placeholderHash,
        name: null,
        role: "ISSUER",
        emailVerified: false,
        mustChangePassword: true,
      },
    });
    await tx.inviteToken.create({
      data: {
        email,
        tokenHash: hashInviteToken(token),
        role: "ISSUER",
        expiresAt: new Date(Date.now() + INVITE_TOKEN_TTL_MS),
      },
    });
  });
  return { inviteUrl, email };
}

export interface AcceptInviteResult {
  userId: string;
  email: string;
  sessionToken: string;
}

export async function acceptInvite(
  db: PrismaClient,
  token: string,
  password: string,
  name: string | undefined,
): Promise<AcceptInviteResult> {
  const invite = await db.inviteToken.findUnique({
    where: { tokenHash: hashInviteToken(token) },
  });
  if (!invite || invite.usedAt !== null || invite.expiresAt <= new Date()) {
    throw badRequest("The invite link is invalid, already used, or has expired.");
  }
  const user = await db.user.findUnique({ where: { email: invite.email } });
  if (!user) throw notFound("User not found.");
  if (user.role !== "ISSUER") {
    throw badRequest("This invite is not for an issuer account.");
  }
  const { token: sessionToken, tokenHash } = createSessionToken();
  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await hashPassword(password),
        name: name ?? user.name,
        emailVerified: true,
        mustChangePassword: false,
      },
    });
    await tx.inviteToken.update({
      where: { id: invite.id },
      data: { usedAt: new Date() },
    });
    await tx.session.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      },
    });
  });
  return { userId: user.id, email: user.email, sessionToken };
}
