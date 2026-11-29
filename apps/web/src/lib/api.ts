/**
 * API client for the lomi-study backend.
 *
 * Base path comes from config.apiBase (default "/api/v1"). Auth uses the
 * session cookie `lomi_session` (httpOnly), so every request sends
 * credentials: "include". If the api sets a `lomi_csrf` cookie, its value is
 * sent back as an `x-csrf-token` header on mutating requests; when the
 * cookie is absent the header is omitted (the client is tolerant of either
 * CSRF approach).
 *
 * Endpoint shapes follow @lomi-study/shared (types.ts / schemas.ts) and
 * docs/RULES.md. The api worker's source (apps/api/src, landed in parallel)
 * was read to confirm the contract: routes live under /api/v1, auth at
 * POST /auth/register, /auth/login, /auth/logout and GET /auth/me, verify
 * returns VerifyResponse { valid, certificate, reason } with HTTP 200 for
 * unknown tokens, the certificate list takes `template` (not `templateKey`)
 * and returns { certificates, total, page, limit, totalPages }, and batch
 * issue returns { batchId, created, errors }. The client normalises the
 * list/batch envelopes so both `items`/`certificates` and
 * `certificates`/`created` shapes work. CSRF is SameSite=Lax cookies plus
 * an Origin/Referer check (api src/index.ts) — there is no `lomi_csrf`
 * cookie, so the `x-csrf-token` header is only sent when such a cookie
 * exists. Live end-to-end verification against a running api is recorded
 * in the Phase 1 report (or marked NOT VERIFIED if it could not run).
 */
import type {
  BatchIssueInput,
  CertificatePublic,
  IssueCertificateInput,
  TemplatePublic,
  UserPublic,
  VerifyResponse,
} from "@lomi-study/shared";
import { config } from "../config";

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, message: string, body: unknown = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1] ?? "") : null;
}

