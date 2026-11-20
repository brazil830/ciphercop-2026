import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "../../constants/permissions";
import type { Incident, Report, User } from "../../types";
import { toCsv } from "./exportUtils";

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

import { ReportsAnalyticsPage } from "./ReportsAnalyticsPage";

const OPERATOR: User = {
  id: "u-op",
  username: "operator",
  display_name: "Demo Operator",
  role: "operator",
  permissions: [
    PERMISSIONS.INCIDENT_VIEW,
    PERMISSIONS.DISPATCH_VIEW,
    PERMISSIONS.REPORT_VIEW,
    PERMISSIONS.REPORT_CREATE,
    PERMISSIONS.REPORT_SHARE,
  ],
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

const REPORT: Report = {
  report_id: "rep-11112222",
  incident_id: INCIDENT.id,
  scenario: "crowd",
  summary: "High crowd density observed at transit hub.",
  findings: [{ text: "Estimated 75 people near west gate" }],
  density: null,
  suggested_response: [{ text: "Monitor entry gates.", advisory: true }],
  limitations: ["Estimates are model outputs."],
  annotations: [],
  created_by: "u-op",
  created_at: "2026-11-20T10:06:00Z",
};

beforeEach(() => {
  authState.user = OPERATOR;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("exportUtils & ReportsAnalyticsPage", () => {
  it("escapes CSV values cleanly per RFC 4180", () => {
    const csv = toCsv(["id", "note"], [["1", 'Main "Plaza", Gate 2']]);
    expect(csv).toBe('id,note\n1,"Main ""Plaza"", Gate 2"');
  });

  it("renders reports, shares with field officer, shows analytics charts, and triggers CSV/JSON export", async () => {
    const createObjectUrlSpy = vi.fn(() => "blob:report-export");
    URL.createObjectURL = createObjectUrlSpy;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const json = (b: unknown, status = 200) =>
        new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
      if (url.includes("/incidents?")) return json({ items: [INCIDENT], total: 1, limit: 100, offset: 0 });
      if (url.endsWith("/dispatches")) return json({ dispatches: [] });
      if (url.endsWith(`/incidents/${INCIDENT.id}/reports`) && init?.method === "POST") return json(REPORT, 201);
      if (url.endsWith(`/incidents/${INCIDENT.id}/reports`)) return json({ reports: [REPORT] });
      if (url.endsWith(`/reports/${REPORT.report_id}/share`) && init?.method === "POST") {
        return json({ shared_with: ["field_officer"] });
      }
      if (url.endsWith("/metrics")) return json({ incident_id: INCIDENT.id, failed_stages: [], total_input_to_dispatch_s: 12.4, inputs: [] });
      return json({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MemoryRouter>
        <ReportsAnalyticsPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("High crowd density observed at transit hub.")).toBeInTheDocument();
    expect(screen.getByText("12.4s")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Share with field officer/i }));
    expect(await screen.findByText(/Shared with field_officer/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Export CSV/i }));
    fireEvent.click(screen.getByRole("button", { name: /Export JSON/i }));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("tab", { name: /Operational Analytics/i }));
    expect(await screen.findByText(/Incident Breakdown by Scenario/i)).toBeInTheDocument();
    expect(screen.getByText(/Simulated Dispatch Outcomes/i)).toBeInTheDocument();
  });
});
