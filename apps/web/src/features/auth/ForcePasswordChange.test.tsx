/**
 * ForcePasswordChange tests (mocked API via a mocked AuthContext):
 * - prompt shown when the flag is true (forced case)
 * - current-password field hidden/optional in the forced case, shown
 *   and required in the voluntary case
 * - success clears the form and shows the done state + calls onChanged
 * - an API error is shown with the API's own message
 * - client-side validation: too-short and mismatched passwords
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api";
import { LanguageProvider } from "../../lib/i18n";
import { ForcePasswordChange } from "./ForcePasswordChange";

const mockedChangePassword = vi.fn();

vi.mock("./AuthContext", () => ({
  useAuth: () => ({
    user: { id: "u1", email: "admin@example.com", role: "ADMIN", mustChangePassword: true },
    isLoading: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    changePassword: mockedChangePassword,
  }),
}));

function renderForm(forced: boolean, onChanged?: () => void) {
  return render(
    <LanguageProvider>
      <ForcePasswordChange forced={forced} onChanged={onChanged} />
    </LanguageProvider>,
  );
}

function fillNewPasswords(next: string, confirm: string) {
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: next } });
  fireEvent.change(screen.getByLabelText("Confirm new password"), {
    target: { value: confirm },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedChangePassword.mockResolvedValue(undefined);
});

describe("ForcePasswordChange", () => {
  it("shows the forced prompt when mustChangePassword is true", () => {
    renderForm(true);
    expect(screen.getByText("Change your password")).toBeInTheDocument();
    expect(screen.getByText(/first sign-in/)).toBeInTheDocument();
  });

  it("does not show the forced intro for a voluntary change", () => {
    renderForm(false);
    expect(screen.queryByText(/first sign-in/)).not.toBeInTheDocument();
    expect(screen.getByText(/To change your password/)).toBeInTheDocument();
  });

  it("hides the current-password field in the forced case", () => {
    renderForm(true);
    expect(screen.queryByLabelText("Current password")).not.toBeInTheDocument();
  });

  it("shows and requires the current-password field in the voluntary case", () => {
    renderForm(false);
    const current = screen.getByLabelText("Current password") as HTMLInputElement;
    expect(current).toBeInTheDocument();
    expect(current.required).toBe(true);
  });

  it("calls changePassword without currentPassword in the forced case, then shows done", async () => {
    const onChanged = vi.fn();
    renderForm(true, onChanged);
    fillNewPasswords("NewPassword1234", "NewPassword1234");
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    await waitFor(() => {
      expect(mockedChangePassword).toHaveBeenCalledWith({ newPassword: "NewPassword1234" });
      expect(screen.getByText("Password changed. You can now use the app.")).toBeInTheDocument();
      expect(onChanged).toHaveBeenCalled();
    });
  });

  it("sends the current password in the voluntary case", async () => {
    renderForm(false);
    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: "OldPassword1234" },
    });
    fillNewPasswords("NewPassword1234", "NewPassword1234");
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    await waitFor(() => {
      expect(mockedChangePassword).toHaveBeenCalledWith({
        currentPassword: "OldPassword1234",
        newPassword: "NewPassword1234",
      });
    });
  });

  it("shows the API error message honestly", async () => {
    mockedChangePassword.mockRejectedValue(new ApiError(400, "Current password is incorrect."));
    renderForm(false);
    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: "WrongPassword1" },
    });
    fillNewPasswords("NewPassword1234", "NewPassword1234");
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Current password is incorrect.");
    });
  });

  it("blocks a too-short new password client-side", () => {
    renderForm(true);
    fillNewPasswords("short", "short");
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(screen.getByRole("alert")).toHaveTextContent("at least 12 characters");
    expect(mockedChangePassword).not.toHaveBeenCalled();
  });

  it("blocks a mismatched confirmation client-side", () => {
    renderForm(true);
    fillNewPasswords("NewPassword1234", "Different12345");
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(screen.getByRole("alert")).toHaveTextContent("do not match");
    expect(mockedChangePassword).not.toHaveBeenCalled();
  });
});
