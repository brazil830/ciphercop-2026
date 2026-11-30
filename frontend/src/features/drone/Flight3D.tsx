import { useEffect, useMemo, useRef, useState } from "react";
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

export interface Flight3DProps {
  telemetry: TelemetryPoint[];
  dispatchStatus?: string | null;
  dispatchId?: string | null;
  height?: number;
}

type LocalSample = { e: number; n: number; u: number; p: TelemetryPoint };
type CameraMode = "orbit" | "follow" | "chase" | "top";

interface DronePose {
  e: number;
  n: number;
  u: number;
  headingDeg: number;
  speedMps: number;
  climbRateMps: number;
  cameraPitchDeg: number;
  status: string;
  flightTimeS: number;
}

const ACTIVE_STATUSES = new Set(["queued", "takeoff", "en_route", "on_station", "returning"]);

const COLORS: Record<string, string> = {
  queued: "#0ea5e9",
  takeoff: "#22c55e",
  en_route: "#3b82f6",
  on_station: "#f59e0b",
  returning: "#a855f7",
  completed: "#64748b",
};

const PHASES: { key: string; label: string; badgeText: string; color: string }[] = [
  { key: "takeoff", label: "Takeoff", badgeText: "TAKEOFF", color: COLORS.takeoff },
  { key: "en_route", label: "Movement", badgeText: "MOVEMENT", color: COLORS.en_route },
  { key: "on_station", label: "Hover", badgeText: "HOVER / ORBIT", color: COLORS.on_station },
  { key: "returning", label: "Return", badgeText: "RETURN HOME", color: COLORS.returning },
  { key: "completed", label: "Landed", badgeText: "LANDED", color: COLORS.completed },
];

const W = 600;
const H = 360;

function isActiveStatus(status: string | null | undefined): boolean {
  return Boolean(status && ACTIVE_STATUSES.has(status));
}

function phaseIndex(status: string | null | undefined): number {
  if (!status || status === "queued") return -1;
  return PHASES.findIndex((p) => p.key === status);
}

