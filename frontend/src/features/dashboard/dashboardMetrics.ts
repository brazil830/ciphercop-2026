import type { Dispatch, Incident, TelemetryPoint } from "../../types";
import type { WsState } from "../../hooks/useWebSocket";
import type { DonutSegment } from "../../components/charts/DonutChart";
import type { BarItem } from "../../components/charts/BarChart";

export type DateRangeKey = "24h" | "7d" | "30d" | "all";

export const DATE_RANGE_OPTIONS: { key: DateRangeKey; label: string }[] = [
  { key: "24h", label: "Last 24h" },
  { key: "7d", label: "Last 7d" },
  { key: "30d", label: "Last 30d" },
  { key: "all", label: "All Time" },
];

const RANGE_MS: Record<Exclude<DateRangeKey, "all">, number> = {
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
};

export const ACTIVE_DISPATCH_STATUSES = new Set([
  "queued",
  "takeoff",
  "en_route",
  "on_station",
  "returning",
]);

export const TERMINAL_INCIDENT_STATUSES = new Set(["completed", "cancelled", "closed"]);

export interface EmergencyAlertItem {
  id: string;
  incidentId: string;
  severity: "critical" | "warn";
  category: string;
  title: string;
  detail: string;
  timestamp: string;
}

export interface FleetUnitRow {
  id: string;
  callsign: string;
  kind: "simulated" | "hardware_pending";
  status: string;
  incidentId: string | null;
  dispatchId: string | null;
  altitudeM: number | null;
  speedMps: number | null;
  headingDeg: number | null;
  recordedAt: string | null;
  note: string;
}

export interface DashboardKpis {
  activeMissions: number;
  activeMissionsMeta: string;
  totalDronesLabel: string;
  totalDronesMeta: string;
  activeVsAvailableLabel: string;
  activeVsAvailableMeta: string;
  maintenanceDronesLabel: string;
  maintenanceDronesMeta: string;
  openIncidents: number;
  openIncidentsMeta: string;
  emergencyAlertsCount: number;
  emergencyAlertsMeta: string;
  avgResponseLabel: string;
  avgResponseMeta: string;
  systemHealthLabel: string;
  systemHealthTone: "ok" | "warn" | "critical";
  systemHealthMeta: string;
}

export function filterByDateRange<
  T extends { created_at?: string | null; updated_at?: string | null; occurred_at?: string | null },
>(items: T[], range: DateRangeKey, nowMs: number = Date.now()): T[] {
  if (range === "all") return items;
  const cutoff = nowMs - RANGE_MS[range];
  return items.filter((item) => {
    const raw = item.created_at ?? item.occurred_at ?? item.updated_at;
    if (!raw) return false;
    const ts = Date.parse(raw);
    return !Number.isNaN(ts) && ts >= cutoff;
  });
}

export function formatFreshness(isoOrMs: string | number | null, nowMs: number = Date.now()): string {
  if (isoOrMs === null) return "Awaiting sync";
  const ts = typeof isoOrMs === "number" ? isoOrMs : Date.parse(isoOrMs);
  if (Number.isNaN(ts)) return "Awaiting sync";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 10) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

export function formatDurationSeconds(seconds: number | null): string {
  if (seconds === null || Number.isNaN(seconds) || seconds < 0) return "N/A";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return `${mins}m ${rem}s`;
}

export function deriveEmergencyAlerts(incidents: Incident[], dispatches: Dispatch[]): EmergencyAlertItem[] {
  const alerts: EmergencyAlertItem[] = [];

  for (const d of dispatches) {
    if (d.status === "failed") {
      alerts.push({
        id: `dispatch-fail-${d.dispatch_id}`,
        incidentId: d.incident_id,
        severity: "critical",
        category: "Dispatch Failure",
        title: `Simulated dispatch ${d.dispatch_id.slice(0, 8)} failed`,
        detail: d.failure_reason ?? "No failure reason recorded.",
        timestamp: d.completed_at ?? d.started_at ?? d.created_at,
      });
    }
  }

  for (const inc of incidents) {
    if (TERMINAL_INCIDENT_STATUSES.has(inc.status)) continue;

    if (inc.scenario === "crime_scene" && inc.status !== "dispatched") {
      alerts.push({
        id: `crime-${inc.id}`,
        incidentId: inc.id,
        severity: "critical",
        category: "Crime Scene Triage",
        title: `Incident ${inc.id.slice(0, 8)} (${inc.status.replace(/_/g, " ")})`,
        detail: inc.reported_location ?? "Location pending confirmation",
        timestamp: inc.updated_at || inc.created_at,
      });
    } else if (inc.location.resolution_status === "unresolved" || inc.location.resolution_status === "ambiguous") {
      alerts.push({
        id: `loc-${inc.id}`,
        incidentId: inc.id,
        severity: "warn",
        category: "Location Unconfirmed",
        title: `Incident ${inc.id.slice(0, 8)} needs location resolution`,
        detail: inc.reported_location ?? "Coordinates unresolved",
        timestamp: inc.updated_at || inc.created_at,
      });
    } else if (inc.status === "awaiting_review" || inc.status === "new") {
      alerts.push({
        id: `triage-${inc.id}`,
        incidentId: inc.id,
        severity: "warn",
        category: "Review Pending",
        title: `Incident ${inc.id.slice(0, 8)} awaiting operator review`,
        detail: inc.reported_location ?? "No reported location text",
        timestamp: inc.updated_at || inc.created_at,
      });
    }
  }

  return alerts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "critical" ? -1 : 1;
    return Date.parse(b.timestamp) - Date.parse(a.timestamp);
  });
}

