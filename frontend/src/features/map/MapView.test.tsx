import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DensityEstimate, Incident, TelemetryPoint } from "../../types";
import { resetGoogleMapsLoaderForTests } from "./googleMapsLoader";

const maplibreState = vi.hoisted(() => {
  const instances: any[] = [];
  return { instances };
});

vi.mock("maplibre-gl", () => {
  class MockMap {
    options: any;
    handlers = new Map<string, Array<(e?: any) => void>>();
    sources = new Map<string, { setData: ReturnType<typeof vi.fn> }>();
    layers = new Map<string, { layout: Record<string, unknown>; paint: Record<string, unknown> }>();
    addControl = vi.fn();
    easeTo = vi.fn();
    getZoom = vi.fn(() => 12);
    remove = vi.fn();

    constructor(options: any) {
      this.options = options;
      if (options?.style?.layers) {
        for (const l of options.style.layers) {
          this.layers.set(l.id, { layout: { ...(l.layout ?? {}) }, paint: { ...(l.paint ?? {}) } });
        }
      }
      maplibreState.instances.push(this);
      queueMicrotask(() => {
        for (const cb of this.handlers.get("load") ?? []) {
          cb({});
        }
      });
    }

    on(event: string, layerOrCb: any, maybeCb?: any) {
      const cb = typeof layerOrCb === "function" ? layerOrCb : maybeCb;
      if (!cb) return;
      const list = this.handlers.get(event) ?? [];
      list.push(cb);
      this.handlers.set(event, list);
    }

    addSource(id: string) {
      this.sources.set(id, { setData: vi.fn() });
    }

    getSource(id: string) {
      return this.sources.get(id);
    }

    addLayer(layer: { id: string; layout?: Record<string, unknown>; paint?: Record<string, unknown> }) {
      this.layers.set(layer.id, { layout: { ...(layer.layout ?? {}) }, paint: { ...(layer.paint ?? {}) } });
    }

    getLayer(id: string) {
      return this.layers.get(id);
    }

    setLayoutProperty = vi.fn((id: string, prop: string, val: unknown) => {
      const l = this.layers.get(id);
      if (l) l.layout[prop] = val;
    });

    setPaintProperty = vi.fn((id: string, prop: string, val: unknown) => {
      const l = this.layers.get(id);
      if (l) l.paint[prop] = val;
    });
  }

  class MockControl {}

  return {
    default: {
      Map: MockMap,
      NavigationControl: MockControl,
      ScaleControl: MockControl,
    },
    Map: MockMap,
  };
});

import { DEFAULT_STREET_TILE_URL, MapView } from "./MapView";

const SAMPLE_INCIDENT: Incident = {
  id: "inc-1",
  status: "ready_for_dispatch",
  scenario: "crowd",
  reported_location: "Central Station",
  location: { latitude: 13.0827, longitude: 80.2707, resolution_status: "resolved", source: "walkie_talkie" },
  geometry: { type: "Point", coordinates: [80.2707, 13.0827] },
  h3_cell: "89618928133ffff",
  created_at: "2026-11-20T10:00:00Z",
  updated_at: "2026-11-20T10:05:00Z",
};

const SAMPLE_CAMERAS = [{ id: "cam-1", label: "Gate Cam", latitude: 13.085, longitude: 80.275 }];
const SAMPLE_DENSITY: DensityEstimate[] = [
  {
    id: "est-1",
    h3_cell: "89618928133ffff",
    people_count_estimate: 25,
    density_level: "medium",
    source: "cctv",
    confidence: 0.9,
    is_simulated: false,
    observed_at: "2026-11-20T10:01:00Z",
    model_name: "yolov8n",
    input_id: "in-1",
    preferred: true,
  },
];
const SAMPLE_TELEMETRY: TelemetryPoint[] = [
  {
    id: "tel-1",
    dispatch_id: "d-1",
    latitude: 13.081,
    longitude: 80.269,
    geometry: { type: "Point", coordinates: [80.269, 13.081] },
    altitude_m: 45,
    heading_deg: 90,
    speed_mps: 12,
    status: "en_route",
    recorded_at: "2026-11-20T10:02:00Z",
    is_simulated: true,
    model_name: "sim-3d",
  },
  {
    id: "tel-2",
    dispatch_id: "d-1",
    latitude: 13.0827,
    longitude: 80.2707,
    geometry: { type: "Point", coordinates: [80.2707, 13.0827] },
    altitude_m: 45,
    heading_deg: 90,
    speed_mps: 10,
    status: "on_station",
    recorded_at: "2026-11-20T10:03:00Z",
    is_simulated: true,
    model_name: "sim-3d",
  },
];
const SAMPLE_PERIMETERS = [
  {
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [80.27, 13.082],
          [80.271, 13.082],
          [80.271, 13.083],
          [80.27, 13.083],
          [80.27, 13.082],
        ],
      ],
    },
    properties: {},
  },
];

