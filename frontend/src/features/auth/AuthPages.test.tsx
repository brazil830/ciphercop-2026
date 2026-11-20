import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

const loginMock = vi.fn(async () => {});
vi.mock("../../app/AuthContext", () => ({
  useAuth: () => ({
    login: loginMock,
    features: { face_match_enabled: false, demo_mode: true, drone_mode: "simulation" },
    sessionExpired: true,
    clearSessionExpired: vi.fn(),
  }),
}));

import { LoginScreen } from "../../app/LoginScreen";
import { EmailVerificationPage } from "./EmailVerificationPage";
import { ForgotPasswordPage } from "./ForgotPasswordPage";
import { OtpVerificationPage } from "./OtpVerificationPage";
import { RegisterPage } from "./RegisterPage";
import { ResetPasswordPage } from "./ResetPasswordPage";

describe("Authentication suite", () => {
  it("supports admin and arbitrary username entry plus session-expired alert on LoginScreen", async () => {
    render(
      <MemoryRouter>
        <LoginScreen />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("session-expired-banner")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Admin \(admin\)/i }));
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: "admin-pass" } });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));
    await waitFor(() => expect(loginMock).toHaveBeenCalledWith("admin", "admin-pass"));
  });

  it("validates registration request and shows honest backend-pending status", async () => {
    render(
      <MemoryRouter>
        <RegisterPage />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /submit access request/i }));
    expect(screen.getByText(/full name is required/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: "Officer Kiran" } });
    fireEvent.change(screen.getByLabelText(/official agency email/i), { target: { value: "kiran@police.gov" } });
    fireEvent.change(screen.getByLabelText(/department \/ agency/i), { target: { value: "Metro Police" } });
    fireEvent.change(screen.getByLabelText(/badge \/ personnel id/i), { target: { value: "MP-119" } });
    fireEvent.change(screen.getByLabelText(/^password \(/i), { target: { value: "StrongPass#2026" } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: "StrongPass#2026" } });
    fireEvent.click(screen.getByRole("button", { name: /submit access request/i }));

    await waitFor(() => expect(screen.getByTestId("register-pending-result")).toBeInTheDocument());
  });

  it("validates forgot password, reset password, OTP, and email verification", async () => {
    render(
      <MemoryRouter>
        <ForgotPasswordPage />
        <ResetPasswordPage />
        <OtpVerificationPage />
        <EmailVerificationPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText(/username or agency email/i), { target: { value: "supervisor" } });
    fireEvent.click(screen.getByRole("button", { name: /request password reset/i }));
    await waitFor(() => expect(screen.getByTestId("forgot-pending-result")).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(/recovery token/i), { target: { value: "TOKEN123" } });
    fireEvent.change(screen.getByLabelText(/^new password/i), { target: { value: "StrongPass#2026" } });
    fireEvent.change(screen.getByLabelText(/confirm new password/i), { target: { value: "StrongPass#2026" } });
    fireEvent.click(screen.getByRole("button", { name: /update password/i }));
    await waitFor(() => expect(screen.getByTestId("reset-pending-result")).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(/6-digit verification code/i), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /verify code/i }));
    await waitFor(() => expect(screen.getByTestId("otp-pending-result")).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(/verification token/i), { target: { value: "verify-999" } });
    fireEvent.click(screen.getByRole("button", { name: /confirm email/i }));
    await waitFor(() => expect(screen.getByTestId("email-pending-result")).toBeInTheDocument());
  });
});
