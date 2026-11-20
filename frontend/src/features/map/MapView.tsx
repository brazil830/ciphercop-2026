import maplibregl, { Map as MlMap, StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { useOptionalTheme } from "../../app/providers/ThemeProvider";
import { buildMapData, MapInput } from "./mapData";

const TILE_URL = (import.meta.env?.VITE_TILE_URL as string | undefined) || "";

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

/** Local blank style: works with no network. Raster tiles are added only when VITE_TILE_URL is set. */
export function blankStyle(): StyleSpecification {
  return { version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": "#e6ebf1" } }] };
}

function tileStyle(url: string): StyleSpecification {
  return {
    version: 8,
    sources: { tiles: { type: "raster", tiles: [url], tileSize: 256, attribution: "Map tiles: configured provider" } },
    layers: [{ id: "bg", type: "background", paint: { "background-color": "#e6ebf1" } }, { id: "tiles", type: "raster", source: "tiles" }],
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

function addLayers(map: MlMap) {
  SOURCES.forEach((s) => map.addSource(s, { type: "geojson", data: EMPTY }));
  map.addLayer({ id: "density-fill", type: "fill", source: "density", paint: { "fill-color": ["match", ["get", "level"], "high", "#d64545", "medium", "#e8a33d", "low", "#4aa56b", "#8892a0"], "fill-opacity": 0.35 } });
  map.addLayer({ id: "perimeter-fill", type: "fill", source: "perimeter", paint: { "fill-color": "#6b4fd8", "fill-opacity": 0.18 } });
  map.addLayer({ id: "perimeter-line", type: "line", source: "perimeter", paint: { "line-color": "#6b4fd8", "line-width": 2, "line-dasharray": [2, 2] } });
  map.addLayer({ id: "route-line", type: "line", source: "route", paint: { "line-color": "#1f6feb", "line-width": 3, "line-dasharray": [1, 1] } });
  map.addLayer({ id: "cameras-circle", type: "circle", source: "cameras", paint: { "circle-radius": 6, "circle-color": "#222", "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
  map.addLayer({ id: "incidents-circle", type: "circle", source: "incidents", paint: { "circle-radius": ["case", ["get", "selected"], 11, 7], "circle-color": "#d64545", "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
  map.addLayer({ id: "drone-circle", type: "circle", source: "drone", paint: { "circle-radius": 8, "circle-color": "#1f6feb", "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
  map.addLayer({ id: "drone-label", type: "symbol", source: "drone", layout: { "text-field": "SIMULATED DRONE", "text-size": 11, "text-offset": [0, 1.4] }, paint: { "text-color": "#1f4fb8" } });
}

export function MapView(
  props: MapInput & {
    onSelect?: (id: string) => void;
    layers?: MapLayerVisibility;
    focusTarget?: MapFocusTarget | null;
    onCursorMove?: (coords: { latitude: number; longitude: number } | null) => void;
    height?: number | string;
  },
) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const theme = useOptionalTheme()?.theme ?? "light";
  const [ready, setReady] = useState(false);
  const [offline, setOffline] = useState(!TILE_URL);
  const data = useMemo(
    () => buildMapData(props),
    [props.incidents, props.selected, props.cameras, props.estimates, props.telemetry, props.perimeters],
  );
  const onSelectRef = useRef(props.onSelect);
  onSelectRef.current = props.onSelect;
  const onCursorMoveRef = useRef(props.onCursorMove);
  onCursorMoveRef.current = props.onCursorMove;

  useEffect(() => {
    if (!el.current) return;
    let map: MlMap;
    try {
      map = new maplibregl.Map({ container: el.current, style: TILE_URL ? tileStyle(TILE_URL) : blankStyle(), center: [80.2707, 13.0827], zoom: 12 });
    } catch {
      setOffline(true);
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
    // Tile failure: fall back to the local blank style so overlays stay usable.
    map.on("error", (e) => {
      const err = (e as { error?: { status?: number } }).error;
      if (TILE_URL && err && !offline && map.getLayer("tiles")) {
        map.setLayoutProperty("tiles", "visibility", "none");
        setOffline(true);
      }
    });
    return () => {
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    const vis = props.layers;
    (Object.keys(LAYER_GROUP_IDS) as (keyof MapLayerVisibility)[]).forEach((key) => {
      const visible = vis?.[key] ?? true;
      for (const layerId of LAYER_GROUP_IDS[key]) {
        if (map.getLayer(layerId)) {
          map.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");
        }
      }
    });
  }, [
    ready,
    props.layers?.incidents,
    props.layers?.cameras,
    props.layers?.density,
    props.layers?.route,
    props.layers?.drone,
    props.layers?.perimeter,
  ]);

  useEffect(() => {
    const sel = props.selected;
    const map = mapRef.current;
    if (map && ready && sel && sel.location.latitude !== null && sel.location.longitude !== null && sel.geometry) {
      map.easeTo({ center: sel.geometry.coordinates, zoom: Math.max(map.getZoom(), 14) });
    }
  }, [props.selected?.id, props.selected?.geometry?.coordinates?.join(","), ready]);

  useEffect(() => {
    const map = mapRef.current;
    const target = props.focusTarget;
    if (map && ready && target) {
      map.easeTo({ center: [target.longitude, target.latitude], zoom: target.zoom ?? 15 });
    }
  }, [props.focusTarget?.latitude, props.focusTarget?.longitude, props.focusTarget?.zoom, ready]);

  return (
    <div className="map-wrap">
      <div
        ref={el}
        className="map"
        data-testid="map"
        style={props.height !== undefined ? { height: props.height } : undefined}
      />
      <div className="map-legend">
        {offline && <span>Offline/local base map. </span>}
        Red pin: resolved incident · black: demo camera · coloured hex: density cell · blue line/dot: SIMULATED drone · purple dashed: suggested perimeter (for officer review). Unresolved incidents are not pinned.
      </div>
    </div>
  );
}
