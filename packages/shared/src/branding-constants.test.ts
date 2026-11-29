import { describe, expect, it } from "vitest";
import { CREDITS, FOOTER_TEXT, PRODUCT_NAME } from "./branding.js";
import { CATEGORIES, CERT_EVENT_CODE, ISSUER_ROLE, OFFICIAL_DRAFT, ROLES } from "./constants.js";

describe("branding", () => {
  it("names the product and its author", () => {
    expect(PRODUCT_NAME).toBe("lomi-study");
    expect(FOOTER_TEXT).toContain("Nebiyu Biniyam Solomon");
    expect(CREDITS[0]?.text).toContain("Adonay Solomon");
  });
});

describe("constants", () => {
  it("uses the AASTU-FW26 event code and the three prototype categories", () => {
    expect(CERT_EVENT_CODE).toBe("AASTU-FW26");
    expect(CATEGORIES).toEqual([
      { key: "coordinator", label: "Coordinator", code: "CO" },
      { key: "supervisor", label: "Supervisor", code: "SU" },
      { key: "volunteer", label: "Volunteer", code: "VO" },
    ]);
  });

  it("includes ISSUER in ROLES from Phase 3 (the Phase 1 reservation is spent)", () => {
    expect(ISSUER_ROLE).toBe("ISSUER");
    expect(ROLES).toEqual(["STUDENT", "ADMIN", "ISSUER"]);
    expect((ROLES as readonly string[]).includes("ISSUER")).toBe(true);
  });

  it("defaults to draft-not-official", () => {
    expect(OFFICIAL_DRAFT).toBe(true);
  });
});
