/**
 * AI cost + rate limits (Phase 4).
 *
 * Checked BEFORE every provider call, using AiUsageLog sums, and every
 * call is logged AFTER it (services/ai.ts). Caps are hard:
 * - per-user rate: AI_REQUESTS_PER_HOUR requests per rolling hour
 *   (default 30) → 429 AI_RATE_LIMITED.
 * - global daily cost: AI_DAILY_COST_CAP_USD (default $5) → 429
 *   AI_DAILY_CAP_EXCEEDED.
 * - per-user daily cost: AI_USER_DAILY_COST_CAP_USD (default $1) → 429
 *   AI_DAILY_CAP_EXCEEDED.
 *
 * Prices are ESTIMATES for Claude Sonnet-class pricing (defaults $3 / $15
 * per million input/output tokens), not a quote; see docs/AI.md.
 */
import type { PrismaClient } from "@prisma/client";
import {
  AiError,
  DEFAULT_AI_COST_CONFIG,
  estimateCostUsd,
  type AiCostConfig,
} from "@lomi-study/shared";
import type { AppConfig } from "../config.js";

export function aiLimitsConfigFromApp(config: AppConfig): AiCostConfig {
  return {
    dailyCapUsd: config.AI_DAILY_COST_CAP_USD ?? DEFAULT_AI_COST_CONFIG.dailyCapUsd,
    perUserDailyCapUsd:
      config.AI_USER_DAILY_COST_CAP_USD ?? DEFAULT_AI_COST_CONFIG.perUserDailyCapUsd,
    priceInputPerMtokUsd:
      config.AI_PRICE_INPUT_PER_MTOK_USD ?? DEFAULT_AI_COST_CONFIG.priceInputPerMtokUsd,
    priceOutputPerMtokUsd:
      config.AI_PRICE_OUTPUT_PER_MTOK_USD ?? DEFAULT_AI_COST_CONFIG.priceOutputPerMtokUsd,
    perUserRequestsPerHour:
      config.AI_REQUESTS_PER_HOUR ?? DEFAULT_AI_COST_CONFIG.perUserRequestsPerHour,
  };
}

function startOfUtcDay(now: Date): Date {
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  return day;
}

export async function checkAiLimits(
  db: PrismaClient,
  userId: string,
  config: AiCostConfig,
  now: Date = new Date(),
): Promise<void> {
  const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  const recentCount = await db.aiUsageLog.count({
    where: { userId, createdAt: { gte: oneHourAgo } },
  });
  if (recentCount >= config.perUserRequestsPerHour) {
    throw new AiError(
      "AI_RATE_LIMITED",
      `AI rate limit reached: ${config.perUserRequestsPerHour} requests per hour.`,
    );
  }

  const dayStart = startOfUtcDay(now);
  const [globalRows, userRows] = await Promise.all([
    db.aiUsageLog.aggregate({
      where: { createdAt: { gte: dayStart } },
      _sum: { estimatedCostUsd: true },
    }),
    db.aiUsageLog.aggregate({
      where: { userId, createdAt: { gte: dayStart } },
      _sum: { estimatedCostUsd: true },
    }),
  ]);
  const globalSpent = globalRows._sum.estimatedCostUsd ?? 0;
  const userSpent = userRows._sum.estimatedCostUsd ?? 0;
  if (globalSpent >= config.dailyCapUsd) {
    throw new AiError(
      "AI_DAILY_CAP_EXCEEDED",
      `AI daily cost cap reached ($${config.dailyCapUsd.toFixed(2)}).`,
    );
  }
  if (userSpent >= config.perUserDailyCapUsd) {
    throw new AiError(
      "AI_DAILY_CAP_EXCEEDED",
      `Your AI daily cost cap was reached ($${config.perUserDailyCapUsd.toFixed(2)}).`,
    );
  }
}

export interface LogAiUsageInput {
  userId: string;
  provider: string;
  model: string;
  purpose: string;
  inputTokens: number;
  outputTokens: number;
  requestId: string;
}

/** Log one completed AI call and return its estimated USD cost. */
export async function logAiUsage(
  db: PrismaClient,
  input: LogAiUsageInput,
  config: AiCostConfig,
): Promise<number> {
  const cost = estimateCostUsd(input.inputTokens, input.outputTokens, config);
  await db.aiUsageLog.create({
    data: {
      userId: input.userId,
      provider: input.provider,
      model: input.model,
      purpose: input.purpose,
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      estimatedCostUsd: cost,
      requestId: input.requestId,
    },
  });
  return cost;
}
