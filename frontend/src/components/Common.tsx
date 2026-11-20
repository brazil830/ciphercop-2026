import { ReactNode } from "react";
import { ApiError } from "../api/client";
import { Icon, IconName } from "./Icon";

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

export function ErrorBanner({ error, onRetry }: { error: ApiError | Error | null; onRetry?: () => void }) {
  if (!error) return null;
  const code = error instanceof ApiError ? error.code : "ERROR";
  const rid = error instanceof ApiError && error.requestId ? ` (request ${error.requestId})` : "";
  return (
    <div className="banner banner-error" role="alert">
      <strong>{code}</strong>: {error.message}
      {rid}
      {onRetry && (
        <button type="button" className="btn-secondary btn-sm btn-retry" onClick={onRetry}>
          Retry
        </button>
      )}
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

export function EmptyState({ title, hint, icon = "inbox", action }: { title: string; hint?: string; icon?: IconName; action?: { label: string; onClick: () => void } }) {
  return (
    <div className="empty-state">
      <Icon name={icon} size={28} />
      <div className="empty-title">{title}</div>
      {hint && <div className="empty-hint">{hint}</div>}
      {action && (
        <button type="button" className="btn-secondary btn-sm" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => (
        <span className="skeleton" key={i} />
      ))}
    </div>
  );
}

const STATUS_KIND: Record<string, string> = {
  awaiting_review: "warn", needs_review: "warn", processing: "info", new: "info", queued: "info", takeoff: "info", en_route: "info", on_station: "info", returning: "info",
  confirmed: "ok", resolved: "ok", succeeded: "ok", completed: "ok", closed: "neutral",
  failed: "critical", cancelled: "neutral",
};

/** Status pill. Colour follows the status; text is the status with underscores removed. */
export function StatusBadge({ status, kind }: { status: string; kind?: "ok" | "warn" | "critical" | "info" | "neutral" }) {
  return <span className={`pill pill-${kind ?? STATUS_KIND[status] ?? "neutral"}`}>{status.replace(/_/g, " ")}</span>;
}