function phaseDisplayLabel(status: string): string {
  if (status === "queued") return "PRE-FLIGHT";
  return PHASES.find((p) => p.key === status)?.badgeText ?? status.toUpperCase();
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngleDeg(a: number, b: number, t: number): number {
  const diff = (((b - a) % 360) + 540) % 360 - 180;
  return (a + diff * t + 360) % 360;
}

function samplePose(pts: LocalSample[], cursor: number, fallbackStatus?: string | null): DronePose {
  if (pts.length === 0) {
    return {
      e: 0,
      n: 0,
      u: 0,
      headingDeg: 0,
      speedMps: 0,
      climbRateMps: 0,
      cameraPitchDeg: 0,
      status: fallbackStatus ?? "queued",
      flightTimeS: 0,
    };
  }
  const clamped = Math.max(0, Math.min(pts.length - 1, cursor));
  const i0 = Math.floor(clamped);
  const i1 = Math.min(pts.length - 1, i0 + 1);
  const frac = clamped - i0;
  const a = pts[i0];
  const b = pts[i1];
  const activeSample = frac >= 0.5 ? b : a;
  return {
    e: lerp(a.e, b.e, frac),
    n: lerp(a.n, b.n, frac),
    u: lerp(a.u, b.u, frac),
    headingDeg: lerpAngleDeg(a.p.heading_deg ?? 0, b.p.heading_deg ?? 0, frac),
    speedMps: lerp(a.p.speed_mps ?? 0, b.p.speed_mps ?? 0, frac),
    climbRateMps: lerp(a.p.climb_rate_mps ?? 0, b.p.climb_rate_mps ?? 0, frac),
    cameraPitchDeg: lerp(a.p.camera_pitch_deg ?? 0, b.p.camera_pitch_deg ?? 0, frac),
    status: activeSample.p.status,
    flightTimeS: lerp(a.p.flight_time_s ?? i0, b.p.flight_time_s ?? i1, frac),
  };
}

function projectWorld(
  e: number,
  n: number,
  up: number,
  focus: { e: number; n: number; u: number },
  view: View3D,
): { x: number; y: number; depth: number } {
  return projectPoint(e - focus.e, n - focus.n, up - focus.u, view);
}

function bodyToWorld(
  lx: number,
  ly: number,
  lz: number,
  headingDeg: number,
  pitchRad: number,
  rollRad: number,
  origin: { e: number; n: number; u: number },
  exaggeration: number,
): [number, number, number] {
  // Roll around forward (+Y) axis
  const xr = lx * Math.cos(rollRad) - lz * Math.sin(rollRad);
  const zr = lx * Math.sin(rollRad) + lz * Math.cos(rollRad);
  const yr = ly;
  // Pitch nose-down around right (+X) axis
  const yp = yr * Math.cos(pitchRad) + zr * Math.sin(pitchRad);
  const zp = -yr * Math.sin(pitchRad) + zr * Math.cos(pitchRad);
  const xp = xr;
  // Yaw clockwise from North (+N)
  const yaw = (headingDeg * Math.PI) / 180;
  const e = origin.e + xp * Math.cos(yaw) + yp * Math.sin(yaw);
  const n = origin.n - xp * Math.sin(yaw) + yp * Math.cos(yaw);
  const u = Math.max(0, origin.u + zp / Math.max(1, exaggeration * 0.55));
  return [e, n, u];
}

function drawQuadcopter(
  ctx: CanvasRenderingContext2D,
  pose: DronePose,
  animSec: number,
  extent: number,
  focus: { e: number; n: number; u: number },
  view: View3D,
  isDark: boolean,
) {
  const statusColor = COLORS[pose.status] ?? "#3b82f6";
  const bodySize = Math.max(9, Math.min(80, extent * 0.085));
  const armReach = bodySize * 0.92;
  const rotorRadius = bodySize * 0.44;
  const chassisR = bodySize * 0.3;

  // Dynamic tilt based on active flight interaction
  let pitchRad = 0;
  let rollRad = 0;
  if (pose.status === "en_route" || pose.status === "returning") {
    pitchRad = Math.min(0.32, (pose.speedMps / 15) * 0.28);
  } else if (pose.status === "on_station") {
    pitchRad = 0.08;
    rollRad = 0.14 * Math.sin(animSec * 1.4);
  } else if (pose.status === "takeoff") {
    pitchRad = 0.04 * Math.sin(animSec * 4.0);
  }

  const origin = { e: pose.e, n: pose.n, u: pose.u };
  const mapB = (lx: number, ly: number, lz: number) => {
    const [we, wn, wu] = bodyToWorld(lx, ly, lz, pose.headingDeg, pitchRad, rollRad, origin, view.exaggeration);
    return projectWorld(we, wn, wu, focus, view);
  };

  // Ground shadow + altitude tether
  const shadowCenter = projectWorld(pose.e, pose.n, 0, focus, view);
  const droneCenter = projectWorld(pose.e, pose.n, pose.u, focus, view);
  const shadowScale = Math.max(0.45, 1 - pose.u / 160);
  const shadowEdge = projectWorld(pose.e + bodySize * 0.9 * shadowScale, pose.n, 0, focus, view);
  const shadowRx = Math.max(5, Math.hypot(shadowEdge.x - shadowCenter.x, shadowEdge.y - shadowCenter.y));

  ctx.save();
  ctx.fillStyle = isDark ? "rgba(0, 0, 0, 0.45)" : "rgba(15, 23, 42, 0.22)";
  ctx.beginPath();
  ctx.ellipse(shadowCenter.x, shadowCenter.y, shadowRx, shadowRx * 0.48, 0, 0, Math.PI * 2);
  ctx.fill();

  if (pose.u > 0.5) {
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = statusColor;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(shadowCenter.x, shadowCenter.y);
    ctx.lineTo(droneCenter.x, droneCenter.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  // Phase-specific ground/air effects
  if (pose.status === "takeoff") {
    for (let ring = 0; ring < 2; ring++) {
      const pulse = ((animSec * 1.2 + ring * 0.5) % 1);
      const rEdge = projectWorld(pose.e + bodySize * (0.9 + pulse * 1.8), pose.n, 0, focus, view);
      const rPx = Math.max(6, Math.hypot(rEdge.x - shadowCenter.x, rEdge.y - shadowCenter.y));
      ctx.strokeStyle = COLORS.takeoff;
      ctx.globalAlpha = (1 - pulse) * 0.75;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(shadowCenter.x, shadowCenter.y, rPx, rPx * 0.48, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Upward lift arrow above vehicle
    const upTip = projectWorld(pose.e, pose.n, pose.u + bodySize * 0.95 / Math.max(1, view.exaggeration * 0.55), focus, view);
    ctx.strokeStyle = COLORS.takeoff;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(droneCenter.x, droneCenter.y - 6);
    ctx.lineTo(upTip.x, upTip.y);
    ctx.stroke();
    ctx.fillStyle = COLORS.takeoff;
    ctx.beginPath();
    ctx.moveTo(upTip.x, upTip.y - 5);
    ctx.lineTo(upTip.x - 4, upTip.y + 4);
    ctx.lineTo(upTip.x + 4, upTip.y + 4);
    ctx.closePath();
    ctx.fill();
  } else if (pose.status === "en_route") {
    // Velocity heading vector ahead of nose
    const yaw = (pose.headingDeg * Math.PI) / 180;
    const vecLen = bodySize * 2.2;
    const tip = projectWorld(pose.e + vecLen * Math.sin(yaw), pose.n + vecLen * Math.cos(yaw), pose.u, focus, view);
    ctx.strokeStyle = COLORS.en_route;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(droneCenter.x, droneCenter.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();
    ctx.fillStyle = COLORS.en_route;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, 3.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (pose.status === "on_station") {
    // Pulsing hover ring around drone
    const hoverPulse = 1 + 0.16 * Math.sin(animSec * 4.5);
    ctx.strokeStyle = COLORS.on_station;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(droneCenter.x, droneCenter.y, 18 * hoverPulse, 9 * hoverPulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  } else if (pose.status === "returning") {
    // Guidance line home + landing flare near ground
    const homePad = projectWorld(0, 0, 0, focus, view);
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = COLORS.returning;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(droneCenter.x, droneCenter.y);
    ctx.lineTo(homePad.x, homePad.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  // Landing skids
  ctx.strokeStyle = isDark ? "#64748b" : "#475569";
  ctx.lineWidth = 1.8;
  for (const sx of [-chassisR * 0.85, chassisR * 0.85]) {
    const fSkid = mapB(sx, chassisR * 0.9, -chassisR * 0.75);
    const bSkid = mapB(sx, -chassisR * 0.9, -chassisR * 0.75);
    const fTop = mapB(sx * 0.7, chassisR * 0.45, 0);
    const bTop = mapB(sx * 0.7, -chassisR * 0.45, 0);
    ctx.beginPath();
    ctx.moveTo(fSkid.x, fSkid.y);
    ctx.lineTo(bSkid.x, bSkid.y);
    ctx.moveTo(fTop.x, fTop.y);
    ctx.lineTo(fSkid.x, fSkid.y);
    ctx.moveTo(bTop.x, bTop.y);
    ctx.lineTo(bSkid.x, bSkid.y);
    ctx.stroke();
  }

  // X-frame arms & rotors
  const motors: { x: number; y: number; led: string; spinDir: number }[] = [
    { x: -armReach, y: armReach, led: "#ef4444", spinDir: 1 },   // front-left (port red)
    { x: armReach, y: armReach, led: "#22c55e", spinDir: -1 },   // front-right (starboard green)
    { x: -armReach, y: -armReach, led: "#94a3b8", spinDir: -1 }, // rear-left
    { x: armReach, y: -armReach, led: "#94a3b8", spinDir: 1 },   // rear-right
  ];

  const rpm = pose.status === "completed" ? 0.5 : pose.status === "queued" ? 4.5 : 18.0;

  for (const m of motors) {
    const hub = mapB(m.x, m.y, chassisR * 0.18);
    ctx.strokeStyle = isDark ? "#cbd5e1" : "#1e293b";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(droneCenter.x, droneCenter.y);
    ctx.lineTo(hub.x, hub.y);
    ctx.stroke();

    // Rotor disc ring
    const ringPts: { x: number; y: number }[] = [];
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      ringPts.push(mapB(m.x + rotorRadius * Math.cos(a), m.y + rotorRadius * Math.sin(a), chassisR * 0.35));
    }
    ctx.fillStyle = isDark ? "rgba(148, 163, 184, 0.18)" : "rgba(30, 41, 59, 0.12)";
    ctx.strokeStyle = statusColor;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ringPts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Dual spinning blades
    const angle = animSec * rpm * m.spinDir;
    for (const offset of [0, Math.PI / 2]) {
      const ba = angle + offset;
      const b1 = mapB(m.x + rotorRadius * Math.cos(ba), m.y + rotorRadius * Math.sin(ba), chassisR * 0.35);
      const b2 = mapB(m.x - rotorRadius * Math.cos(ba), m.y - rotorRadius * Math.sin(ba), chassisR * 0.35);
      ctx.strokeStyle = isDark ? "#e2e8f0" : "#0f172a";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(b1.x, b1.y);
      ctx.lineTo(b2.x, b2.y);
      ctx.stroke();
    }

    // Motor nav LED
    ctx.fillStyle = m.led;
    ctx.beginPath();
    ctx.arc(hub.x, hub.y, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Central fuselage + forward nose cone
  const nose = mapB(0, chassisR * 1.45, chassisR * 0.1);
  const left = mapB(-chassisR * 0.75, -chassisR * 0.25, chassisR * 0.1);
  const tail = mapB(0, -chassisR * 1.1, chassisR * 0.15);
  const right = mapB(chassisR * 0.75, -chassisR * 0.25, chassisR * 0.1);

  ctx.fillStyle = statusColor;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(nose.x, nose.y);
  ctx.lineTo(right.x, right.y);
  ctx.lineTo(tail.x, tail.y);
  ctx.lineTo(left.x, left.y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Blinking tail strobe
  if (Math.sin(animSec * 8) > 0.3 && pose.status !== "completed") {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(tail.x, tail.y, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Floating tag above drone
  ctx.font = "600 11px sans-serif";
  ctx.fillStyle = isDark ? "#f8fafc" : "#0f172a";
  const labelText = `ALT ${pose.u.toFixed(1)}m · ${pose.speedMps.toFixed(1)} m/s`;
  ctx.fillText(labelText, droneCenter.x + 14, droneCenter.y - 12);
  ctx.restore();
}

export function Flight3D({ telemetry, dispatchStatus, dispatchId, height }: Flight3DProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useOptionalTheme()?.theme ?? "light";
  const isDark = theme === "dark";

  const pts = useMemo(() => localPoints(telemetry), [telemetry]);
  const activeDispatch = isActiveStatus(dispatchStatus);

  const [azimuth, setAzimuth] = useState(0.65);
  const [elevation, setElevation] = useState(0.48);
  const [zoom, setZoom] = useState(1.1);
  const [exaggeration, setExaggeration] = useState(5);
  const [cameraMode, setCameraMode] = useState<CameraMode>("orbit");
  const [autoRotate, setAutoRotate] = useState(false);

  const [mode, setMode] = useState<"live" | "replay">(() => (activeDispatch ? "live" : "replay"));
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [cursorIndex, setCursorIndex] = useState(0);
  const [hudPose, setHudPose] = useState<DronePose>(() =>
    samplePose(pts, Math.max(0, pts.length - 1), dispatchStatus),
  );

  const drag = useRef<{ x: number; y: number } | null>(null);
  const livePoseRef = useRef<DronePose>(samplePose(pts, Math.max(0, pts.length - 1), dispatchStatus));
  const playCursorRef = useRef(Math.max(0, pts.length - 1));
  const prevDispatchIdRef = useRef<string | null | undefined>(dispatchId);
  const prevActiveRef = useRef<boolean>(activeDispatch);

  // Switch back to live mode when a new dispatch starts or becomes active
  useEffect(() => {
    const idChanged = dispatchId !== prevDispatchIdRef.current;
    const becameActive = activeDispatch && !prevActiveRef.current;
    prevDispatchIdRef.current = dispatchId;
    prevActiveRef.current = activeDispatch;

    if (idChanged || becameActive) {
      if (activeDispatch) {
        setMode("live");
        setIsPlaying(false);
        const tail = Math.max(0, pts.length - 1);
        playCursorRef.current = tail;
        setCursorIndex(tail);
      } else {
        setMode("replay");
        setIsPlaying(false);
        const tail = Math.max(0, pts.length - 1);
        playCursorRef.current = tail;
        setCursorIndex(tail);
      }
    }
  }, [dispatchId, activeDispatch, pts.length]);

  // Keep cursor clamped when telemetry updates
  useEffect(() => {
    if (mode === "live") {
      const tail = Math.max(0, pts.length - 1);
      playCursorRef.current = tail;
      setCursorIndex(tail);
    } else if (playCursorRef.current > Math.max(0, pts.length - 1)) {
      const tail = Math.max(0, pts.length - 1);
      playCursorRef.current = tail;
      setCursorIndex(tail);
    }
  }, [pts.length, mode]);

  const targetAnchor = useMemo(() => {
    const stationPts = pts.filter((q) => q.p.status === "on_station");
    if (stationPts.length > 0) {
      const sum = stationPts.reduce((acc, q) => ({ e: acc.e + q.e, n: acc.n + q.n }), { e: 0, n: 0 });
      return { e: sum.e / stationPts.length, n: sum.n / stationPts.length };
    }
    let best: { e: number; n: number } | null = null;
    let bestDist = 5;
    for (const q of pts) {
      const d = Math.hypot(q.e, q.n);
      if (d > bestDist) {
        bestDist = d;
        best = { e: q.e, n: q.n };
      }
    }
    return best;
  }, [pts]);

  const availablePhases = useMemo(() => {
    const map = new Map<string, number>();
    pts.forEach((q, idx) => {
      if (!map.has(q.p.status)) {
        map.set(q.p.status, idx);
      }
    });
    return map;
  }, [pts]);

  // Main 60fps animation & 3D render loop
  useEffect(() => {
    if (pts.length === 0 && !activeDispatch) return;

    let rafId = 0;
    let lastTs = performance.now();
    let lastHudSync = 0;

    const renderFrame = (now: number) => {
      const dt = Math.min(0.1, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const animSec = now / 1000;

      if (autoRotate && !drag.current && cameraMode !== "chase") {
        setAzimuth((a) => a + dt * 0.25);
      }

      // Compute desired pose
      let targetPose: DronePose;
      if (mode === "live") {
        const latestIdx = Math.max(0, pts.length - 1);
        targetPose = samplePose(pts, latestIdx, dispatchStatus);
        if (pts.length === 0) {
          livePoseRef.current = targetPose;
        } else {
          const alpha = 1 - Math.exp(-6.5 * dt);
          const cur = livePoseRef.current;
          livePoseRef.current = {
            e: lerp(cur.e, targetPose.e, alpha),
            n: lerp(cur.n, targetPose.n, alpha),
            u: lerp(cur.u, targetPose.u, alpha),
            headingDeg: lerpAngleDeg(cur.headingDeg, targetPose.headingDeg, alpha),
            speedMps: lerp(cur.speedMps, targetPose.speedMps, alpha),
            climbRateMps: lerp(cur.climbRateMps, targetPose.climbRateMps, alpha),
            cameraPitchDeg: lerp(cur.cameraPitchDeg, targetPose.cameraPitchDeg, alpha),
            status: dispatchStatus && isActiveStatus(dispatchStatus) ? dispatchStatus : targetPose.status,
            flightTimeS: targetPose.flightTimeS,
          };
        }
      } else {
        if (isPlaying && pts.length > 1) {
          const pointsPerSec = Math.max(2.5, pts.length / 10) * speed;
          const nextCursor = playCursorRef.current + pointsPerSec * dt;
          if (nextCursor >= pts.length - 1) {
            playCursorRef.current = pts.length - 1;
            setCursorIndex(pts.length - 1);
            setIsPlaying(false);
          } else {
            playCursorRef.current = nextCursor;
          }
        }
        targetPose = samplePose(pts, playCursorRef.current, dispatchStatus);
        livePoseRef.current = targetPose;
      }

      const pose = livePoseRef.current;
      if (now - lastHudSync > 80) {
        lastHudSync = now;
        setHudPose(pose);
        if (mode === "replay" && isPlaying) {
          setCursorIndex(playCursorRef.current);
        }
      }

      const canvas = ref.current;
      const ctx = canvas?.getContext?.("2d");
      if (canvas && ctx) {
        const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
        const targetW = Math.round(W * dpr);
        const targetH = Math.round(H * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        ctx.save();
        ctx.scale(dpr, dpr);

        const extent = Math.max(
          80,
          ...pts.map((q) => Math.max(Math.abs(q.e), Math.abs(q.n))),
          Math.abs(pose.e),
          Math.abs(pose.n),
        );

        const effAzimuth = cameraMode === "chase" ? -(pose.headingDeg * Math.PI) / 180 : azimuth;
        const effElevation = cameraMode === "top" ? 1.45 : cameraMode === "chase" ? 0.36 : elevation;
        const modeZoom = cameraMode === "follow" || cameraMode === "chase" ? zoom * 1.45 : zoom;

        const focus =
          cameraMode === "follow" || cameraMode === "chase"
            ? { e: pose.e, n: pose.n, u: pose.u * 0.35 }
            : { e: 0, n: 0, u: 0 };

        const view: View3D = {
          azimuth: effAzimuth,
          elevation: effElevation,
          scale: ((Math.min(W, H) * 0.4) / extent) * modeZoom,
          width: W,
          height: H,
          exaggeration,
        };

        // Aerospace sky-to-ground gradient backdrop
        const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
        if (isDark) {
          bgGrad.addColorStop(0, "#0b1322");
          bgGrad.addColorStop(1, "#162238");
        } else {
          bgGrad.addColorStop(0, "#edf3fb");
          bgGrad.addColorStop(1, "#f8fafc");
        }
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, W, H);

        // Ground grid
        const step = extent > 1000 ? 500 : extent > 300 ? 100 : 50;
        const lim = Math.ceil(extent / step) * step;
        ctx.strokeStyle = isDark ? "rgba(148, 163, 184, 0.16)" : "rgba(100, 116, 139, 0.18)";
        ctx.lineWidth = 1;
        for (let g = -lim; g <= lim; g += step) {
          for (const [a, b, c, d] of [
            [g, -lim, g, lim],
            [-lim, g, lim, g],
          ]) {
            const p1 = projectWorld(a, b, 0, focus, view);
            const p2 = projectWorld(c, d, 0, focus, view);
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.stroke();
          }
        }

        // Compass labels
        ctx.fillStyle = isDark ? "#94a3b8" : "#64748b";
        ctx.font = "600 11px sans-serif";
        const compassPoints: [string, number, number][] = [
          ["N", 0, lim * 0.9],
          ["E", lim * 0.9, 0],
          ["S", 0, -lim * 0.9],
          ["W", -lim * 0.9, 0],
        ];
        for (const [lbl, ce, cn] of compassPoints) {
          const cp = projectWorld(ce, cn, 0, focus, view);
          ctx.fillText(lbl, cp.x - 4, cp.y + 4);
        }

        // Launch Pad ("H") at origin (0, 0, 0)
        const padCenter = projectWorld(0, 0, 0, focus, view);
        const padEdge = projectWorld(Math.max(12, extent * 0.06), 0, 0, focus, view);
        const padR = Math.max(10, Math.hypot(padEdge.x - padCenter.x, padEdge.y - padCenter.y));
        ctx.strokeStyle = COLORS.takeoff;
        ctx.fillStyle = isDark ? "rgba(34, 197, 94, 0.14)" : "rgba(34, 197, 94, 0.12)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(padCenter.x, padCenter.y, padR, padR * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isDark ? "#86efac" : "#15803d";
        ctx.font = "700 10px sans-serif";
        ctx.fillText("H", padCenter.x - 3.5, padCenter.y + 3.5);

        // Target zone beacon + Camera FOV cone when on_station
        if (targetAnchor) {
          const tGround = projectWorld(targetAnchor.e, targetAnchor.n, 0, focus, view);
          const pulse = 1 + 0.18 * Math.sin(animSec * 3.5);
          ctx.strokeStyle = COLORS.on_station;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.ellipse(tGround.x, tGround.y, 12 * pulse, 6 * pulse, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = COLORS.on_station;
          ctx.font = "600 10px sans-serif";
          ctx.fillText("TARGET", tGround.x + 12, tGround.y + 3);

          if (pose.status === "on_station") {
            const dTop = projectWorld(pose.e, pose.n, pose.u, focus, view);
            const spread = Math.max(18, extent * 0.08);
            const c1 = projectWorld(targetAnchor.e - spread, targetAnchor.n - spread, 0, focus, view);
            const c2 = projectWorld(targetAnchor.e + spread, targetAnchor.n + spread, 0, focus, view);
            ctx.fillStyle = "rgba(245, 158, 11, 0.14)";
            ctx.beginPath();
            ctx.moveTo(dTop.x, dTop.y);
            ctx.lineTo(c1.x, c1.y);
            ctx.lineTo(c2.x, c2.y);
            ctx.closePath();
            ctx.fill();
          }
        }

        // Full preview path (faint) during replay before cursor reaches end
        const drawnLimit = mode === "live" ? pts.length - 1 : playCursorRef.current;
        if (mode === "replay" && pts.length > 1 && drawnLimit < pts.length - 1) {
          ctx.strokeStyle = isDark ? "rgba(148, 163, 184, 0.25)" : "rgba(100, 116, 139, 0.25)";
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          for (let i = 0; i < pts.length; i++) {
            const p = projectWorld(pts[i].e, pts[i].n, pts[i].u, focus, view);
            if (i === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Vertical altitude drop lines along flown trajectory
        ctx.strokeStyle = isDark ? "rgba(148, 163, 184, 0.25)" : "rgba(148, 163, 184, 0.45)";
        ctx.lineWidth = 1;
        const maxIdx = Math.min(pts.length - 1, Math.floor(drawnLimit));
        for (let i = 0; i <= maxIdx; i++) {
          if (i % 2 !== 0) continue;
          const q = pts[i];
          const top = projectWorld(q.e, q.n, q.u, focus, view);
          const bot = projectWorld(q.e, q.n, 0, focus, view);
          ctx.beginPath();
          ctx.moveTo(top.x, top.y);
          ctx.lineTo(bot.x, bot.y);
          ctx.stroke();
        }

        // Flown 3D trajectory segments colored by phase
        ctx.lineWidth = 2.6;
        for (let i = 1; i <= maxIdx; i++) {
          const a = projectWorld(pts[i - 1].e, pts[i - 1].n, pts[i - 1].u, focus, view);
          const b = projectWorld(pts[i].e, pts[i].n, pts[i].u, focus, view);
          ctx.strokeStyle = COLORS[pts[i].p.status] ?? "#333";
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
        // Connect last integer sample to smoothly interpolated drone position
        if (pts.length > 0 && maxIdx >= 0) {
          const tailSample = pts[maxIdx];
          const a = projectWorld(tailSample.e, tailSample.n, tailSample.u, focus, view);
          const b = projectWorld(pose.e, pose.n, pose.u, focus, view);
          ctx.strokeStyle = COLORS[pose.status] ?? "#3b82f6";
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }

        // Articulated 3D quadcopter
        drawQuadcopter(ctx, pose, animSec, extent, focus, view, isDark);

        ctx.restore();
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [pts, activeDispatch, dispatchStatus, mode, isPlaying, speed, azimuth, elevation, zoom, exaggeration, cameraMode, autoRotate, isDark, targetAnchor]);

  if (pts.length === 0 && !activeDispatch) return null;

  const currentStatus = hudPose.status || dispatchStatus || "queued";
  const activePhaseIdx = phaseIndex(currentStatus);
  const totalTime = pts.length > 0 ? (pts[pts.length - 1].p.flight_time_s ?? pts.length - 1) : 0;

  const onDown = (ev: React.MouseEvent) => {
    drag.current = { x: ev.clientX, y: ev.clientY };
  };
  const onMove = (ev: React.MouseEvent) => {
    if (!drag.current) return;
    if (cameraMode === "chase") setCameraMode("orbit");
    setAzimuth((a) => a + (ev.clientX - drag.current!.x) * 0.01);
    setElevation((e) => Math.max(0.05, Math.min(1.5, e + (ev.clientY - drag.current!.y) * 0.01)));
    drag.current = { x: ev.clientX, y: ev.clientY };
  };

  const handleWheel = (ev: React.WheelEvent) => {
    ev.preventDefault();
    const factor = ev.deltaY < 0 ? 1.12 : 0.9;
    setZoom((z) => Math.max(0.5, Math.min(3.0, Number((z * factor).toFixed(2)))));
  };

  const handlePhaseClick = (phaseKey: string) => {
    const idx = availablePhases.get(phaseKey);
    if (idx === undefined) return;
    setMode("replay");
    playCursorRef.current = idx;
    setCursorIndex(idx);
    setHudPose(samplePose(pts, idx, dispatchStatus));
    setIsPlaying(true);
  };

  const togglePlay = () => {
    if (pts.length === 0) return;
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    setMode("replay");
    if (playCursorRef.current >= pts.length - 1) {
      playCursorRef.current = 0;
      setCursorIndex(0);
      setHudPose(samplePose(pts, 0, dispatchStatus));
    }
    setIsPlaying(true);
  };

  const handleScrub = (nextVal: number) => {
    setMode("replay");
    setIsPlaying(false);
    playCursorRef.current = nextVal;
    setCursorIndex(nextVal);
    setHudPose(samplePose(pts, nextVal, dispatchStatus));
  };

  const jumpLive = () => {
    setIsPlaying(false);
    setMode("live");
    const tail = Math.max(0, pts.length - 1);
    playCursorRef.current = tail;
    setCursorIndex(tail);
    setHudPose(samplePose(pts, tail, dispatchStatus));
  };

  const resetCamera = () => {
    setCameraMode("orbit");
    setAzimuth(0.65);
    setElevation(0.48);
    setZoom(1.1);
    setExaggeration(5);
    setAutoRotate(false);
  };

  return (
    <div className="flight3d-shell" data-testid="flight-3d">
      <div className="flight3d-phases" role="group" aria-label="Flight interaction phases">
        {PHASES.map((phase, idx) => {
          const isCurrent = currentStatus === phase.key;
          const isDone =
            currentStatus === "completed"
              ? idx <= activePhaseIdx
              : activePhaseIdx > idx || availablePhases.has(phase.key);
          const hasSamples = availablePhases.has(phase.key);
          return (
            <button
              key={phase.key}
              type="button"
              disabled={!hasSamples}
              aria-pressed={isCurrent}
              onClick={() => handlePhaseClick(phase.key)}
              className={`flight3d-phase-pill ${isCurrent ? "active" : isDone ? "done" : ""}`.trim()}
              style={{ "--phase-color": phase.color } as React.CSSProperties}
            >
              <span className="flight3d-phase-dot" aria-hidden="true" />
              <span>{phase.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flight3d-stage">
        <canvas
          ref={ref}
          width={W}
          height={H}
          aria-label="3D flight path"
          className="flight3d-canvas"
          style={height !== undefined ? { height } : undefined}
          onMouseDown={onDown}
          onMouseMove={onMove}
          onMouseUp={() => (drag.current = null)}
          onMouseLeave={() => (drag.current = null)}
          onWheel={handleWheel}
        />

        <div className="flight3d-hud" aria-label="3D live drone telemetry HUD">
          <span
            className="flight3d-hud-badge"
            data-testid="flight3d-phase-badge"
            style={{ "--phase-color": COLORS[currentStatus] ?? COLORS.en_route } as React.CSSProperties}
          >
            {phaseDisplayLabel(currentStatus)}
          </span>
          <span className="mono">ALT {hudPose.u.toFixed(1)}m</span>
          <span className="mono">SPD {hudPose.speedMps.toFixed(1)} m/s</span>
          <span className="mono">CLIMB {hudPose.climbRateMps.toFixed(1)} m/s</span>
          <span className="mono">HDG {Math.round(hudPose.headingDeg)}°</span>
        </div>
      </div>

      <div className="flight3d-controls">
        <div className="flight3d-btn-group" role="group" aria-label="3D camera modes">
          {(["orbit", "follow", "chase", "top"] as CameraMode[]).map((cam) => (
            <button
              key={cam}
              type="button"
              className={`map-chip-btn ${cameraMode === cam ? "active" : ""}`.trim()}
              aria-pressed={cameraMode === cam}
              onClick={() => setCameraMode(cam)}
            >
              {cam[0].toUpperCase() + cam.slice(1)}
            </button>
          ))}
        </div>

        <div className="flight3d-btn-group">
          <button
            type="button"
            className="map-chip-btn"
            aria-label="Zoom in"
            onClick={() => setZoom((z) => Math.min(3.0, Number((z * 1.2).toFixed(2))))}
          >
            +
          </button>
          <button
            type="button"
            className="map-chip-btn"
            aria-label="Zoom out"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z / 1.2).toFixed(2))))}
          >
            -
          </button>
          <button
            type="button"
            className={`map-chip-btn ${autoRotate ? "active" : ""}`.trim()}
            aria-pressed={autoRotate}
            onClick={() => setAutoRotate((v) => !v)}
          >
            Auto-Rotate
          </button>
          <button type="button" className="map-chip-btn" onClick={resetCamera}>
            Reset
          </button>
          <label className="small muted" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            Exag
            <select
              aria-label="Vertical exaggeration"
              value={exaggeration}
              onChange={(e) => setExaggeration(Number(e.target.value))}
            >
              {[1, 3, 5, 10].map((x) => (
                <option key={x} value={x}>
                  x{x}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="flight3d-playback">
        <button
          type="button"
          className="btn-secondary btn-sm"
          disabled={pts.length === 0}
          onClick={togglePlay}
        >
          {isPlaying ? "Pause" : cursorIndex >= pts.length - 1 && pts.length > 0 ? "Replay" : "Play"}
        </button>

        {activeDispatch && mode === "replay" && (
          <button type="button" className="btn-primary btn-sm" onClick={jumpLive}>
            Live
          </button>
        )}

        <select
          aria-label="Playback speed"
          value={speed}
          onChange={(e) => setSpeed(Number(e.target.value) as 1 | 2 | 4)}
        >
          <option value={1}>1x</option>
          <option value={2}>2x</option>
          <option value={4}>4x</option>
        </select>

        <input
          type="range"
          aria-label="Flight timeline"
          className="flight3d-scrubber"
          min={0}
          max={Math.max(0, pts.length - 1)}
          step={0.05}
          disabled={pts.length <= 1}
          value={Math.min(cursorIndex, Math.max(0, pts.length - 1))}
          onChange={(e) => handleScrub(Number(e.target.value))}
        />

        <span className="mono small muted">
          {hudPose.flightTimeS.toFixed(1)}s / {totalTime.toFixed(1)}s
        </span>
      </div>
    </div>
  );
}
