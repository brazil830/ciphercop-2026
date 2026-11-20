import { FormEvent, useState } from "react";
import { AvailabilityBadge } from "../../components/Common";
import { FormField } from "../../components/forms/FormField";
import { hasValidationErrors, validateForgotPassword } from "../../schemas/auth";
import { authService, BackendPendingResult } from "../../services/authentication/authService";
import { AuthLayout, SafeLink } from "./AuthLayout";

export function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BackendPendingResult | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateForgotPassword({ identifier });
    if (hasValidationErrors(errs)) {
      setError(errs.identifier ?? "Required");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      setResult(await authService.requestPasswordReset(identifier.trim()));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Credential Recovery" subtitle="Initiate account password recovery for authorized personnel.">
      <div className="row" style={{ marginTop: 0, justifyContent: "space-between" }}>
        <h2>Forgot password</h2>
        <AvailabilityBadge availability="backend_pending" />
      </div>
      <p className="muted small">Enter your username or official email address to receive recovery guidance.</p>

      {result ? (
        <div className="banner banner-warn" role="status" data-testid="forgot-pending-result">
          <strong>{result.referenceId} — Backend Integration Pending</strong>
          <p>{result.message}</p>
          <div className="row">
            <SafeLink to="/reset-password" className="btn btn-primary btn-sm">
              Enter recovery token
            </SafeLink>
            <SafeLink to="/login" className="btn btn-secondary btn-sm">
              Back to Sign in
            </SafeLink>
          </div>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate>
          <FormField id="forgot-id" label="Username or agency email" error={error} required>
            <input
              id="forgot-id"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="operator@agency.gov"
            />
          </FormField>
          <button type="submit" disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />}
            Request password reset
          </button>
        </form>
      )}

      <div className="auth-links">
        <SafeLink to="/login">Back to Sign in</SafeLink>
        <SafeLink to="/reset-password">Have a recovery token?</SafeLink>
      </div>
    </AuthLayout>
  );
}
