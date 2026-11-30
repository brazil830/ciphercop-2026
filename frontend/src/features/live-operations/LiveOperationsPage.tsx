import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { RefreshCw } from "lucide-react";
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
  SimulatedBanner,
  Skeleton,
  StatusBadge,
} from "../../components/Common";
import { ConfirmDialog } from "../../components/feedback/ConfirmDialog";
import { PageHeader } from "../../components/navigation/PageHeader";
import { PERMISSIONS } from "../../constants/permissions";
import { useFetch } from "../../hooks/useFetch";
import type { Dispatch } from "../../types";
import { fmtCoord, fmtTime } from "../../utils/format";
import { Flight3D } from "../drone/Flight3D";
import { MapView } from "../map/MapView";
import { ACTIVE_DISPATCH_STATUSES, SIM_FLIGHT_LIMITS } from "../missions/missionUtils";

const MAX_CANDIDATE_INCIDENTS = 12;
const STALE_TELEMETRY_MS = 10_000;

export function LiveOperationsPage() {
  const { user } = useAuth();
  const { wsState, subscribe, onReconnectSubscribe } = useRealtime();
  const navigate = useNavigate();

  const [refreshTick, setRefreshTick] = useState(0);
  const [dispatchTick, setDispatchTick] = useState(0);
  const [telemetryTick, setTelemetryTick] = useState(0);
  const [densityTick, setDensityTick] = useState(0);
  const [reportsTick, setReportsTick] = useState(0);
  const [selectedDispatchId, setSelectedDispatchId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Dispatch | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [actionError, setActionError] = useState<Error | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const canDispatch = can(user, PERMISSIONS.DISPATCH_INITIATE);
  const canViewReports = can(user, PERMISSIONS.REPORT_VIEW);

  const reloadAll = useCallback(() => {
    setRefreshTick((k) => k + 1);
    setDispatchTick((k) => k + 1);
    setTelemetryTick((k) => k + 1);
    setDensityTick((k) => k + 1);
    setReportsTick((k) => k + 1);
    setNowMs(Date.now());
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const unsub = subscribe("*", (ev) => {
      switch (ev.event_type) {
        case "drone.telemetry_updated":
          setTelemetryTick((k) => k + 1);
          setNowMs(Date.now());
          break;
        case "dispatch.requested":
        case "dispatch.status_changed":
          setDispatchTick((k) => k + 1);
          setTelemetryTick((k) => k + 1);
          break;
        case "density.updated":
          setDensityTick((k) => k + 1);
          break;
        case "report.created":
          setReportsTick((k) => k + 1);
          break;
        default:
          if (ev.event_type.startsWith("incident.")) {
            setRefreshTick((k) => k + 1);
          }
      }
    });
    const unsubReconnect = onReconnectSubscribe(reloadAll);
    return () => {
      unsub();
      unsubReconnect();
    };
  }, [subscribe, onReconnectSubscribe, reloadAll]);

  const incidentsFetch = useFetch(() => api.incidents({ limit: 100 }), [refreshTick]);
  const incidents = incidentsFetch.data?.items ?? [];

  const candidateKey = useMemo(() => {
    const dispatched = incidents.filter((i) => i.status === "dispatched");
    const others = incidents.filter((i) => i.status !== "dispatched");
    return [...dispatched, ...others]
      .slice(0, MAX_CANDIDATE_INCIDENTS)
      .map((i) => i.id)
      .join(",");
  }, [incidents]);

  const [dispatches, setDispatches] = useState<Dispatch[]>([]);
  const [loadingDispatches, setLoadingDispatches] = useState(false);

  useEffect(() => {
    const ids = candidateKey ? candidateKey.split(",") : [];
    if (ids.length === 0) {
      setDispatches([]);
      setLoadingDispatches(false);
      return;
    }
    let alive = true;
    setLoadingDispatches(true);
    Promise.allSettled(ids.map((id) => api.dispatches(id)))
      .then((results) => {
        if (!alive) return;
        const seen = new Set<string>();
        const collected: Dispatch[] = [];
        for (const r of results) {
          if (r.status === "fulfilled") {
            for (const d of r.value.dispatches) {
              if (!seen.has(d.dispatch_id)) {
                seen.add(d.dispatch_id);
                collected.push(d);
              }
            }
          }
        }
        collected.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
        setDispatches(collected);
      })
      .finally(() => {
        if (alive) setLoadingDispatches(false);
      });
    return () => {
      alive = false;
    };
  }, [candidateKey, dispatchTick]);

  const focusedDispatch = useMemo(() => {
    if (selectedDispatchId) {
      const explicit = dispatches.find((d) => d.dispatch_id === selectedDispatchId);
      if (explicit) return explicit;
    }
    return dispatches.find((d) => ACTIVE_DISPATCH_STATUSES.has(d.status)) ?? dispatches[0] ?? null;
  }, [dispatches, selectedDispatchId]);

  const focusedIncident = useMemo(() => {
    if (!focusedDispatch) return incidents[0] ?? null;
    return incidents.find((i) => i.id === focusedDispatch.incident_id) ?? incidents[0] ?? null;
  }, [incidents, focusedDispatch]);

  const telemetryFetch = useFetch(
    () => (focusedDispatch ? api.telemetry(focusedDispatch.dispatch_id) : Promise.resolve(null)),
    [focusedDispatch?.dispatch_id, focusedDispatch?.status, telemetryTick],
  );
  const densityFetch = useFetch(
    () => (focusedIncident ? api.density(focusedIncident.id) : Promise.resolve(null)),
    [focusedIncident?.id, densityTick],
  );
  const reportsFetch = useFetch(
    () => (focusedIncident && canViewReports ? api.reports(focusedIncident.id) : Promise.resolve(null)),
    [focusedIncident?.id, canViewReports, reportsTick],
  );

  const telemetry = telemetryFetch.data?.telemetry ?? [];
  const latest = telemetry.length > 0 ? telemetry[telemetry.length - 1] : null;
  const isActive = Boolean(focusedDispatch && ACTIVE_DISPATCH_STATUSES.has(focusedDispatch.status));
  useEffect(() => {
    if (!isActive) return;
    const id = window.setInterval(() => {
      setTelemetryTick((k) => k + 1);
      setDispatchTick((k) => k + 1);
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [isActive]);
  const ageMs = latest?.recorded_at ? nowMs - Date.parse(latest.recorded_at) : null;
  const isStale = Boolean(isActive && ageMs !== null && !Number.isNaN(ageMs) && ageMs > STALE_TELEMETRY_MS);

  const droneFeedEstimate = (densityFetch.data?.estimates ?? []).find((e) => e.source === "drone_feed") ?? null;
  const perimeters = (reportsFetch.data?.reports ?? []).flatMap((r) => r.annotations ?? []);

  const confirmCancel = async () => {
    if (!cancelTarget) return;
    setCancelBusy(true);
    setActionError(null);
    try {
      await api.cancelDispatch(cancelTarget.dispatch_id);
      setCancelTarget(null);
      reloadAll();
    } catch (err) {
      setActionError(err as Error);
      setCancelTarget(null);
    } finally {
      setCancelBusy(false);
    }
  };

  return (
    <div className="ops-page">
      <PageHeader
        title="Live Operations"
        subtitle="Real-time simulated flight telemetry, 3D trajectory monitoring, pose camera analysis, and mission interlocks."
        badge={
          <div className="row" style={{ margin: 0 }}>
            <SimulatedBadge label="SIMULATED FLIGHT ENGINE" />
            <AvailabilityBadge availability="hardware_pending" />
            <Badge tone={wsState === "open" ? "ok" : "warn"}>WS: {wsState}</Badge>
          </div>
        }
        actions={
          <div className="row" style={{ margin: 0 }}>
            <button type="button" className="btn-secondary btn-sm" onClick={() => navigate("/missions")}>
              Mission Wizard
            </button>
            <button type="button" className="btn-secondary btn-sm" onClick={reloadAll} aria-label="Refresh live operations">
              <RefreshCw size={13} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      <ErrorBanner error={incidentsFetch.error ?? telemetryFetch.error ?? actionError} onRetry={reloadAll} />

      {isStale && ageMs !== null && (
        <div className="banner banner-warn" role="alert" data-testid="live-stale-banner">
          <strong>STALE TELEMETRY ({Math.round(ageMs / 1000)}s)</strong>: No simulated telemetry packet received for over 10 seconds on active mission{" "}
          <code>{focusedDispatch?.dispatch_id.slice(0, 8)}</code>.
        </div>
      )}

      <div className="ops-live-grid">
        <Panel
          title="Live Operational Map"
          badge={<SimulatedBadge label="SIMULATED ROUTE" />}
          actions={
            dispatches.length > 0 && (
              <select
                aria-label="Focused dispatch"
                value={focusedDispatch?.dispatch_id ?? ""}
                onChange={(e) => setSelectedDispatchId(e.target.value)}
              >
                {dispatches.map((d) => (
                  <option key={d.dispatch_id} value={d.dispatch_id}>
                    {d.dispatch_id.slice(0, 8)} · {d.status.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            )
          }
        >
          <div className="ops-map-stage">
            <MapView
              incidents={incidents}
              selected={focusedIncident}
              cameras={[]}
              estimates={densityFetch.data?.estimates ?? []}
              telemetry={telemetry}
              perimeters={perimeters}
              height={460}
              onSelect={(id) => navigate(`/incidents?selected=${encodeURIComponent(id)}`)}
            />
            <div className="ops-map-coordbar">
              <span>
                Target:{" "}
                <strong className="mono">
                  {focusedDispatch
                    ? fmtCoord(focusedDispatch.target.latitude, focusedDispatch.target.longitude)
                    : "No active sortie"}
                </strong>
              </span>
              <span>
                Status:{" "}
                {focusedDispatch ? <StatusBadge status={focusedDispatch.status} /> : <span className="muted">Standby</span>}
              </span>
              {focusedIncident && (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => navigate(`/incidents?selected=${encodeURIComponent(focusedIncident.id)}`)}
                >
                  Open Incident {focusedIncident.id.slice(0, 8)}
                </button>
              )}
            </div>
          </div>
        </Panel>

        <div className="ops-page" style={{ gap: "var(--s-3)" }}>
          <Panel
            title="Live Telemetry & 3D Flight Path"
            badge={focusedDispatch ? <StatusBadge status={focusedDispatch.status} /> : <SimulatedBadge label="STANDBY" />}
          >
            {incidentsFetch.loading && !incidentsFetch.data ? (
              <Skeleton lines={4} />
            ) : !focusedDispatch ? (
              <EmptyState
                icon="control"
                title={loadingDispatches ? "Loading dispatches..." : "No active or recent simulated mission"}
                hint="Launch a simulated sortie from Mission Management or Control Room."
                action={{ label: "Open Missions", onClick: () => navigate("/missions") }}
              />
            ) : (
              <>
                <div className="ops-spec-grid" data-testid="live-telemetry-grid">
                  <div className="ops-spec-card">
                    <span>Altitude</span>
                    <strong>{latest?.altitude_m != null ? `${latest.altitude_m.toFixed(1)} m` : "—"}</strong>
                  </div>
                  <div className="ops-spec-card">
                    <span>Ground Speed</span>
                    <strong>{latest?.speed_mps != null ? `${latest.speed_mps.toFixed(1)} m/s` : "—"}</strong>
                  </div>
                  <div className="ops-spec-card">
                    <span>Climb Rate</span>
                    <strong>{latest?.climb_rate_mps != null ? `${latest.climb_rate_mps.toFixed(2)} m/s` : "—"}</strong>
                  </div>
                  <div className="ops-spec-card">
                    <span>Heading</span>
                    <strong>{latest?.heading_deg != null ? `${Math.round(latest.heading_deg)}°` : "—"}</strong>
                  </div>
                  <div className="ops-spec-card">
                    <span>Local E / N</span>
                    <strong>
                      {latest?.position_m ? `${latest.position_m.east} / ${latest.position_m.north} m` : "—"}
                    </strong>
                  </div>
                  <div className="ops-spec-card">
                    <span>Samples</span>
                    <strong>{telemetry.length} pts</strong>
                  </div>
                </div>
                <p className="small muted" style={{ margin: "var(--s-2) 0" }}>
                  Engine: <code>{focusedDispatch.model_name ?? SIM_FLIGHT_LIMITS.modelName}</code> · Updated:{" "}
                  {latest ? fmtTime(latest.recorded_at) : "Awaiting takeoff"}
                </p>
                <Flight3D
                  telemetry={telemetry}
                  dispatchStatus={focusedDispatch.status}
                  dispatchId={focusedDispatch.dispatch_id}
                />
              </>
            )}
          </Panel>

          <Panel
            title="Mission Safety & Flight Controls"
            badge={<AvailabilityBadge availability="hardware_pending" />}
          >
            <SimulatedBanner>
              Flight engine executes pre-validated mission geometry only; interactive hardware commands remain locked.
            </SimulatedBanner>
            <div className="ops-card-actions" style={{ marginBottom: "var(--s-2)" }}>
              {canDispatch && isActive && focusedDispatch && (
                <button
                  type="button"
                  className="btn-danger btn-sm"
                  onClick={() => setCancelTarget(focusedDispatch)}
                >
                  Abort / Cancel Mission
                </button>
              )}
              <button type="button" className="btn-secondary btn-sm" onClick={() => navigate("/missions")}>
                Mission Queue
              </button>
            </div>
            <div className="banner banner-info" role="status">
              Manual stick override, Pause/Hold, physical Return-to-Home (RTL), and live gimbal pan/tilt await physical autopilot integration (<code>409 Conflict</code> in live hardware mode).
            </div>
          </Panel>

          <Panel
            title="Simulated Aerial Camera & Pose Analysis"
            badge={<AvailabilityBadge availability="hardware_pending" />}
          >
            <div className="ops-camera-card">
              <div className="ops-spec-grid">
                <div className="ops-spec-card">
                  <span>Camera Pitch</span>
                  <strong>{latest?.camera_pitch_deg != null ? `${latest.camera_pitch_deg.toFixed(1)}°` : "—"}</strong>
                </div>
                <div className="ops-spec-card">
                  <span>Optical Azimuth</span>
                  <strong>{latest?.heading_deg != null ? `${Math.round(latest.heading_deg)}°` : "—"}</strong>
                </div>
              </div>
              {droneFeedEstimate ? (
                <div className="banner banner-ok" role="status" style={{ marginTop: "var(--s-2)", marginBottom: 0 }}>
                  YOLOv8n aerial frame analysis: <strong>{droneFeedEstimate.density_level ?? "n/a"}</strong> (≈{" "}
                  {droneFeedEstimate.people_count_estimate ?? "n/a"} people,{" "}
                  {fmtTime(droneFeedEstimate.observed_at)}).
                </div>
              ) : (
                <p className="small muted" style={{ margin: "var(--s-2) 0 0" }}>
                  No real-time RTSP/WebRTC aerial stream connected. On-station simulated frames are processed via backend YOLOv8n once the sortie reaches <code>on_station</code>.
                </p>
              )}
            </div>
          </Panel>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Abort active simulated mission?"
        danger
        busy={cancelBusy}
        confirmLabel="Abort Mission"
        message={
          cancelTarget
            ? `Send cancellation command to active simulated dispatch ${cancelTarget.dispatch_id.slice(0, 8)}?`
            : ""
        }
        onConfirm={confirmCancel}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}
