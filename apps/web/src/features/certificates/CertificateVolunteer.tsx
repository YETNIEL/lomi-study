/**
 * Design 3 — Volunteer: warm bronze & laurel.
 *
 * Ported from the prototype's volunteer branch: warm paper #fdf6e9, double
 * bronze frame, crest + university line on top (the program line in
 * uppercase sits in the small line under it, as in the original), italic
 * Playfair title, "With gratitude, this certificate is presented to",
 * recipient flanked by bronze laurels, citation, "— VOLUNTEER —" chip,
 * footer with QR, date/place and signature.
 */
import type { CertificateViewData } from "./types";
import { nameSize } from "./types";
import { CrestImage, DateBlock, DraftTag, Laurel, QrBlock, SigBlock } from "./CertificateParts";

export function CertificateVolunteer({ data }: { data: CertificateViewData }) {
  const size = nameSize(data.recipientName);
  return (
    <div className="cert cert-vol" data-testid="certificate-volunteer">
      <div className="frame" aria-hidden="true" />
      <div className="inner">
        <div className="top-row">
          <CrestImage className="crest" alt="AASTU logo" />
          <div className="uni">
            Addis Ababa Science and
            <small />
            Technology University<small>{data.programLine.toUpperCase()}</small>
          </div>
        </div>
        <h3 className="title">Certificate of Appreciation</h3>
        <div className="presented">With gratitude, this certificate is presented to</div>
        <div className="name-zone">
          <Laurel />
          <div className="recipient" style={{ fontSize: `${size}px` }}>
            {data.recipientName}
          </div>
          <Laurel flip />
        </div>
        <p className="cite">{data.citation}</p>
        <div className="cat-chip">VOLUNTEER</div>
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
