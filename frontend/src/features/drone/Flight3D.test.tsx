import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Flight3D, localPoints, projectPoint, type View3D } from "./Flight3D";
import type { TelemetryPoint } from "../../types";

const view: View3D = { azimuth: 0, elevation: 0.5, scale: 1, width: 400, height: 300, exaggeration: 1 };
const pt = (id: string, east: number, north: number, up: number): TelemetryPoint => ({
  id, dispatch_id: "d", status: "en_route", latitude: 13, longitude: 80, geometry: { type: "Point", coordinates: [80, 13] },
  altitude_m: up, speed_mps: 5, heading_deg: 90, position_m: { east, north, up }, recorded_at: "2026-01-01T00:00:00Z", is_simulated: true,
  model_name: "drone-flight-engine-v1",
});

describe("Flight3D", () => {
  it("projects the origin to the centre and raises higher points up the screen", () => {
    const o = projectPoint(0, 0, 0, view);
    expect(o.x).toBeCloseTo(200);
    expect(o.y).toBeCloseTo(150);
    expect(projectPoint(0, 0, 50, view).y).toBeLessThan(o.y);
    expect(projectPoint(100, 0, 0, view).x).toBeGreaterThan(o.x);
  });
  it("uses only points that carry a local position", () => {
    const bare = { ...pt("b", 0, 0, 0), position_m: undefined };
    expect(localPoints([pt("a", 1, 2, 3), bare])).toHaveLength(1);
  });
  it("renders a canvas for a track and nothing without one", () => {
    const { container, rerender } = render(<Flight3D telemetry={[pt("a", 0, 0, 0), pt("b", 10, 100, 60)]} />);
    expect(screen.getByTestId("flight-3d")).toBeInTheDocument();
    rerender(<Flight3D telemetry={[]} />);
    expect(container.querySelector("canvas")).toBeNull();
  });
});
