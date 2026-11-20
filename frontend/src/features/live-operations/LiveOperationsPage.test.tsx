import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "../../constants/permissions";
import type { Dispatch, Incident, TelemetryPoint, User } from "../../types";

vi.mock("../map/MapView", () => ({
  MapView: () => <div data-testid="map-stub" />,
}));

const authState = {
  user: null as User | null,
  features: { face_match_enabled: false, demo_mode: true, drone_mode: "simulation" },
};

vi.mock("../../app/AuthContext", () => ({
  useAuth: () => authState,
  can: (user: User | null, perm: string) => Boolean(user?.permissions?.includes(perm)),
}));

vi.mock("../../app/providers/RealtimeProvider", () => ({
  useRealtime: () => ({
    wsState: "open" as const,
    lastEventAt: null,
    subscribe: vi.fn(() => () => {}),
    onReconnectSubscribe: vi.fn(() => () => {}),
  }),
}));

import { LiveOperationsPage } from "./LiveOperationsPage";

const OPERATOR: User = {
  id: "u-op",
  username: "operator",
  display_name: "Demo Operator",
  role: "operator",
  permissions: [PERMISSIONS.INCIDENT_VIEW, PERMISSIONS.DISPATCH_VIEW, PERMISSIONS.DISPATCH_INITIATE, PERMISSIONS.REPORT_VIEW],
};

const INCIDENT: Incident = {
  id: "11111111-1111-1111-1111-111111111111",
  status: "dispatched",
  scenario: "crowd",
  reported_location: "Central Plaza",
  location: { latitude: 13.0827, longitude: 80.2707, resolution_status: "resolved", source: "walkie_talkie" },
  geometry: { type: "Point", coordinates: [80.2707, 13.0827] },
  h3_cell: null,
  created_at: "2026-11-20T10:00:00Z",
  updated_at: "2026-11-20T10:05:00Z",
};

const DISPATCH: Dispatch = {
  dispatch_id: "d1111111-1111-1111-1111-111111111111",
  incident_id: INCIDENT.id,
  status: "on_station",
  mode: "simulation",
  is_simulated: true,
  model_name: "drone-flight-engine-v1",
  target: { latitude: 13.0827, longitude: 80.2707 },
  requested_by: "u-op",
  created_at: "2026-11-20T10:01:00Z",
  started_at: "2026-11-20T10:01:10Z",
  completed_at: null,
  failure_reason: null,
};

const STALE_POINT: TelemetryPoint = {
  id: "tp-1",
  dispatch_id: DISPATCH.dispatch_id,
  status: "on_station",
  latitude: 13.0827,
  longitude: 80.2707,
  geometry: { type: "Point", coordinates: [80.2707, 13.0827] },
  altitude_m: 64.0,
  speed_mps: 9.5,
  heading_deg: 210,
  climb_rate_mps: 0.2,
  camera_pitch_deg: -35.0,
  position_m: { east: 120, north: 240, up: 64 },
  recorded_at: new Date(Date.now() - 25_000).toISOString(),
  is_simulated: true,
  model_name: "drone-flight-engine-v1",
};

beforeEach(() => {
  authState.user = OPERATOR;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("LiveOperationsPage", () => {
  it("renders simulated telemetry, 3D track, stale alert (>10s), hardware pending lockouts, and cancels active mission", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const json = (b: unknown, status = 200) =>
        new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
      if (url.includes("/incidents?")) return json({ items: [INCIDENT], total: 1, limit: 100, offset: 0 });
      if (url.endsWith(`/incidents/${INCIDENT.id}/dispatches`)) return json({ incident_id: INCIDENT.id, dispatches: [DISPATCH] });
      if (url.endsWith(`/dispatches/${DISPATCH.dispatch_id}/telemetry`)) return json({ telemetry: [STALE_POINT] });
      if (url.endsWith("/density")) {
        return json({
          incident_id: INCIDENT.id,
          estimates: [
            {
              id: "est-df",
              source: "drone_feed",
              people_count_estimate: 52,
              density_level: "medium",
              confidence: 0.85,
              observed_at: "2026-11-20T10:02:00Z",
              model_name: "yolov8n",
              is_simulated: true,
              h3_cell: null,
              input_id: "i1",
              preferred: true,
            },
          ],
          comparison_status: "one_source_only",
          selected_source: "drone_feed",
          source_status: [],
          limitations: [],
        });
      }
      if (url.endsWith("/reports")) return json({ reports: [] });
      if (url.endsWith(`/dispatches/${DISPATCH.dispatch_id}/cancel`) && init?.method === "POST") {
        return json({ ...DISPATCH, status: "cancelled" });
      }
      return json({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MemoryRouter>
        <LiveOperationsPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("64.0 m")).toBeInTheDocument();
    expect(screen.getByTestId("live-stale-banner")).toHaveTextContent(/STALE TELEMETRY/i);
    expect(screen.getByTestId("flight-3d")).toBeInTheDocument();
    expect(screen.getByText(/YOLOv8n aerial frame analysis:/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Abort \/ Cancel Mission/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Abort Mission$/i }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/cancel"))).toBe(true),
    );
  });
});
