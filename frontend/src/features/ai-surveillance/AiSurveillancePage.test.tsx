import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "../../constants/permissions";
import type { Incident, Observation, User } from "../../types";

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

import { AiSurveillancePage } from "./AiSurveillancePage";

const OPERATOR: User = {
  id: "u-op",
  username: "operator",
  display_name: "Demo Operator",
  role: "operator",
  permissions: [PERMISSIONS.INCIDENT_VIEW, PERMISSIONS.ANALYSIS_RUN, PERMISSIONS.INCIDENT_CLASSIFY],
};

const INCIDENT: Incident = {
  id: "11111111-1111-1111-1111-111111111111",
  status: "awaiting_review",
  scenario: null,
  reported_location: "Main Plaza",
  location: { latitude: 13.0827, longitude: 80.2707, resolution_status: "resolved", source: "walkie_talkie" },
  geometry: { type: "Point", coordinates: [80.2707, 13.0827] },
  h3_cell: null,
  created_at: "2026-11-20T10:00:00Z",
  updated_at: "2026-11-20T10:02:00Z",
};

const OBS: Observation = {
  id: "obs-1",
  incident_id: INCIDENT.id,
  input_id: "inp-1",
  observation_type: "classification",
  value: { incident_type_candidate: "large gathering", proposed_scenario: "crowd" },
  source: "walkie_talkie",
  confidence: 0.88,
  observed_at: "2026-11-20T10:01:00Z",
  model_name: "whisper-base + rules",
  is_simulated: false,
  review_status: "unreviewed",
};

beforeEach(() => {
  authState.user = OPERATOR;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("AiSurveillancePage", () => {
  it("runs YOLO density analysis, reviews Whisper extraction & confirms scenario, and shows observations policy bounds", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const json = (b: unknown, status = 200) =>
        new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
      if (url.includes("/incidents?")) return json({ items: [INCIDENT], total: 1, limit: 100, offset: 0 });
      if (url.endsWith(`/incidents/${INCIDENT.id}`)) return json({ ...INCIDENT, observations: [OBS] });
      if (url.endsWith("/density")) {
        return json({
          incident_id: INCIDENT.id,
          estimates: [
            {
              id: "est-1",
              source: "cctv",
              people_count_estimate: 65,
              density_level: "high",
              confidence: 0.91,
              observed_at: "2026-11-20T10:02:00Z",
              model_name: "yolov8n",
              is_simulated: false,
              h3_cell: null,
              input_id: "inp-1",
              preferred: true,
            },
          ],
          comparison_status: "one_source_only",
          selected_source: "cctv",
          source_status: [],
          limitations: ["Automated estimates require operator verification."],
        });
      }
      if (url.endsWith("/analysis/density") && init?.method === "POST") return json({ status: "completed" });
      if (url.endsWith("/classify") && init?.method === "POST") return json({ ...INCIDENT, scenario: "crowd" });
      if (url.endsWith("/metrics")) {
        return json({
          incident_id: INCIDENT.id,
          failed_stages: [],
          total_input_to_dispatch_s: null,
          inputs: [
            {
              input_id: "inp-1",
              source_type: "walkie_talkie",
              processing_status: "succeeded",
              stages: { transcription: "succeeded" },
              stage_status: { transcription: { status: "succeeded" } },
              failed_stages: [],
              durations_s: { transcription: 1.42 },
            },
          ],
        });
      }
      if (url.endsWith("/inputs/inp-1")) {
        return json({
          input_id: "inp-1",
          incident_id: INCIDENT.id,
          transcript: "Crowd gathering near central bus stand.",
          processing_status: "succeeded",
          source_type: "walkie_talkie",
          source_priority: 1,
          received_at: "2026-11-20T10:00:30Z",
        });
      }
      return json({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MemoryRouter>
        <AiSurveillancePage />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/≈ 65 people/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Run CCTV YOLO Analysis/i }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u, i]) => String(u).endsWith("/analysis/density") && i?.method === "POST")).toBe(true),
    );

    fireEvent.click(screen.getByRole("tab", { name: /Whisper Speech & Classification/i }));
    expect(await screen.findByTestId("ai-transcript")).toHaveTextContent("Crowd gathering near central bus stand.");
    fireEvent.click(screen.getByRole("button", { name: /Confirm crowd/i }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u, i]) => String(u).endsWith("/classify") && i?.method === "POST")).toBe(true),
    );

    fireEvent.click(screen.getByRole("tab", { name: /Observations & Policy/i }));
    expect(await screen.findByTestId("ai-observations-table")).toHaveTextContent("whisper-base + rules");
    expect(screen.getByRole("region", { name: /Multi-Class Object Detectors/i })).toHaveTextContent(
      /BACKEND INTEGRATION PENDING/i,
    );
  });
});
