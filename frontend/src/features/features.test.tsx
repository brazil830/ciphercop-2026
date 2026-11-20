import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApprovalPanel } from "./approvals/ApprovalPanel";
import { AuditList, EMPTY_FILTERS, filterAudit } from "./audit/AuditPanel";
import { DensityView } from "./density/DensityPanel";
import { DispatchPanel, dispatchDisabledReason, TelemetryView } from "./drone/DispatchPanel";
import { buildMapData } from "./map/mapData";
import type { AuditEvent, DensityResponse, Dispatch, Incident, TelemetryPoint, User } from "../types";

const base: Incident = {
  id: "inc-1", status: "awaiting_review", scenario: "crowd", reported_location: "near the central bus stand",
  location: { latitude: 13.0827, longitude: 80.2707, resolution_status: "resolved", source: "walkie_talkie" },
  geometry: { type: "Point", coordinates: [80.2707, 13.0827] }, h3_cell: null, created_at: "2026-11-19T10:00:00Z", updated_at: "2026-11-19T10:00:00Z",
};
const unresolved: Incident = { ...base, id: "inc-2", location: { latitude: null, longitude: null, resolution_status: "ambiguous", source: null }, geometry: null };

const dispatch: Dispatch = {
  dispatch_id: "abcdef12-0000", incident_id: "inc-1", status: "en_route", mode: "simulation", is_simulated: true, model_name: "drone-simulator-v1",
  target: { latitude: 13.0827, longitude: 80.2707 }, requested_by: "u", created_at: "2026-11-19T10:01:00Z", started_at: null, completed_at: null, failure_reason: null,
};
const point: TelemetryPoint = {
  id: "t1", dispatch_id: "abcdef12-0000", status: "en_route", latitude: 13.08, longitude: 80.27, geometry: { type: "Point", coordinates: [80.27, 13.08] },
  altitude_m: 60, speed_mps: 12, heading_deg: 90, recorded_at: "2026-11-19T10:02:00Z", is_simulated: true, model_name: "drone-simulator-v1",
};

const user = (role: User["role"], permissions: string[]): User => ({ id: role, username: role, display_name: role, role, permissions });

describe("dispatch", () => {
  it("is disabled with an explanation when the location is not resolved", () => {
    expect(dispatchDisabledReason(unresolved, true)).toMatch(/not resolved/);
    render(<DispatchPanel incident={unresolved} dispatches={[]} telemetry={[]} canDispatch onChanged={() => {}} />);
    expect(screen.getByRole("button", { name: /dispatch simulated drone/i })).toBeDisabled();
    expect(screen.getByTestId("dispatch-disabled-reason")).toHaveTextContent(/not resolved/i);
  });

  it("is enabled for a resolved, classified incident and needs a confirm dialog", () => {
    expect(dispatchDisabledReason(base, true)).toBeNull();
    render(<DispatchPanel incident={base} dispatches={[]} telemetry={[]} canDispatch onChanged={() => {}} />);
    const btn = screen.getByRole("button", { name: /dispatch simulated drone/i });
    expect(btn).toBeEnabled();
    fireEvent.click(btn);
    expect(screen.getByRole("dialog", { name: /confirm dispatch/i })).toBeInTheDocument();
  });

  it("is disabled for roles without dispatch permission", () => {
    render(<DispatchPanel incident={base} dispatches={[]} telemetry={[]} canDispatch={false} onChanged={() => {}} />);
    expect(screen.getByRole("button", { name: /dispatch simulated drone/i })).toBeDisabled();
  });
});

describe("SIMULATED labelling", () => {
  it("labels telemetry with a persistent SIMULATED banner", () => {
    render(<TelemetryView dispatch={dispatch} telemetry={[point]} />);
    expect(screen.getByTestId("simulated-banner")).toHaveTextContent(/SIMULATED/);
    expect(screen.getByTestId("telemetry")).toBeInTheDocument();
  });

  it("labels cell-tower density as SIMULATED and shows comparison status", () => {
    const density: DensityResponse = {
      incident_id: "inc-1", comparison_status: "material_difference", selected_source: "cctv", source_status: [], limitations: ["Estimates only."],
      estimates: [
        { id: "e1", source: "cctv", people_count_estimate: 40, density_level: "high", confidence: 0.8, observed_at: "2026-11-19T10:03:00Z", model_name: "fixture-blob-counter-v1", is_simulated: true, h3_cell: null, input_id: "i", preferred: true },
        { id: "e2", source: "cell_tower", people_count_estimate: 20, density_level: "medium", confidence: 0.6, observed_at: "2026-11-19T10:03:00Z", model_name: "demo-simulator", is_simulated: true, h3_cell: null, input_id: null, preferred: false },
      ],
    };
    render(<DensityView density={density} />);
    expect(screen.getByTestId("estimate-cell_tower")).toHaveTextContent("SIMULATED");
    expect(screen.getByTestId("comparison-status")).toHaveTextContent(/material difference/i);
  });

  it("shows a feed-unavailable state without an estimate", () => {
    render(<DensityView density={{ incident_id: "i", estimates: [], comparison_status: null, selected_source: null, limitations: [], source_status: [{ input_id: "f", source: "cctv", state: "SOURCE_UNAVAILABLE", reason: "disconnected", observed_at: "2026-11-19T10:00:00Z" }] }} />);
    expect(screen.getByTestId("feed-unavailable")).toHaveTextContent(/unavailable/i);
    expect(screen.getByText(/no density estimate yet/i)).toBeInTheDocument();
  });
});

