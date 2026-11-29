/**
 * Auth primitives: argon2id passwords, opaque session tokens (stored only
 * as SHA-256 hashes), and HMAC-signed single-purpose tokens for email
 * verification and password reset.
 *
 * Password-reset and email-verification tokens deliberately have NO database
 * row: the payload carries its own expiry and is authenticated with an HMAC
 * keyed by SESSION_SECRET, so a token cannot be forged or extended without
 * the secret, and it stops working when it expires. A used password-reset
 * token is neutralised by deleting all of the user's sessions when the
 * reset completes (the reset itself is a one-shot state change: the old
 * password no longer works afterwards).
 */

import crypto from "node:crypto";
import argon2 from "argon2";

export const SESSION_COOKIE_NAME = "lomi_session";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000; // 1 hour
export const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export async function hashPassword(password: string): Promise<string> {
  // argon2.hash defaults to argon2id, the recommended variant.
  return argon2.hash(password);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

/** Create a fresh opaque session token and the SHA-256 hash stored in the DB. */
export function createSessionToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  return { token, tokenHash };
}

export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

type SignedTokenType = "password_reset" | "email_verify";

interface SignedTokenPayload {
  type: SignedTokenType;
  sub: string; // user id
  exp: number; // epoch ms
}

function base64urlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

export function signToken(
  secret: string,
  type: SignedTokenType,
  userId: string,
  ttlMs: number,
): string {
  const payload: SignedTokenPayload = { type, sub: userId, exp: Date.now() + ttlMs };
  const payloadB64 = base64urlEncode(JSON.stringify(payload));
  const signature = crypto
    .createHmac("sha256", secret)
    .update(`${type}.${payloadB64}`)
    .digest("base64url");
  return `${payloadB64}.${signature}`;
}

export function verifySignedToken(
  secret: string,
  type: SignedTokenType,
  token: string,
): { userId: string } | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, signature] = parts as [string, string];
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${type}.${payloadB64}`)
    .digest("base64url");
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  let payload: SignedTokenPayload;
  try {
    payload = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8"),
    ) as SignedTokenPayload;
  } catch {
    return null;
  }
  if (payload.type !== type || typeof payload.sub !== "string" || payload.sub.length === 0) {
    return null;
  }
  if (typeof payload.exp !== "number" || payload.exp <= Date.now()) return null;
  return { userId: payload.sub };
}
