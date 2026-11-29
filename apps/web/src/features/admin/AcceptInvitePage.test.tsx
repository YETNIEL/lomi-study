/**
 * Accept-invite page tests: a missing token is stated plainly, a short
 * password is rejected client-side, and a successful accept shows the
 * logged-in state.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../../lib/i18n";
import { AcceptInvitePage } from "./AcceptInvitePage";

vi.mock("./adminApi", () => ({
  inviteIssuer: vi.fn(),
  acceptInvite: vi.fn(),
}));

import { acceptInvite } from "./adminApi";

const mockedAccept = vi.mocked(acceptInvite);

function renderPage(token: string | null) {
  const path = token === null ? "/accept-invite" : `/accept-invite?token=${token}`;
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LanguageProvider>
        <AcceptInvitePage />
      </LanguageProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedAccept.mockResolvedValue({
    id: "u9",
    email: "issuer@example.com",
    name: "New Issuer",
    role: "ISSUER",
  });
});

describe("AcceptInvitePage", () => {
  it("says plainly when the link has no token", () => {
    renderPage(null);
    expect(
      screen.getByText(
        "This link has no invite token. Open the full link from the admin's invite message.",
      ),
    ).toBeInTheDocument();
  });

  it("rejects a password shorter than 12 characters", () => {
    renderPage("tok123");
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: "Create my issuer account" }));
    expect(screen.getAllByText("At least 12 characters.").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(mockedAccept).not.toHaveBeenCalled();
  });

  it("accepts the invite and shows the logged-in state", async () => {
    renderPage("tok123");
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "IssuerPass123!" } });
    fireEvent.click(screen.getByRole("button", { name: "Create my issuer account" }));
    await waitFor(() => {
      expect(mockedAccept).toHaveBeenCalledWith({
        token: "tok123",
        password: "IssuerPass123!",
        name: undefined,
      });
      expect(
        screen.getByText("Your issuer account is ready — you are now logged in."),
      ).toBeInTheDocument();
    });
  });
});
