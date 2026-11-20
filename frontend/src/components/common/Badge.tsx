import { ReactNode } from "react";
import { AVAILABILITY_META, formatStatusLabel, STATUS_TONE, StatusTone } from "../../constants/statusMeta";
import type { ModuleAvailability } from "../../types";

export function Badge({ children, tone = "neutral", className = "", title }: { children: ReactNode; tone?: StatusTone; className?: string; title?: string }) {
  const cls = tone === "sim" ? "badge badge-sim" : `pill pill-${tone}`;
  return (
    <span className={`${cls} ${className}`.trim()} title={title}>
      {children}
    </span>
  );
}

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

/** Status pill. Colour follows the status; text removes underscores. */
export function StatusBadge({ status, kind }: { status: string; kind?: "ok" | "warn" | "critical" | "info" | "neutral" | "sim" }) {
  const tone = kind ?? STATUS_TONE[status] ?? "neutral";
  return <span className={tone === "sim" ? "badge badge-sim" : `pill pill-${tone}`}>{formatStatusLabel(status)}</span>;
}

export function AvailabilityBadge({ availability }: { availability: ModuleAvailability }) {
  const meta = AVAILABILITY_META[availability];
  return (
    <Badge tone={meta.tone} title={meta.title}>
      {meta.label}
    </Badge>
  );
}
