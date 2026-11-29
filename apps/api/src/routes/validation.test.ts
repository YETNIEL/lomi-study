import { describe, expect, it } from "vitest";
import {
  batchIssueSchema,
  issueCertificateSchema,
  loginSchema,
  registerSchema,
  revokeCertificateSchema,
} from "@lomi-study/shared";

describe("registerSchema", () => {
  it("accepts a valid registration", () => {
    expect(
      registerSchema.safeParse({
        email: "Student@Example.com",
        password: "twelve-chars-min",
        name: "Nebiyu",
      }).success,
    ).toBe(true);
  });

  it("lowercases the email", () => {
    const parsed = registerSchema.safeParse({
      email: "Student@Example.com",
      password: "twelve-chars-min",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.email).toBe("student@example.com");
  });

  it("rejects a short password and a bad email", () => {
    expect(registerSchema.safeParse({ email: "not-an-email", password: "short" }).success).toBe(
      false,
    );
    expect(registerSchema.safeParse({ email: "a@b.com", password: "short" }).success).toBe(false);
  });
});

describe("loginSchema", () => {
  it("accepts a valid login and rejects a missing password", () => {
    expect(loginSchema.safeParse({ email: "a@b.com", password: "x" }).success).toBe(true);
    expect(loginSchema.safeParse({ email: "a@b.com", password: "" }).success).toBe(false);
  });
});

describe("issueCertificateSchema", () => {
  it("accepts a minimal issue and defaults the program line", () => {
    const parsed = issueCertificateSchema.safeParse({
      templateKey: "coordinator",
      recipientName: "Abebe Tesfaye",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.programLine).toBe("Freshman Welcoming Program");
    }
  });

  it("rejects an unknown template key and an empty name", () => {
    expect(
      issueCertificateSchema.safeParse({ templateKey: "dean", recipientName: "Abebe" }).success,
    ).toBe(false);
    expect(
      issueCertificateSchema.safeParse({ templateKey: "volunteer", recipientName: "  " }).success,
    ).toBe(false);
  });
});

describe("batchIssueSchema", () => {
  it("accepts a batch of recipients", () => {
    expect(
      batchIssueSchema.safeParse({
        templateKey: "volunteer",
        recipients: [{ recipientName: "A" }, { recipientName: "B" }],
      }).success,
    ).toBe(true);
  });

  it("rejects an empty batch and a batch over 500", () => {
    expect(batchIssueSchema.safeParse({ templateKey: "volunteer", recipients: [] }).success).toBe(
      false,
    );
    expect(
      batchIssueSchema.safeParse({
        templateKey: "volunteer",
        recipients: Array.from({ length: 501 }, (_, i) => ({ recipientName: `Name ${i}` })),
      }).success,
    ).toBe(false);
  });
});

describe("revokeCertificateSchema", () => {
  it("requires a non-empty reason", () => {
    expect(revokeCertificateSchema.safeParse({ reason: "Issued in error." }).success).toBe(true);
    expect(revokeCertificateSchema.safeParse({ reason: "   " }).success).toBe(false);
    expect(revokeCertificateSchema.safeParse({}).success).toBe(false);
  });
});
