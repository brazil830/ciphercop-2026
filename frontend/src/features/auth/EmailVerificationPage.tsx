import { FormEvent, useState } from "react";
import { AvailabilityBadge } from "../../components/Common";
import { FormField } from "../../components/forms/FormField";
import { authService, BackendPendingResult } from "../../services/authentication/authService";
import { AuthLayout, SafeLink } from "./AuthLayout";

export function EmailVerificationPage() {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BackendPendingResult | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (token.trim().length < 6) {
      setError("Enter the 6+ character email verification code.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      setResult(await authService.verifyEmail(token.trim()));
    } finally {
      setBusy(false);
    }
  };

  const onResend = async () => {
    setBusy(true);
    try {
      setResult(await authService.resendVerificationEmail());
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Email Verification" subtitle="Confirm your official agency email address prior to onboarding.">
      <div className="row" style={{ marginTop: 0, justifyContent: "space-between" }}>
        <h2>Verify email</h2>
        <AvailabilityBadge availability="backend_pending" />
      </div>

      {result && (
        <div className="banner banner-warn" role="status" data-testid="email-pending-result">
          <strong>{result.referenceId} — Backend Integration Pending</strong>
          <p>{result.message}</p>
        </div>
      )}

      <form onSubmit={onSubmit} noValidate>
        <FormField id="email-token" label="Verification token" error={error} required>
          <input
            id="email-token"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Paste verification code"
          />
        </FormField>
        <div className="row">
          <button type="submit" disabled={busy} style={{ flex: 1 }}>
            {busy && <span className="spinner" aria-hidden="true" />}
            Confirm email
          </button>
          <button type="button" className="btn-secondary" disabled={busy} onClick={onResend}>
            Resend email
          </button>
        </div>
      </form>

      <div className="auth-links">
        <SafeLink to="/login">Sign in</SafeLink>
        <SafeLink to="/onboarding">Continue onboarding</SafeLink>
      </div>
    </AuthLayout>
  );
}
