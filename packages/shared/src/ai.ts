/**
 * AI adapter contracts (Phase 4) — shared by the api and the web app.
 *
 * The api never calls a provider directly from a route: routes go through
 * the adapter (`apps/api/src/ai/`), which enforces the cost/rate limits in
 * `limits.ts` and logs every call to `AiUsageLog`. The provider itself
 * only knows how to talk to one backend (Claude, or the test-only stub).
 *
 * Prices here are ESTIMATES for Claude Sonnet-class pricing, not a quote
 * from Anthropic; they exist so the daily cap can be enforced in dollars.
 * See docs/AI.md.
 */

export type AiProviderName = "claude" | "stub";

export type AiModelTier = "fast" | "quality";

export interface GenerateTextInput {
  prompt: string;
  system?: string;
  maxTokens?: number;
  temperature?: number;
  /** Model tier the caller chose (FAST for drafts, QUALITY for quizzes). */
  modelTier?: AiModelTier;
  requestId: string;
}

export interface GenerateTextResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  model: string;
}

export interface GenerateStructuredInput {
  prompt: string;
  system?: string;
  /** Name of the output schema, for logging and for the re-prompt on retry. */
  schemaName: string;
  maxTokens?: number;
  modelTier?: AiModelTier;
  requestId: string;
}

export interface GenerateStructuredResult<T> {
  data: T;
  rawText: string;
  inputTokens: number;
  outputTokens: number;
  model: string;
}

export type AiErrorCode =
  | "AI_NOT_CONFIGURED"
  | "AI_RATE_LIMITED"
  | "AI_DAILY_CAP_EXCEEDED"
  | "AI_TIMEOUT"
  | "AI_INVALID_OUTPUT"
  | "AI_PROVIDER_ERROR";

/** HTTP status each AI error code maps to at the API boundary. */
export const AI_ERROR_STATUS: Record<AiErrorCode, number> = {
  AI_NOT_CONFIGURED: 503,
  AI_RATE_LIMITED: 429,
  AI_DAILY_CAP_EXCEEDED: 429,
  AI_TIMEOUT: 504,
  AI_INVALID_OUTPUT: 502,
  AI_PROVIDER_ERROR: 502,
};

export class AiError extends Error {
  readonly code: AiErrorCode;
  readonly status: number;

  constructor(code: AiErrorCode, message: string, status?: number) {
    super(message);
    this.name = "AiError";
    this.code = code;
    this.status = status ?? AI_ERROR_STATUS[code];
  }
}

export interface AiCostConfig {
  /** Hard daily cost cap, in USD, across ALL users (default $5). */
  dailyCapUsd: number;
  /** Hard daily cost cap, in USD, per user (default $1). */
  perUserDailyCapUsd: number;
  /** Estimated price per million input tokens, USD (default 3.00). */
  priceInputPerMtokUsd: number;
  /** Estimated price per million output tokens, USD (default 15.00). */
  priceOutputPerMtokUsd: number;
  /** Max AI requests per user per rolling hour (default 30). */
  perUserRequestsPerHour: number;
}

export const DEFAULT_AI_COST_CONFIG: AiCostConfig = {
  dailyCapUsd: 5,
  perUserDailyCapUsd: 1,
  priceInputPerMtokUsd: 3.0,
  priceOutputPerMtokUsd: 15.0,
  perUserRequestsPerHour: 30,
};

/** Estimated USD cost of one call, from the token counts the provider reported. */
export function estimateCostUsd(
  inputTokens: number,
  outputTokens: number,
  config: AiCostConfig,
): number {
  return (
    (inputTokens / 1_000_000) * config.priceInputPerMtokUsd +
    (outputTokens / 1_000_000) * config.priceOutputPerMtokUsd
  );
}

/**
 * Hard limit on the size of a single AI request (prompt + system, chars).
 * Larger requests are rejected before any provider call (413-style).
 */
export const AI_MAX_PROMPT_CHARS = 100_000;

/** Max wall-clock time for one provider call (AbortController, 60s). */
export const AI_CALL_TIMEOUT_MS = 60_000;

/** Structured-output attempts: 1 initial + 2 re-prompts on validation failure. */
export const AI_STRUCTURED_MAX_ATTEMPTS = 3;
