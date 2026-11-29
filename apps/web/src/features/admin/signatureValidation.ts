/**
 * Client-side validation for the uploaded signature image.
 *
 * Checked by file.type AND by magic bytes (the first bytes of the file):
 * - PNG:  89 50 4E 47 0D 0A 1A 0A
 * - JPEG: FF D8 FF
 * - WebP: "RIFF" at 0, "WEBP" at 8
 * Max size 2 MB. A file that claims to be an image but is not is rejected
 * even if its extension or MIME type says otherwise.
 */
export const MAX_SIGNATURE_BYTES = 2 * 1024 * 1024;

export const ACCEPTED_SIGNATURE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export type SignatureValidationError = "type" | "size" | "magic" | "read";

export interface SignatureValidationResult {
  ok: boolean;
  error?: SignatureValidationError;
}

function sniffImageType(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return "image/webp";
  }
  return null;
}

export async function validateSignatureFile(file: File): Promise<SignatureValidationResult> {
  if (!ACCEPTED_SIGNATURE_TYPES.includes(file.type as (typeof ACCEPTED_SIGNATURE_TYPES)[number])) {
    return { ok: false, error: "type" };
  }
  if (file.size > MAX_SIGNATURE_BYTES) {
    return { ok: false, error: "size" };
  }
  let head: ArrayBuffer;
  try {
    head = await file.slice(0, 12).arrayBuffer();
  } catch {
    return { ok: false, error: "read" };
  }
  const sniffed = sniffImageType(new Uint8Array(head));
  if (sniffed === null || sniffed !== file.type) {
    return { ok: false, error: "magic" };
  }
  return { ok: true };
}

/** Read a validated signature file as a data URL for the certificate preview. */
export async function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the signature image."));
    reader.readAsDataURL(file);
  });
}
