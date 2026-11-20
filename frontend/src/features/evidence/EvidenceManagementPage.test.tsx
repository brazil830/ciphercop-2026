import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "../../constants/permissions";
import type { Incident, Observation, Report, User } from "../../types";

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

import { EvidenceManagementPage } from "./EvidenceManagementPage";

const OPERATOR: User = {
  id: "u-op",
  username: "operator",
  display_name: "Demo Operator",
  role: "operator",
  permissions: [PERMISSIONS.INCIDENT_VIEW, PERMISSIONS.REPORT_VIEW],
};

const INCIDENT: Incident = {
  id: "11111111-1111-1111-1111-111111111111",
  status: "ready_for_dispatch",
  scenario: "crowd",
  reported_location: "Main Plaza",
  location: { latitude: 13.0827, longitude: 80.2707, resolution_status: "resolved", source: "walkie_talkie" },
  geometry: { type: "Point", coordinates: [80.2707, 13.0827] },
  h3_cell: null,
  created_at: "2026-11-20T10:00:00Z",
  updated_at: "2026-11-20T10:02:00Z",
};

const OBS: Observation = {
  id: "obs-11112222",
  incident_id: INCIDENT.id,
  input_id: "inp-11112222",
  observation_type: "location",
  value: { location_text: "Main Plaza", resolution_status: "resolved" },
  source: "walkie_talkie",
  confidence: 0.92,
  observed_at: "2026-11-20T10:01:00Z",
  model_name: "fixture-geocoder",
  is_simulated: false,
  review_status: "accepted",
};

const REPORT: Report = {
  report_id: "rep-11112222",
  incident_id: INCIDENT.id,
  scenario: "crowd",
  summary: "Verified plaza density report",
  findings: [{ note: "High footfall at gate" }],
  density: null,
  suggested_response: [],
  limitations: ["Estimates only."],
  annotations: [],
  created_by: "u-op",
  created_at: "2026-11-20T10:05:00Z",
};

beforeEach(() => {
  authState.user = OPERATOR;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("EvidenceManagementPage", () => {
  it("displays observation provenance, input records, reports, JSON metadata export, and backend-pending media integrity", async () => {
    const createObjectUrlSpy = vi.fn(() => "blob:evidence-export");
    const revokeObjectUrlSpy = vi.fn();
    URL.createObjectURL = createObjectUrlSpy;
    URL.revokeObjectURL = revokeObjectUrlSpy;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const json = (b: unknown, status = 200) =>
          new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
        if (url.includes("/incidents?")) return json({ items: [INCIDENT], total: 1, limit: 100, offset: 0 });
        if (url.endsWith("/observations")) return json({ incident_id: INCIDENT.id, observations: [OBS] });
        if (url.endsWith("/metrics")) {
          return json({
            incident_id: INCIDENT.id,
            failed_stages: [],
            total_input_to_dispatch_s: null,
            inputs: [
              {
                input_id: "inp-11112222",
                source_type: "walkie_talkie",
                processing_status: "succeeded",
                stages: {},
                stage_status: {},
                failed_stages: [],
                durations_s: {},
              },
            ],
          });
        }
        if (url.endsWith("/inputs/inp-11112222")) {
          return json({
            input_id: "inp-11112222",
            incident_id: INCIDENT.id,
            transcript: "Radio check near plaza.",
            processing_status: "succeeded",
            source_type: "walkie_talkie",
            source_priority: 1,
            received_at: "2026-11-20T10:00:30Z",
          });
        }
        if (url.endsWith("/reports")) return json({ reports: [REPORT] });
        return json({}, 404);
      }),
    );

    render(
      <MemoryRouter>
        <EvidenceManagementPage />
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("evidence-observations-table")).toHaveTextContent("obs-1111"),
    );
    expect(screen.getByTestId("evidence-detail")).toHaveTextContent("fixture-geocoder");

    fireEvent.click(screen.getByRole("button", { name: /Export Metadata JSON/i }));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("tab", { name: /Ingested Inputs/i }));
    await waitFor(() =>
      expect(screen.getByTestId("evidence-inputs-table")).toHaveTextContent("Radio check near plaza."),
    );

    fireEvent.click(screen.getByRole("tab", { name: /^Reports/i }));
    await waitFor(() =>
      expect(screen.getByTestId("evidence-reports-table")).toHaveTextContent("Verified plaza density report"),
    );

    fireEvent.click(screen.getByRole("tab", { name: /Media & Chain of Custody/i }));
    expect(await screen.findByText("Backend integration pending")).toBeInTheDocument();
  });
});
