import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Layers, MapPin, RefreshCw } from "lucide-react";
import { api } from "../../api/endpoints";
import { can, useAuth } from "../../app/AuthContext";
import { useRealtime } from "../../app/providers/RealtimeProvider";
import {
  AvailabilityBadge,
  Badge,
  EmptyState,
  ErrorBanner,
  Panel,
  SimulatedBadge,
  Skeleton,
  StatusBadge,
} from "../../components/Common";
import { SearchBar } from "../../components/forms/SearchBar";
import { PageHeader } from "../../components/navigation/PageHeader";
import { PERMISSIONS } from "../../constants/permissions";
import { useFetch } from "../../hooks/useFetch";
import type { Incident } from "../../types";
import { fmtCoord, fmtTime, hasPrecisePin } from "../../utils/format";
import { DEMO_FEEDS } from "../incidents/NewInput";
import { validateTargetCoordinates } from "../missions/missionUtils";
import { MapFocusTarget, MapLayerVisibility, MapView } from "./MapView";

const LAYER_LABELS: { key: keyof Required<MapLayerVisibility>; label: string }[] = [
  { key: "incidents", label: "Incidents" },
  { key: "cameras", label: "Demo Cameras" },
  { key: "density", label: "H3 Density" },
  { key: "route", label: "Drone Route" },
  { key: "drone", label: "Drone Marker" },
  { key: "perimeter", label: "Perimeters" },
];

