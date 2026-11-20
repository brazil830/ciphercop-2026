import { cellToBoundary } from "h3-js";
import type { DensityEstimate, Incident, TelemetryPoint } from "../../types";
import { hasPrecisePin } from "../../utils/format";

export interface Camera {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
}

type FC = { type: "FeatureCollection"; features: any[] };
const fc = (features: any[]): FC => ({ type: "FeatureCollection", features });

export interface MapInput {
  incidents: Incident[];
  selected: Incident | null;
  cameras: Camera[];
  estimates: DensityEstimate[];
  telemetry: TelemetryPoint[];
  perimeters: any[]; // GeoJSON Features from report annotations (suggested, for officer review)
}

/**
 * Builds GeoJSON layers. Incident pins exist only for resolved/operator_confirmed locations; an unresolved or
 * ambiguous incident never gets a pin. All coordinates are GeoJSON order [lon, lat].
 */
export function buildMapData(i: MapInput) {
  const pins = i.incidents.filter(hasPrecisePin).map((inc) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [inc.location.longitude as number, inc.location.latitude as number] },
    properties: { id: inc.id, selected: inc.id === i.selected?.id, label: inc.reported_location ?? "incident", status: inc.location.resolution_status },
  }));
  const cameras = i.cameras.map((c) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [c.longitude, c.latitude] },
    properties: { id: c.id, label: c.label },
  }));
  const seen = new Set<string>();
  const cells: any[] = [];
  for (const e of i.estimates) {
    if (!e.h3_cell || seen.has(e.h3_cell)) continue;
    seen.add(e.h3_cell);
    const ring = cellToBoundary(e.h3_cell, true); // [lng, lat]
    cells.push({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [[...ring, ring[0]]] },
      properties: { level: e.density_level ?? "unknown", source: e.source, simulated: e.is_simulated },
    });
  }
  const pts = [...i.telemetry].sort((a, b) => a.recorded_at.localeCompare(b.recorded_at));
  const route = pts.length > 1
    ? [{ type: "Feature", geometry: { type: "LineString", coordinates: pts.map((p) => [p.longitude, p.latitude]) }, properties: { simulated: true } }]
    : [];
  const last = pts[pts.length - 1];
  const drone = last
    ? [{ type: "Feature", geometry: { type: "Point", coordinates: [last.longitude, last.latitude] }, properties: { status: last.status, simulated: true } }]
    : [];
  return {
    incidents: fc(pins),
    cameras: fc(cameras),
    density: fc(cells),
    route: fc(route),
    drone: fc(drone),
    perimeter: fc(i.perimeters.filter((p) => p && p.geometry)),
  };
}
