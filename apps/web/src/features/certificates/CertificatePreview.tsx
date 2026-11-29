/**
 * CertificatePreview — picks the design component by template key.
 *
 * `toCertificateViewData` maps an issued CertificatePublic (from the api)
 * onto the render contract; the admin issue form builds the same shape
 * directly for certificates that do not exist yet.
 */
import type { CertificatePublic } from "@lomi-study/shared";
import { buildVerifyUrl } from "@lomi-study/shared";
import { config } from "../../config";
import { CertificateCoordinator } from "./CertificateCoordinator";
import { CertificateFrame } from "./CertificateFrame";
import { CertificateSupervisor } from "./CertificateSupervisor";
import { CertificateVolunteer } from "./CertificateVolunteer";
import type { CertificateViewData } from "./types";

export function toCertificateViewData(cert: CertificatePublic): CertificateViewData {
  return {
    templateKey: cert.templateKey,
    recipientName: cert.recipientName,
    number: cert.number,
    programLine: cert.programLine,
    citation: cert.citation,
    dateText: cert.dateText ?? "",
    placeText: cert.placeText ?? "",
    presidentName: cert.presidentName ?? "",
    presidentTitle: cert.presidentTitle ?? "",
    signatureImageUrl: cert.signatureImageUrl,
    verifyUrl: buildVerifyUrl(config.appUrl, cert.publicToken),
  };
}

export function CertificatePreview({ data }: { data: CertificateViewData }) {
  return (
    <CertificateFrame>
      {data.templateKey === "coordinator" ? (
        <CertificateCoordinator data={data} />
      ) : data.templateKey === "supervisor" ? (
        <CertificateSupervisor data={data} />
      ) : (
        <CertificateVolunteer data={data} />
      )}
    </CertificateFrame>
  );
}
