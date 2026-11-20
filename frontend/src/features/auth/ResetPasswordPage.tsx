import { FormEvent, useState } from "react";
import { AvailabilityBadge } from "../../components/Common";
import { FormField } from "../../components/forms/FormField";
import {
  hasValidationErrors,
  ResetPasswordInput,
  validatePasswordStrength,
  validateResetPassword,
  ValidationErrors,
} from "../../schemas/auth";
import { authService, BackendPendingResult } from "../../services/authentication/authService";
import { AuthLayout, SafeLink } from "./AuthLayout";

export function ResetPasswordPage() {
  const [form, setForm] = useState<ResetPasswordInput>({ token: "", password: "", confirmPassword: "" });
  const [showPw, setShowPw] = useState(false);
  const [errors, setErrors] = useState<ValidationErrors<ResetPasswordInput>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BackendPendingResult | null>(null);

  const strength = validatePasswordStrength(form.password);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateResetPassword(form);
    setErrors(errs);
    if (hasValidationErrors(errs)) return;
    setBusy(true);
    try {
      setResult(await authService.confirmPasswordReset(form.token));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Reset Credentials" subtitle="Set a new operational password using an authorized recovery token.">
      <div className="row" style={{ marginTop: 0, justifyContent: "space-between" }}>
        <h2>Reset password</h2>
        <AvailabilityBadge availability="backend_pending" />
      </div>

      {result ? (
        <div className="banner banner-warn" role="status" data-testid="reset-pending-result">
          <strong>{result.referenceId} — Backend Integration Pending</strong>
          <p>{result.message}</p>
          <div className="row">
            <SafeLink to="/login" className="btn btn-primary btn-sm">
              Return to Sign in
            </SafeLink>
          </div>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate>
          <FormField id="rst-token" label="Recovery token" error={errors.token} required>
            <input id="rst-token" value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })} />
          </FormField>
          <FormField id="rst-pw" label="New password (12+ chars)" error={errors.password} required>
            <div className="pw-field">
              <input
                id="rst-pw"
                type={showPw ? "text" : "password"}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                autoComplete="new-password"
              />
              <button type="button" className="btn-ghost pw-toggle" aria-pressed={showPw} onClick={() => setShowPw((s) => !s)}>
                {showPw ? "Hide" : "Show"}
              </button>
            </div>
          </FormField>
          <ul className="strength-list" aria-label="Password strength">
            <li className={`strength-item ${strength.minLength ? "met" : ""}`}>12+ chars</li>
            <li className={`strength-item ${strength.hasUpper ? "met" : ""}`}>Uppercase</li>
            <li className={`strength-item ${strength.hasNumber ? "met" : ""}`}>Number</li>
            <li className={`strength-item ${strength.hasSymbol ? "met" : ""}`}>Symbol</li>
          </ul>
          <FormField id="rst-confirm" label="Confirm new password" error={errors.confirmPassword} required>
            <input
              id="rst-confirm"
              type={showPw ? "text" : "password"}
              value={form.confirmPassword}
              onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
              autoComplete="new-password"
            />
          </FormField>
          <button type="submit" disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />}
            Update password
          </button>
        </form>
      )}

      <div className="auth-links">
        <SafeLink to="/login">Back to Sign in</SafeLink>
        <SafeLink to="/forgot-password">Request another token</SafeLink>
      </div>
    </AuthLayout>
  );
}
