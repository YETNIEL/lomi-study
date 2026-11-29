/**
 * AI service layer (Phase 4) — the ONLY way routes call a provider.
 *
 * Every call: check limits BEFORE the call (limits.ts), call the
 * provider, log the call to AiUsageLog AFTER it. Never log the full
 * prompt or the full user document — only requestId, purpose and token
 * counts reach the logs (the provider itself never logs prompts either).
 */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { AiError, quizGenerationOutputSchema, type QuizGenerationOutput } from "@lomi-study/shared";
import type { AppConfig } from "../config.js";
import { createProvider, type AiProvider } from "../ai/provider.js";
import { aiLimitsConfigFromApp, checkAiLimits, logAiUsage } from "../ai/limits.js";
import { loadPrompt, type LoadedPrompt } from "../ai/prompts.js";
import { chunkSourceText, type ExtractedPage } from "./files.js";

export interface AiCallOptions {
  purpose: string;
  modelTier?: "fast" | "quality";
  maxTokens?: number;
  temperature?: number;
}

export interface AiTextCallResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  model: string;
  requestId: string;
  estimatedCostUsd: number;
}

/**
 * One guarded text call: limits → provider → usage log. `system` and
 * `prompt` are never logged.
 */
export async function runAiText(
  db: PrismaClient,
  userId: string,
  config: AppConfig,
  prompt: string,
  system: string | undefined,
  options: AiCallOptions,
  provider: AiProvider = createProvider(config),
): Promise<AiTextCallResult> {
  const limits = aiLimitsConfigFromApp(config);
  await checkAiLimits(db, userId, limits);
  const requestId = randomUUID();
  const result = await provider.generateText({
    prompt,
    system,
    maxTokens: options.maxTokens,
    temperature: options.temperature,
    modelTier: options.modelTier ?? "fast",
    requestId,
  });
  const cost = await logAiUsage(
    db,
    {
      userId,
      provider: provider.name,
      model: result.model,
      purpose: options.purpose,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      requestId,
    },
    limits,
  );
  return { ...result, requestId, estimatedCostUsd: cost };
}

export interface DraftAnnouncementInput {
  title: string;
  body: string;
  facts?: string;
  tone: "formal" | "friendly" | "urgent";
  language: "en" | "am";
}

export interface DraftAnnouncementResult {
  draft: string;
  language: "en" | "am";
  tone: "formal" | "friendly" | "urgent";
  model: string;
  requestId: string;
}

/**
 * Draft an announcement from ONLY the facts the user entered. The
 * prompt forbids inventing dates, names, places or numbers; the facts
 * travel inside a delimited <facts> block.
 */
export async function draftAnnouncement(
  db: PrismaClient,
  userId: string,
  config: AppConfig,
  input: DraftAnnouncementInput,
  provider: AiProvider = createProvider(config),
  promptOverride?: LoadedPrompt,
): Promise<DraftAnnouncementResult> {
  const promptFile = promptOverride ?? loadPrompt("announcement-draft");
  const factsBlock = [
    `Title: ${input.title}`,
    `Body: ${input.body}`,
    input.facts ? `Extra facts: ${input.facts}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const prompt =
    `${promptFile.body}\n\n` +
    `<facts>\n${factsBlock}\n</facts>\n\n` +
    `Tone: ${input.tone}\nLanguage: ${input.language}\n\n` +
    `Return ONLY JSON matching the output schema.`;
  const result = await runAiText(
    db,
    userId,
    config,
    prompt,
    undefined,
    { purpose: "announcement-draft", modelTier: "fast", maxTokens: 1024 },
    provider,
  );
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.text);
  } catch {
    throw new AiError("AI_INVALID_OUTPUT", "AI returned a draft that was not valid JSON.");
  }
  const draftSchema = z.object({
    draft: z.string().trim().min(1).max(4000),
    language: z.enum(["en", "am"]),
  });
  const validated = draftSchema.safeParse(parsed);
  if (!validated.success) {
    throw new AiError("AI_INVALID_OUTPUT", "AI returned a draft in an unexpected shape.");
  }
  return {
    draft: validated.data.draft,
    language: validated.data.language,
    tone: input.tone,
    model: result.model,
    requestId: result.requestId,
  };
}

export interface GenerateQuizInput {
  fileId: string;
  count: number;
  types?: Array<"MCQ" | "TRUE_FALSE" | "FILL_BLANK" | "SHORT_ANSWER">;
  allowOutsideKnowledge: boolean;
  pages: ExtractedPage[];
}

/**
 * Generate quiz questions from extracted source text with the QUALITY
 * model. The source travels inside a delimited <source> block; the
 * prompt carries the grounding + untrusted-data rules. Returns the
 * Zod-validated model output (excerpt validation happens in
 * services/quiz.ts, which drops questions whose excerpt is not verbatim
 * in the source).
 */
export async function generateQuizQuestions(
  db: PrismaClient,
  userId: string,
  config: AppConfig,
  input: GenerateQuizInput,
  provider: AiProvider = createProvider(config),
  promptOverride?: LoadedPrompt,
): Promise<QuizGenerationOutput> {
  const promptFile = promptOverride ?? loadPrompt("quiz-generation");
  const chunks = chunkSourceText(input.pages);
  const sourceBlock = chunks
    .map((chunk) => `[page ${chunk.page}]\n${chunk.text}`)
    .join("\n\n")
    .slice(0, 90_000);
  const prompt =
    `${promptFile.body}\n\n` +
    `Requested count: ${input.count}\n` +
    `Question types: ${(input.types ?? ["MCQ", "TRUE_FALSE", "FILL_BLANK", "SHORT_ANSWER"]).join(", ")}\n` +
    `allowOutsideKnowledge: ${input.allowOutsideKnowledge}\n\n` +
    `<source>\n${sourceBlock}\n</source>\n\n` +
    `Return ONLY JSON matching the output schema.`;
  const limits = aiLimitsConfigFromApp(config);
  await checkAiLimits(db, userId, limits);
  const requestId = randomUUID();
  const result = await provider.generateStructured(
    {
      prompt,
      system: undefined,
      schemaName: "quizGenerationOutput",
      maxTokens: 4096,
      modelTier: "quality",
      requestId,
    },
    quizGenerationOutputSchema,
  );
  await logAiUsage(
    db,
    {
      userId,
      provider: provider.name,
      model: result.model,
      purpose: "quiz-generation",
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      requestId,
    },
    limits,
  );
  return result.data;
}
