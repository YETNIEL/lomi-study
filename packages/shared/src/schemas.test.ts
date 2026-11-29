import { describe, expect, it } from "vitest";
import {
  batchIssueSchema,
  issueCertificateSchema,
  loginSchema,
  registerSchema,
  requestPasswordResetSchema,
  resetPasswordSchema,
  revokeCertificateSchema,
  verifyTokenSchema,
} from "./schemas.js";

describe("registerSchema", () => {
  it("accepts a valid registration and normalises the email", () => {
    const parsed = registerSchema.parse({
      email: "  Nebiyu@Example.com ",
      password: "correct-horse-battery-staple",
      name: "Nebiyu",
    });
    expect(parsed.email).toBe("nebiyu@example.com");
  });

  it("rejects a bad email and a short password", () => {
    expect(() =>
      registerSchema.parse({ email: "not-an-email", password: "long-enough-password" }),
    ).toThrow();
    expect(() => registerSchema.parse({ email: "a@example.com", password: "short" })).toThrow();
  });
});

describe("loginSchema", () => {
  it("requires a non-empty password", () => {
    expect(() => loginSchema.parse({ email: "a@example.com", password: "" })).toThrow();
    expect(loginSchema.parse({ email: "a@example.com", password: "x" }).email).toBe(
      "a@example.com",
    );
  });
});

describe("reset password schemas", () => {
  it("requestPasswordResetSchema only needs an email", () => {
    expect(requestPasswordResetSchema.parse({ email: "a@example.com" })).toEqual({
      email: "a@example.com",
    });
  });

  it("resetPasswordSchema requires a token and a long-enough new password", () => {
    expect(() => resetPasswordSchema.parse({ token: "tok", newPassword: "short" })).toThrow();
    expect(
      resetPasswordSchema.parse({ token: "tok", newPassword: "long-enough-password" }).token,
    ).toBe("tok");
  });
});

describe("issueCertificateSchema", () => {
  it("defaults programLine to Freshman Welcoming Program", () => {
    const parsed = issueCertificateSchema.parse({
      templateKey: "coordinator",
      recipientName: "Yared Arega",
    });
    expect(parsed.programLine).toBe("Freshman Welcoming Program");
    // The certificate number is assigned server-side, never by the caller.
    expect("number" in parsed).toBe(false);
  });

  it("rejects an unknown template key and a blank recipient", () => {
    expect(() =>
      issueCertificateSchema.parse({ templateKey: "president", recipientName: "Yared Arega" }),
    ).toThrow();
    expect(() =>
      issueCertificateSchema.parse({ templateKey: "volunteer", recipientName: "   " }),
    ).toThrow();
  });
});

describe("batchIssueSchema", () => {
  it("accepts 1 to 500 recipients", () => {
    const one = batchIssueSchema.parse({
      templateKey: "volunteer",
      recipients: [{ recipientName: "Ribka Tewodros" }],
    });
    expect(one.recipients).toHaveLength(1);
    expect(() => batchIssueSchema.parse({ templateKey: "volunteer", recipients: [] })).toThrow();
    expect(() =>
      batchIssueSchema.parse({
        templateKey: "volunteer",
        recipients: Array.from({ length: 501 }, (_, i) => ({ recipientName: `Person ${i}` })),
      }),
    ).toThrow();
  });
});

describe("revokeCertificateSchema and verifyTokenSchema", () => {
  it("revocation needs a reason", () => {
    expect(() => revokeCertificateSchema.parse({ reason: "  " })).toThrow();
    expect(revokeCertificateSchema.parse({ reason: "Issued to the wrong person." }).reason).toBe(
      "Issued to the wrong person.",
    );
  });

  it("verify token must be non-empty", () => {
    expect(() => verifyTokenSchema.parse({ token: "" })).toThrow();
    expect(verifyTokenSchema.parse({ token: "abc123" }).token).toBe("abc123");
  });
});
