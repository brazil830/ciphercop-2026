import { useEffect, useRef, useState } from "react";
import { useOptionalTheme } from "../../app/providers/ThemeProvider";
import type { TelemetryPoint } from "../../types";

export interface View3D {
  azimuth: number; // radians, rotation about the vertical axis
  elevation: number; // radians above the horizon
  scale: number; // pixels per metre at the focal distance
  width: number;
  height: number;
  exaggeration: number; // vertical exaggeration
}

/** Perspective projection of a local east/north/up point (metres, origin at the launch point). */
export function projectPoint(e: number, n: number, up: number, v: View3D): { x: number; y: number; depth: number } {
  const x1 = e * Math.cos(v.azimuth) - n * Math.sin(v.azimuth);
  const y1 = e * Math.sin(v.azimuth) + n * Math.cos(v.azimuth);
  const z = up * v.exaggeration;
  const depth = y1 * Math.cos(v.elevation) + z * Math.sin(v.elevation);
  const f = 2000;
  const k = (v.scale * f) / (f + depth);
  return { x: v.width / 2 + x1 * k, y: v.height / 2 - (z * Math.cos(v.elevation) - y1 * Math.sin(v.elevation)) * k, depth };
}

export function localPoints(telemetry: TelemetryPoint[]): { e: number; n: number; u: number; p: TelemetryPoint }[] {
  return telemetry
    .filter((t) => t.position_m && t.position_m.east != null && t.position_m.north != null)
    .map((t) => ({ e: t.position_m!.east as number, n: t.position_m!.north as number, u: t.altitude_m ?? 0, p: t }));
}

const COLORS: Record<string, string> = { takeoff: "#2e7d32", en_route: "#1565c0", on_station: "#ef6c00", returning: "#6a1b9a", completed: "#555" };
const W = 520;
const H = 320;

export function Flight3D({ telemetry }: { telemetry: TelemetryPoint[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useOptionalTheme()?.theme ?? "light";
  const isDark = theme === "dark";
  const [azimuth, setAzimuth] = useState(0.6);
  const [elevation, setElevation] = useState(0.5);
  const [exaggeration, setExaggeration] = useState(5);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const pts = localPoints(telemetry);

  useEffect(() => {
    const ctx = ref.current?.getContext?.("2d");
    if (!ctx || pts.length === 0) return;
    const extent = Math.max(50, ...pts.map((q) => Math.max(Math.abs(q.e), Math.abs(q.n))));
    const view: View3D = { azimuth, elevation, scale: (Math.min(W, H) * 0.42) / extent, width: W, height: H, exaggeration };
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = isDark ? "#131c2c" : "#f4f7fb";
    ctx.fillRect(0, 0, W, H);
    // ground grid
    const step = extent > 1000 ? 500 : extent > 300 ? 100 : 50;
    const lim = Math.ceil(extent / step) * step;
    ctx.strokeStyle = isDark ? "#27344a" : "#d5dce6";
    ctx.lineWidth = 1;
    for (let g = -lim; g <= lim; g += step) {
      for (const [a, b, c, d] of [[g, -lim, g, lim], [-lim, g, lim, g]]) {
        const p1 = projectPoint(a, b, 0, view), p2 = projectPoint(c, d, 0, view);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }
    }
    const north = projectPoint(0, lim * 0.15, 0, view), origin = projectPoint(0, 0, 0, view);
    ctx.fillStyle = isDark ? "#9aa8be" : "#667385";
    ctx.font = "11px sans-serif";
    ctx.fillText("N", north.x + 3, north.y);
    ctx.fillText("launch", origin.x + 4, origin.y + 12);
    // altitude drop lines and the 3D path, one colour per phase
    ctx.strokeStyle = isDark ? "#394b69" : "#b8c2d0";
    pts.forEach((q, i) => {
      if (i % 3 !== 0) return;
      const a = projectPoint(q.e, q.n, q.u, view), b = projectPoint(q.e, q.n, 0, view);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    });
    ctx.lineWidth = 2;
    for (let i = 1; i < pts.length; i++) {
      const a = projectPoint(pts[i - 1].e, pts[i - 1].n, pts[i - 1].u, view), b = projectPoint(pts[i].e, pts[i].n, pts[i].u, view);
      ctx.strokeStyle = COLORS[pts[i].p.status] ?? "#333";
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    // vehicle at the latest point, with its heading
    const last = pts[pts.length - 1];
    const pos = projectPoint(last.e, last.n, last.u, view);
    const h = ((last.p.heading_deg ?? 0) * Math.PI) / 180;
    const nose = projectPoint(last.e + 40 * Math.sin(h) * (extent / 400), last.n + 40 * Math.cos(h) * (extent / 400), last.u, view);
    ctx.strokeStyle = "#c62828";
    ctx.fillStyle = "#c62828";
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    ctx.lineTo(nose.x, nose.y);
    ctx.stroke();
  }, [pts, azimuth, elevation, exaggeration, isDark]);

  const onDown = (ev: React.MouseEvent) => { drag.current = { x: ev.clientX, y: ev.clientY }; };
  const onMove = (ev: React.MouseEvent) => {
    if (!drag.current) return;
    setAzimuth((a) => a + (ev.clientX - drag.current!.x) * 0.01);
    setElevation((e) => Math.max(0.05, Math.min(1.5, e + (ev.clientY - drag.current!.y) * 0.01)));
    drag.current = { x: ev.clientX, y: ev.clientY };
  };
  if (pts.length === 0) return null;
  return (
    <div data-testid="flight-3d">
      <canvas ref={ref} width={W} height={H} aria-label="3D flight path" style={{ width: "100%", maxWidth: W, cursor: "grab", border: "1px solid var(--c-border)" }}
        onMouseDown={onDown} onMouseMove={onMove} onMouseUp={() => (drag.current = null)} onMouseLeave={() => (drag.current = null)} />
      <div className="row small muted">
        <span>Drag to rotate. Software flight engine track (east/north/up from the launch point).</span>
        <label>
          Vertical exaggeration{" "}
          <select value={exaggeration} onChange={(e) => setExaggeration(Number(e.target.value))}>
            {[1, 5, 10, 20].map((x) => <option key={x} value={x}>x{x}</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}
