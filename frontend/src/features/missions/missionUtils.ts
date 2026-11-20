import type { Dispatch, Incident } from "../../types";
import { hasPrecisePin } from "../../utils/format";

/** Mirror of Limits & MODEL_NAME from backend/app/services/drone/flight.py & simulator.py. */
export const SIM_FLIGHT_LIMITS = {
  modelName: "drone-flight-engine-v1",
  maxSpeedMps: 15.0,
  maxAccelMps2: 3.0,
  maxClimbMps: 3.0,
  maxDescentMps: 2.0,
  maxYawRateDegS: 90.0,
  verticalAccelMps2: 1.5,
  minClearanceM: 10.0,
} as const;

export const DEFAULT_LAUNCH_ORIGIN = {
  latitude: 13.0827,
  longitude: 80.2707,
  label: "Default Control Launch Point",
} as const;

export const ACTIVE_DISPATCH_STATUSES = new Set([
  "queued",
  "takeoff",
  "en_route",
  "on_station",
  "returning",
]);

export const TERMINAL_DISPATCH_STATUSES = new Set(["completed", "failed", "cancelled"]);

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function validateTargetCoordinates(
  latStr: string,
  lonStr: string,
): { valid: boolean; latitude: number | null; longitude: number | null; error: string | null } {
  if (latStr.trim() === "" || lonStr.trim() === "") {
    return { valid: false, latitude: null, longitude: null, error: "Both latitude and longitude are required." };
  }
  const lat = Number(latStr);
  const lon = Number(lonStr);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { valid: false, latitude: null, longitude: null, error: "Coordinates must be valid finite numbers." };
  }
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return {
      valid: false,
      latitude: null,
      longitude: null,
      error: "Latitude must be within [-90, 90] and longitude within [-180, 180].",
    };
  }
  return { valid: true, latitude: lat, longitude: lon, error: null };
}

export function computeDispatchDurationSec(d: Dispatch): number | null {
  const start = d.started_at ? Date.parse(d.started_at) : Date.parse(d.created_at);
  const end = d.completed_at ? Date.parse(d.completed_at) : NaN;
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return (end - start) / 1000;
}

export function dispatchBlockReason(incident: Incident): string | null {
  if (!hasPrecisePin(incident)) return "Location not resolved or operator-confirmed";
  if (!incident.scenario) return "Scenario classification not confirmed";
  return null;
}

export function isDispatchReady(incident: Incident): boolean {
  return dispatchBlockReason(incident) === null;
}
