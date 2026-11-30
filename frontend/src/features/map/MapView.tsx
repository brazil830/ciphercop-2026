import maplibregl, { Map as MlMap, StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { useOptionalTheme } from "../../app/providers/ThemeProvider";
import {
  GoogleLatLngLiteral,
  GoogleMapsNamespace,
  GoogleMapInstance,
  GoogleMapTypeStyle,
  GoogleOverlayInstance,
  GoogleTrafficLayerInstance,
  loadGoogleMaps,
  subscribeGoogleMapsAuthFailure,
} from "./googleMapsLoader";
import { buildMapData, MapInput } from "./mapData";

const ENV_GOOGLE_MAPS_API_KEY = ((import.meta.env?.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || "").trim();
const ENV_TILE_URL = ((import.meta.env?.VITE_TILE_URL as string | undefined) || "").trim();

export const DEFAULT_STREET_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const DEFAULT_SATELLITE_TILE_URL =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";

const DEFAULT_CENTER = { lat: 13.0827, lng: 80.2707 };

export interface MapLayerVisibility {
  incidents?: boolean;
  cameras?: boolean;
  density?: boolean;
  route?: boolean;
  drone?: boolean;
  perimeter?: boolean;
}

export interface MapFocusTarget {
  latitude: number;
  longitude: number;
  zoom?: number;
}

export interface MapViewProps extends MapInput {
  onSelect?: (id: string) => void;
  layers?: MapLayerVisibility;
  focusTarget?: MapFocusTarget | null;
  onCursorMove?: (coords: { latitude: number; longitude: number } | null) => void;
  height?: number | string;
  googleMapsApiKey?: string;
  tileUrl?: string;
}

/** Local blank style: works with no network. */
export function blankStyle(): StyleSpecification {
  return { version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": "#e6ebf1" } }] };
}

function liveTileStyle(streetUrl: string, satelliteUrl: string, mode: "streets" | "satellite"): StyleSpecification {
  return {
    version: 8,
    sources: {
      "tiles-streets": {
        type: "raster",
        tiles: [streetUrl],
        tileSize: 256,
        attribution: "© OpenStreetMap contributors",
      },
      "tiles-satellite": {
        type: "raster",
        tiles: [satelliteUrl],
        tileSize: 256,
        attribution: "Tiles © Esri",
      },
    },
    layers: [
      { id: "bg", type: "background", paint: { "background-color": "#e6ebf1" } },
      {
        id: "tiles-streets",
        type: "raster",
        source: "tiles-streets",
        layout: { visibility: mode === "streets" ? "visible" : "none" },
      },
      {
        id: "tiles-satellite",
        type: "raster",
        source: "tiles-satellite",
        layout: { visibility: mode === "satellite" ? "visible" : "none" },
      },
    ],
  };
}

const SOURCES = ["incidents", "cameras", "density", "route", "drone", "perimeter"] as const;
const EMPTY = { type: "FeatureCollection" as const, features: [] };

const LAYER_GROUP_IDS: Record<keyof Required<MapLayerVisibility>, string[]> = {
  incidents: ["incidents-circle"],
  cameras: ["cameras-circle"],
  density: ["density-fill"],
  route: ["route-line"],
  drone: ["drone-circle", "drone-label"],
  perimeter: ["perimeter-fill", "perimeter-line"],
};

const DENSITY_COLORS: Record<string, string> = {
  high: "#d64545",
  medium: "#e8a33d",
  low: "#4aa56b",
};

const DARK_GOOGLE_MAP_STYLES: GoogleMapTypeStyle[] = [
  { elementType: "geometry", stylers: [{ color: "#1d2c4d" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#8ec3b9" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#1a3646" }] },
  { featureType: "administrative.country", elementType: "geometry.stroke", stylers: [{ color: "#4b6878" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#304a7d" }] },
  { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#255763" }] },
  { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#2c6675" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#0e1626" }] },
];

function addLayers(map: MlMap) {
  SOURCES.forEach((s) => map.addSource(s, { type: "geojson", data: EMPTY }));
  map.addLayer({
    id: "density-fill",
    type: "fill",
    source: "density",
    paint: {
      "fill-color": ["match", ["get", "level"], "high", "#d64545", "medium", "#e8a33d", "low", "#4aa56b", "#8892a0"],
      "fill-opacity": 0.35,
    },
  });
  map.addLayer({ id: "perimeter-fill", type: "fill", source: "perimeter", paint: { "fill-color": "#6b4fd8", "fill-opacity": 0.18 } });
  map.addLayer({
    id: "perimeter-line",
    type: "line",
    source: "perimeter",
    paint: { "line-color": "#6b4fd8", "line-width": 2, "line-dasharray": [2, 2] },
  });
  map.addLayer({
    id: "route-line",
    type: "line",
    source: "route",
    paint: { "line-color": "#1f6feb", "line-width": 3, "line-dasharray": [1, 1] },
  });
  map.addLayer({
    id: "cameras-circle",
    type: "circle",
    source: "cameras",
    paint: { "circle-radius": 6, "circle-color": "#222", "circle-stroke-color": "#fff", "circle-stroke-width": 2 },
  });
  map.addLayer({
    id: "incidents-circle",
    type: "circle",
    source: "incidents",
    paint: {
      "circle-radius": ["case", ["get", "selected"], 11, 7],
      "circle-color": "#d64545",
      "circle-stroke-color": "#fff",
      "circle-stroke-width": 2,
    },
  });
  map.addLayer({
    id: "drone-circle",
    type: "circle",
    source: "drone",
    paint: { "circle-radius": 8, "circle-color": "#1f6feb", "circle-stroke-color": "#fff", "circle-stroke-width": 2 },
  });
  map.addLayer({
    id: "drone-label",
    type: "symbol",
    source: "drone",
    layout: { "text-field": "SIMULATED DRONE", "text-size": 11, "text-offset": [0, 1.4] },
    paint: { "text-color": "#1f4fb8" },
  });
}

function toLatLng(coord: number[]): GoogleLatLngLiteral {
  return { lat: coord[1], lng: coord[0] };
}

function extractRingsAndLines(geometry: any): { rings: GoogleLatLngLiteral[][]; lines: GoogleLatLngLiteral[][] } {
  const rings: GoogleLatLngLiteral[][] = [];
  const lines: GoogleLatLngLiteral[][] = [];
  if (!geometry || !Array.isArray(geometry.coordinates)) {
    return { rings, lines };
  }
  if (geometry.type === "Polygon") {
    const outer = geometry.coordinates[0];
    if (Array.isArray(outer) && outer.length > 0) {
      rings.push(outer.map(toLatLng));
    }
  } else if (geometry.type === "MultiPolygon") {
    for (const poly of geometry.coordinates) {
      const outer = poly?.[0];
      if (Array.isArray(outer) && outer.length > 0) {
        rings.push(outer.map(toLatLng));
      }
    }
  } else if (geometry.type === "LineString") {
    lines.push(geometry.coordinates.map(toLatLng));
  } else if (geometry.type === "MultiLineString") {
    for (const line of geometry.coordinates) {
      if (Array.isArray(line) && line.length > 0) {
        lines.push(line.map(toLatLng));
      }
    }
  }
  return { rings, lines };
}

interface EngineCanvasProps {
  data: ReturnType<typeof buildMapData>;
  selected: MapInput["selected"];
  layers?: MapLayerVisibility;
  focusTarget?: MapFocusTarget | null;
  height?: number | string;
  theme: "light" | "dark";
  onSelectRef: React.MutableRefObject<((id: string) => void) | undefined>;
  onCursorMoveRef: React.MutableRefObject<((coords: { latitude: number; longitude: number } | null) => void) | undefined>;
}

function GoogleMapCanvas({
  apiKey,
  data,
  selected,
  layers,
  focusTarget,
  height,
  theme,
  onSelectRef,
  onCursorMoveRef,
  onFallback,
}: EngineCanvasProps & { apiKey: string; onFallback: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  const gmapsRef = useRef<GoogleMapsNamespace | null>(null);
  const mapRef = useRef<GoogleMapInstance | null>(null);
  const overlaysRef = useRef<GoogleOverlayInstance[]>([]);
  const trafficLayerRef = useRef<GoogleTrafficLayerInstance | null>(null);
  const onFallbackRef = useRef(onFallback);
  onFallbackRef.current = onFallback;

  const [ready, setReady] = useState(false);
  const [trafficOn, setTrafficOn] = useState(false);

  useEffect(() => {
    let active = true;
    const unsubAuth = subscribeGoogleMapsAuthFailure(() => {
      if (active) onFallbackRef.current();
    });

    loadGoogleMaps(apiKey)
      .then((gmaps) => {
        if (!active || !el.current) return;
        const map = new gmaps.Map(el.current, {
          center: DEFAULT_CENTER,
          zoom: 12,
          mapTypeId: "roadmap",
          mapTypeControl: true,
          streetViewControl: true,
          fullscreenControl: true,
          zoomControl: true,
          scaleControl: true,
          styles: theme === "dark" ? DARK_GOOGLE_MAP_STYLES : null,
        });
        gmapsRef.current = gmaps;
        mapRef.current = map;
        map.addListener("mousemove", (e) => {
          if (e.latLng) {
            onCursorMoveRef.current?.({ latitude: e.latLng.lat(), longitude: e.latLng.lng() });
          }
        });
        map.addListener("mouseout", () => {
          onCursorMoveRef.current?.(null);
        });
        setReady(true);
      })
      .catch(() => {
        if (active) onFallbackRef.current();
      });

    return () => {
      active = false;
      unsubAuth();
      overlaysRef.current.forEach((o) => o.setMap(null));
      overlaysRef.current = [];
      if (trafficLayerRef.current) {
        trafficLayerRef.current.setMap(null);
        trafficLayerRef.current = null;
      }
      if (mapRef.current && gmapsRef.current?.event) {
        gmapsRef.current.event.clearInstanceListeners(mapRef.current);
      }
      mapRef.current = null;
      gmapsRef.current = null;
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey]);

  useEffect(() => {
    if (mapRef.current && ready) {
      mapRef.current.setOptions({ styles: theme === "dark" ? DARK_GOOGLE_MAP_STYLES : null });
    }
  }, [theme, ready]);

  useEffect(() => {
    const gmaps = gmapsRef.current;
    const map = mapRef.current;
    if (!gmaps || !map || !ready) return;

    if (trafficOn) {
      if (!trafficLayerRef.current) {
        trafficLayerRef.current = new gmaps.TrafficLayer();
      }
      trafficLayerRef.current.setMap(map);
    } else if (trafficLayerRef.current) {
      trafficLayerRef.current.setMap(null);
    }
  }, [trafficOn, ready]);

  useEffect(() => {
    const gmaps = gmapsRef.current;
    const map = mapRef.current;
    if (!gmaps || !map || !ready) return;

    overlaysRef.current.forEach((o) => o.setMap(null));
    const next: GoogleOverlayInstance[] = [];

    const showDensity = layers?.density ?? true;
    const showPerimeter = layers?.perimeter ?? true;
    const showRoute = layers?.route ?? true;
    const showCameras = layers?.cameras ?? true;
    const showIncidents = layers?.incidents ?? true;
    const showDrone = layers?.drone ?? true;

    if (showDensity) {
      for (const feat of data.density.features) {
        const ring = feat?.geometry?.coordinates?.[0];
        if (!Array.isArray(ring) || ring.length === 0) continue;
        const fillColor = DENSITY_COLORS[feat.properties?.level as string] ?? "#8892a0";
        next.push(
          new gmaps.Polygon({
            paths: ring.map(toLatLng),
            map,
            fillColor,
            fillOpacity: 0.35,
            strokeColor: fillColor,
            strokeOpacity: 0.7,
            strokeWeight: 1,
            clickable: false,
          }),
        );
      }
    }

    if (showPerimeter) {
      for (const feat of data.perimeter.features) {
        const { rings, lines } = extractRingsAndLines(feat?.geometry);
        for (const ring of rings) {
          next.push(
            new gmaps.Polygon({
              paths: ring,
              map,
              fillColor: "#6b4fd8",
              fillOpacity: 0.18,
              strokeOpacity: 0,
              strokeWeight: 0,
              clickable: false,
            }),
          );
          next.push(
            new gmaps.Polyline({
              path: ring,
              map,
              strokeColor: "#6b4fd8",
              strokeOpacity: 0,
              strokeWeight: 2,
              icons: [{ icon: { path: "M 0,-1 0,1", strokeOpacity: 1, scale: 2 }, offset: "0", repeat: "10px" }],
              clickable: false,
            }),
          );
        }
        for (const line of lines) {
          next.push(
            new gmaps.Polyline({
              path: line,
              map,
              strokeColor: "#6b4fd8",
              strokeOpacity: 0,
              strokeWeight: 2,
              icons: [{ icon: { path: "M 0,-1 0,1", strokeOpacity: 1, scale: 2 }, offset: "0", repeat: "10px" }],
              clickable: false,
            }),
          );
        }
      }
    }

    if (showRoute) {
      for (const feat of data.route.features) {
        const coords = feat?.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length === 0) continue;
        next.push(
          new gmaps.Polyline({
            path: coords.map(toLatLng),
            map,
            strokeColor: "#1f6feb",
            strokeOpacity: 0,
            strokeWeight: 3,
            icons: [{ icon: { path: "M 0,-1 0,1", strokeOpacity: 1, scale: 2.5 }, offset: "0", repeat: "12px" }],
            clickable: false,
          }),
        );
      }
    }

    if (showCameras) {
      for (const feat of data.cameras.features) {
        const coords = feat?.geometry?.coordinates;
        if (!Array.isArray(coords)) continue;
        next.push(
          new gmaps.Marker({
            position: toLatLng(coords),
            map,
            title: String(feat.properties?.label ?? "Demo camera"),
            icon: {
              path: gmaps.SymbolPath.CIRCLE,
              scale: 6,
              fillColor: "#222222",
              fillOpacity: 1,
              strokeColor: "#ffffff",
              strokeWeight: 2,
            },
            zIndex: 5,
          }),
        );
      }
    }

    if (showIncidents) {
      for (const feat of data.incidents.features) {
        const coords = feat?.geometry?.coordinates;
        if (!Array.isArray(coords)) continue;
        const isSelected = Boolean(feat.properties?.selected);
        const incidentId = feat.properties?.id as string | undefined;
        const marker = new gmaps.Marker({
          position: toLatLng(coords),
          map,
          title: String(feat.properties?.label ?? "Incident"),
          icon: {
            path: gmaps.SymbolPath.CIRCLE,
            scale: isSelected ? 11 : 7,
            fillColor: "#d64545",
            fillOpacity: 1,
            strokeColor: "#ffffff",
            strokeWeight: 2,
          },
          zIndex: isSelected ? 20 : 10,
        });
        if (incidentId) {
          marker.addListener("click", () => {
            onSelectRef.current?.(incidentId);
          });
        }
        next.push(marker);
      }
    }

    if (showDrone) {
      for (const feat of data.drone.features) {
        const coords = feat?.geometry?.coordinates;
        if (!Array.isArray(coords)) continue;
        next.push(
          new gmaps.Marker({
            position: toLatLng(coords),
            map,
            title: "SIMULATED DRONE",
            icon: {
              path: gmaps.SymbolPath.CIRCLE,
              scale: 8,
              fillColor: "#1f6feb",
              fillOpacity: 1,
              strokeColor: "#ffffff",
              strokeWeight: 2,
            },
            label: {
              text: "SIMULATED DRONE",
              color: "#1f4fb8",
              fontSize: "11px",
              fontWeight: "600",
            },
            zIndex: 30,
          }),
        );
      }
    }

    overlaysRef.current = next;
  }, [
    data,
    ready,
    layers?.incidents,
    layers?.cameras,
    layers?.density,
    layers?.route,
    layers?.drone,
    layers?.perimeter,
    onSelectRef,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && ready && selected && selected.location.latitude !== null && selected.location.longitude !== null && selected.geometry) {
      map.panTo(toLatLng(selected.geometry.coordinates));
      if ((map.getZoom() ?? 12) < 14) {
        map.setZoom(14);
      }
    }
  }, [selected?.id, selected?.geometry?.coordinates?.join(","), ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && ready && focusTarget) {
      map.panTo({ lat: focusTarget.latitude, lng: focusTarget.longitude });
      map.setZoom(focusTarget.zoom ?? 15);
    }
  }, [focusTarget?.latitude, focusTarget?.longitude, focusTarget?.zoom, ready]);

  return (
    <div className="map-wrap">
      <div
        ref={el}
        className="map"
        data-testid="map"
        data-map-engine="google"
        style={height !== undefined ? { height } : undefined}
      />
      <div className="map-overlay-controls map-overlay-controls--tr" role="group" aria-label="Google Map layers">
        <button
          type="button"
          className={`map-chip-btn ${trafficOn ? "active" : ""}`.trim()}
          onClick={() => setTrafficOn((v) => !v)}
          aria-pressed={trafficOn}
        >
          Traffic
        </button>
      </div>
    </div>
  );
}

function MapLibreCanvas({
  tileUrl,
  data,
  selected,
  layers,
  focusTarget,
  height,
  theme,
  onSelectRef,
  onCursorMoveRef,
}: EngineCanvasProps & { tileUrl: string }) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const [ready, setReady] = useState(false);
  const [baseStyle, setBaseStyle] = useState<"streets" | "satellite">("streets");

  useEffect(() => {
    if (!el.current) return;
    let map: MlMap;
    try {
      map = new maplibregl.Map({
        container: el.current,
        style: liveTileStyle(tileUrl || DEFAULT_STREET_TILE_URL, DEFAULT_SATELLITE_TILE_URL, baseStyle),
        center: [DEFAULT_CENTER.lng, DEFAULT_CENTER.lat],
        zoom: 12,
      });
      if (typeof map.addControl === "function") {
        map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
        map.addControl(new maplibregl.ScaleControl(), "bottom-left");
      }
    } catch {
      return;
    }
    mapRef.current = map;
    map.on("load", () => {
      addLayers(map);
      map.on("click", "incidents-circle", (e) => {
        const id = e.features?.[0]?.properties?.id;
        if (id) onSelectRef.current?.(id as string);
      });
      map.on("mousemove", (e) => {
        onCursorMoveRef.current?.({ latitude: e.lngLat.lat, longitude: e.lngLat.lng });
      });
      map.on("mouseout", () => {
        onCursorMoveRef.current?.(null);
      });
      setReady(true);
    });
    // Tile failure: hide only the failing tile layer so GeoJSON overlays stay usable.
    map.on("error", (e) => {
      const ev = e as { sourceId?: string; error?: { status?: number } };
      if (!ev.error) return;
      if (ev.sourceId === "tiles-streets" && map.getLayer("tiles-streets")) {
        map.setLayoutProperty("tiles-streets", "visibility", "none");
      } else if (ev.sourceId === "tiles-satellite" && map.getLayer("tiles-satellite")) {
        map.setLayoutProperty("tiles-satellite", "visibility", "none");
      }
    });
    return () => {
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tileUrl]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (map.getLayer("tiles-streets")) {
      map.setLayoutProperty("tiles-streets", "visibility", baseStyle === "streets" ? "visible" : "none");
    }
    if (map.getLayer("tiles-satellite")) {
      map.setLayoutProperty("tiles-satellite", "visibility", baseStyle === "satellite" ? "visible" : "none");
    }
  }, [baseStyle, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (SOURCES as readonly string[]).forEach((s) => {
      const src = map.getSource(s) as maplibregl.GeoJSONSource | undefined;
      src?.setData((data as Record<string, any>)[s]);
    });
  }, [data, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (map.getLayer("bg")) {
      map.setPaintProperty("bg", "background-color", theme === "dark" ? "#0f172a" : "#e6ebf1");
    }
  }, [theme, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (Object.keys(LAYER_GROUP_IDS) as (keyof MapLayerVisibility)[]).forEach((key) => {
      const visible = layers?.[key] ?? true;
      for (const layerId of LAYER_GROUP_IDS[key]) {
        if (map.getLayer(layerId)) {
          map.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");
        }
      }
    });
  }, [
    ready,
    layers?.incidents,
    layers?.cameras,
    layers?.density,
    layers?.route,
    layers?.drone,
    layers?.perimeter,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && ready && selected && selected.location.latitude !== null && selected.location.longitude !== null && selected.geometry) {
      map.easeTo({ center: selected.geometry.coordinates, zoom: Math.max(map.getZoom(), 14) });
    }
  }, [selected?.id, selected?.geometry?.coordinates?.join(","), ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && ready && focusTarget) {
      map.easeTo({ center: [focusTarget.longitude, focusTarget.latitude], zoom: focusTarget.zoom ?? 15 });
    }
  }, [focusTarget?.latitude, focusTarget?.longitude, focusTarget?.zoom, ready]);

  return (
    <div className="map-wrap">
      <div
        ref={el}
        className="map"
        data-testid="map"
        data-map-engine="maplibre"
        style={height !== undefined ? { height } : undefined}
      />
      <div className="map-overlay-controls" role="group" aria-label="Base map style">
        <button
          type="button"
          className={`map-chip-btn ${baseStyle === "streets" ? "active" : ""}`.trim()}
          onClick={() => setBaseStyle("streets")}
          aria-pressed={baseStyle === "streets"}
        >
          Map
        </button>
        <button
          type="button"
          className={`map-chip-btn ${baseStyle === "satellite" ? "active" : ""}`.trim()}
          onClick={() => setBaseStyle("satellite")}
          aria-pressed={baseStyle === "satellite"}
        >
          Satellite
        </button>
      </div>
    </div>
  );
}

export function MapView(props: MapViewProps) {
  const theme = useOptionalTheme()?.theme ?? "light";
  const effectiveApiKey = (props.googleMapsApiKey ?? ENV_GOOGLE_MAPS_API_KEY).trim();
  const effectiveTileUrl = (props.tileUrl ?? ENV_TILE_URL).trim();

  const [googleFailed, setGoogleFailed] = useState(false);

  useEffect(() => {
    setGoogleFailed(false);
  }, [effectiveApiKey]);

  const data = useMemo(
    () => buildMapData(props),
    [props.incidents, props.selected, props.cameras, props.estimates, props.telemetry, props.perimeters],
  );

  const onSelectRef = useRef(props.onSelect);
  onSelectRef.current = props.onSelect;
  const onCursorMoveRef = useRef(props.onCursorMove);
  onCursorMoveRef.current = props.onCursorMove;

  const useGoogle = Boolean(effectiveApiKey) && !googleFailed;

  if (useGoogle) {
    return (
      <GoogleMapCanvas
        key={`google-${effectiveApiKey}`}
        apiKey={effectiveApiKey}
        data={data}
        selected={props.selected}
        layers={props.layers}
        focusTarget={props.focusTarget}
        height={props.height}
        theme={theme}
        onSelectRef={onSelectRef}
        onCursorMoveRef={onCursorMoveRef}
        onFallback={() => setGoogleFailed(true)}
      />
    );
  }

  return (
    <MapLibreCanvas
      key="maplibre"
      tileUrl={effectiveTileUrl}
      data={data}
      selected={props.selected}
      layers={props.layers}
      focusTarget={props.focusTarget}
      height={props.height}
      theme={theme}
      onSelectRef={onSelectRef}
      onCursorMoveRef={onCursorMoveRef}
    />
  );
}
