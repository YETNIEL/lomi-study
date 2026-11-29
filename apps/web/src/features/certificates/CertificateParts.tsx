/**
 * Shared certificate building blocks, ported from the prototype's
 * sigBlock(), dateBlock() and qrBlock() helpers.
 *
 * - SigBlock: signature line (uploaded signature image or blank
 *   hand-signing space), president name, president title, university line.
 *   The prototype prints the title in the same bold .who style as the
 *   name; that quirk is kept so the render matches the original.
 * - DateBlock: "Place, Date" line with a "Place & Date" caption.
 * - QrBlock: QR image + "Scan to verify" caption + certificate number.
 * - Laurel: the bronze laurel SVG used on the volunteer design.
 */
import { useEffect, useState } from "react";
import { config } from "../../config";
import { useLanguage } from "../../lib/i18n";
import { generateQrDataUrl } from "./qr";

export interface SigBlockProps {
  presidentName: string;
  presidentTitle: string;
  signatureImageUrl: string | null;
  /** Short university line ("AASTU") for the coordinator design. */
  shortUniversity: boolean;
}

export function SigBlock({
  presidentName,
  presidentTitle,
  signatureImageUrl,
  shortUniversity,
}: SigBlockProps) {
  return (
    <div className="sigwrap">
      <div className="sig-line">
        {signatureImageUrl ? <img className="sig-img" src={signatureImageUrl} alt="" /> : null}
      </div>
      <div className="sig-cap">
        {presidentName ? <div className="who">{presidentName}</div> : null}
        {presidentTitle ? <div className="who">{presidentTitle}</div> : null}
        <div className="role">
          {shortUniversity ? "AASTU" : "Addis Ababa Science and Technology University"}
        </div>
      </div>
    </div>
  );
}

export function DateBlock({ placeText, dateText }: { placeText: string; dateText: string }) {
  const { t } = useLanguage();
  const place = placeText.trim();
  const date = dateText.trim();
  const text = place + (place && date ? ", " : "") + date;
  return (
    <div className="datebox">
      <div className="dline">{text}</div>
      <div className="dcap">{t("cert.placeDate")}</div>
    </div>
  );
}

/** Renders the QR <img>; generates the data URL client-side when needed. */
export function QrImage({ verifyUrl, qrDataUrl }: { verifyUrl: string; qrDataUrl?: string }) {
  const { t } = useLanguage();
  const [generated, setGenerated] = useState<string | null>(null);

  useEffect(() => {
    if (qrDataUrl) {
      return;
    }
    let cancelled = false;
    generateQrDataUrl(verifyUrl)
      .then((url) => {
        if (!cancelled) {
          setGenerated(url);
        }
      })
      .catch((error: unknown) => {
        console.error("Failed to generate QR code", error);
      });
    return () => {
      cancelled = true;
    };
  }, [verifyUrl, qrDataUrl]);

  const src = qrDataUrl ?? generated;
  if (!src) {
    return <div style={{ width: 118, height: 118 }} aria-label={t("cert.qrLoading")} />;
  }
  return <img src={src} alt={t("cert.qrAlt")} width={118} height={118} />;
}

export function QrBlock({
  verifyUrl,
  qrDataUrl,
  number,
}: {
  verifyUrl: string;
  qrDataUrl?: string;
  number: string;
}) {
  const { t } = useLanguage();
  return (
    <div className="qrbox">
      <QrImage verifyUrl={verifyUrl} qrDataUrl={qrDataUrl} />
      <div className="qr-cap">
        {t("cert.scanToVerify")}
        <br />
        Issued by AASTU
      </div>
      <div className="certno">{number}</div>
    </div>
  );
}

export function DraftTag() {
  const { t } = useLanguage();
  if (!config.officialDraft) {
    return null;
  }
  return <div className="cert-draft">{t("cert.draftNotice")}</div>;
}

export function CrestImage({ className, alt }: { className: string; alt: string }) {
  return <img className={className} src={config.crestPath} alt={alt} />;
}

const LAUREL_PATHS = [
  { cx: 26, cy: 8, rx: 5, ry: 9, rotate: 0 },
  { cx: 14, cy: 22, rx: 5, ry: 9, rotate: -28 },
  { cx: 38, cy: 22, rx: 5, ry: 9, rotate: 28 },
  { cx: 10, cy: 42, rx: 5, ry: 10, rotate: -38 },
  { cx: 42, cy: 42, rx: 5, ry: 10, rotate: 38 },
  { cx: 10, cy: 64, rx: 5, ry: 10, rotate: -48 },
  { cx: 42, cy: 64, rx: 5, ry: 10, rotate: 48 },
  { cx: 14, cy: 86, rx: 5, ry: 9, rotate: -58 },
  { cx: 38, cy: 86, rx: 5, ry: 9, rotate: 58 },
];

export function Laurel({ flip = false }: { flip?: boolean }) {
  return (
    <svg
      className="laurel"
      width="52"
      height="110"
      viewBox="0 0 52 110"
      fill="none"
      aria-hidden="true"
      style={flip ? { transform: "scaleX(-1)" } : undefined}
    >
      <g fill="#a06a1c">
        {LAUREL_PATHS.map((leaf) => (
          <ellipse
            key={`${leaf.cx}-${leaf.cy}`}
            cx={leaf.cx}
            cy={leaf.cy}
            rx={leaf.rx}
            ry={leaf.ry}
            transform={
              leaf.rotate === 0 ? undefined : `rotate(${leaf.rotate} ${leaf.cx} ${leaf.cy})`
            }
          />
        ))}
      </g>
    </svg>
  );
}
