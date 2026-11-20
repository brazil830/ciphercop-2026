import { FormEvent, useState } from "react";
import { ErrorBanner } from "../components/Common";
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
    <main className="login">
      <h1>CipherCop Control Room</h1>
      <p className="muted">Demo environment. All drone, telemetry and cell-tower data are simulated.</p>
      <form onSubmit={submit}>
        <label>
          Demo account
          <select value={username} onChange={(e) => setUsername(e.target.value)}>
            {DEMO_ACCOUNTS.map((a) => (
              <option key={a.username} value={a.username}>
                {a.label} ({a.username})
              </option>
            ))}
          </select>
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        <button type="submit" disabled={busy}>
          Sign in
        </button>
        <ErrorBanner error={error} />
        <p className="muted small">Demo passwords come from your .env (DEMO_*_PASSWORD).</p>
      </form>
    </main>
  );
}
