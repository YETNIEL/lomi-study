/**
 * View data for one rendered certificate.
 *
 * This is the render contract the three design components share. It is
 * deliberately separate from the api's CertificatePublic: previews (admin
 * issue form) render certificates that do not exist yet, so they build this
 * shape directly; issued certificates are mapped from CertificatePublic by
 * `toCertificateViewData` in CertificatePreview.tsx.
 */
import type { CategoryKey } from "@lomi-study/shared";

export interface CertificateViewData {
  templateKey: CategoryKey;
  recipientName: string;
  /** Formatted certificate number, e.g. AASTU-FW26-CO-000001. */
  number: string;
  programLine: string;
  citation: string;
  dateText: string;
  placeText: string;
  presidentName: string;
  presidentTitle: string;
  /** Uploaded signature image (data URL) or null for the blank hand-signing space. */
  signatureImageUrl: string | null;
  /** Public verify URL encoded in the QR code. */
  verifyUrl: string;
  /** Pre-rendered QR data URL; when omitted the component generates it. */
  qrDataUrl?: string;
}

/**
 * Recipient name font size, ported verbatim from the original prototype's
 * nameSize(): long names shrink so they fit the fixed 1123x794 canvas.
 */
export function nameSize(name: string): number {
  const len = name.length;
  if (len > 34) return 38;
  if (len > 28) return 44;
  if (len > 22) return 50;
  return 56;
}
