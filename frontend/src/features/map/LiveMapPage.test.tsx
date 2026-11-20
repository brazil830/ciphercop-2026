import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "../../constants/permissions";
import type { Incident, User } from "../../types";

let lastMapProps: any = null;
vi.mock("./MapView", () => ({
  MapView: (props: any) => {
    lastMapProps = props;
    return <div data-testid="map-stub" />;
  },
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

import { LiveMapPage } from "./LiveMapPage";

const OPERATOR: User = {
  id: "u-op",
  username: "operator",
  display_name: "Demo Operator",
  role: "operator",
  permissions: [PERMISSIONS.INCIDENT_VIEW, PERMISSIONS.DISPATCH_VIEW, PERMISSIONS.REPORT_VIEW],
};

const PINNED_INC: Incident = {
  id: "11111111-1111-1111-1111-111111111111",
  status: "ready_for_dispatch",
  scenario: "crowd",
  reported_location: "Main Bus Interchange",
  location: { latitude: 13.0827, longitude: 80.2707, resolution_status: "resolved", source: "walkie_talkie" },
  geometry: { type: "Point", coordinates: [80.2707, 13.0827] },
  h3_cell: "89618928133ffff",
  created_at: "2026-11-20T10:00:00Z",
  updated_at: "2026-11-20T10:05:00Z",
};

const UNPINNED_INC: Incident = {
  id: "22222222-2222-2222-2222-222222222222",
  status: "awaiting_review",
  scenario: "protest",
  reported_location: "Unconfirmed Avenue",
  location: { latitude: null, longitude: null, resolution_status: "unresolved", source: null },
  geometry: null,
  h3_cell: null,
  created_at: "2026-11-20T10:02:00Z",
  updated_at: "2026-11-20T10:04:00Z",
};

beforeEach(() => {
  authState.user = OPERATOR;
  lastMapProps = null;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("LiveMapPage", () => {
  it("groups H3 clusters, lists unpinned incidents, toggles map layers, and validates coordinate lookup", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const json = (b: unknown, status = 200) =>
          new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
        if (url.includes("/incidents?")) return json({ items: [PINNED_INC, UNPINNED_INC], total: 2, limit: 100, offset: 0 });
        if (url.endsWith("/density")) return json({ incident_id: PINNED_INC.id, estimates: [], comparison_status: null, selected_source: null, source_status: [], limitations: [] });
        if (url.endsWith("/dispatches")) return json({ dispatches: [] });
        if (url.endsWith("/reports")) return json({ reports: [] });
        return json({}, 404);
      }),
    );

    render(
      <MemoryRouter>
        <LiveMapPage />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("map-clusters-list")).toHaveTextContent("89618928133ffff");
    expect(screen.getByTestId("unpinned-incidents-list")).toHaveTextContent("Unconfirmed Avenue");

    fireEvent.click(screen.getByLabelText("H3 Density"));
    expect(lastMapProps.layers.density).toBe(false);

    fireEvent.change(screen.getByLabelText("Lookup latitude"), { target: { value: "999" } });
    fireEvent.change(screen.getByLabelText("Lookup longitude"), { target: { value: "80.27" } });
    fireEvent.click(screen.getByRole("button", { name: /^Jump$/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/latitude must be within \[-90, 90\]/i);

    fireEvent.change(screen.getByLabelText("Lookup latitude"), { target: { value: "13.091" } });
    fireEvent.click(screen.getByRole("button", { name: /^Jump$/i }));
    expect(lastMapProps.focusTarget).toEqual({ latitude: 13.091, longitude: 80.27, zoom: 15 });
  });
});
