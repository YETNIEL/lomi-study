import { describe, expect, it } from "vitest";
import { buildVerifyUrl, formatCertificateNumber } from "@lomi-study/shared";
import { generatePublicToken } from "./certificates.js";

describe("generatePublicToken", () => {
  it("produces 64 hex characters (256 bits)", () => {
    const token = generatePublicToken();
    expect(token).toMatch(/^[0-9a-f]{64}$/);
  });

  it("produces unique tokens", () => {
    const tokens = new Set(Array.from({ length: 1000 }, () => generatePublicToken()));
    expect(tokens.size).toBe(1000);
  });
});

describe("shared certificate utils (imported from @lomi-study/shared)", () => {
  it("formats certificate numbers with 6-digit sequences", () => {
    expect(formatCertificateNumber("AASTU-FW26", "CO", 1)).toBe("AASTU-FW26-CO-000001");
    expect(formatCertificateNumber("AASTU-FW26", "SU", 42)).toBe("AASTU-FW26-SU-000042");
  });

  it("rejects non-positive sequences", () => {
    expect(() => formatCertificateNumber("AASTU-FW26", "CO", 0)).toThrow();
  });

  it("builds verify URLs without double slashes", () => {
    expect(buildVerifyUrl("https://example.com/", "abc123")).toBe(
      "https://example.com/verify/abc123",
    );
  });
});