export function deriveFleetRows(
  dispatches: Dispatch[],
  latestTelemetry: TelemetryPoint | null,
  droneMode: string = "simulation",
): FleetUnitRow[] {
  const sorted = [...dispatches].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const active = sorted.find((d) => ACTIVE_DISPATCH_STATUSES.has(d.status));
  const ref = active ?? sorted[0] ?? null;

  const simStatus = active ? active.status : droneMode === "simulation" ? "standby" : "disabled";
  const rows: FleetUnitRow[] = [
    {
      id: "SIM-UAS-01",
      callsign: "SIM-UAS-01",
      kind: "simulated",
      status: simStatus,
      incidentId: ref?.incident_id ?? null,
      dispatchId: ref?.dispatch_id ?? null,
      altitudeM: latestTelemetry?.altitude_m ?? null,
      speedMps: latestTelemetry?.speed_mps ?? null,
      headingDeg: latestTelemetry?.heading_deg ?? null,
      recordedAt: latestTelemetry?.recorded_at ?? ref?.started_at ?? null,
      note:
        droneMode === "simulation"
          ? "Software flight simulator unit derived from backend dispatch & telemetry stream."
          : `Drone mode reported as ${droneMode}.`,
    },
    {
      id: "HW-FLEET-PENDING",
      callsign: "Physical Fleet Adapter",
      kind: "hardware_pending",
      status: "unknown",
      incidentId: null,
      dispatchId: null,
      altitudeM: null,
      speedMps: null,
      headingDeg: null,
      recordedAt: null,
      note: "No hardware drone registry table or MAVLink/PX4/DJI adapter is connected in this deployment.",
    },
  ];

  return rows;
}

export function computeDashboardKpis({
  incidents,
  dispatches,
  alerts,
  canViewDispatches,
  droneMode = "simulation",
  healthStatus,
  wsState,
  fleetSummary,
}: {
  incidents: Incident[];
  dispatches: Dispatch[];
  alerts: EmergencyAlertItem[];
  canViewDispatches: boolean;
  droneMode?: string;
  healthStatus: string | null;
  wsState: WsState;
  fleetSummary?: {
    total: number;
    simulated_units: number;
    registered_hardware_units: number;
    maintenance_units: number;
  } | null;
}): DashboardKpis {
  const activeDispatches = dispatches.filter((d) => ACTIVE_DISPATCH_STATUSES.has(d.status));
  const dispatchedIncidents = incidents.filter((i) => i.status === "dispatched");
  const activeMissions = canViewDispatches
    ? activeDispatches.length
    : dispatchedIncidents.length;

  const activeMissionsMeta = canViewDispatches
    ? `${dispatches.length} total dispatch record${dispatches.length === 1 ? "" : "s"} in scope`
    : "Dispatch detail access restricted for current role";

  const hasSim = droneMode === "simulation";
  const simActiveCount = hasSim && activeDispatches.length > 0 ? 1 : 0;
  const simAvailCount = hasSim ? 1 - simActiveCount : 0;

  const hwCount = fleetSummary?.registered_hardware_units ?? 0;
  const simCount = fleetSummary?.simulated_units ?? (hasSim ? 1 : 0);
  const maintCount = fleetSummary?.maintenance_units ?? null;

  const totalDronesLabel = hasSim ? `${hwCount} real · ${simCount} sim` : String(hwCount);
  const totalDronesMeta =
    hwCount > 0
      ? `${hwCount} registered tactical units · ${simCount} simulator unit`
      : hasSim
        ? "Hardware fleet registry pending; 1 simulator unit"
        : "Hardware fleet registry pending";

  const availTotal = simAvailCount + Math.max(0, hwCount - (maintCount ?? 0));
  const activeVsAvailableLabel = hasSim
    ? fleetSummary
      ? `${simActiveCount} / ${availTotal} (${simCount} sim)`
      : `${simActiveCount} / ${simAvailCount} (sim)`
    : "0 / 0";
  const activeVsAvailableMeta = hasSim
    ? simActiveCount > 0
      ? "SIM-UAS-01 actively executing mission"
      : "SIM-UAS-01 in simulated standby"
    : "No active fleet adapter";

  const openIncidents = incidents.filter((i) => !TERMINAL_INCIDENT_STATUSES.has(i.status)).length;
  const closedIncidents = incidents.length - openIncidents;
  const awaitingReview = incidents.filter((i) => i.status === "awaiting_review").length;

  const responseDurationsSec: number[] = [];
  for (const d of dispatches) {
    if (d.created_at && d.started_at) {
      const startMs = Date.parse(d.started_at);
      const createMs = Date.parse(d.created_at);
      if (!Number.isNaN(startMs) && !Number.isNaN(createMs) && startMs >= createMs) {
        responseDurationsSec.push((startMs - createMs) / 1000);
      }
    }
  }
  const avgSec =
    responseDurationsSec.length > 0
      ? responseDurationsSec.reduce((sum, v) => sum + v, 0) / responseDurationsSec.length
      : null;

  let systemHealthLabel = "Checking";
  let systemHealthTone: "ok" | "warn" | "critical" = "warn";
  if (healthStatus === "ok" && wsState === "open") {
    systemHealthLabel = "Operational";
    systemHealthTone = "ok";
  } else if (healthStatus === "ok") {
    systemHealthLabel = wsState === "connecting" ? "Connecting WS" : "Degraded WS";
    systemHealthTone = "warn";
  } else if (healthStatus !== null) {
    systemHealthLabel = "Degraded API";
    systemHealthTone = "critical";
  } else if (wsState === "closed") {
    systemHealthLabel = "Offline";
    systemHealthTone = "critical";
  }

  return {
    activeMissions,
    activeMissionsMeta,
    totalDronesLabel,
    totalDronesMeta,
    activeVsAvailableLabel,
    activeVsAvailableMeta,
    maintenanceDronesLabel: maintCount !== null ? String(maintCount) : "N/A",
    maintenanceDronesMeta:
      maintCount !== null
        ? maintCount > 0
          ? `${maintCount} unit in scheduled hangar service`
          : "All registered units operational"
        : "Hardware integration pending",
    openIncidents,
    openIncidentsMeta: `${awaitingReview} awaiting review · ${closedIncidents} closed`,
    emergencyAlertsCount: alerts.length,
    emergencyAlertsMeta: `${alerts.filter((a) => a.severity === "critical").length} critical · ${alerts.filter((a) => a.severity === "warn").length} warning`,
    avgResponseLabel: formatDurationSeconds(avgSec),
    avgResponseMeta:
      responseDurationsSec.length > 0
        ? `Across ${responseDurationsSec.length} started dispatch${responseDurationsSec.length === 1 ? "" : "es"}`
        : "No started dispatch timestamps in range",
    systemHealthLabel,
    systemHealthTone,
    systemHealthMeta: `API: ${healthStatus ?? "unknown"} · Stream: ${wsState}`,
  };
}

