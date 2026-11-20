import { FormEvent, useState } from "react";
import { AvailabilityBadge } from "../../components/Common";
import { FormField } from "../../components/forms/FormField";
import {
  hasValidationErrors,
  RegistrationInput,
  validatePasswordStrength,
  validateRegistration,
  ValidationErrors,
} from "../../schemas/auth";
import { authService, BackendPendingResult } from "../../services/authentication/authService";
import { AuthLayout, SafeLink } from "./AuthLayout";

export function RegisterPage() {
  const [form, setForm] = useState<RegistrationInput>({
    fullName: "",
    email: "",
    organization: "",
    badgeId: "",
    requestedRole: "operator",
    password: "",
    confirmPassword: "",
  });
  const [showPw, setShowPw] = useState(false);
  const [errors, setErrors] = useState<ValidationErrors<RegistrationInput>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BackendPendingResult | null>(null);

  const strength = validatePasswordStrength(form.password);
  const setField = (k: keyof RegistrationInput, v: string) => setForm((prev) => ({ ...prev, [k]: v }));

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateRegistration(form);
    setErrors(errs);
    if (hasValidationErrors(errs)) return;
    setBusy(true);
    try {
      setResult(await authService.registerAccount(form));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Agency Access Registration"
      subtitle="Submit operator or supervisor onboarding details for administrative verification."
    >
      <div className="row" style={{ marginTop: 0, justifyContent: "space-between" }}>
        <h2>Request account</h2>
        <AvailabilityBadge availability="backend_pending" />
      </div>
      <p className="muted small">
        Selecting a role records a request only. Operational permissions are assigned exclusively on the backend after agency verification.
      </p>

      {result ? (
        <div className="banner banner-warn" role="status" data-testid="register-pending-result">
          <strong>{result.referenceId} — Backend Integration Pending</strong>
          <p>{result.message}</p>
          <div className="row">
            <SafeLink to="/login" className="btn btn-primary btn-sm">
              Proceed to Sign in
            </SafeLink>
            <button type="button" className="btn-secondary btn-sm" onClick={() => setResult(null)}>
              Submit another request
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate>
          <FormField id="reg-name" label="Full name" error={errors.fullName} required>
            <input id="reg-name" value={form.fullName} onChange={(e) => setField("fullName", e.target.value)} />
          </FormField>
          <FormField id="reg-email" label="Official agency email" error={errors.email} required>
            <input id="reg-email" type="email" value={form.email} onChange={(e) => setField("email", e.target.value)} />
          </FormField>
          <FormField id="reg-org" label="Department / Agency" error={errors.organization} required>
            <input id="reg-org" value={form.organization} onChange={(e) => setField("organization", e.target.value)} />
          </FormField>
          <FormField id="reg-badge" label="Badge / Personnel ID" error={errors.badgeId} required>
            <input id="reg-badge" value={form.badgeId} onChange={(e) => setField("badgeId", e.target.value)} />
          </FormField>
          <FormField
            id="reg-role"
            label="Requested role (subject to admin approval)"
            error={errors.requestedRole}
            required
          >
            <select id="reg-role" value={form.requestedRole} onChange={(e) => setField("requestedRole", e.target.value)}>
              <option value="operator">Control Room Operator</option>
              <option value="field_officer">Field Officer</option>
              <option value="supervisor">Command Supervisor</option>
            </select>
          </FormField>
          <FormField id="reg-pw" label="Password (12+ chars)" error={errors.password} required>
            <div className="pw-field">
              <input
                id="reg-pw"
                type={showPw ? "text" : "password"}
                value={form.password}
                onChange={(e) => setField("password", e.target.value)}
                autoComplete="new-password"
              />
              <button type="button" className="btn-ghost pw-toggle" aria-pressed={showPw} onClick={() => setShowPw((s) => !s)}>
                {showPw ? "Hide" : "Show"}
              </button>
            </div>
          </FormField>
          <ul className="strength-list" aria-label="Password requirements">
            <li className={`strength-item ${strength.minLength ? "met" : ""}`}>12+ characters</li>
            <li className={`strength-item ${strength.hasUpper ? "met" : ""}`}>Uppercase letter</li>
            <li className={`strength-item ${strength.hasLower ? "met" : ""}`}>Lowercase letter</li>
            <li className={`strength-item ${strength.hasNumber ? "met" : ""}`}>Number</li>
            <li className={`strength-item ${strength.hasSymbol ? "met" : ""}`}>Symbol</li>
          </ul>
          <FormField id="reg-confirm" label="Confirm password" error={errors.confirmPassword} required>
            <input
              id="reg-confirm"
              type={showPw ? "text" : "password"}
              value={form.confirmPassword}
              onChange={(e) => setField("confirmPassword", e.target.value)}
              autoComplete="new-password"
            />
          </FormField>
          <button type="submit" disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />}
            Submit access request
          </button>
        </form>
      )}

      <div className="auth-links">
        <SafeLink to="/login">Already provisioned? Sign in</SafeLink>
        <SafeLink to="/verify-email">Verify email</SafeLink>
      </div>
    </AuthLayout>
  );
}
