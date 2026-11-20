import { describe, expect, it } from "vitest";
import type { Dispatch, Incident, TelemetryPoint } from "../../types";
import {
  computeDashboardKpis,
  computeOperationalStats,
  deriveEmergencyAlerts,
  deriveFleetRows,
  filterByDateRange,
  formatFreshness,
} from "./dashboardMetrics";

const NOW = Date.parse("2026-11-20T12:00:00Z");

function makeIncident(overrides: Partial<Incident> = {}): Incident {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    status: "awaiting_review",
    scenario: "crowd",
    reported_location: "Main Plaza",
    location: {
      latitude: 13.0827,
      longitude: 80.2707,
      resolution_status: "resolved",
      source: "walkie_talkie",
    },
    geometry: { type: "Point", coordinates: [80.2707, 13.0827] },
    h3_cell: null,
    created_at: "2026-11-20T11:30:00Z",
    updated_at: "2026-11-20T11:45:00Z",
    ...overrides,
  };
}

function makeDispatch(overrides: Partial<Dispatch> = {}): Dispatch {
  return {
    dispatch_id: "d1111111-1111-1111-1111-111111111111",
    incident_id: "11111111-1111-1111-1111-111111111111",
    status: "en_route",
    mode: "simulation",
    is_simulated: true,
    model_name: "SimDrone-v1",
    target: { latitude: 13.0827, longitude: 80.2707 },
    requested_by: "u-op",
    created_at: "2026-11-20T11:40:00Z",
    started_at: "2026-11-20T11:40:15Z",
    completed_at: null,
    failure_reason: null,
    ...overrides,
  };
}

describe("dashboardMetrics", () => {
  it("filters records accurately across 24h, 7d, 30d and all date ranges", () => {
    const items = [
      makeIncident({ id: "recent", created_at: "2026-11-20T06:00:00Z" }),
      makeIncident({ id: "week", created_at: "2026-11-15T12:00:00Z" }),
      makeIncident({ id: "month", created_at: "2026-11-01T12:00:00Z" }),
      makeIncident({ id: "older", created_at: "2026-09-01T12:00:00Z" }),
    ];

    expect(filterByDateRange(items, "24h", NOW).map((x) => x.id)).toEqual(["recent"]);
    expect(filterByDateRange(items, "7d", NOW).map((x) => x.id)).toEqual(["recent", "week"]);
    expect(filterByDateRange(items, "30d", NOW).map((x) => x.id)).toEqual(["recent", "week", "month"]);
    expect(filterByDateRange(items, "all", NOW).map((x) => x.id)).toEqual(["recent", "week", "month", "older"]);
  });

  it("computes honest KPIs without inventing hardware drone counts", () => {
    const incidents = [
      makeIncident({ id: "inc-1", status: "dispatched" }),
      makeIncident({ id: "inc-2", status: "awaiting_review" }),
      makeIncident({ id: "inc-3", status: "closed" }),
    ];
    const dispatches = [makeDispatch()];
    const alerts = deriveEmergencyAlerts(incidents, dispatches);

    const kpis = computeDashboardKpis({
      incidents,
      dispatches,
      alerts,
      canViewDispatches: true,
      droneMode: "simulation",
      healthStatus: "ok",
      wsState: "open",
    });

    expect(kpis.activeMissions).toBe(1);
    expect(kpis.totalDronesLabel).toBe("0 real · 1 sim");
    expect(kpis.activeVsAvailableLabel).toBe("1 / 0 (sim)");
    expect(kpis.maintenanceDronesLabel).toBe("N/A");
    expect(kpis.openIncidents).toBe(2);
    expect(kpis.avgResponseLabel).toBe("15s");
    expect(kpis.systemHealthLabel).toBe("Operational");
    expect(kpis.systemHealthTone).toBe("ok");
  });

  it("derives prioritized critical and warning emergency alerts cleanly", () => {
    const incidents = [
      makeIncident({ id: "inc-crime", scenario: "crime_scene", status: "awaiting_review" }),
      makeIncident({
        id: "inc-loc",
        status: "new",
        location: { latitude: null, longitude: null, resolution_status: "unresolved", source: null },
      }),
    ];
    const dispatches = [makeDispatch({ status: "failed", failure_reason: "Simulated battery low" })];

    const alerts = deriveEmergencyAlerts(incidents, dispatches);
    expect(alerts[0]?.severity).toBe("critical");
    expect(alerts.some((a) => a.category === "Dispatch Failure")).toBe(true);
    expect(alerts.some((a) => a.category === "Crime Scene Triage")).toBe(true);
    expect(alerts.some((a) => a.category === "Location Unconfirmed")).toBe(true);
  });

  it("derives simulated fleet status and hardware integration pending row", () => {
    const telemetry: TelemetryPoint = {
      id: "t1",
      dispatch_id: "d1111111-1111-1111-1111-111111111111",
      status: "en_route",
      latitude: 13.08,
      longitude: 80.27,
      geometry: { type: "Point", coordinates: [80.27, 13.08] },
      altitude_m: 65.4,
      speed_mps: 11.2,
      heading_deg: 185,
      recorded_at: "2026-11-20T11:55:00Z",
      is_simulated: true,
      model_name: "SimDrone-v1",
    };

    const rows = deriveFleetRows([makeDispatch()], telemetry, "simulation");
    expect(rows).toHaveLength(2);
    expect(rows[0].callsign).toBe("SIM-UAS-01");
    expect(rows[0].kind).toBe("simulated");
    expect(rows[0].altitudeM).toBe(65.4);
    expect(rows[1].kind).toBe("hardware_pending");
  });

  it("computes scenario donut and status bar distributions plus freshness labels", () => {
    const stats = computeOperationalStats(
      [
        makeIncident({ id: "1", scenario: "crowd", status: "dispatched" }),
        makeIncident({ id: "2", scenario: "protest", status: "awaiting_review" }),
        makeIncident({ id: "3", scenario: null, status: "awaiting_review" }),
      ],
      [makeDispatch({ status: "completed" })],
    );

    expect(stats.scenarioSegments.find((s) => s.key === "crowd")?.value).toBe(1);
    expect(stats.scenarioSegments.find((s) => s.key === "unclassified")?.value).toBe(1);
    expect(stats.statusBars[0]).toMatchObject({ key: "awaiting_review", value: 2 });
    expect(stats.dispatchBars.find((b) => b.key === "completed")?.value).toBe(1);

    expect(formatFreshness(NOW - 3000, NOW)).toBe("Just now");
    expect(formatFreshness(NOW - 45000, NOW)).toBe("45s ago");
    expect(formatFreshness(null, NOW)).toBe("Awaiting sync");
  });
});
