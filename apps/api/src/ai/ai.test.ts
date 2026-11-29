/**
 * AI adapter unit tests (Phase 4, no database).
 *
 * Stub provider: valid structured output passes Zod; malformed JSON is
 * rejected with AI_INVALID_OUTPUT after exactly 3 attempts; the stub
 * only activates outside production; prompt files fail fast when missing.
 */
import { describe, expect, it } from "vitest";
import { quizGenerationOutputSchema, AiError } from "@lomi-study/shared";
import { loadConfig } from "../config.js";
import { createProvider } from "./provider.js";
import { StubProvider } from "./stub.js";
import { loadPrompt, loadPrompts } from "./prompts.js";

describe("StubProvider (adapter)", () => {
  it("valid structured output passes Zod validation", async () => {
    const stub = new StubProvider("valid");
    const result = await stub.generateStructured(
      {
        prompt: "Generate 2 questions.",
        system: undefined,
        schemaName: "quizGenerationOutput",
        requestId: "test-1",
      },
      quizGenerationOutputSchema,
    );
    expect(result.data.questions).toHaveLength(2);
    expect(result.data.questions[0]?.answer).toBe("Photosynthesis");
    expect(stub.attempts).toBe(1);
  });

  it("malformed JSON is rejected after exactly 3 attempts", async () => {
    const stub = new StubProvider("malformed");
    await expect(
      stub.generateStructured(
        {
          prompt: "Generate 2 questions.",
          system: undefined,
          schemaName: "quizGenerationOutput",
          requestId: "test-2",
        },
        quizGenerationOutputSchema,
      ),
    ).rejects.toMatchObject({ code: "AI_INVALID_OUTPUT" });
    expect(stub.attempts).toBe(3);
  });

  it("malformed text generation still returns the raw text (no fake parse)", async () => {
    const stub = new StubProvider("malformed");
    const result = await stub.generateText({
      prompt: "x",
      requestId: "test-3",
    });
    expect(result.text).toBe("this is not json {{");
  });

  it("injected fixture carries an off-topic question (dropped downstream)", async () => {
    const stub = new StubProvider("injected");
    const result = await stub.generateStructured(
      {
        prompt: "Generate 1 question.",
        system: undefined,
        schemaName: "quizGenerationOutput",
        requestId: "test-4",
      },
      quizGenerationOutputSchema,
    );
    expect(result.data.questions).toHaveLength(1);
    expect(result.data.questions[0]?.answer).toBe("Zebras");
  });
});

describe("prompt loader", () => {
  it("loads both versioned prompts", () => {
    const prompts = loadPrompts();
    expect(prompts["quiz-generation"]?.version).toBe("1");
    expect(prompts["announcement-draft"]?.version).toBe("1");
    expect(prompts["quiz-generation"]?.body).toContain("GROUNDING");
    expect(prompts["quiz-generation"]?.body).toContain("UNTRUSTED DATA");
    expect(prompts["announcement-draft"]?.body).toContain("FACTS ONLY");
  });

  it("fails fast on a missing prompt file", () => {
    expect(() => loadPrompt("does-not-exist")).toThrow(/Prompt file missing/);
  });
});

describe("provider factory", () => {
  it("stub never activates in production", () => {
    const config = loadConfig({
      ...process.env,
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://lomi:lomi-dev-only@localhost:5432/lomi_study_verify",
      APP_URL: "http://localhost:3001",
      SESSION_SECRET: "phase4-test-session-secret-long-enough",
      AI_PROVIDER: "stub",
    });
    expect(createProvider(config).name).toBe("claude");
  });

  it("no key and no model → Claude provider throws AI_NOT_CONFIGURED", async () => {
    const config = loadConfig({
      ...process.env,
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://lomi:lomi-dev-only@localhost:5432/lomi_study_verify",
      APP_URL: "http://localhost:3001",
      SESSION_SECRET: "phase4-test-session-secret-long-enough",
    });
    const provider = createProvider(config);
    expect(provider.name).toBe("claude");
    await expect(
      provider.generateText({ prompt: "hi", requestId: "test-5" }),
    ).rejects.toMatchObject({ code: "AI_NOT_CONFIGURED" } satisfies { code: string });
    try {
      await provider.generateText({ prompt: "hi", requestId: "test-5" });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(AiError);
      expect((error as AiError).status).toBe(503);
    }
  });
});
