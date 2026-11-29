/**
 * GPA API client. Mirrors lib/api.ts (same-origin base, session cookie,
 * x-csrf-token when present). The api worker builds these endpoints in
 * parallel; every function here matches the Phase 3 contract exactly.
 */
import { ApiError } from "../../lib/api";
import { config } from "../../config";
import type {
  GpaCalculateResult,
  GpaCourseInput,
  GpaCoursePublic,
  GpaProfilePublic,
  GpaTargetResult,
} from "./types";

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1] ?? "") : null;
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (method !== "GET" && method !== "HEAD") {
    const csrf = readCookie("lomi_csrf");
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

export async function fetchGpaProfile(): Promise<GpaProfilePublic> {
  return request<GpaProfilePublic>("/gpa/profile");
}

export async function updateGpaProfile(gradingScaleKey: string): Promise<GpaProfilePublic> {
  return request<GpaProfilePublic>("/gpa/profile", {
    method: "PUT",
    body: { gradingScaleKey },
  });
}

export async function listGpaCourses(semester?: string): Promise<GpaCoursePublic[]> {
  const suffix = semester ? `?semester=${encodeURIComponent(semester)}` : "";
  const data = await request<GpaCoursePublic[] | { courses: GpaCoursePublic[] }>(
    `/gpa/courses${suffix}`,
  );
  return Array.isArray(data) ? data : data.courses;
}

export async function createGpaCourse(input: GpaCourseInput): Promise<GpaCoursePublic> {
  return request<GpaCoursePublic>("/gpa/courses", { method: "POST", body: input });
}

export async function updateGpaCourse(
  id: string,
  input: Partial<GpaCourseInput>,
): Promise<GpaCoursePublic> {
  return request<GpaCoursePublic>(`/gpa/courses/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: input,
  });
}

export async function deleteGpaCourse(id: string): Promise<void> {
  await request<void>(`/gpa/courses/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function calculateGpa(input: {
  courses: Array<{ creditHours: number; grade?: string }>;
  includePlanned?: boolean;
}): Promise<GpaCalculateResult> {
  return request<GpaCalculateResult>("/gpa/calculate", { method: "POST", body: input });
}

export async function solveTargetGpa(input: {
  currentGpa: number;
  earnedCredits: number;
  targetGpa: number;
  remainingCredits: number;
}): Promise<GpaTargetResult> {
  return request<GpaTargetResult>("/gpa/target", { method: "POST", body: input });
}