function createGoogleMapsMock() {
  const createdMaps: any[] = [];
  const createdMarkers: any[] = [];
  const createdPolygons: any[] = [];
  const createdPolylines: any[] = [];
  const trafficInstances: any[] = [];

  class MockGMap {
    options: any;
    panTo = vi.fn();
    setZoom = vi.fn();
    getZoom = vi.fn(() => 12);
    setOptions = vi.fn();
    addListener = vi.fn(() => ({ remove: vi.fn() }));
    constructor(_el: HTMLElement, options: any) {
      this.options = options;
      createdMaps.push(this);
    }
  }

  class MockMarker {
    options: any;
    listeners = new Map<string, () => void>();
    setMap = vi.fn();
    addListener = vi.fn((ev: string, cb: () => void) => {
      this.listeners.set(ev, cb);
      return { remove: vi.fn() };
    });
    constructor(options: any) {
      this.options = options;
      createdMarkers.push(this);
    }
  }

  class MockPolygon {
    options: any;
    setMap = vi.fn();
    constructor(options: any) {
      this.options = options;
      createdPolygons.push(this);
    }
  }

  class MockPolyline {
    options: any;
    setMap = vi.fn();
    constructor(options: any) {
      this.options = options;
      createdPolylines.push(this);
    }
  }

  class MockTrafficLayer {
    setMap = vi.fn();
    constructor() {
      trafficInstances.push(this);
    }
  }

  const namespace = {
    Map: MockGMap,
    Marker: MockMarker,
    Polygon: MockPolygon,
    Polyline: MockPolyline,
    TrafficLayer: MockTrafficLayer,
    SymbolPath: { CIRCLE: 0 },
    event: { clearInstanceListeners: vi.fn() },
  };

  return {
    namespace,
    createdMaps,
    createdMarkers,
    createdPolygons,
    createdPolylines,
    trafficInstances,
  };
}

beforeEach(() => {
  maplibreState.instances.length = 0;
  resetGoogleMapsLoaderForTests();
  delete window.google;
  document.getElementById("ciphercop-google-maps-script")?.remove();
});

afterEach(() => {
  resetGoogleMapsLoaderForTests();
  delete window.google;
  document.getElementById("ciphercop-google-maps-script")?.remove();
  vi.restoreAllMocks();
});

