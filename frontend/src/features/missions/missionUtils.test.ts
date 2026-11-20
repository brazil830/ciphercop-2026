import { describe, expect, it } from "vitest";
import type { Dispatch, Incident } from "../../types";
import {
  ACTIVE_DISPATCH_STATUSES,
  computeDispatchDurationSec,
  DEFAULT_LAUNCH_ORIGIN,
  dispatchBlockReason,
  haversineMeters,
  isDispatchReady,
  SIM_FLIGHT_LIMITS,
  TERMINAL_DISPATCH_STATUSES,
  validateTargetCoordinates,
} from "./missionUtils";

const makeIncident = (overrides: Partial<Incident> = {}): Incident => ({
  id: "inc-100",
  status: "ready_for_dispatch",
  scenario: "crowd",
  reported_location: "Marina Beach",
  location: {
    latitude: 13.05,
    longitude: 80.2824,
    resolution_status: "resolved",
    source: "walkie_talkie",
  },
  geometry: { type: "Point", coordinates: [80.2824, 13.05] },
  h3_cell: "8861892539fffff",
  created_at: "2026-11-20T10:00:00Z",
  updated_at: "2026-11-20T10:01:00Z",
  ...overrides,
});

describe("missionUtils", () => {
  it("exposes backend flight simulation limits and status sets", () => {
    expect(SIM_FLIGHT_LIMITS.modelName).toBe("drone-flight-engine-v1");
    expect(SIM_FLIGHT_LIMITS.maxSpeedMps).toBe(15.0);
    expect(ACTIVE_DISPATCH_STATUSES.has("en_route")).toBe(true);
    expect(TERMINAL_DISPATCH_STATUSES.has("completed")).toBe(true);
  });

  it("computes Haversine distance accurately in meters", () => {
    expect(
      haversineMeters(
        DEFAULT_LAUNCH_ORIGIN.latitude,
        DEFAULT_LAUNCH_ORIGIN.longitude,
        DEFAULT_LAUNCH_ORIGIN.latitude,
        DEFAULT_LAUNCH_ORIGIN.longitude,
      ),
    ).toBe(0);

    const dist = haversineMeters(13.0827, 80.2707, 13.0878, 80.2785);
    expect(dist).toBeGreaterThan(950);
    expect(dist).toBeLessThan(1100);
  });

  it("validates target WGS84 coordinates strictly", () => {
    expect(validateTargetCoordinates("", "80.27")).toMatchObject({
      valid: false,
      error: "Both latitude and longitude are required.",
    });
    expect(validateTargetCoordinates("abc", "80.27")).toMatchObject({
      valid: false,
      error: "Coordinates must be valid finite numbers.",
    });
    expect(validateTargetCoordinates("95", "80.27")).toMatchObject({
      valid: false,
    });
    expect(validateTargetCoordinates("13.0827", "185")).toMatchObject({
      valid: false,
    });
    expect(validateTargetCoordinates("13.0827", "80.2707")).toEqual({
      valid: true,
      latitude: 13.0827,
      longitude: 80.2707,
      error: null,
    });
  });

  it("computes dispatch duration in seconds when completed_at is valid", () => {
    const base: Dispatch = {
      dispatch_id: "d-1",
      incident_id: "inc-1",
      status: "completed",
      mode: "simulation",
      model_name: "drone-flight-engine-v1",
      is_simulated: true,
      target: { latitude: 13.0827, longitude: 80.2707 },
      requested_by: "u-op",
      created_at: "2026-11-20T10:00:00Z",
      started_at: "2026-11-20T10:00:05Z",
      completed_at: "2026-11-20T10:00:35Z",
      failure_reason: null,
    };
    expect(computeDispatchDurationSec(base)).toBe(30);
    expect(computeDispatchDurationSec({ ...base, completed_at: null })).toBeNull();
  });

  it("enforces human-in-the-loop dispatch readiness interlocks", () => {
    const ready = makeIncident();
    expect(isDispatchReady(ready)).toBe(true);
    expect(dispatchBlockReason(ready)).toBeNull();

    const unresolved = makeIncident({
      location: {
        ...ready.location,
        resolution_status: "ambiguous",
      },
    });
    expect(isDispatchReady(unresolved)).toBe(false);
    expect(dispatchBlockReason(unresolved)).toContain("Location not resolved");

    const unclassified = makeIncident({ scenario: null });
    expect(isDispatchReady(unclassified)).toBe(false);
    expect(dispatchBlockReason(unclassified)).toContain("Scenario classification not confirmed");
  });
});
