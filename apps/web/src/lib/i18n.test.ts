import { describe, expect, it } from "vitest";
import { translate } from "./i18n";

describe("i18n fallback", () => {
  it("returns the English string for an existing key", () => {
    expect(translate("nav.home", "en")).toBe("Home");
  });

  it("returns the Amharic string for an existing Amharic key", () => {
    expect(translate("nav.home", "am")).toBe("መነሻ");
  });

  it("falls back to English for every key in the empty om scaffold", () => {
    expect(translate("nav.home", "om")).toBe("Home");
    expect(translate("verify.validTitle", "om")).toBe("Valid certificate");
    expect(translate("admin.issueTitle", "om")).toBe("Issue certificates");
  });

  it("falls back to English when a key is missing from Amharic", () => {
    expect(translate("common.actions", "am")).toBe("እርምጃዎች");
  });

  it("returns the key itself when it exists in no locale", () => {
    expect(translate("no.such.key", "om")).toBe("no.such.key");
  });
});
