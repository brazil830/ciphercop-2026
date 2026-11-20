export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toISOString().replace("T", " ").replace(/\.\d+Z$/, "Z");
}

export function fmtConfidence(c: number | null | undefined): string {
  return c === null || c === undefined ? "n/a" : `${Math.round(c * 100)}%`;
}

export function fmtCoord(lat: number | null | undefined, lon: number | null | undefined): string {
  return lat === null || lat === undefined || lon === null || lon === undefined ? "location unresolved" : `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}

/** A pin is only shown for resolved / operator-confirmed locations with coordinates. */
export function hasPrecisePin(i: { location: { resolution_status: string; latitude: number | null; longitude: number | null } }): boolean {
  return (
    (i.location.resolution_status === "resolved" || i.location.resolution_status === "operator_confirmed") &&
    i.location.latitude !== null &&
    i.location.longitude !== null
  );
}

export const LOCATION_LABEL: Record<string, string> = {
  unresolved: "Location unresolved",
  ambiguous: "Location ambiguous: operator confirmation needed",
  resolved: "Location resolved (automatic)",
  operator_confirmed: "Location confirmed by operator",
};

export const STAGE_LABEL: Record<string, string> = {
  transcription: "Transcription",
  extraction: "Extraction",
  location: "Location",
  classification: "Classification",
  density: "Density (CCTV)",
};
