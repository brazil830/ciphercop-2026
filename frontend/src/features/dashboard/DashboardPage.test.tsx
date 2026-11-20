import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "../../constants/permissions";
import type { User } from "../../types";

vi.mock("../map/MapView", () => ({
  MapView: () => <div data-testid="map-stub" />,
}));

const authState = {
  user: null as User | null,
  features: { face_match_enabled: false, demo_mode: true, drone_mode: "simulation" },
};

const realtimeState = {
  wsState: "open" as const,
  lastEventAt: null as string | null,
  subscribe: vi.fn(() => () => {}),
  onReconnectSubscribe: vi.fn(() => () => {}),
};

vi.mock("../../app/AuthContext", () => ({
  useAuth: () => authState,
  can: (user: User | null, perm: string) => Boolean(user?.permissions?.includes(perm)),
}));

vi.mock("../../app/providers/RealtimeProvider", () => ({
  useRealtime: () => realtimeState,
}));

import { DashboardPage } from "./DashboardPage";

const OPERATOR: User = {
  id: "u-op",
  username: "operator",
  display_name: "Demo Operator",
  role: "operator",
  permissions: [
    PERMISSIONS.INCIDENT_VIEW,
    PERMISSIONS.DISPATCH_VIEW,
    PERMISSIONS.AUDIT_VIEW_LIMITED,
  ],
};

const ADMIN: User = {
  id: "u-ad",
  username: "admin",
  display_name: "Demo Admin",
  role: "admin",
  permissions: [PERMISSIONS.INCIDENT_VIEW, PERMISSIONS.AUDIT_VIEW_ALL, PERMISSIONS.USER_MANAGE],
};

const NOW_ISO = new Date().toISOString();
const OLD_ISO = "2025-01-10T10:00:00Z";

const RECENT_INCIDENT = {
  id: "11111111-1111-1111-1111-111111111111",
  status: "dispatched",
  scenario: "crowd",
  reported_location: "Central Transit Hub",
  location: { latitude: 13.0827, longitude: 80.2707, resolution_status: "resolved", source: "walkie_talkie" },
  geometry: { type: "Point", coordinates: [80.2707, 13.0827] },
  h3_cell: null,
  created_at: NOW_ISO,
  updated_at: NOW_ISO,
};

const OLD_INCIDENT = {
  id: "22222222-2222-2222-2222-222222222222",
  status: "awaiting_review",
  scenario: "crime_scene",
  reported_location: "Harbor Gate",
  location: { latitude: 13.09, longitude: 80.29, resolution_status: "unresolved", source: "tip" },
  geometry: null,
  h3_cell: null,
  created_at: OLD_ISO,
  updated_at: OLD_ISO,
};

const DISPATCH = {
  dispatch_id: "d1111111-1111-1111-1111-111111111111",
  incident_id: RECENT_INCIDENT.id,
  status: "en_route",
  mode: "simulation",
  is_simulated: true,
  model_name: "SimDrone-v1",
  target: { latitude: 13.0827, longitude: 80.2707 },
  requested_by: "u-op",
  created_at: NOW_ISO,
  started_at: NOW_ISO,
  completed_at: null,
  failure_reason: null,
};

function installMockFetch({ failIncidents = false, empty = false }: { failIncidents?: boolean; empty?: boolean } = {}) {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  return vi.fn(async (url: string) => {
    if (url.endsWith("/health")) return json({ status: "ok" });
    if (url.includes("/incidents?")) {
      if (failIncidents) {
        return json({ error: { code: "SERVICE_UNAVAILABLE", message: "Backend unavailable" } }, 503);
      }
      return json({ items: empty ? [] : [RECENT_INCIDENT, OLD_INCIDENT], total: empty ? 0 : 2, limit: 100, offset: 0 });
    }
    if (url.endsWith(`/incidents/${RECENT_INCIDENT.id}/dispatches`)) {
      return json({ incident_id: RECENT_INCIDENT.id, dispatches: empty ? [] : [DISPATCH] });
    }
    if (url.endsWith(`/incidents/${OLD_INCIDENT.id}/dispatches`)) {
      return json({ incident_id: OLD_INCIDENT.id, dispatches: [] });
    }
    if (url.endsWith(`/dispatches/${DISPATCH.dispatch_id}/telemetry`)) {
      return json({
        dispatch_id: DISPATCH.dispatch_id,
        telemetry: [
          {
            id: "tel-1",
            dispatch_id: DISPATCH.dispatch_id,
            status: "en_route",
            latitude: 13.082,
            longitude: 80.27,
            geometry: { type: "Point", coordinates: [80.27, 13.082] },
            altitude_m: 72.5,
            speed_mps: 12.4,
            heading_deg: 90,
            recorded_at: NOW_ISO,
            is_simulated: true,
            model_name: "SimDrone-v1",
          },
        ],
      });
    }
    if (url.includes("/audit-events")) {
      return json({
        items: empty
          ? []
          : [
              {
                id: "aud-1",
                actor_user_id: "u-op",
                incident_id: RECENT_INCIDENT.id,
                action: "dispatch.requested",
                target_type: "dispatch",
                target_id: DISPATCH.dispatch_id,
                result: "success",
                reason: null,
                correlation_id: "c1",
                metadata: null,
                created_at: NOW_ISO,
              },
            ],
        total: empty ? 0 : 1,
        limit: 12,
        offset: 0,
      });
    }
    return json({ error: { code: "NOT_FOUND", message: "not found" } }, 404);
  });
}

