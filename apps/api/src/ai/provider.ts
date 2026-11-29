/**
 * AI provider interface and factory (Phase 4).
 *
 * A provider only knows how to talk to ONE backend. Limits, cost logging
 * and prompt loading live outside it (limits.ts, services/ai.ts,
 * prompts.ts), so a provider can never bypass them by being called
 * directly from a route — routes must go through services/ai.ts.
 *
 * `generateStructured` validates the provider's raw JSON against the
 * caller's Zod schema and retries up to 2 times (3 attempts total),
 * re-prompting with the validation error, before throwing
 * `AI_INVALID_OUTPUT`. It never returns partial garbage.
 */
import { z } from "zod";
import {
  AI_CALL_TIMEOUT_MS,
  AI_MAX_PROMPT_CHARS,
  AI_STRUCTURED_MAX_ATTEMPTS,
  AiError,
  type GenerateStructuredInput,
  type GenerateStructuredResult,
  type GenerateTextInput,
  type GenerateTextResult,
} from "@lomi-study/shared";
import type { AppConfig } from "../config.js";
import { ClaudeProvider } from "./claude.js";
import { StubProvider, type StubMode } from "./stub.js";

export interface AiProvider {
  name: string;
  generateText(input: GenerateTextInput): Promise<GenerateTextResult>;
  generateStructured<T>(
    input: GenerateStructuredInput,
    schema: z.ZodType<T>,
  ): Promise<GenerateStructuredResult<T>>;
}

/** Reject oversized requests before any provider call (413-style). */
export function checkPromptSize(input: { prompt: string; system?: string }): void {
  const size = input.prompt.length + (input.system?.length ?? 0);
  if (size > AI_MAX_PROMPT_CHARS) {
    throw new AiError(
      "AI_PROVIDER_ERROR",
      `AI request is too large (${size} chars; limit ${AI_MAX_PROMPT_CHARS}).`,
      413,
    );
  }
}

export function timeoutSignal(ms: number = AI_CALL_TIMEOUT_MS): {
  signal: AbortSignal;
  cancel: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return {
    signal: controller.signal,
    cancel: () => clearTimeout(timer),
  };
}

/**
 * Shared structured-output loop: parse the raw text as JSON, validate it,
 * and on failure re-prompt with the validation error. `generateRaw` is
 * the provider's text call; it is invoked at most 3 times.
 */
export async function generateStructuredWithRetries<T>(
  generateRaw: (prompt: string, system: string | undefined) => Promise<GenerateTextResult>,
  input: GenerateStructuredInput,
  schema: z.ZodType<T>,
): Promise<GenerateStructuredResult<T>> {
  checkPromptSize(input);
  let prompt = input.prompt;
  let lastError: string | null = null;
  for (let attempt = 1; attempt <= AI_STRUCTURED_MAX_ATTEMPTS; attempt += 1) {
    const result = await generateRaw(prompt, input.system);
    let parsed: unknown;
    try {
      parsed = JSON.parse(extractJson(result.text));
    } catch {
      lastError = "Response was not valid JSON.";
      prompt = repromptWithError(input.prompt, lastError);
      continue;
    }
    const validated = schema.safeParse(parsed);
    if (validated.success) {
      return {
        data: validated.data,
        rawText: result.text,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        model: result.model,
      };
    }
    lastError = validated.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    prompt = repromptWithError(input.prompt, lastError);
  }
  throw new AiError(
    "AI_INVALID_OUTPUT",
    `AI returned invalid structured output after ${AI_STRUCTURED_MAX_ATTEMPTS} attempts: ${lastError ?? "unknown error"}`,
  );
}

/**
 * The model is asked for JSON only, but some providers wrap it in fences
 * or prose. Accept a fenced ```json block or the first {...} span; anything
 * else is passed through and fails JSON.parse honestly.
 */
export function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced?.[1]) return fenced[1].trim();
  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return text.slice(firstBrace, lastBrace + 1);
  }
  return text;
}

function repromptWithError(originalPrompt: string, error: string): string {
  return (
    `${originalPrompt}\n\n` +
    `Your previous response failed validation: ${error}\n` +
    `Return ONLY valid JSON matching the requested schema. Do not add prose, ` +
    `markdown fences, or commentary.`
  );
}

/**
 * Provider factory. The stub activates ONLY outside production
 * (NODE_ENV=test, or AI_PROVIDER=stub with NODE_ENV!=production); in
 * production a stub request silently falls through to Claude, which
 * returns 503 AI_NOT_CONFIGURED when no key is set — it can never
 * return a fake success.
 */
export function createProvider(config: AppConfig): AiProvider {
  const stubMode: StubMode = config.AI_STUB_MODE ?? "valid";
  if (config.AI_PROVIDER === "stub" && config.NODE_ENV !== "production") {
    return new StubProvider(stubMode);
  }
  return new ClaudeProvider({
    apiKey: config.ANTHROPIC_API_KEY,
    fastModel: config.AI_MODEL_FAST,
    qualityModel: config.AI_MODEL_QUALITY,
  });
}

export function isStubEnabled(config: AppConfig): boolean {
  return config.AI_PROVIDER === "stub" && config.NODE_ENV !== "production";
}
