/**
 * Client-side QR code generation (qrcode package).
 *
 * The QR code on every certificate encodes the public verify URL
 * ({appUrl}/verify/{token}). Generated in the browser at render time; the
 * design components accept a pre-rendered `qrDataUrl` prop (used by the
 * admin preview and by tests) and fall back to generating it themselves.
 */
import QRCode from "qrcode";

export async function generateQrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    width: 118,
    margin: 0,
    errorCorrectionLevel: "M",
  });
}