describe("face-match UI", () => {
  it("is absent when the backend reports face matching disabled", () => {
    render(<ApprovalPanel incident={{ ...base, scenario: "crime_scene" }} features={{ face_match_enabled: false, demo_mode: true, drone_mode: "simulation" }} user={user("supervisor", ["approval.decide"])} />);
    expect(screen.getByTestId("face-match-disabled")).toHaveTextContent(/face matching disabled/i);
    expect(screen.queryByRole("button", { name: /approve/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /request supervisor approval/i })).toBeNull();
  });

  it("shows approval controls to a supervisor only when enabled and crime_scene", () => {
    const feats = { face_match_enabled: true, demo_mode: true, drone_mode: "simulation" };
    const { rerender } = render(<ApprovalPanel incident={{ ...base, scenario: "crime_scene" }} features={feats} user={user("supervisor", ["approval.decide"])} />);
    expect(screen.getByRole("button", { name: /^approve$/i })).toBeInTheDocument();
    rerender(<ApprovalPanel incident={{ ...base, scenario: "crowd" }} features={feats} user={user("supervisor", ["approval.decide"])} />);
    expect(screen.queryByRole("button", { name: /^approve$/i })).toBeNull();
  });
});

describe("audit filter", () => {
  const ev = (id: string, action: string, result: string, actor: string | null, at: string): AuditEvent => ({
    id, action, result, actor_user_id: actor, incident_id: "inc-1", target_type: null, target_id: null, reason: null, correlation_id: null, metadata: null, created_at: at,
  });
  const events = [
    ev("1", "dispatch.requested", "success", "aaaa-1111", "2026-11-19T10:00:00Z"),
    ev("2", "dispatch.requested", "denied", "bbbb-2222", "2026-11-19T11:00:00Z"),
    ev("3", "report.create", "success", null, "2026-11-19T12:00:00Z"),
  ];

  it("filters by actor, action, result and time", () => {
    expect(filterAudit(events, { ...EMPTY_FILTERS, result: "denied" }).map((e) => e.id)).toEqual(["2"]);
    expect(filterAudit(events, { ...EMPTY_FILTERS, action: "report" }).map((e) => e.id)).toEqual(["3"]);
    expect(filterAudit(events, { ...EMPTY_FILTERS, actor: "aaaa" }).map((e) => e.id)).toEqual(["1"]);
    expect(filterAudit(events, { ...EMPTY_FILTERS, actor: "system" }).map((e) => e.id)).toEqual(["3"]);
    expect(filterAudit(events, { ...EMPTY_FILTERS, from: "2026-11-19T10:30:00Z", to: "2026-11-19T11:30:00Z" }).map((e) => e.id)).toEqual(["2"]);
  });

  it("renders only matching events", () => {
    const onFilters = vi.fn();
    render(<AuditList events={events} filters={{ ...EMPTY_FILTERS, result: "denied" }} onFilters={onFilters} />);
    expect(screen.getByTestId("audit-list").querySelectorAll("li")).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("Filter action"), { target: { value: "x" } });
    expect(onFilters).toHaveBeenCalled();
  });
});

describe("map data", () => {
  it("never pins an unresolved or ambiguous incident and uses [lon, lat] order", () => {
    const data = buildMapData({ incidents: [base, unresolved], selected: base, cameras: [], estimates: [], telemetry: [], perimeters: [] });
    expect(data.incidents.features).toHaveLength(1);
    expect(data.incidents.features[0].geometry.coordinates).toEqual([80.2707, 13.0827]);
  });

  it("builds drone route and position from telemetry", () => {
    const data = buildMapData({ incidents: [], selected: null, cameras: [], estimates: [], telemetry: [point, { ...point, id: "t2", recorded_at: "2026-11-19T10:03:00Z", latitude: 13.081, longitude: 80.271 }], perimeters: [] });
    expect(data.route.features[0].geometry.coordinates).toHaveLength(2);
    expect(data.drone.features).toHaveLength(1);
  });
});