export function LiveMapPage() {
  const { user } = useAuth();
  const { subscribe, onReconnectSubscribe } = useRealtime();
  const navigate = useNavigate();

  const [refreshTick, setRefreshTick] = useState(0);
  const [telemetryTick, setTelemetryTick] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [latInput, setLatInput] = useState("");
  const [lonInput, setLonInput] = useState("");
  const [coordError, setCoordError] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<MapFocusTarget | null>(null);
  const [cursorCoords, setCursorCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [layers, setLayers] = useState<Required<MapLayerVisibility>>({
    incidents: true,
    cameras: true,
    density: true,
    route: true,
    drone: true,
    perimeter: true,
  });

  const canViewDispatches = can(user, PERMISSIONS.DISPATCH_VIEW);
  const canViewReports = can(user, PERMISSIONS.REPORT_VIEW);

  const reloadAll = useCallback(() => {
    setRefreshTick((k) => k + 1);
    setTelemetryTick((k) => k + 1);
  }, []);

  useEffect(() => {
    const unsub = subscribe("*", (ev) => {
      if (ev.event_type === "drone.telemetry_updated") {
        setTelemetryTick((k) => k + 1);
      } else if (
        ev.event_type.startsWith("incident.") ||
        ev.event_type === "density.updated" ||
        ev.event_type.startsWith("dispatch.") ||
        ev.event_type === "report.created"
      ) {
        setRefreshTick((k) => k + 1);
      }
    });
    const unsubReconnect = onReconnectSubscribe(reloadAll);
    return () => {
      unsub();
      unsubReconnect();
    };
  }, [subscribe, onReconnectSubscribe, reloadAll]);

  const incidentsFetch = useFetch(() => api.incidents({ limit: 100 }), [refreshTick]);
  const allIncidents = incidentsFetch.data?.items ?? [];
  const geofencesFetch = useFetch(() => api.geofences(), [refreshTick]);
  const geofences = geofencesFetch.data?.items ?? [];
  const feedsFetch = useFetch(() => api.videoFeeds(), [refreshTick]);
  const registeredFeeds = feedsFetch.data?.items ?? [];

  const filteredIncidents = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allIncidents;
    return allIncidents.filter((i) =>
      `${i.id} ${i.reported_location ?? ""} ${i.scenario ?? ""} ${i.h3_cell ?? ""}`.toLowerCase().includes(q),
    );
  }, [allIncidents, search]);

  const pinnedIncidents = useMemo(() => filteredIncidents.filter(hasPrecisePin), [filteredIncidents]);
  const unpinnedIncidents = useMemo(() => filteredIncidents.filter((i) => !hasPrecisePin(i)), [filteredIncidents]);

  const selectedIncident = useMemo(
    () => filteredIncidents.find((i) => i.id === selectedId) ?? pinnedIncidents[0] ?? null,
    [filteredIncidents, pinnedIncidents, selectedId],
  );

  const densityFetch = useFetch(
    () => (selectedIncident ? api.density(selectedIncident.id) : Promise.resolve(null)),
    [selectedIncident?.id, refreshTick],
  );
  const dispatchesFetch = useFetch(
    () => (selectedIncident && canViewDispatches ? api.dispatches(selectedIncident.id) : Promise.resolve(null)),
    [selectedIncident?.id, canViewDispatches, refreshTick],
  );
  const currentDispatch = dispatchesFetch.data?.dispatches[0] ?? null;
  const telemetryFetch = useFetch(
    () => (currentDispatch ? api.telemetry(currentDispatch.dispatch_id) : Promise.resolve(null)),
    [currentDispatch?.dispatch_id, currentDispatch?.status, telemetryTick, refreshTick],
  );
  const reportsFetch = useFetch(
    () => (selectedIncident && canViewReports ? api.reports(selectedIncident.id) : Promise.resolve(null)),
    [selectedIncident?.id, canViewReports, refreshTick],
  );

  const clusters = useMemo(() => {
    const map = new Map<string, Incident[]>();
    for (const inc of pinnedIncidents) {
      const key = inc.h3_cell ?? "No H3 Cell Assigned";
      const arr = map.get(key) ?? [];
      arr.push(inc);
      map.set(key, arr);
    }
    return Array.from(map.entries()).map(([cell, items]) => ({ cell, items }));
  }, [pinnedIncidents]);

  const cameras = useMemo(
    () =>
      DEMO_FEEDS.map((c, idx) => ({
        id: `demo-cam-${idx + 1}`,
        label: c.label,
        latitude: c.latitude,
        longitude: c.longitude,
      })),
    [],
  );

  const perimeters = (reportsFetch.data?.reports ?? []).flatMap((r) => r.annotations ?? []);

  const toggleLayer = (key: keyof Required<MapLayerVisibility>) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleCoordinateLookup = (e: FormEvent) => {
    e.preventDefault();
    const check = validateTargetCoordinates(latInput, lonInput);
    if (!check.valid || check.latitude === null || check.longitude === null) {
      setCoordError(check.error);
      return;
    }
    setCoordError(null);
    setFocusTarget({ latitude: check.latitude, longitude: check.longitude, zoom: 15 });
  };

  return (
    <div className="ops-page">
      <PageHeader
        title="Live GIS Operations Map"
        subtitle="Full-viewport geospatial situational awareness with H3 cell clustering, layer visibility toggles, and perimeters."
        badge={
          <div className="row" style={{ margin: 0 }}>
            <AvailabilityBadge availability="live" />
            <SimulatedBadge label="SIMULATED DRONE & CAMERAS" />
          </div>
        }
        actions={
          <button type="button" className="btn-secondary btn-sm" onClick={reloadAll} aria-label="Refresh map data">
            <RefreshCw size={13} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        }
      />

      <ErrorBanner error={incidentsFetch.error} onRetry={reloadAll} />

      <Panel title="Map Search, Coordinate Lookup & Layers" badge={<Layers size={14} aria-hidden="true" />}>
        <div className="ops-filter-row" style={{ paddingTop: "var(--s-2)" }}>
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder="Filter map incidents by ID, location, H3 cell..."
            ariaLabel="Search map incidents"
          />
          <form onSubmit={handleCoordinateLookup} className="row" style={{ margin: 0 }}>
            <input
              aria-label="Lookup latitude"
              placeholder="Lat (e.g. 13.0827)"
              value={latInput}
              onChange={(e) => setLatInput(e.target.value)}
              style={{ width: 135 }}
            />
            <input
              aria-label="Lookup longitude"
              placeholder="Lon (e.g. 80.2707)"
              value={lonInput}
              onChange={(e) => setLonInput(e.target.value)}
              style={{ width: 135 }}
            />
            <button type="submit" className="btn-primary btn-sm">
              <MapPin size={13} aria-hidden="true" />
              <span>Jump</span>
            </button>
          </form>
        </div>
        {coordError && (
          <div className="banner banner-error" role="alert">
            {coordError}
          </div>
        )}
        <div className="ops-layer-toggles" role="group" aria-label="GIS Layer Toggles">
          {LAYER_LABELS.map((item) => (
            <label key={item.key} className="ops-layer-toggle">
              <input
                type="checkbox"
                checked={layers[item.key]}
                onChange={() => toggleLayer(item.key)}
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>
      </Panel>

      <div className="ops-live-grid">
        <Panel
          title="Geospatial Map Viewport"
          actions={
            selectedIncident && (
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => navigate(`/incidents?selected=${encodeURIComponent(selectedIncident.id)}`)}
              >
                Open Selected ({selectedIncident.id.slice(0, 8)})
              </button>
            )
          }
        >
          <div className="ops-map-stage">
            <MapView
              incidents={filteredIncidents}
              selected={selectedIncident}
              cameras={cameras}
              estimates={densityFetch.data?.estimates ?? []}
              telemetry={telemetryFetch.data?.telemetry ?? []}
              perimeters={perimeters}
              layers={layers}
              focusTarget={focusTarget}
              onCursorMove={setCursorCoords}
              height={520}
              onSelect={setSelectedId}
            />
            <div className="ops-map-coordbar">
              <span>
                Cursor:{" "}
                <strong className="mono" data-testid="map-cursor-coords">
                  {cursorCoords ? `${cursorCoords.latitude.toFixed(5)}, ${cursorCoords.longitude.toFixed(5)}` : "Move pointer over map"}
                </strong>
              </span>
              <span>
                Pinned: <strong>{pinnedIncidents.length}</strong> · Unresolved/Ambiguous: <strong>{unpinnedIncidents.length}</strong>
              </span>
              {selectedIncident && (
                <span>
                  Selected: <strong>{selectedIncident.reported_location ?? selectedIncident.id.slice(0, 8)}</strong>
                </span>
              )}
            </div>
          </div>
        </Panel>

        <div className="ops-page" style={{ gap: "var(--s-3)" }}>
          <Panel
            title="H3 Spatial Clusters & Pinned Incidents"
            badge={<Badge tone="ok">{pinnedIncidents.length}</Badge>}
          >
            {incidentsFetch.loading && !incidentsFetch.data ? (
              <Skeleton lines={4} />
            ) : clusters.length === 0 ? (
              <EmptyState icon="search" title="No pinned incidents" hint="Only resolved or operator-confirmed coordinates are plotted on the GIS map." />
            ) : (
              <div className="ops-cluster-list" data-testid="map-clusters-list">
                {clusters.map((cluster) => (
                  <div key={cluster.cell} className="ops-cluster-row">
                    <div className="ops-card-head">
                      <span className="mono small">{cluster.cell}</span>
                      <Badge tone="info">{cluster.items.length} incident{cluster.items.length === 1 ? "" : "s"}</Badge>
                    </div>
                    <div className="ops-selectable-list" style={{ maxHeight: 160 }}>
                      {cluster.items.map((inc) => (
                        <button
                          key={inc.id}
                          type="button"
                          className={`ops-selectable-row ${selectedIncident?.id === inc.id ? "selected" : ""}`.trim()}
                          onClick={() => {
                            setSelectedId(inc.id);
                            if (inc.location.latitude !== null && inc.location.longitude !== null) {
                              setFocusTarget({ latitude: inc.location.latitude, longitude: inc.location.longitude, zoom: 14 });
                            }
                          }}
                        >
                          <span className="small">
                            <strong>{inc.reported_location ?? inc.id.slice(0, 8)}</strong>
                            <span className="muted"> · {fmtCoord(inc.location.latitude, inc.location.longitude)}</span>
                          </span>
                          <StatusBadge status={inc.status} />
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel
            title="Unpinned Incidents (Location Pending)"
            badge={<Badge tone={unpinnedIncidents.length > 0 ? "warn" : "neutral"}>{unpinnedIncidents.length}</Badge>}
          >
            {unpinnedIncidents.length === 0 ? (
              <p className="small muted" style={{ margin: 0 }}>
                All visible incidents have resolved coordinates.
              </p>
            ) : (
              <div className="ops-cluster-list" data-testid="unpinned-incidents-list">
                {unpinnedIncidents.slice(0, 8).map((inc) => (
                  <div key={inc.id} className="ops-priority-item tier-high">
                    <div className="ops-card-head">
                      <strong className="small">{inc.reported_location ?? `Incident ${inc.id.slice(0, 8)}`}</strong>
                      <StatusBadge status={inc.location.resolution_status} />
                    </div>
                    <div className="ops-card-actions">
                      <span className="small muted">{fmtTime(inc.updated_at)}</span>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => navigate(`/incidents?selected=${encodeURIComponent(inc.id)}`)}
                      >
                        Resolve Location
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel
            title="Custom Geofences & Camera Registry"
            badge={<AvailabilityBadge availability="live" />}
          >
            <p className="small muted" style={{ marginTop: 0 }}>
              Active airspace geofence zones (<code>GET /geofences</code>: <strong>{geofences.length}</strong>) and registered CCTV camera feeds (<code>GET /video-feeds</code>: <strong>{registeredFeeds.length}</strong>).
            </p>
            {geofences.length > 0 && (
              <div className="ops-cluster-list">
                {geofences.map((gf) => (
                  <div key={gf.geofence_id} className="ops-cluster-row">
                    <div className="ops-card-head">
                      <strong className="small">{gf.name}</strong>
                      <Badge tone="info">{gf.zone_type.replace(/_/g, " ")}</Badge>
                    </div>
                    <div className="small muted">
                      Radius: {gf.radius_m}m · Max Alt: {gf.max_altitude_m}m · {fmtCoord(gf.center.latitude, gf.center.longitude)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