export function getCsrfToken(): string | null {
  return readCookie("lomi_csrf");
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  /** Send as a file download (blob) instead of JSON. */
  blob?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (method !== "GET" && method !== "HEAD") {
    const csrf = getCsrfToken();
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

/** Download a file response and trigger a browser save. */
async function downloadFile(path: string, filename: string): Promise<void> {
  const blob = await request<Blob>(path, { blob: true });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Verification (public, no login)
// ---------------------------------------------------------------------------

export async function verifyCertificate(token: string): Promise<VerifyResponse> {
  try {
    return await request<VerifyResponse>(`/verify/${encodeURIComponent(token)}`);
  } catch (error) {
    // The contract returns 200 with { valid: false, reason: "not_found" },
    // but a 404 is also treated as "not found" for tolerance.
    if (error instanceof ApiError && error.status === 404) {
      return { valid: false, certificate: null, reason: "not_found" };
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Auth (session cookie)
// ---------------------------------------------------------------------------

export interface LoginInput {
  email: string;
  password: string;
}

export interface RegisterInput {
  email: string;
  password: string;
  name?: string;
}

export async function login(input: LoginInput): Promise<UserPublic> {
  return request<UserPublic>("/auth/login", { method: "POST", body: input });
}

export async function register(input: RegisterInput): Promise<UserPublic> {
  return request<UserPublic>("/auth/register", { method: "POST", body: input });
}

export async function logout(): Promise<void> {
  await request<void>("/auth/logout", { method: "POST" });
}

export async function fetchMe(): Promise<UserPublic> {
  return request<UserPublic>("/auth/me");
}

export interface ChangePasswordInput {
  currentPassword?: string;
  newPassword: string;
}

/**
 * POST /auth/change-password. `currentPassword` is OPTIONAL only when
 * the account has mustChangePassword=true (seed-admin first login —
 * the session itself proves ownership); otherwise it is required and
 * the API rejects the request without it. Success returns { ok: true }
 * and clears mustChangePassword.
 */
export async function changePassword(input: ChangePasswordInput): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>("/auth/change-password", { method: "POST", body: input });
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export async function listTemplates(): Promise<TemplatePublic[]> {
  return request<TemplatePublic[]>("/templates");
}

// ---------------------------------------------------------------------------
// Certificates (admin)
// ---------------------------------------------------------------------------

export interface CertificateListParams {
  page?: number;
  limit?: number;
  templateKey?: string;
  status?: string;
  search?: string;
}

export interface CertificateListResponse {
  items: CertificatePublic[];
  total: number;
  page: number;
  limit: number;
}

function normalizeListResponse(data: unknown): CertificateListResponse {
  if (data !== null && typeof data === "object") {
    const record = data as {
      items?: unknown;
      certificates?: unknown;
      total?: unknown;
      page?: unknown;
      limit?: unknown;
    };
    const items = (record.items ?? record.certificates) as CertificatePublic[] | undefined;
    if (Array.isArray(items)) {
      return {
        items,
        total: typeof record.total === "number" ? record.total : items.length,
        page: typeof record.page === "number" ? record.page : 1,
        limit: typeof record.limit === "number" ? record.limit : items.length,
      };
    }
  }
  if (Array.isArray(data)) {
    // Tolerate a bare-array list response.
    return { items: data as CertificatePublic[], total: data.length, page: 1, limit: data.length };
  }
  throw new ApiError(500, "Unexpected certificate list response from the api");
}

export async function listCertificates(
  params: CertificateListParams = {},
): Promise<CertificateListResponse> {
  const query = new URLSearchParams();
  if (params.page !== undefined) query.set("page", String(params.page));
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  // The api names this filter `template`, not `templateKey`.
  if (params.templateKey) query.set("template", params.templateKey);
  if (params.status) query.set("status", params.status);
  if (params.search) query.set("search", params.search);
  const suffix = query.toString().length > 0 ? `?${query.toString()}` : "";
  const data: unknown = await request<unknown>(`/certificates${suffix}`);
  return normalizeListResponse(data);
}

export async function issueCertificate(input: IssueCertificateInput): Promise<CertificatePublic> {
  return request<CertificatePublic>("/certificates", { method: "POST", body: input });
}

export interface BatchIssueResult {
  certificates: CertificatePublic[];
  errors: Array<{ recipientName: string; error: string }>;
  /** Batch id returned by the api (used for the batch ZIP download). */
  batchId?: string;
}

function normalizeBatchResult(data: unknown): BatchIssueResult {
  if (data !== null && typeof data === "object") {
    const record = data as {
      certificates?: unknown;
      created?: unknown;
      errors?: unknown;
      batchId?: unknown;
    };
    const certificates = (record.certificates ?? record.created) as CertificatePublic[] | undefined;
    if (Array.isArray(certificates)) {
      return {
        certificates,
        errors: Array.isArray(record.errors)
          ? (record.errors as Array<{ recipientName: string; error: string }>)
          : [],
        batchId: typeof record.batchId === "string" ? record.batchId : undefined,
      };
    }
  }
  if (Array.isArray(data)) {
    // Tolerate a bare-array batch response (no per-name errors reported).
    return { certificates: data as CertificatePublic[], errors: [] };
  }
  throw new ApiError(500, "Unexpected batch issue response from the api");
}

export async function issueCertificateBatch(input: BatchIssueInput): Promise<BatchIssueResult> {
  const data: unknown = await request<unknown>("/certificates/batch", {
    method: "POST",
    body: input,
  });
  return normalizeBatchResult(data);
}

export async function revokeCertificate(id: string, reason: string): Promise<CertificatePublic> {
  return request<CertificatePublic>(`/certificates/${encodeURIComponent(id)}/revoke`, {
    method: "POST",
    body: { reason },
  });
}

export async function downloadCertificatePng(cert: CertificatePublic): Promise<void> {
  await downloadFile(`/certificates/${encodeURIComponent(cert.id)}/png`, `${cert.number}.png`);
}

export async function downloadCertificatePdf(cert: CertificatePublic): Promise<void> {
  await downloadFile(`/certificates/${encodeURIComponent(cert.id)}/pdf`, `${cert.number}.pdf`);
}

export async function downloadBatchZip(batchId: string): Promise<void> {
  await downloadFile(
    `/certificates/batch/${encodeURIComponent(batchId)}/zip`,
    `certificates-${batchId}.zip`,
  );
}
