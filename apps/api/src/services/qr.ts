/**
 * QR codes for rendered certificates: the QR encodes the public verify URL
 * for the certificate's publicToken (see buildVerifyUrl in shared utils).
 */
import QRCode from "qrcode";

export async function buildVerifyQrDataUrl(verifyUrl: string): Promise<string> {
  return QRCode.toDataURL(verifyUrl, {
    errorCorrectionLevel: "M",
    margin: 1,
    width: 220,
  });
}
