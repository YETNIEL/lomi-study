import { describe, expect, it } from "vitest";
import { validateSignatureFile } from "./signatureValidation";

function pngFile(name = "sig.png"): File {
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  return new File([bytes], name, { type: "image/png" });
}

function jpegFile(): File {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  return new File([bytes], "sig.jpg", { type: "image/jpeg" });
}

function webpFile(): File {
  const bytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  return new File([bytes], "sig.webp", { type: "image/webp" });
}

describe("validateSignatureFile", () => {
  it("accepts a real PNG", async () => {
    await expect(validateSignatureFile(pngFile())).resolves.toEqual({ ok: true });
  });

  it("accepts a real JPEG", async () => {
    await expect(validateSignatureFile(jpegFile())).resolves.toEqual({ ok: true });
  });

  it("accepts a real WebP", async () => {
    await expect(validateSignatureFile(webpFile())).resolves.toEqual({ ok: true });
  });

  it("rejects a non-image MIME type", async () => {
    const file = new File(["hello"], "sig.txt", { type: "text/plain" });
    await expect(validateSignatureFile(file)).resolves.toEqual({ ok: false, error: "type" });
  });

  it("rejects a file whose magic bytes do not match its claimed type", async () => {
    const bytes = new Uint8Array([0x68, 0x65, 0x6c, 0x6c, 0x6f]);
    const file = new File([bytes], "fake.png", { type: "image/png" });
    await expect(validateSignatureFile(file)).resolves.toEqual({ ok: false, error: "magic" });
  });

  it("rejects a file over 2 MB", async () => {
    const bytes = new Uint8Array(2 * 1024 * 1024 + 1);
    bytes[0] = 0x89;
    bytes[1] = 0x50;
    bytes[2] = 0x4e;
    bytes[3] = 0x47;
    const file = new File([bytes], "big.png", { type: "image/png" });
    await expect(validateSignatureFile(file)).resolves.toEqual({ ok: false, error: "size" });
  });
});
