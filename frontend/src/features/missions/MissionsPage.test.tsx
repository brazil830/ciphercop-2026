import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "../../constants/permissions";
import type { Dispatch, Incident, User } from "../../types";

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

import { MissionsPage } from "./MissionsPage";

const OPERATOR: User = {
  id: "u-op",
  username: "operator",
  display_name: "Demo Operator",
  role: "operator",
  permissions: [PERMISSIONS.INCIDENT_VIEW, PERMISSIONS.DISPATCH_VIEW, PERMISSIONS.DISPATCH_INITIATE],
};

const READY_INCIDENT: Incident = {
  id: "11111111-1111-1111-1111-111111111111",
  status: "ready_for_dispatch",
  scenario: "crowd",
  reported_location: "North Plaza Gate",
  location: { latitude: 13.0827, longitude: 80.2707, resolution_status: "resolved", source: "walkie_talkie" },
  geometry: { type: "Point", coordinates: [80.2707, 13.0827] },
  h3_cell: null,
  created_at: "2026-11-20T10:00:00Z",
  updated_at: "2026-11-20T10:05:00Z",
};

const ACTIVE_DISPATCH: Dispatch = {
  dispatch_id: "d1111111-1111-1111-1111-111111111111",
  incident_id: READY_INCIDENT.id,
  status: "en_route",
  mode: "simulation",
  is_simulated: true,
  model_name: "drone-flight-engine-v1",
  target: { latitude: 13.0827, longitude: 80.2707 },
  requested_by: "u-op",
  created_at: "2026-11-20T10:06:00Z",
  started_at: "2026-11-20T10:06:10Z",
  completed_at: null,
  failure_reason: null,
};

const COMPLETED_DISPATCH: Dispatch = {
  dispatch_id: "d2222222-2222-2222-2222-222222222222",
  incident_id: READY_INCIDENT.id,
  status: "completed",
  mode: "simulation",
  is_simulated: true,
  model_name: "drone-flight-engine-v1",
  target: { latitude: 13.0827, longitude: 80.2707 },
  requested_by: "u-op",
  created_at: "2026-11-20T09:00:00Z",
  started_at: "2026-11-20T09:00:10Z",
  completed_at: "2026-11-20T09:01:10Z",
  failure_reason: null,
};

beforeEach(() => {
  authState.user = OPERATOR;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("MissionsPage", () => {
  it("displays mission queue, cancels active mission, and dispatches via the 5-step wizard", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const json = (b: unknown, status = 200) =>
        new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
      if (url.includes("/incidents?")) return json({ items: [READY_INCIDENT], total: 1, limit: 100, offset: 0 });
      if (url.endsWith(`/incidents/${READY_INCIDENT.id}/dispatches`) && init?.method === "POST") {
        return json({ dispatch_id: "d3333333-3333-3333-3333-333333333333", status: "queued" }, 201);
      }
      if (url.endsWith(`/incidents/${READY_INCIDENT.id}/dispatches`)) {
        return json({ incident_id: READY_INCIDENT.id, dispatches: [ACTIVE_DISPATCH, COMPLETED_DISPATCH] });
      }
      if (url.endsWith(`/dispatches/${ACTIVE_DISPATCH.dispatch_id}/cancel`) && init?.method === "POST") {
        return json({ ...ACTIVE_DISPATCH, status: "cancelled" });
      }
      if (url.includes("/telemetry")) return json({ telemetry: [] });
      return json({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MemoryRouter>
        <MissionsPage />
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("missions-queue-table")).toHaveTextContent(/d1111111/),
    );

    fireEvent.click(screen.getByRole("button", { name: /^Cancel Mission$/i }));
    fireEvent.click(screen.getByRole("button", { name: /Abort & Return/i }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/cancel"))).toBe(true),
    );

    fireEvent.click(screen.getByRole("tab", { name: /Flight Logs/i }));
    expect(await screen.findByTestId("missions-logs-table")).toHaveTextContent(/60\.0 s/);

    fireEvent.click(screen.getByRole("tab", { name: /Create Mission/i }));
    fireEvent.click(screen.getByRole("radio", { name: /North Plaza Gate/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Continue$/i })); // -> Step 2 Coordinates
    fireEvent.click(screen.getByRole("button", { name: /^Continue$/i })); // -> Step 3 Flight Profile
    expect(screen.getByText(/15\.0 m\/s/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Continue$/i })); // -> Step 4 Interlock

    const continueBtn = screen.getByRole("button", { name: /^Continue$/i });
    expect(continueBtn).toBeDisabled();
    const checkboxes = screen.getAllByRole("checkbox");
    checkboxes.forEach((cb) => fireEvent.click(cb));
    expect(continueBtn).toBeEnabled();
    fireEvent.click(continueBtn); // -> Step 5 Review

    fireEvent.click(screen.getByRole("button", { name: /Dispatch Simulated Mission/i }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u, init]) => String(u).endsWith("/dispatches") && init?.method === "POST")).toBe(true),
    );
  });
});
