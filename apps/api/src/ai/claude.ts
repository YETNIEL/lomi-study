/**
 * Claude provider (Phase 4) — the only production provider.
 *
 * Uses the official @anthropic-ai/sdk. Model IDs come ONLY from env
 * (AI_MODEL_FAST / AI_MODEL_QUALITY); they are never hardcoded and never
 * defaulted to a real model name — an unset model for the requested tier
 * is AI_NOT_CONFIGURED. The API key comes ONLY from ANTHROPIC_API_KEY,
 * server-side only. Never log the full prompt or document: callers log
 * requestId + purpose + token counts only (see services/ai.ts).
 *
 * UNVERIFIED: no live Claude call has been made in this VM — there is no
 * Anthropic API key here. The provider is exercised with the stub in
 * tests; see docs/AI.md.
 */
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import {
  AiError,
  type GenerateStructuredInput,
  type GenerateStructuredResult,
  type GenerateTextInput,
  type GenerateTextResult,
} from "@lomi-study/shared";
import {
  checkPromptSize,
  generateStructuredWithRetries,
  timeoutSignal,
  type AiProvider,
} from "./provider.js";

export interface ClaudeProviderOptions {
  apiKey?: string;
  fastModel?: string;
  qualityModel?: string;
}

export class ClaudeProvider implements AiProvider {
  readonly name = "claude";
  private readonly client: Anthropic | null;
  private readonly fastModel: string | undefined;
  private readonly qualityModel: string | undefined;

  constructor(options: ClaudeProviderOptions) {
    this.fastModel = options.fastModel;
    this.qualityModel = options.qualityModel;
    this.client = options.apiKey ? new Anthropic({ apiKey: options.apiKey }) : null;
  }

  private modelFor(tier: "fast" | "quality" | undefined): string {
    const model = tier === "quality" ? this.qualityModel : this.fastModel;
    if (!this.client) {
      throw new AiError(
        "AI_NOT_CONFIGURED",
        "AI is not configured: ANTHROPIC_API_KEY is not set on the server.",
      );
    }
    if (!model) {
      const varName = tier === "quality" ? "AI_MODEL_QUALITY" : "AI_MODEL_FAST";
      throw new AiError(
        "AI_NOT_CONFIGURED",
        `AI is not configured: ${varName} is not set on the server.`,
      );
    }
    return model;
  }

  async generateText(input: GenerateTextInput): Promise<GenerateTextResult> {
    checkPromptSize(input);
    const model = this.modelFor(input.modelTier ?? "fast");
    const { signal, cancel } = timeoutSignal();
    try {
      const response = await this.client?.messages.create(
        {
          model,
          max_tokens: input.maxTokens ?? 1024,
          // NOTE: @anthropic-ai/sdk 1.14's messages API exposes no
          // temperature/top_p sampling params, so GenerateTextInput's
          // optional temperature is accepted but not forwarded.
          system: input.system,
          messages: [{ role: "user", content: input.prompt }],
        },
        { signal },
      );
      if (!response) throw new AiError("AI_PROVIDER_ERROR", "Claude returned no response.");
      const text = response.content
        .filter((block): block is Anthropic.TextBlock => block.type === "text")
        .map((block) => block.text)
        .join("");
      return {
        text,
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
        model: response.model,
      };
    } catch (error) {
      throw toAiError(error);
    } finally {
      cancel();
    }
  }

  async generateStructured<T>(
    input: GenerateStructuredInput,
    schema: z.ZodType<T>,
  ): Promise<GenerateStructuredResult<T>> {
    return generateStructuredWithRetries(
      (prompt, system) =>
        this.generateText({
          prompt,
          system,
          maxTokens: input.maxTokens ?? 4096,
          modelTier: input.modelTier ?? "quality",
          requestId: input.requestId,
        }),
      input,
      schema,
    );
  }
}

function toAiError(error: unknown): AiError {
  if (error instanceof AiError) return error;
  if (error instanceof Error) {
    if (error.name === "AbortError" || /aborted|timeout/i.test(error.message)) {
      return new AiError("AI_TIMEOUT", "The AI provider timed out (60s).");
    }
    if (error instanceof Anthropic.APIError) {
      const status = error.status ?? 502;
      if (status === 401 || status === 403) {
        return new AiError(
          "AI_NOT_CONFIGURED",
          "The AI provider rejected the server credentials; AI is not configured correctly.",
          503,
        );
      }
      if (status === 429) {
        return new AiError("AI_RATE_LIMITED", "The AI provider rate-limited the request.");
      }
      return new AiError("AI_PROVIDER_ERROR", `AI provider error (HTTP ${status}).`, 502);
    }
    return new AiError("AI_PROVIDER_ERROR", `AI provider error: ${error.message}`);
  }
  return new AiError("AI_PROVIDER_ERROR", "AI provider error.");
}
