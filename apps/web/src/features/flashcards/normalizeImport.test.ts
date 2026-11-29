import { describe, expect, it } from "vitest";
import { normalizeImportResult } from "./flashcardsApi";

describe("normalizeImportResult", () => {
  it("passes string errors through unchanged", () => {
    expect(normalizeImportResult({ imported: 2, skipped: 1, errors: ["Row 3: bad"] })).toEqual({
      imported: 2,
      skipped: 1,
      errors: ["Row 3: bad"],
    });
  });

  it("converts the API's {row, message} error objects to strings", () => {
    expect(
      normalizeImportResult({
        imported: 1,
        skipped: 1,
        errors: [{ row: 2, message: "front and back are required." }],
      }),
    ).toEqual({
      imported: 1,
      skipped: 1,
      errors: ["Row 2: front and back are required."],
    });
  });

  it("defaults missing counts to zero", () => {
    expect(normalizeImportResult({})).toEqual({ imported: 0, skipped: 0, errors: [] });
  });
});
