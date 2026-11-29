/**
 * Verify page states: valid / revoked / not-found / loading / error.
 * The api module is mocked; no network is used.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CertificatePublic, VerifyResponse } from "@lomi-study/shared";
import { VerifyPage } from "./VerifyPage";

vi.mock("../../lib/api", () => ({
  verifyCertificate: vi.fn(),
}));

import { verifyCertificate } from "../../lib/api";
import { LanguageProvider } from "../../lib/i18n";

const mockedVerify = vi.mocked(verifyCertificate);

function cert(overrides: Partial<CertificatePublic> = {}): CertificatePublic {
  return {
    id: "cert-1",
    number: "AASTU-FW26-CO-000001",
    publicToken: "abc123",
    eventCode: "AASTU-FW26",
    sequence: 1,
    batchId: null,
    recipientName: "Yared Arega",
    programLine: "Freshman Welcoming Program",
    dateText: "November 2026",
    placeText: "Addis Ababa",
    presidentName: "Dr. Asrat Atsedeweyn",
    presidentTitle: "University President",
    citation: "In recognition of outstanding leadership.",
    signatureImageUrl: null,
    status: "VALID",
    issuedAt: "2026-11-28T10:00:00.000Z",
    revokedAt: null,
    revokeReason: null,
    templateKey: "coordinator",
    issuedById: "admin-1",
    ...overrides,
  };
}

function renderVerify() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>{children}</LanguageProvider>
    </QueryClientProvider>
  );
  return render(
    <MemoryRouter initialEntries={["/verify/abc123"]}>
      <Routes>
        <Route path="/verify/:token" element={<VerifyPage />} />
      </Routes>
    </MemoryRouter>,
    { wrapper },
  );
}

describe("VerifyPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the valid state with recipient, category, program and issue date", async () => {
    const response: VerifyResponse = { valid: true, certificate: cert(), reason: null };
    mockedVerify.mockResolvedValue(response);
    renderVerify();

    expect(await screen.findByText("Valid certificate")).toBeInTheDocument();
    expect(screen.getAllByText("Yared Arega")).toHaveLength(3); // heading + details + certificate preview
    expect(screen.getByText("Coordinator")).toBeInTheDocument();
    expect(screen.getByText("Freshman Welcoming Program")).toBeInTheDocument();
    expect(screen.getAllByText("AASTU-FW26-CO-000001")).toHaveLength(2); // details + certificate preview
  });

  it("shows the revoked state with the reason", async () => {
    const response: VerifyResponse = {
      valid: false,
      certificate: cert({
        status: "REVOKED",
        revokedAt: "2026-11-29T00:00:00.000Z",
        revokeReason: "Issued in error",
      }),
      reason: "revoked",
    };
    mockedVerify.mockResolvedValue(response);
    renderVerify();

    expect(await screen.findByText("This certificate was revoked")).toBeInTheDocument();
    expect(screen.getByText("Issued in error")).toBeInTheDocument();
  });

  it("shows the not-found state for an unknown token", async () => {
    const response: VerifyResponse = { valid: false, certificate: null, reason: "not_found" };
    mockedVerify.mockResolvedValue(response);
    renderVerify();

    expect(await screen.findByText("Certificate not found")).toBeInTheDocument();
  });

  it("shows a loading state while the lookup is pending", () => {
    mockedVerify.mockReturnValue(new Promise(() => undefined));
    renderVerify();
    expect(screen.getByText("Checking the certificate…")).toBeInTheDocument();
  });

  it("shows an error state when the lookup fails", async () => {
    mockedVerify.mockRejectedValue(new Error("network down"));
    renderVerify();
    expect(await screen.findByText("Could not check the certificate")).toBeInTheDocument();
  });
});