function renderDashboard() {
  return render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <Routes>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/incidents" element={<div data-testid="incidents-dest">Incidents Workspace</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  authState.user = OPERATOR;
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("DashboardPage", () => {
  it("renders loading skeletons then displays KPI metrics, map, alerts, tables, fleet & charts", async () => {
    const fetchSpy = installMockFetch();
    vi.stubGlobal("fetch", fetchSpy);

    renderDashboard();
    expect(screen.getByLabelText("Loading metrics")).toBeInTheDocument();

    expect(await screen.findByText("Operational")).toBeInTheDocument();
    expect(await screen.findByText("0 real · 1 sim")).toBeInTheDocument();
    expect(await screen.findByText("1 / 0 (sim)")).toBeInTheDocument();
    expect(screen.getByText("N/A")).toBeInTheDocument();

    expect(screen.getByTestId("map-stub")).toBeInTheDocument();
    expect(await screen.findByText("72.5 m")).toBeInTheDocument();
    expect(screen.getByTestId("emergency-alerts-list")).toHaveTextContent(/Crime Scene Triage/);
    expect(screen.getByTestId("dashboard-missions-table")).toHaveTextContent(/d1111111/);
    expect(screen.getByTestId("dashboard-incidents-table")).toHaveTextContent(/Central Transit Hub/);
    expect(screen.getByTestId("fleet-summary-list")).toHaveTextContent(/SIM-UAS-01/);
    expect(screen.getByTestId("fleet-summary-list")).toHaveTextContent(/Physical Fleet Adapter/);
    expect(screen.getByTestId("dashboard-activity-timeline")).toHaveTextContent(/dispatch.requested/);
  });

  it("filters dashboard records by date range and reloads on Refresh", async () => {
    const fetchSpy = installMockFetch();
    vi.stubGlobal("fetch", fetchSpy);

    renderDashboard();
    expect(await screen.findByTestId("dashboard-incidents-table")).toHaveTextContent(/Harbor Gate/);

    fireEvent.click(screen.getByTestId("range-24h"));
    expect(screen.getByTestId("dashboard-incidents-table")).toHaveTextContent(/Central Transit Hub/);
    expect(screen.getByTestId("dashboard-incidents-table")).not.toHaveTextContent(/Harbor Gate/);

    const callsBefore = fetchSpy.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: /refresh dashboard/i }));
    await waitFor(() => expect(fetchSpy.mock.calls.length).toBeGreaterThan(callsBefore));
  });

  it("handles API errors gracefully with retry support and handles empty state cleanly", async () => {
    const failSpy = installMockFetch({ failIncidents: true });
    vi.stubGlobal("fetch", failSpy);

    renderDashboard();
    expect(await screen.findByRole("alert")).toHaveTextContent(/SERVICE_UNAVAILABLE/);

    const emptySpy = installMockFetch({ empty: true });
    vi.stubGlobal("fetch", emptySpy);
    fireEvent.click(screen.getByRole("button", { name: /^Retry$/i }));

    expect(await screen.findByText(/No active emergency alerts/i)).toBeInTheDocument();
    expect(screen.getByText(/No simulated dispatches recorded/i)).toBeInTheDocument();
  });

  it("hides dispatch API calls for roles without dispatch.view (admin)", async () => {
    authState.user = ADMIN;
    const fetchSpy = installMockFetch();
    vi.stubGlobal("fetch", fetchSpy);

    renderDashboard();
    expect(await screen.findByText(/your role lacks/i)).toBeInTheDocument();
    const calledDispatch = fetchSpy.mock.calls.some(([url]) => String(url).includes("/dispatches"));
    expect(calledDispatch).toBe(false);
  });
});
