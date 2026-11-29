/**
 * Admin API client for issuer invites. Mirrors lib/api.ts (same-origin
 * base, session cookie, x-csrf-token when present). Shape matches the
 * Phase 3 contract: POST /api/v1/admin/invite-issuer {email} (ADMIN
 * only) → {inviteUrl}. There is no list endpoint in the contract, so
 * this module offers only the invite call — no endpoint is invented.
 */
import { ApiError } from "../../lib/api";
import { config } from "../../config";

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1] ?? "") : null;
}

export interface InviteIssuerResult {
  inviteUrl: string;
}

export interface AcceptInviteResult {
  id: string;
  email: string;
  name?: string | null;
  role: string;
}

export async function acceptInvite(input: {
  token: string;
  password: string;
  name?: string;
}): Promise<AcceptInviteResult> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const csrf = readCookie("lomi_csrf");
  if (csrf) {
    headers["x-csrf-token"] = csrf;
  }
  const response = await fetch(`${config.apiBase}/auth/accept-invite`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify(input),
  });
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
  return data as AcceptInviteResult;
}

export async function inviteIssuer(email: string): Promise<InviteIssuerResult> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const csrf = readCookie("lomi_csrf");
  if (csrf) {
    headers["x-csrf-token"] = csrf;
  }
  const response = await fetch(`${config.apiBase}/admin/invite-issuer`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify({ email }),
  });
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
  return data as InviteIssuerResult;
}
