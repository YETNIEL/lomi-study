/**
 * Issuer invite form tests: invalid email is rejected client-side;
 * a successful invite shows the URL with the 7-day expiry note.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../../lib/i18n";
import { InviteIssuerForm } from "./InviteIssuerForm";

vi.mock("./adminApi", () => ({
  inviteIssuer: vi.fn(),
}));

import { inviteIssuer } from "./adminApi";

const mockedInvite = vi.mocked(inviteIssuer);

function renderForm() {
  return render(
    <LanguageProvider>
      <InviteIssuerForm />
    </LanguageProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedInvite.mockResolvedValue({ inviteUrl: "https://lomi-study.example/invite/abc123" });
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    configurable: true,
  });
});

describe("InviteIssuerForm", () => {
  it("rejects an invalid email without calling the API", () => {
    renderForm();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "not-an-email" } });
    fireEvent.click(screen.getByRole("button", { name: "Create invite" }));
    expect(screen.getByText("Enter a valid email address.")).toBeInTheDocument();
    expect(mockedInvite).not.toHaveBeenCalled();
  });

  it("shows the invite URL and the 7-day expiry note on success", async () => {
    renderForm();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "issuer@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Create invite" }));
    await waitFor(() => {
      expect(mockedInvite).toHaveBeenCalledWith("issuer@example.com");
      expect(screen.getByText("https://lomi-study.example/invite/abc123")).toBeInTheDocument();
      expect(screen.getByText("This link expires in 7 days.")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Copy invite link" }));
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        "https://lomi-study.example/invite/abc123",
      );
    });
  });
});
