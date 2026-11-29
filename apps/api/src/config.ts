/**
 * Environment configuration for the lomi-study API.
 *
 * Every setting comes from the environment (see .env.example at the repo
 * root). Nothing secret is defaulted to a production-usable value:
 * SESSION_SECRET falls back to a dev-only value only when NODE_ENV is not
 * "production", and the fallback is logged loudly at boot.
 *
 * AI_MODEL_FAST / AI_MODEL_QUALITY are read here (they are part of the
 * Phase 1 env contract) but are NOT used anywhere in Phase 1 — no AI calls
 * are made by this service yet.
 */

import { z } from "zod";

const booleanFromEnv = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((value) => {
      if (value === undefined || value === "") return fallback;
      return value.toLowerCase() === "true" || value === "1";
    });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().trim().min(1).default("0.0.0.0"),
  DATABASE_URL: z.string().trim().min(1),
  APP_URL: z
    .string()
    .trim()
    .min(1)
    .default("http://localhost:3001")
    .transform((value) => value.replace(/\/+$/, "")),
  SESSION_SECRET: z.string().trim().min(1).optional(),
  ADMIN_EMAIL: z.string().trim().toLowerCase().email().optional(),
  ADMIN_PASSWORD: z.string().trim().min(12).optional(),
  ADMIN_NAME: z.string().trim().min(1).default("Administrator"),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((value) => {
      if (value === undefined || value === "") return undefined;
      return value.toLowerCase() === "true" || value === "1";
    }),
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_USER: z.string().trim().optional(),
  SMTP_PASS: z.string().trim().optional(),
  SMTP_FROM: z.string().trim().optional(),
  CREST_PATH: z.string().trim().min(1).default("/assets/branding/crest.placeholder.svg"),
  OFFICIAL_DRAFT: booleanFromEnv(true),
  AI_MODEL_FAST: z.string().trim().optional(),
  AI_MODEL_QUALITY: z.string().trim().optional(),
  ANTHROPIC_API_KEY: z.string().trim().optional(),
  AI_PROVIDER: z.enum(["claude", "stub"]).optional(),
  AI_STUB_MODE: z.enum(["valid", "malformed", "injected"]).optional(),
  AI_DAILY_COST_CAP_USD: z.coerce.number().positive().default(5),
  AI_USER_DAILY_COST_CAP_USD: z.coerce.number().positive().default(1),
  AI_REQUESTS_PER_HOUR: z.coerce.number().int().positive().default(30),
  AI_PRICE_INPUT_PER_MTOK_USD: z.coerce.number().nonnegative().default(3),
  AI_PRICE_OUTPUT_PER_MTOK_USD: z.coerce.number().nonnegative().default(15),
  PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH: z.string().trim().optional(),
});

export type AppConfig = Omit<z.infer<typeof envSchema>, "SESSION_SECRET" | "COOKIE_SECURE"> & {
  sessionSecret: string;
  smtpConfigured: boolean;
  /** Resolved in loadConfig: explicit env value, else true in production. */
  COOKIE_SECURE: boolean;
};

const DEV_SESSION_SECRET = "dev-only-session-secret-change-me-in-production";

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  const raw = parsed.data;
  let sessionSecret = raw.SESSION_SECRET;
  if (!sessionSecret) {
    if (raw.NODE_ENV === "production") {
      throw new Error(
        "Invalid environment configuration: SESSION_SECRET is required in production.",
      );
    }
    sessionSecret = DEV_SESSION_SECRET;

    console.warn(
      "[lomi-study] WARNING: SESSION_SECRET is not set; using a dev-only fallback secret. " +
        "Do not use this configuration in production.",
    );
  }
  const smtpConfigured = Boolean(raw.SMTP_HOST && raw.SMTP_USER && raw.SMTP_PASS);
  if (!smtpConfigured && raw.NODE_ENV === "production") {
    console.warn(
      "[lomi-study] WARNING: SMTP is not configured; verification and password-reset " +
        "links will only be logged server-side. See docs for the production SMTP setup.",
    );
  }
  // Omit the raw secret from the returned config object.
  const { SESSION_SECRET: _sessionSecret, ...rest } = raw;
  void _sessionSecret;
  // Secure cookies default to on in production (brief: Secure when the app
  // is served over https); explicit COOKIE_SECURE=false overrides that.
  const cookieSecure = raw.COOKIE_SECURE ?? raw.NODE_ENV === "production";
  return { ...rest, COOKIE_SECURE: cookieSecure, sessionSecret, smtpConfigured };
}
