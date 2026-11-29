import { describe, expect, it } from "vitest";
import { hashPassword, signToken, verifyPassword, verifySignedToken } from "./auth.js";

const SECRET = "test-session-secret-that-is-long-enough";

describe("argon2id password hashing", () => {
  it("hashes and verifies the correct password", async () => {
    const hash = await hashPassword("correct-horse-battery-staple");
    expect(hash).not.toContain("correct-horse-battery-staple");
    expect(await verifyPassword(hash, "correct-horse-battery-staple")).toBe(true);
  });

  it("rejects the wrong password", async () => {
    const hash = await hashPassword("correct-horse-battery-staple");
    expect(await verifyPassword(hash, "wrong-password-here")).toBe(false);
  });

  it("rejects a malformed hash instead of throwing", async () => {
    expect(await verifyPassword("not-a-hash", "whatever-password")).toBe(false);
  });
});

describe("HMAC-signed tokens (password reset / email verify)", () => {
  it("signs and verifies a token for the right type", () => {
    const token = signToken(SECRET, "password_reset", "user-123", 60_000);
    expect(verifySignedToken(SECRET, "password_reset", token)).toEqual({ userId: "user-123" });
  });

  it("rejects a token used for the wrong purpose", () => {
    const token = signToken(SECRET, "password_reset", "user-123", 60_000);
    expect(verifySignedToken(SECRET, "email_verify", token)).toBeNull();
  });

  it("rejects a tampered token", () => {
    const token = signToken(SECRET, "password_reset", "user-123", 60_000);
    const tampered = `${token.slice(0, -2)}aa`;
    expect(verifySignedToken(SECRET, "password_reset", tampered)).toBeNull();
  });

  it("rejects an expired token", () => {
    const token = signToken(SECRET, "password_reset", "user-123", -1);
    expect(verifySignedToken(SECRET, "password_reset", token)).toBeNull();
  });

  it("rejects a token signed with a different secret", () => {
    const token = signToken("another-secret-that-is-long", "email_verify", "user-123", 60_000);
    expect(verifySignedToken(SECRET, "email_verify", token)).toBeNull();
  });
});
