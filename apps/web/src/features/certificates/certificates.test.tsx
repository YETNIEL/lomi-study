/**
 * Certificate component tests: all three designs render the recipient,
 * number, category chip, citation, QR image and placeholder crest — and
 * never reference the reference-only artwork (extracted AASTU logo files).
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CertificateCoordinator } from "./CertificateCoordinator";
import { CertificateSupervisor } from "./CertificateSupervisor";
import { CertificateVolunteer } from "./CertificateVolunteer";
import type { CertificateViewData } from "./types";

const QR_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function sampleData(templateKey: CertificateViewData["templateKey"]): CertificateViewData {
  return {
    templateKey,
    recipientName: "Yared Arega",
    number: "AASTU-FW26-CO-000001",
    programLine: "Freshman Welcoming Program",
    citation: "In recognition of outstanding leadership as a Coordinator.",
    dateText: "November 2026",
    placeText: "Addis Ababa",
    presidentName: "Dr. Asrat Atsedeweyn",
    presidentTitle: "University President",
    signatureImageUrl: null,
    verifyUrl: "https://example.test/verify/abc123",
    qrDataUrl: QR_DATA_URL,
  };
}

const FORBIDDEN_ARTWORK = [
  "assets/cert/original",
  "crest.png",
  "watermark.png",
  "edge-background.png",
];

describe("certificate designs", () => {
  it.each([
    ["coordinator", CertificateCoordinator, "COORDINATOR", "certificate-coordinator"],
    ["supervisor", CertificateSupervisor, "SUPERVISOR", "certificate-supervisor"],
    ["volunteer", CertificateVolunteer, "VOLUNTEER", "certificate-volunteer"],
  ] as const)(
    "renders the %s design with recipient, number, chip, citation, QR and placeholder crest",
    (key, Component, chip, testId) => {
      const data = sampleData(key);
      const { container } = render(<Component data={data} />);

      expect(screen.getByTestId(testId)).toBeInTheDocument();
      expect(screen.getByText("Yared Arega")).toBeInTheDocument();
      expect(screen.getByText("AASTU-FW26-CO-000001")).toBeInTheDocument();
      expect(screen.getByText(chip)).toBeInTheDocument();
      expect(screen.getByText(data.citation)).toBeInTheDocument();
      const qrCap = container.querySelector(".qr-cap");
      expect(qrCap?.textContent).toContain("Scan to verify");

      const qr = screen.getByAltText(/QR code/);
      expect(qr).toHaveAttribute("src", QR_DATA_URL);

      const crest = container.querySelector(
        `img[src="${"/assets/branding/crest.placeholder.svg"}"]`,
      );
      expect(crest).not.toBeNull();

      // No reference-only artwork (extracted AASTU logo) may be referenced.
      for (const img of Array.from(container.querySelectorAll("img"))) {
        const src = img.getAttribute("src") ?? "";
        for (const forbidden of FORBIDDEN_ARTWORK) {
          expect(src).not.toContain(forbidden);
        }
      }
      expect(container.innerHTML).not.toContain("assets/cert/original");
    },
  );

  it("auto-shrinks long recipient names (prototype nameSize)", () => {
    const longName = "Abebe Bikila Tadesse Hailemariam Wolde";
    const { container } = render(
      <CertificateCoordinator data={{ ...sampleData("coordinator"), recipientName: longName }} />,
    );
    const recipient = container.querySelector(".recipient") as HTMLElement;
    expect(recipient).not.toBeNull();
    expect(recipient.style.fontSize).toBe("38px");
  });

  it("shows the DRAFT tag while OFFICIAL_DRAFT is on", () => {
    const { container } = render(<CertificateVolunteer data={sampleData("volunteer")} />);
    expect(container.querySelector(".cert-draft")).not.toBeNull();
  });

  it("renders the uploaded signature image when present", () => {
    const { container } = render(
      <CertificateSupervisor
        data={{ ...sampleData("supervisor"), signatureImageUrl: QR_DATA_URL }}
      />,
    );
    const sig = container.querySelector("img.sig-img");
    expect(sig).not.toBeNull();
    expect(sig?.getAttribute("src")).toBe(QR_DATA_URL);
  });
});
