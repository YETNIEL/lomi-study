/**
 * Per-route rate limits. Auth routes are stricter (10/min) than general
 * routes; in the test environment the limits are raised so the integration
 * suite can exercise the full flow without tripping its own limiter.
 */
import type { AppConfig } from "../config.js";

export function authRateLimit(config: AppConfig): { max: number; timeWindow: string } {
  return config.NODE_ENV === "test"
    ? { max: 1000, timeWindow: "1 minute" }
    : { max: 10, timeWindow: "1 minute" };
}

export function verifyRateLimit(config: AppConfig): { max: number; timeWindow: string } {
  return config.NODE_ENV === "test"
    ? { max: 1000, timeWindow: "1 minute" }
    : { max: 60, timeWindow: "1 minute" };
}

export function globalRateLimit(config: AppConfig): { max: number; timeWindow: string } {
  return config.NODE_ENV === "test"
    ? { max: 10000, timeWindow: "1 minute" }
    : { max: 300, timeWindow: "1 minute" };
}
