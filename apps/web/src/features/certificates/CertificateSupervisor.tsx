/**
 * Design 2 — Supervisor: modern teal band.
 *
 * Ported from the prototype's supervisor branch: white paper, 218px teal
 * gradient band (#0e4f4a -> #14655f -> #0d423e) with gold edge, crest on a
 * white chip, vertical "EST · 2011", Playfair title, teal name rule with a
 * gold dot, teal pill category chip, footer with QR, date/place and
 * signature. The date/place line is added to the footer (the prototype
 * omitted it here) so every certificate shows date + place.
 */
import type { CertificateViewData } from "./types";
import { nameSize } from "./types";
import { CrestImage, DateBlock, DraftTag, QrBlock, SigBlock } from "./CertificateParts";

export function CertificateSupervisor({ data }: { data: CertificateViewData }) {
  const size = nameSize(data.recipientName);
  return (
    <div className="cert cert-super" data-testid="certificate-supervisor">
      <div className="band">
        <CrestImage className="crest" alt="AASTU — Addis Ababa Science and Technology University" />
        <div className="uni">
          ADDIS ABABA
          <br />
          SCIENCE AND
          <br />
          TECHNOLOGY
          <br />
          UNIVERSITY
        </div>
        <div className="vert">EST · 2011</div>
        <div className="est">AASTU</div>
      </div>
      <div className="main">
        <div className="kicker">{data.programLine.toUpperCase()}</div>
        <h3 className="title">Certificate of Appreciation</h3>
        <div className="presented">This certificate is proudly presented to</div>
        <div className="recipient" style={{ fontSize: `${size}px` }}>
          {data.recipientName}
        </div>
        <div className="name-rule" aria-hidden="true" />
        <p className="cite">{data.citation}</p>
        <div className="cat-chip">SUPERVISOR</div>
        <div className="foot">
          <QrBlock verifyUrl={data.verifyUrl} qrDataUrl={data.qrDataUrl} number={data.number} />
          <DateBlock placeText={data.placeText} dateText={data.dateText} />
          <SigBlock
            presidentName={data.presidentName}
            presidentTitle={data.presidentTitle}
            signatureImageUrl={data.signatureImageUrl}
            shortUniversity={false}
          />
        </div>
      </div>
      <DraftTag />
    </div>
  );
}