export function computeOperationalStats(incidents: Incident[], dispatches: Dispatch[]): {
  scenarioSegments: DonutSegment[];
  statusBars: BarItem[];
  dispatchBars: BarItem[];
} {
  const counts = { crowd: 0, protest: 0, crime_scene: 0, unclassified: 0 };
  const statusMap = new Map<string, number>();

  for (const inc of incidents) {
    if (inc.scenario === "crowd") counts.crowd += 1;
    else if (inc.scenario === "protest") counts.protest += 1;
    else if (inc.scenario === "crime_scene") counts.crime_scene += 1;
    else counts.unclassified += 1;

    statusMap.set(inc.status, (statusMap.get(inc.status) ?? 0) + 1);
  }

  const scenarioSegments: DonutSegment[] = [
    { key: "crowd", label: "Crowd", value: counts.crowd, color: "var(--c-accent)" },
    { key: "protest", label: "Protest", value: counts.protest, color: "var(--c-warn)" },
    { key: "crime_scene", label: "Crime Scene", value: counts.crime_scene, color: "var(--c-critical)" },
    { key: "unclassified", label: "Unclassified", value: counts.unclassified, color: "var(--c-neutral)" },
  ];

  const statusTone = (status: string): BarItem["tone"] => {
    if (status === "dispatched" || status === "ready_for_dispatch" || status === "completed") return "ok";
    if (status === "awaiting_review" || status === "new" || status === "received" || status === "processing") return "warn";
    if (status === "failed") return "critical";
    if (status === "closed" || status === "cancelled") return "neutral";
    return "accent";
  };

  const statusBars: BarItem[] = Array.from(statusMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([status, count]) => ({
      key: status,
      label: status.replace(/_/g, " "),
      value: count,
      tone: statusTone(status),
    }));

  const activeCount = dispatches.filter((d) => ACTIVE_DISPATCH_STATUSES.has(d.status)).length;
  const completedCount = dispatches.filter((d) => d.status === "completed").length;
  const failedCount = dispatches.filter((d) => d.status === "failed" || d.status === "cancelled").length;

  const dispatchBars: BarItem[] =
    dispatches.length > 0
      ? [
          { key: "active", label: "Active / En Route (Sim)", value: activeCount, tone: "sim" },
          { key: "completed", label: "Completed", value: completedCount, tone: "ok" },
          { key: "failed", label: "Failed / Cancelled", value: failedCount, tone: "critical" },
        ]
      : [];

  return { scenarioSegments, statusBars, dispatchBars };
}
