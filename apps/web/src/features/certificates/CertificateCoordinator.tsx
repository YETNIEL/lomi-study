/**
 * Design 1 — Coordinator: classic cream & navy.
 *
 * Ported from the prototype's coordinator branch: cream paper #fdf8ec,
 * navy left edge with gold pinstripe, plain navy right band, crest
 * top-right with "EST. 2011", two-line Cinzel title, uppercase recipient,
 * "Given at {place} — {date}" line, QR + category chip bottom-left,
 * signature block bottom-right (absolute, right: 250px).
 * The prototype's faint logo watermark is intentionally omitted (the
 * artwork is the AASTU logo; permission unconfirmed).
 */
import type { CertificateViewData } from "./types";
import { nameSize } from "./types";
import { CrestImage, DraftTag, QrBlock, SigBlock } from "./CertificateParts";

export function CertificateCoordinator({ data }: { data: CertificateViewData }) {
  const size = nameSize(data.recipientName);
  const place = data.placeText.trim();
  const date = data.dateText.trim();
  const given = place || date ? `Given at ${place}${place && date ? " — " : ""}${date}` : "";
  return (
    <div className="cert cert-coord" data-testid="certificate-coordinator">
      <div className="edge-l" aria-hidden="true" />
      <div className="edge-r" aria-hidden="true" />
      <div className="inner">
        <div className="toprow">
          <div>
            <div className="kicker">{data.programLine.toUpperCase()}</div>
            <h3 className="title">
              <span className="t1">CERTIFICATE</span>
              <span className="t2">OF APPRECIATION</span>
            </h3>
          </div>
          <div className="logowrap">
            <CrestImage
              className="logo-mark"
              alt="AASTU — Addis Ababa Science and Technology University"
            />
            <div className="estline">EST. 2011</div>
          </div>
        </div>
        <div className="presented">This certificate is proudly presented to</div>
        <div className="recipient" style={{ fontSize: `${size}px` }}>
          {data.recipientName}
        </div>
        <div className="name-rule" aria-hidden="true" />
        <div className="cols">
          <div className="col-main">
            <p className="cite">{data.citation}</p>
            {given ? <div className="given">{given}</div> : null}
          </div>
        </div>
        <div className="foot">
          <div className="qr-stack">
            <QrBlock verifyUrl={data.verifyUrl} qrDataUrl={data.qrDataUrl} number={data.number} />
            <div className="cat-chip">COORDINATOR</div>
          </div>
        </div>
        <SigBlock
          presidentName={data.presidentName}
          presidentTitle={data.presidentTitle}
          signatureImageUrl={data.signatureImageUrl}
          shortUniversity
        />
      </div>
      <DraftTag />
    </div>
  );
}
