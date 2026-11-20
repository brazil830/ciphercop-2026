import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "../../constants/permissions";
import type { Dispatch, Incident, TelemetryPoint, User } from "../../types";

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

import { DroneFleetPage } from "./DroneFleetPage";

const OPERATOR: User = {
  id: "u-op",
  username: "operator",
  display_name: "Demo Operator",
  role: "operator",
  permissions: [PERMISSIONS.INCIDENT_VIEW, PERMISSIONS.DISPATCH_VIEW],
};

const INCIDENT: Incident = {
  id: "11111111-1111-1111-1111-111111111111",
  status: "dispatched",
  scenario: "crowd",
  reported_location: "Transit Plaza",
  location: { latitude: 13.0827, longitude: 80.2707, resolution_status: "resolved", source: "walkie_talkie" },
  geometry: { type: "Point", coordinates: [80.2707, 13.0827] },
  h3_cell: null,
  created_at: "2026-11-20T10:00:00Z",
  updated_at: "2026-11-20T10:00:00Z",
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

const POINT: TelemetryPoint = {
  id: "tp-1",
  dispatch_id: DISPATCH.dispatch_id,
  status: "on_station",
  latitude: 13.0827,
  longitude: 80.2707,
  geometry: { type: "Point", coordinates: [80.2707, 13.0827] },
  altitude_m: 60.5,
  speed_mps: 8.2,
  heading_deg: 180,
  climb_rate_mps: 0.4,
  camera_pitch_deg: -45.0,
  recorded_at: "2026-11-20T10:02:00Z",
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

describe("DroneFleetPage", () => {
  it("displays SIM-UAS-01 telemetry, flight envelope limits, sortie history, and explicit hardware pending notice", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const json = (b: unknown, status = 200) =>
          new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
        if (url.includes("/incidents?")) return json({ items: [INCIDENT], total: 1, limit: 100, offset: 0 });
        if (url.endsWith(`/incidents/${INCIDENT.id}/dispatches`)) return json({ incident_id: INCIDENT.id, dispatches: [DISPATCH] });
        if (url.endsWith(`/dispatches/${DISPATCH.dispatch_id}/telemetry`)) return json({ telemetry: [POINT] });
        return json({}, 404);
      }),
    );

    render(
      <MemoryRouter>
        <DroneFleetPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("60.5 m")).toBeInTheDocument();
    expect(screen.getByText("8.2 m/s")).toBeInTheDocument();
    expect(screen.getByText("15.0 m/s")).toBeInTheDocument();
    expect(screen.getByTestId("fleet-sortie-table")).toHaveTextContent(/d1111111/);
    expect(screen.getByRole("heading", { name: /Physical Hardware Fleet & Maintenance/i })).toBeInTheDocument();
    expect(screen.getByText("Hardware integration pending")).toBeInTheDocument();
  });
});
