import { FormEvent, useState } from "react";
import { ErrorBanner } from "../components/Common";
import { AuthLayout, SafeLink } from "../features/auth/AuthLayout";
import { hasValidationErrors, validateLogin } from "../schemas/auth";
import { useAuth } from "./AuthContext";

const QUICK_ACCOUNTS = [
  { username: "operator", label: "Operator" },
  { username: "supervisor", label: "Supervisor" },
  { username: "field_officer", label: "Field Officer" },
  { username: "admin", label: "Admin" },
];

export function LoginScreen() {
  const { login, features, sessionExpired, clearSessionExpired } = useAuth();
  const [username, setUsername] = useState("operator");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const showQuickAccounts = features?.demo_mode !== false;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateLogin({ username, password });
    if (hasValidationErrors(errs)) {
      setFieldError(errs.username ?? errs.password ?? "Username and password are required.");
      return;
    }
    setFieldError(null);
    setBusy(true);
    setError(null);
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(err as Error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="CipherCop Control Room"
      subtitle="Incident intake, crowd density analysis, and human-authorized drone dispatch for public safety teams."
      imageSrc="/images/hero-drone-ops.jpg"
      imageAlt="Public safety quadcopter drone hovering above an urban intersection during aerial monitoring"
    >
      <h2>Sign in</h2>
      <p className="muted">Authenticate with your provisioned operational account.</p>

      {sessionExpired && (
        <div className="banner banner-warn" role="alert" data-testid="session-expired-banner">
          <div>Your session expired or was ended. Sign in again to resume operations.</div>
          {clearSessionExpired && (
            <button type="button" className="btn-ghost btn-sm" onClick={clearSessionExpired} style={{ marginTop: 4 }}>
              Dismiss
            </button>
          )}
        </div>
      )}

      <form onSubmit={submit} noValidate>
        <ErrorBanner error={error} />
        {fieldError && (
          <div className="banner banner-error" role="alert">
            {fieldError}
          </div>
        )}

        <div>
          <label htmlFor="login-username">Username</label>
          <input
            id="login-username"
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            placeholder="e.g. operator or admin"
            required
          />
        </div>

        {showQuickAccounts && (
          <div>
            <span className="muted small">Quick-select operational role:</span>
            <div className="demo-chips" role="group" aria-label="Quick role selection">
              {QUICK_ACCOUNTS.map((acc) => (
                <button
                  key={acc.username}
                  type="button"
                  className={`btn-secondary btn-sm ${username === acc.username ? "selected" : ""}`}
                  onClick={() => setUsername(acc.username)}
                >
                  {acc.label} ({acc.username})
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <label htmlFor="login-password">Password</label>
          <div className="pw-field">
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
            <button
              type="button"
              className="btn-ghost pw-toggle"
              aria-pressed={showPassword}
              onClick={() => setShowPassword((s) => !s)}
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
        </div>

        <button type="submit" disabled={busy}>
          {busy && <span className="spinner" aria-hidden="true" />}
          Sign in
        </button>
      </form>

      <div className="auth-links">
        <SafeLink to="/forgot-password">Forgot password?</SafeLink>
        <SafeLink to="/register">Request access</SafeLink>
        <SafeLink to="/verify-otp">OTP / MFA</SafeLink>
        <SafeLink to="/verify-email">Verify email</SafeLink>
      </div>
    </AuthLayout>
  );
}
