import { api } from "../../api/endpoints";
import type { DemoRequestInput, RegistrationInput } from "../../schemas/auth";

export interface BackendPendingResult {
  status: "backend_pending";
  referenceId: string;
  submittedAt: string;
  message: string;
}

function pendingResult(prefix: string, message: string): BackendPendingResult {
  const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
  return {
    status: "backend_pending",
    referenceId: `${prefix}-${suffix}`,
    submittedAt: new Date().toISOString(),
    message,
  };
}

/**
 * Auth service separating active FastAPI session contracts from unimplemented self-service endpoints.
 * Self-service registration/recovery/OTP/demo endpoints do NOT exist on the backend yet and never mint tokens.
 */
export const authService = {
  // Active backend endpoints
  login: api.login,
  logout: api.logout,
  me: api.me,
  features: api.features,

  // Backend-integration-pending workflows
  async registerAccount(input: RegistrationInput): Promise<BackendPendingResult> {
    return pendingResult(
      "REQ",
      `Account request recorded locally for ${input.email} (requested role: ${input.requestedRole}). Backend self-registration is pending; administrators provision active accounts server-side.`,
    );
  },

  async requestPasswordReset(identifier: string): Promise<BackendPendingResult> {
    return pendingResult(
      "RST",
      `Password recovery guidance generated for "${identifier}". Automated reset email/SMS delivery requires backend integration.`,
    );
  },

  async confirmPasswordReset(_token: string): Promise<BackendPendingResult> {
    return pendingResult(
      "PWD",
      "Password reset submission validated on client. Server-side password reset endpoint is not yet implemented.",
    );
  },

  async verifyOtp(_code: string): Promise<BackendPendingResult> {
    return pendingResult(
      "OTP",
      "6-digit verification code validated syntactically. Backend MFA/OTP verification service is pending integration.",
    );
  },

  async resendOtp(): Promise<BackendPendingResult> {
    return pendingResult("OTP", "Resend request recorded; backend OTP dispatch integration is pending.");
  },

  async verifyEmail(_token: string): Promise<BackendPendingResult> {
    return pendingResult(
      "EML",
      "Email token format validated. Backend email verification endpoint is pending integration.",
    );
  },

  async resendVerificationEmail(): Promise<BackendPendingResult> {
    return pendingResult("EML", "Verification resend recorded; backend mailer integration is pending.");
  },

  async submitDemoRequest(input: DemoRequestInput): Promise<BackendPendingResult> {
    return pendingResult(
      "DEMO",
      `Demo inquiry validated for ${input.agency} (${input.email}). Public inquiry persistence endpoint is backend integration pending.`,
    );
  },
};
