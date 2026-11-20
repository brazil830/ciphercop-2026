import { describe, expect, it } from "vitest";
import {
  hasValidationErrors,
  validateDemoRequest,
  validateForgotPassword,
  validateLogin,
  validateOnboardingOrg,
  validateOnboardingProfile,
  validateOtp,
  validatePasswordStrength,
  validateRegistration,
  validateResetPassword,
} from "./auth";

describe("auth and onboarding validation schemas", () => {
  it("validates login fields", () => {
    expect(hasValidationErrors(validateLogin({ username: " ", password: "" }))).toBe(true);
    expect(hasValidationErrors(validateLogin({ username: "admin", password: "secret" }))).toBe(false);
  });

  it("evaluates password strength requirements", () => {
    expect(validatePasswordStrength("short").score).toBeLessThan(4);
    const strong = validatePasswordStrength("CipherCop#2026!");
    expect(strong.minLength && strong.hasUpper && strong.hasLower && strong.hasNumber && strong.hasSymbol).toBe(true);
    expect(strong.score).toBe(5);
  });

  it("validates registration input and password match", () => {
    const bad = validateRegistration({
      fullName: "",
      email: "invalid",
      organization: "X",
      badgeId: "",
      requestedRole: "operator",
      password: "weak",
      confirmPassword: "other",
    });
    expect(bad.fullName && bad.email && bad.organization && bad.badgeId && bad.password && bad.confirmPassword).toBeTruthy();

    const ok = validateRegistration({
      fullName: "Inspector Rao",
      email: "rao@police.gov.in",
      organization: "Hyderabad City Police",
      badgeId: "HCP-402",
      requestedRole: "supervisor",
      password: "CipherCop#2026!",
      confirmPassword: "CipherCop#2026!",
    });
    expect(hasValidationErrors(ok)).toBe(false);
  });

  it("validates forgot/reset password and 6-digit OTP", () => {
    expect(hasValidationErrors(validateForgotPassword({ identifier: "a" }))).toBe(true);
    expect(hasValidationErrors(validateForgotPassword({ identifier: "operator" }))).toBe(false);
    expect(hasValidationErrors(validateResetPassword({ token: "123", password: "weak", confirmPassword: "no" }))).toBe(true);
    expect(hasValidationErrors(validateOtp({ code: "12ab" }))).toBe(true);
    expect(hasValidationErrors(validateOtp({ code: "482910" }))).toBe(false);
  });

  it("validates demo request and onboarding forms", () => {
    expect(
      hasValidationErrors(
        validateDemoRequest({
          fullName: "Asha",
          agency: "State Police",
          email: "asha@police.gov",
          role: "Supervisor",
          useCase: "Crowd",
          message: "Need evaluation briefing for command room.",
        }),
      ),
    ).toBe(false);
    expect(hasValidationErrors(validateOnboardingProfile({ displayName: "A", callsign: "", unit: "" }))).toBe(true);
    expect(hasValidationErrors(validateOnboardingOrg({ agencyName: "Metro Police", jurisdiction: "South", agencyType: "police_department" }))).toBe(false);
  });
});
