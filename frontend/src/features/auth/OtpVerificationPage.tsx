import { FormEvent, useState } from "react";
import { AvailabilityBadge } from "../../components/Common";
import { FormField } from "../../components/forms/FormField";
import { hasValidationErrors, validateOtp } from "../../schemas/auth";
import { authService, BackendPendingResult } from "../../services/authentication/authService";
import { AuthLayout, SafeLink } from "./AuthLayout";

export function OtpVerificationPage() {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BackendPendingResult | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateOtp({ code });
    if (hasValidationErrors(errs)) {
      setError(errs.code ?? "Invalid code");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      setResult(await authService.verifyOtp(code.trim()));
    } finally {
      setBusy(false);
    }
  };

  const onResend = async () => {
    setBusy(true);
    try {
      setResult(await authService.resendOtp());
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Two-Factor Verification" subtitle="Enter your 6-digit authenticator or SMS one-time passcode.">
      <div className="row" style={{ marginTop: 0, justifyContent: "space-between" }}>
        <h2>OTP verification</h2>
        <AvailabilityBadge availability="backend_pending" />
      </div>
      <p className="muted small">Multi-factor OTP checks require backend MFA integration before activation.</p>

      {result && (
        <div className="banner banner-warn" role="status" data-testid="otp-pending-result">
          <strong>{result.referenceId} — Backend Integration Pending</strong>
          <p>{result.message}</p>
        </div>
      )}

      <form onSubmit={onSubmit} noValidate>
        <FormField id="otp-code" label="6-digit verification code" error={error} required>
          <input
            id="otp-code"
            className="otp-input"
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="000000"
          />
        </FormField>
        <div className="row">
          <button type="submit" disabled={busy} style={{ flex: 1 }}>
            {busy && <span className="spinner" aria-hidden="true" />}
            Verify code
          </button>
          <button type="button" className="btn-secondary" disabled={busy} onClick={onResend}>
            Resend code
          </button>
        </div>
      </form>

      <div className="auth-links">
        <SafeLink to="/login">Back to Sign in</SafeLink>
        <SafeLink to="/verify-email">Verify email instead</SafeLink>
      </div>
    </AuthLayout>
  );
}
