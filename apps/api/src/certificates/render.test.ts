import { describe, expect, it } from "vitest";
import { templateSeeds } from "../../prisma/seed-data.js";
import type { CertificateDesign } from "@lomi-study/shared";
import type { CertificatePublicRow } from "../services/certificates.js";
import { buildCertificateHtml } from "./render.js";

function sampleCert(overrides: Partial<CertificatePublicRow> = {}): CertificatePublicRow {
  return {
    id: "cert-1",
    number: "AASTU-FW26-CO-000001",
    publicToken: "a".repeat(64),
    eventCode: "AASTU-FW26",
    sequence: 1,
    batchId: null,
    recipientName: "Abebe Tesfaye",
    programLine: "Freshman Welcoming Program",
    dateText: "28 November 2026",
    placeText: "Addis Ababa",
    presidentName: "Dr. Example President",
    presidentTitle: "President, AASTU",
    citation: templateSeeds[0]?.citation ?? "",
    signatureImageUrl: null,
    status: "VALID",
    issuedAt: new Date("2026-11-28T10:00:00.000Z").toISOString(),
    revokedAt: null,
    revokeReason: null,
    templateKey: "coordinator",
    issuedById: "admin-1",
    ...overrides,
  };
}

describe("buildCertificateHtml", () => {
  const design = templateSeeds[0]?.designJson as CertificateDesign;
  const qr = "data:image/png;base64,iVBORw0KGgo=";

  it("renders the recipient, number, citation and QR", () => {
    const html = buildCertificateHtml(sampleCert(), design, qr, {
      appUrl: "http://localhost:3001",
      crestPath: "/assets/branding/crest.placeholder.svg",
      officialDraft: true,
    });
    expect(html).toContain("Abebe Tesfaye");
    expect(html).toContain("AASTU-FW26-CO-000001");
    expect(html).toContain("outstanding leadership as a Coordinator");
    expect(html).toContain(qr);
    expect(html).toContain("http://localhost:3001/verify/");
    expect(html).toContain("#fdf8ec"); // coordinator background from designJson
    expect(html).toContain("#16233f"); // coordinator accent from designJson
  });

  it("shows the DRAFT banner while OFFICIAL_DRAFT is true, and not otherwise", () => {
    const draftHtml = buildCertificateHtml(sampleCert(), design, qr, {
      appUrl: "http://localhost:3001",
      crestPath: "/assets/branding/crest.placeholder.svg",
      officialDraft: true,
    });
    expect(draftHtml).toContain("DRAFT — not an official AASTU document");
    const officialHtml = buildCertificateHtml(sampleCert(), design, qr, {
      appUrl: "http://localhost:3001",
      crestPath: "/assets/branding/crest.placeholder.svg",
      officialDraft: false,
    });
    expect(officialHtml).not.toContain("DRAFT — not an official AASTU document");
  });

  it("marks revoked certificates with a REVOKED stamp and the reason", () => {
    const html = buildCertificateHtml(
      sampleCert({ status: "REVOKED", revokeReason: "Issued in error." }),
      design,
      qr,
      {
        appUrl: "http://localhost:3001",
        crestPath: "/assets/branding/crest.placeholder.svg",
        officialDraft: true,
      },
    );
    expect(html).toContain("REVOKED");
    expect(html).toContain("Issued in error.");
  });

  it("escapes recipient names so markup cannot break out", () => {
    const html = buildCertificateHtml(
      sampleCert({ recipientName: "<script>alert(1)</script>" }),
      design,
      qr,
      {
        appUrl: "http://localhost:3001",
        crestPath: "/assets/branding/crest.placeholder.svg",
        officialDraft: true,
      },
    );
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });
});