describe("MapView", () => {
  it("renders live OpenStreetMap/Satellite MapLibre fallback without bottom legend wording when no Google API key is set", async () => {
    const { container } = render(
      <MapView
        googleMapsApiKey=""
        incidents={[SAMPLE_INCIDENT]}
        selected={SAMPLE_INCIDENT}
        cameras={SAMPLE_CAMERAS}
        estimates={SAMPLE_DENSITY}
        telemetry={SAMPLE_TELEMETRY}
        perimeters={SAMPLE_PERIMETERS}
      />,
    );

    const mapEl = screen.getByTestId("map");
    expect(mapEl).toHaveAttribute("data-map-engine", "maplibre");
    expect(container.querySelector(".map-legend")).toBeNull();
    expect(screen.queryByText(/Offline\/local base map/i)).toBeNull();
    expect(screen.queryByText(/Red pin: resolved incident/i)).toBeNull();
    expect(screen.queryByText(/Unresolved incidents are not pinned/i)).toBeNull();

    expect(maplibreState.instances).toHaveLength(1);
    const mlMap = maplibreState.instances[0];
    expect(mlMap.options.style.sources["tiles-streets"].tiles).toEqual([DEFAULT_STREET_TILE_URL]);
    expect(mlMap.options.style.sources["tiles-satellite"].tiles[0]).toContain("arcgisonline.com");

    await waitFor(() => {
      expect(mlMap.getSource("incidents")?.setData).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole("button", { name: "Satellite" }));
    expect(mlMap.setLayoutProperty).toHaveBeenCalledWith("tiles-streets", "visibility", "none");
    expect(mlMap.setLayoutProperty).toHaveBeenCalledWith("tiles-satellite", "visibility", "visible");
  });

  it("mounts official Google Maps with overlays, layer visibility, selection callback, and Traffic toggle", async () => {
    const gmMock = createGoogleMapsMock();
    window.google = { maps: gmMock.namespace };
    const onSelect = vi.fn();

    const { rerender } = render(
      <MapView
        googleMapsApiKey="test-gmaps-key"
        incidents={[SAMPLE_INCIDENT]}
        selected={null}
        cameras={SAMPLE_CAMERAS}
        estimates={SAMPLE_DENSITY}
        telemetry={SAMPLE_TELEMETRY}
        perimeters={SAMPLE_PERIMETERS}
        onSelect={onSelect}
      />,
    );

    await waitFor(() => {
      expect(gmMock.createdMaps).toHaveLength(1);
    });
    expect(screen.getByTestId("map")).toHaveAttribute("data-map-engine", "google");
    expect(screen.queryByText(/Offline\/local base map/i)).toBeNull();

    // 1 camera + 1 incident + 1 drone = 3 markers
    expect(gmMock.createdMarkers).toHaveLength(3);
    // 1 density hex + 1 perimeter fill = 2 polygons
    expect(gmMock.createdPolygons).toHaveLength(2);
    // 1 perimeter dashed outline + 1 drone route = 2 polylines
    expect(gmMock.createdPolylines).toHaveLength(2);

    const incidentMarker = gmMock.createdMarkers.find((m) => m.options.title === "Central Station");
    expect(incidentMarker).toBeDefined();
    incidentMarker.listeners.get("click")?.();
    expect(onSelect).toHaveBeenCalledWith("inc-1");

    const trafficBtn = screen.getByRole("button", { name: "Traffic" });
    fireEvent.click(trafficBtn);
    expect(gmMock.trafficInstances).toHaveLength(1);
    expect(gmMock.trafficInstances[0].setMap).toHaveBeenCalledWith(gmMock.createdMaps[0]);

    fireEvent.click(trafficBtn);
    expect(gmMock.trafficInstances[0].setMap).toHaveBeenCalledWith(null);

    rerender(
      <MapView
        googleMapsApiKey="test-gmaps-key"
        incidents={[SAMPLE_INCIDENT]}
        selected={null}
        cameras={SAMPLE_CAMERAS}
        estimates={SAMPLE_DENSITY}
        telemetry={SAMPLE_TELEMETRY}
        perimeters={SAMPLE_PERIMETERS}
        layers={{ incidents: false, cameras: false, density: false, route: false, drone: false, perimeter: false }}
        onSelect={onSelect}
      />,
    );

    // Previous overlays cleared and none re-added when all layers are hidden
    expect(gmMock.createdMarkers).toHaveLength(3);
    expect(gmMock.createdMarkers.every((m) => m.setMap.mock.calls.some((c: any[]) => c[0] === null))).toBe(true);
  });

  it("falls back automatically to live MapLibre map if Google Maps fires gm_authFailure", async () => {
    const gmMock = createGoogleMapsMock();
    window.google = { maps: gmMock.namespace };

    render(
      <MapView
        googleMapsApiKey="bad-key"
        incidents={[SAMPLE_INCIDENT]}
        selected={null}
        cameras={[]}
        estimates={[]}
        telemetry={[]}
        perimeters={[]}
      />,
    );

    await waitFor(() => {
      expect(gmMock.createdMaps).toHaveLength(1);
    });
    expect(screen.getByTestId("map")).toHaveAttribute("data-map-engine", "google");

    act(() => {
      window.gm_authFailure?.();
    });

    await waitFor(() => {
      expect(screen.getByTestId("map")).toHaveAttribute("data-map-engine", "maplibre");
    });
    expect(maplibreState.instances).toHaveLength(1);
  });
});
