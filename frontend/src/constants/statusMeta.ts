import type { ModuleAvailability } from "../types";

export type StatusTone = "ok" | "warn" | "critical" | "info" | "neutral" | "sim";

export const STATUS_TONE: Record<string, StatusTone> = {
  awaiting_review: "warn",
  needs_review: "warn",
  ambiguous: "warn",
  unresolved: "warn",
  pending: "warn",
  processing: "info",
  running: "info",
  new: "info",
  queued: "info",
  takeoff: "info",
  en_route: "info",
  on_station: "info",
  returning: "info",
  dispatched: "info",
  ready_for_dispatch: "ok",
  confirmed: "ok",
  resolved: "ok",
  operator_confirmed: "ok",
  approved: "ok",
  succeeded: "ok",
  completed: "ok",
  connected: "ok",
  closed: "neutral",
  cancelled: "neutral",
  unknown: "neutral",
  disconnected: "critical",
  stale: "warn",
  failed: "critical",
  rejected: "critical",
  expired: "neutral",
  revoked: "critical",
  denied: "critical",
  success: "ok",
  failure: "critical",
  simulated: "sim",
};

export const AVAILABILITY_META: Record<ModuleAvailability, { label: string; tone: StatusTone; title: string }> = {
  live: {
    label: "LIVE BACKEND",
    tone: "ok",
    title: "Backed by active FastAPI endpoints and database persistence.",
  },
  simulated: {
    label: "SIMULATED",
    tone: "sim",
    title: "Software-simulated execution or telemetry. No physical drone or telecom hardware connected.",
  },
  backend_pending: {
    label: "BACKEND INTEGRATION PENDING",
    tone: "warn",
    title: "Interface prepared; awaiting dedicated backend endpoints and database schema.",
  },
  hardware_pending: {
    label: "HARDWARE INTEGRATION PENDING",
    tone: "warn",
    title: "Physical hardware/aviation adapter is not connected in this deployment.",
  },
  disabled: {
    label: "DISABLED",
    tone: "neutral",
    title: "Capability disabled by server configuration or safety policy.",
  },
};

export function formatStatusLabel(status: string): string {
  return status.replace(/_/g, " ");
}
