import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Flight3D, localPoints, projectPoint, type View3D } from "./Flight3D";
import type { TelemetryPoint } from "../../types";

const view: View3D = { azimuth: 0, elevation: 0.5, scale: 1, width: 400, height: 300, exaggeration: 1 };
const pt = (
  id: string,
  east: number,
  north: number,
  up: number,
  status = "en_route",
  flightTimeS = 0,
): TelemetryPoint => ({
  id,
  dispatch_id: "d",
  status,
  latitude: 13,
  longitude: 80,
  geometry: { type: "Point", coordinates: [80, 13] },
  altitude_m: up,
  speed_mps: 5,
  heading_deg: 90,
  climb_rate_mps: 1.5,
  camera_pitch_deg: 25,
  flight_time_s: flightTimeS,
  position_m: { east, north, up },
  recorded_at: "2026-01-01T00:00:00Z",
  is_simulated: true,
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

  it("renders a canvas for a track and nothing without one when inactive", () => {
    const { container, rerender } = render(<Flight3D telemetry={[pt("a", 0, 0, 0), pt("b", 10, 100, 60)]} />);
    expect(screen.getByTestId("flight-3d")).toBeInTheDocument();
    rerender(<Flight3D telemetry={[]} />);
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("renders the 3D drone pad immediately when an active flight starts before telemetry arrives", () => {
    render(<Flight3D telemetry={[]} dispatchStatus="takeoff" dispatchId="disp-1" />);
    expect(screen.getByTestId("flight-3d")).toBeInTheDocument();
    expect(screen.getByLabelText("3D flight path")).toBeInTheDocument();
    expect(screen.getByTestId("flight3d-phase-badge")).toHaveTextContent("TAKEOFF");
    for (const label of ["Takeoff", "Movement", "Hover", "Return", "Landed"]) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }
  });

  it("supports interactive phase jumps, camera presets, zoom, speed, and timeline playback", () => {
    const track: TelemetryPoint[] = [
      pt("t1", 0, 0, 5, "takeoff", 2),
      pt("t2", 50, 80, 55, "en_route", 10),
      pt("t3", 120, 180, 35, "on_station", 20),
      pt("t4", 60, 90, 45, "returning", 32),
      pt("t5", 0, 0, 0, "completed", 45),
    ];

    render(<Flight3D telemetry={track} dispatchStatus="completed" dispatchId="disp-2" />);

    expect(screen.getByTestId("flight3d-phase-badge")).toHaveTextContent("LANDED");

    // Jump directly to Hover phase via phase pill
    fireEvent.click(screen.getByRole("button", { name: "Hover" }));
    expect(screen.getByTestId("flight3d-phase-badge")).toHaveTextContent("HOVER / ORBIT");
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();

    // Pause playback and scrub to Return phase
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.change(screen.getByLabelText("Flight timeline"), { target: { value: "3" } });
    expect(screen.getByTestId("flight3d-phase-badge")).toHaveTextContent("RETURN HOME");

    // Switch camera preset and zoom controls
    const followBtn = screen.getByRole("button", { name: "Follow" });
    fireEvent.click(followBtn);
    expect(followBtn).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));

    const autoRotate = screen.getByRole("button", { name: "Auto-Rotate" });
    fireEvent.click(autoRotate);
    expect(autoRotate).toHaveAttribute("aria-pressed", "true");

    // Change playback speed
    const speedSel = screen.getByLabelText("Playback speed") as HTMLSelectElement;
    fireEvent.change(speedSel, { target: { value: "4" } });
    expect(speedSel.value).toBe("4");
  });
});
