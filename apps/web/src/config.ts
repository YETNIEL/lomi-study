/**
 * Typed runtime configuration for the lomi-study web app.
 *
 * All values come from Vite environment variables (import.meta.env).
 * Validated with Zod at startup; an invalid value fails fast with a clear
 * console error instead of silently misbehaving at runtime.
 *
 * - VITE_APP_URL: public base URL of this web app, used to build verify
 *   links (QR codes). Defaults to the current origin at runtime.
 * - VITE_API_BASE: API base path. Default "/api/v1" — same origin in
 *   production (nginx proxies /api/* to the api service); in dev the Vite
 *   proxy forwards /api to http://localhost:3001.
 * - VITE_OFFICIAL_DRAFT: "true" while certificates are drafts, not official
 *   AASTU documents (default "true"). Flip only with written authorisation.
 * - VITE_CREST_PATH: crest image served on rendered certificates. Default is
 *   the placeholder; swapping in the real AASTU logo later is a file
 *   replacement only — no code change.
 */
import { z } from "zod";

const envSchema = z.object({
  VITE_APP_URL: z.string().trim().min(1).url().optional(),
  VITE_API_BASE: z
    .string()
    .trim()
    .min(1)
    .regex(/^\//, "VITE_API_BASE must start with /")
    .default("/api/v1"),
  VITE_OFFICIAL_DRAFT: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(["true", "false"]))
    .default("true"),
  VITE_CREST_PATH: z
    .string()
    .trim()
    .min(1)
    .regex(/^\//, "VITE_CREST_PATH must start with /")
    .default("/assets/branding/crest.placeholder.svg"),
});

export interface AppConfig {
  /** Public base URL of the web app (no trailing slash). */
  appUrl: string;
  /** API base path, e.g. "/api/v1". */
  apiBase: string;
  /** While true, certificates are labelled DRAFT, not official. */
  officialDraft: boolean;
  /** Path of the crest image used on rendered certificates. */
  crestPath: string;
}

function loadConfig(): AppConfig {
  const parsed = envSchema.safeParse(import.meta.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    const message = `Invalid lomi-study web configuration: ${issues}`;
    console.error(message);
    throw new Error(message);
  }
  const env = parsed.data;
  const appUrl = (env.VITE_APP_URL ?? window.location.origin).replace(/\/+$/, "");
  return {
    appUrl,
    apiBase: env.VITE_API_BASE.replace(/\/+$/, ""),
    officialDraft: env.VITE_OFFICIAL_DRAFT === "true",
    crestPath: env.VITE_CREST_PATH,
  };
}

export const config: AppConfig = loadConfig();
