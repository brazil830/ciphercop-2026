import { FormEvent, useState } from "react";
import { ErrorBanner, SimulatedBadge } from "../components/Common";
import { Icon } from "../components/Icon";
import { useAuth } from "./AuthContext";

const DEMO_ACCOUNTS = [
  { username: "operator", label: "Control-room operator" },
  { username: "field_officer", label: "Field officer" },
  { username: "supervisor", label: "Supervisor" },
];

export function LoginScreen() {
  const { login } = useAuth();
  const [username, setUsername] = useState("operator");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(username, password);
    } catch (err) {
      setError(err as Error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <aside className="login-brand">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="shield" size={16} />
          </span>
          <span>CipherCop</span>
        </div>
        <div>
          <h1>CipherCop Control Room</h1>
          <p>Incident intake, crowd density and drone dispatch for control-room teams.</p>
        </div>
        <div className="login-meta">
          <SimulatedBadge label="SIMULATED DATA" />
        </div>
      </aside>
      <main className="login-main">
        <div className="login-card">
          <h2>Sign in</h2>
          <p className="muted">Use your account to open the control room.</p>
          <form onSubmit={submit}>
            <ErrorBanner error={error} />
            <label>
              Account
              <select value={username} onChange={(e) => setUsername(e.target.value)}>
                {DEMO_ACCOUNTS.map((a) => (
                  <option key={a.username} value={a.username}>
                    {a.label} ({a.username})
                  </option>
                ))}
              </select>
            </label>
            <div>
              <label htmlFor="login-password">Password</label>
              <div className="pw-field">
                <input id="login-password" type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
                <button type="button" className="btn-ghost pw-toggle" aria-pressed={showPassword} onClick={() => setShowPassword((s) => !s)}>
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>
            <button type="submit" disabled={busy}>
              {busy && <span className="spinner" aria-hidden="true" />}
              Sign in
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
