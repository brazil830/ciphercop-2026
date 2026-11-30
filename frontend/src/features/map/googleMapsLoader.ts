export interface GoogleLatLngLiteral {
  lat: number;
  lng: number;
}

export interface GoogleLatLng {
  lat(): number;
  lng(): number;
}

export interface GoogleMapMouseEvent {
  latLng?: GoogleLatLng | null;
}

export interface GoogleMapsEventListener {
  remove(): void;
}

export interface GoogleMapTypeStyle {
  featureType?: string;
  elementType?: string;
  stylers: Array<Record<string, unknown>>;
}

export interface GoogleMapOptions {
  center: GoogleLatLngLiteral;
  zoom: number;
  mapTypeId?: string;
  mapTypeControl?: boolean;
  streetViewControl?: boolean;
  fullscreenControl?: boolean;
  zoomControl?: boolean;
  scaleControl?: boolean;
  styles?: GoogleMapTypeStyle[] | null;
}

export interface GoogleSymbol {
  path: number | string;
  scale?: number;
  fillColor?: string;
  fillOpacity?: number;
  strokeColor?: string;
  strokeWeight?: number;
  strokeOpacity?: number;
}

export interface GoogleIconSequence {
  icon: GoogleSymbol;
  offset?: string;
  repeat?: string;
}

export interface GoogleMarkerLabel {
  text: string;
  color?: string;
  fontSize?: string;
  fontWeight?: string;
}

export interface GoogleMarkerOptions {
  position: GoogleLatLngLiteral;
  map?: GoogleMapInstance | null;
  title?: string;
  icon?: GoogleSymbol;
  label?: string | GoogleMarkerLabel;
  zIndex?: number;
  visible?: boolean;
  clickable?: boolean;
}

export interface GooglePolygonOptions {
  paths: GoogleLatLngLiteral[] | GoogleLatLngLiteral[][];
  map?: GoogleMapInstance | null;
  fillColor?: string;
  fillOpacity?: number;
  strokeColor?: string;
  strokeOpacity?: number;
  strokeWeight?: number;
  visible?: boolean;
  clickable?: boolean;
  zIndex?: number;
}

export interface GooglePolylineOptions {
  path: GoogleLatLngLiteral[];
  map?: GoogleMapInstance | null;
  strokeColor?: string;
  strokeOpacity?: number;
  strokeWeight?: number;
  icons?: GoogleIconSequence[];
  visible?: boolean;
  clickable?: boolean;
  zIndex?: number;
}

export interface GoogleMapInstance {
  panTo(latLng: GoogleLatLngLiteral): void;
  setZoom(zoom: number): void;
  getZoom(): number | undefined;
  setOptions(options: Partial<GoogleMapOptions>): void;
  addListener(eventName: string, handler: (event: GoogleMapMouseEvent) => void): GoogleMapsEventListener;
}

export interface GoogleOverlayInstance {
  setMap(map: GoogleMapInstance | null): void;
}

export interface GoogleMarkerInstance extends GoogleOverlayInstance {
  addListener(eventName: string, handler: () => void): GoogleMapsEventListener;
}

export interface GooglePolygonInstance extends GoogleOverlayInstance {}

export interface GooglePolylineInstance extends GoogleOverlayInstance {}

export interface GoogleTrafficLayerInstance extends GoogleOverlayInstance {}

export interface GoogleMapsNamespace {
  Map: new (container: HTMLElement, options: GoogleMapOptions) => GoogleMapInstance;
  Marker: new (options: GoogleMarkerOptions) => GoogleMarkerInstance;
  Polygon: new (options: GooglePolygonOptions) => GooglePolygonInstance;
  Polyline: new (options: GooglePolylineOptions) => GooglePolylineInstance;
  TrafficLayer: new () => GoogleTrafficLayerInstance;
  SymbolPath: {
    CIRCLE: number;
  };
  event: {
    clearInstanceListeners(instance: object): void;
  };
  importLibrary?: (name: string) => Promise<unknown>;
}

declare global {
  interface Window {
    google?: {
      maps?: GoogleMapsNamespace;
    };
    gm_authFailure?: () => void;
    __ciphercopGoogleMapsReady?: () => void;
  }
}

const SCRIPT_ID = "ciphercop-google-maps-script";
const LOAD_TIMEOUT_MS = 15_000;

let cachedPromise: Promise<GoogleMapsNamespace> | null = null;
let cachedApiKey: string | null = null;

const authFailureListeners = new Set<() => void>();
let originalAuthFailure: (() => void) | undefined;
let authFailureInstalled = false;

function ensureAuthFailureHook(): void {
  if (typeof window === "undefined" || authFailureInstalled) return;
  originalAuthFailure = window.gm_authFailure;
  window.gm_authFailure = () => {
    originalAuthFailure?.();
    for (const listener of Array.from(authFailureListeners)) {
      listener();
    }
  };
  authFailureInstalled = true;
}

/**
 * Subscribe to Google Maps authentication/billing failures (`window.gm_authFailure`).
 * Returns an unsubscribe callback.
 */
export function subscribeGoogleMapsAuthFailure(listener: () => void): () => void {
  ensureAuthFailureHook();
  authFailureListeners.add(listener);
  return () => {
    authFailureListeners.delete(listener);
  };
}

/**
 * Dynamically loads the official Google Maps JavaScript API for the given API key.
 * Deduplicates concurrent requests for the same key and resets on load failure/timeout.
 */
export function loadGoogleMaps(apiKey: string): Promise<GoogleMapsNamespace> {
  const key = apiKey.trim();
  if (!key) {
    return Promise.reject(new Error("Missing Google Maps API key"));
  }
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(new Error("Google Maps requires a browser environment"));
  }
  if (window.google?.maps?.Map) {
    return Promise.resolve(window.google.maps);
  }
  if (cachedPromise && cachedApiKey === key) {
    return cachedPromise;
  }

  cachedApiKey = key;
  cachedPromise = new Promise<GoogleMapsNamespace>((resolve, reject) => {
    let settled = false;
    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (cachedApiKey === key) {
        cachedPromise = null;
        cachedApiKey = null;
      }
      reject(err);
    };
    const finishResolve = (maps: GoogleMapsNamespace) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(maps);
    };

    const timer = window.setTimeout(() => {
      finishReject(new Error("Timed out loading Google Maps JavaScript API"));
    }, LOAD_TIMEOUT_MS);

    window.__ciphercopGoogleMapsReady = async () => {
      try {
        const maps = window.google?.maps;
        if (maps?.importLibrary && !maps.Map) {
          await maps.importLibrary("maps");
        }
        if (window.google?.maps?.Map) {
          finishResolve(window.google.maps);
        } else {
          finishReject(new Error("Google Maps loaded without Map constructor"));
        }
      } catch (err) {
        finishReject(err instanceof Error ? err : new Error("Failed to initialize Google Maps library"));
      }
    };

    const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      existing.remove();
    }

    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.async = true;
    script.defer = true;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&callback=__ciphercopGoogleMapsReady`;
    script.onerror = () => {
      finishReject(new Error("Failed to load Google Maps JavaScript API script"));
    };
    document.head.appendChild(script);
  });

  return cachedPromise;
}

/** Resets cached loader state for unit tests. */
export function resetGoogleMapsLoaderForTests(): void {
  cachedPromise = null;
  cachedApiKey = null;
  authFailureListeners.clear();
  if (typeof window !== "undefined") {
    delete window.__ciphercopGoogleMapsReady;
    if (authFailureInstalled) {
      window.gm_authFailure = originalAuthFailure;
      originalAuthFailure = undefined;
      authFailureInstalled = false;
    }
  }
}
