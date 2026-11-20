import { ReactNode } from "react";
import { ApiError } from "../api/client";

export function SimulatedBadge({ label = "SIMULATED" }: { label?: string }) {
  return (
    <span className="badge badge-sim" title="Simulated or demo data. Not live, not a real drone, not real telecom data.">
      {label}
    </span>
  );
}

export function SimulatedBanner({ children }: { children: ReactNode }) {
  return (
    <div className="banner banner-sim" role="status" data-testid="simulated-banner">
      <strong>SIMULATED</strong> {children}
    </div>
  );
}

export function ErrorBanner({ error }: { error: ApiError | Error | null }) {
  if (!error) return null;
  const code = error instanceof ApiError ? error.code : "ERROR";
  const rid = error instanceof ApiError && error.requestId ? ` (request ${error.requestId})` : "";
  return (
    <div className="banner banner-error" role="alert">
      <strong>{code}</strong>: {error.message}
      {rid}
    </div>
  );
}

export function Panel({ title, children, badge }: { title: string; children: ReactNode; badge?: ReactNode }) {
  return (
    <section className="panel" aria-label={title}>
      <h3>
        {title} {badge}
      </h3>
      {children}
    </section>
  );
}
