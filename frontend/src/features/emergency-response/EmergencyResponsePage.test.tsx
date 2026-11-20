import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "../../constants/permissions";
import type { Incident, User } from "../../types";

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

import { EmergencyResponsePage } from "./EmergencyResponsePage";

const OPERATOR: User = {
  id: "u-op",
  username: "operator",
  display_name: "Demo Operator",
  role: "operator",
  permissions: [PERMISSIONS.INCIDENT_VIEW, PERMISSIONS.INCIDENT_UPDATE, PERMISSIONS.DISPATCH_VIEW],
};

const CRIME_INC: Incident = {
  id: "11111111-1111-1111-1111-111111111111",
  status: "awaiting_review",
  scenario: "crime_scene",
  reported_location: "Harbor Crime Perimeter",
  location: { latitude: 13.09, longitude: 80.28, resolution_status: "resolved", source: "walkie_talkie" },
  geometry: { type: "Point", coordinates: [80.28, 13.09] },
  h3_cell: null,
  created_at: "2026-11-20T09:00:00Z",
  updated_at: "2026-11-20T09:05:00Z",
};

const UNRESOLVED_INC: Incident = {
  id: "22222222-2222-2222-2222-222222222222",
  status: "awaiting_review",
  scenario: "crowd",
  reported_location: "Unconfirmed Crossroad",
  location: { latitude: null, longitude: null, resolution_status: "unresolved", source: null },
  geometry: null,
  h3_cell: null,
  created_at: "2026-11-20T10:00:00Z",
  updated_at: "2026-11-20T10:05:00Z",
};

beforeEach(() => {
  authState.user = OPERATOR;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("EmergencyResponsePage", () => {
  it("prioritizes critical incidents, updates status via PATCH, and renders backend-pending responder boundary", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const json = (b: unknown, status = 200) =>
        new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
      if (url.includes("/incidents?")) return json({ items: [UNRESOLVED_INC, CRIME_INC], total: 2, limit: 100, offset: 0 });
      if (url.endsWith(`/incidents/${CRIME_INC.id}`) && init?.method === "PATCH") {
        return json({ ...CRIME_INC, status: "completed" });
      }
      if (url.endsWith("/dispatches")) return json({ dispatches: [] });
      return json({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MemoryRouter>
        <EmergencyResponsePage />
      </MemoryRouter>,
    );

    const list = await screen.findByTestId("emergency-priority-list");
    const cards = list.querySelectorAll("article");
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent("Harbor Crime Perimeter");
    expect(cards[1]).toHaveTextContent("Unconfirmed Crossroad");

    fireEvent.click(screen.getAllByRole("button", { name: /^Complete$/i })[0]);
    fireEvent.click(screen.getByRole("button", { name: /Confirm Status Update/i }));

    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u, init]) => String(u).endsWith(`/incidents/${CRIME_INC.id}`) && init?.method === "PATCH")).toBe(true),
    );
    expect(screen.getByRole("region", { name: /External Responder Dispatch & Comms/i })).toHaveTextContent(
      /BACKEND INTEGRATION PENDING/i,
    );
  });
});
