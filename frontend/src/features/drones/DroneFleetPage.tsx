import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { api } from "../../api/endpoints";
import { useAuth } from "../../app/AuthContext";
import { useRealtime } from "../../app/providers/RealtimeProvider";
import {
  AvailabilityBadge,
  EmptyState,
  ErrorBanner,
  Panel,
  SimulatedBadge,
  SimulatedBanner,
  Skeleton,
  StatCard,
  StatusBadge,
} from "../../components/Common";
import { Column, DataTable } from "../../components/data-display/DataTable";
import { Pagination } from "../../components/data-display/Pagination";
import { PageHeader } from "../../components/navigation/PageHeader";
import { useFetch } from "../../hooks/useFetch";
import type { Dispatch } from "../../types";
import { fmtTime } from "../../utils/format";
import { Flight3D } from "../drone/Flight3D";
import { ACTIVE_DISPATCH_STATUSES, computeDispatchDurationSec, SIM_FLIGHT_LIMITS } from "../missions/missionUtils";

const MAX_CANDIDATE_INCIDENTS = 12;
const PAGE_SIZE = 6;

export function DroneFleetPage() {
  const { features } = useAuth();
  const { subscribe, onReconnectSubscribe } = useRealtime();
  const navigate = useNavigate();

  const [refreshTick, setRefreshTick] = useState(0);
  const [telemetryTick, setTelemetryTick] = useState(0);
  const [offset, setOffset] = useState(0);

  const reloadAll = useCallback(() => {
    setRefreshTick((k) => k + 1);
    setTelemetryTick((k) => k + 1);
  }, []);

  useEffect(() => {
    const unsub = subscribe("*", (ev) => {
      if (ev.event_type === "drone.telemetry_updated") {
        setTelemetryTick((k) => k + 1);
      } else if (ev.event_type.startsWith("dispatch.") || ev.event_type.startsWith("incident.")) {
        setRefreshTick((k) => k + 1);
        setTelemetryTick((k) => k + 1);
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
  const fleetFetch = useFetch(() => api.fleetDrones(), [refreshTick]);
  const fleetDrones = fleetFetch.data?.items ?? [];
  const registeredHwCount = fleetFetch.data?.summary.registered_hardware_units ?? 0;
  const maintenanceCount = fleetFetch.data?.summary.maintenance_units ?? 0;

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
        const list: Dispatch[] = [];
        for (const r of results) {
          if (r.status === "fulfilled") {
            for (const d of r.value.dispatches) {
              if (!seen.has(d.dispatch_id)) {
                seen.add(d.dispatch_id);
                list.push(d);
              }
            }
          }
        }
        list.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
        setDispatches(list);
      })
      .finally(() => {
        if (alive) setLoadingDispatches(false);
      });
    return () => {
      alive = false;
    };
  }, [candidateKey, refreshTick]);

  const activeSortie = dispatches.find((d) => ACTIVE_DISPATCH_STATUSES.has(d.status)) ?? null;
  const focusSortie = activeSortie ?? dispatches[0] ?? null;

  useEffect(() => {
    if (!activeSortie) return;
    const id = window.setInterval(() => {
      setTelemetryTick((k) => k + 1);
      setRefreshTick((k) => k + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeSortie?.dispatch_id]);

  const telemetryFetch = useFetch(
    () => (focusSortie ? api.telemetry(focusSortie.dispatch_id) : Promise.resolve(null)),
    [focusSortie?.dispatch_id, focusSortie?.status, telemetryTick],
  );

  const telemetry = telemetryFetch.data?.telemetry ?? [];
  const latestPoint = telemetry.length > 0 ? telemetry[telemetry.length - 1] : null;
  const pagedSorties = useMemo(() => dispatches.slice(offset, offset + PAGE_SIZE), [dispatches, offset]);

  const completedCount = dispatches.filter((d) => d.status === "completed").length;
  const issueCount = dispatches.filter((d) => d.status === "failed" || d.status === "cancelled").length;

  const sortieColumns: Column<Dispatch>[] = [
    {
      key: "dispatch_id",
      header: "Sortie ID",
      render: (d) => <span className="mono">{d.dispatch_id.slice(0, 8)}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (d) => <StatusBadge status={d.status} />,
    },
    {
      key: "duration",
      header: "Duration",
      render: (d) => {
        const s = computeDispatchDurationSec(d);
        return <span className="num small">{s !== null ? `${s.toFixed(1)} s` : "—"}</span>;
      },
    },
    {
      key: "created_at",
      header: "Dispatched",
      render: (d) => <span className="small muted num">{fmtTime(d.created_at)}</span>,
    },
  ];

  return (
    <div className="ops-page">
      <PageHeader
        title="Drone Fleet Management"
        subtitle="Software-simulated UAS unit telemetry alongside registered tactical fleet inventory."
        badge={
          <div className="row" style={{ margin: 0 }}>
            <SimulatedBadge label="SIM-UAS-01 ACTIVE" />
            <AvailabilityBadge availability="live" />
          </div>
        }
        actions={
          <button type="button" className="btn-secondary btn-sm" onClick={reloadAll} aria-label="Refresh fleet">
            <RefreshCw size={13} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        }
      />

      <SimulatedBanner>
        One software-simulated drone engine ({SIM_FLIGHT_LIMITS.modelName}) is active when <code>drone_mode</code> is simulation ({features?.drone_mode ?? "simulation"}), backed by <code>GET /fleet/drones</code> fleet registry.
      </SimulatedBanner>

      <ErrorBanner error={incidentsFetch.error} onRetry={reloadAll} />

      <div className="stat-grid">
        <StatCard
          label="Physical Drones Registered"
          value={registeredHwCount}
          meta={maintenanceCount > 0 ? `${maintenanceCount} in scheduled maintenance` : "Synced from GET /fleet/drones"}
        />
        <StatCard label="Simulator Units" value={1} meta="SIM-UAS-01 (software engine)" badge={<SimulatedBadge label="SIM" />} />
        <StatCard label="Active Sorties (Sim)" value={activeSortie ? 1 : 0} meta={activeSortie ? `Mission ${activeSortie.dispatch_id.slice(0, 8)}` : "Standby"} />
        <StatCard label="Completed Sorties" value={completedCount} meta={`${issueCount} failed / cancelled`} />
      </div>

      <div className="ops-grid-2">
        <Panel
          title="SIM-UAS-01 — Software Simulator Unit"
          badge={<StatusBadge status={activeSortie ? activeSortie.status : "standby"} />}
          actions={
            focusSortie && (
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => navigate(`/incidents?selected=${encodeURIComponent(focusSortie.incident_id)}`)}
              >
                Inspect Mission Incident
              </button>
            )
          }
        >
          <p className="small muted">
            Model <code>{SIM_FLIGHT_LIMITS.modelName}</code> · Point-mass E/N/Up dynamics with synthetic frame pose telemetry.
          </p>
          {incidentsFetch.loading && !incidentsFetch.data ? (
            <Skeleton lines={4} />
          ) : (
            <>
              <div className="ops-spec-grid" data-testid="sim-unit-telemetry">
                <div className="ops-spec-card">
                  <span>Altitude</span>
                  <strong>{latestPoint?.altitude_m != null ? `${latestPoint.altitude_m.toFixed(1)} m` : "—"}</strong>
                </div>
                <div className="ops-spec-card">
                  <span>Ground Speed</span>
                  <strong>{latestPoint?.speed_mps != null ? `${latestPoint.speed_mps.toFixed(1)} m/s` : "—"}</strong>
                </div>
                <div className="ops-spec-card">
                  <span>Heading</span>
                  <strong>{latestPoint?.heading_deg != null ? `${Math.round(latestPoint.heading_deg)}°` : "—"}</strong>
                </div>
                <div className="ops-spec-card">
                  <span>Climb Rate</span>
                  <strong>{latestPoint?.climb_rate_mps != null ? `${latestPoint.climb_rate_mps.toFixed(2)} m/s` : "—"}</strong>
                </div>
                <div className="ops-spec-card">
                  <span>Camera Pitch</span>
                  <strong>{latestPoint?.camera_pitch_deg != null ? `${latestPoint.camera_pitch_deg.toFixed(1)}°` : "—"}</strong>
                </div>
                <div className="ops-spec-card">
                  <span>Last Telemetry</span>
                  <strong className="small">{latestPoint ? fmtTime(latestPoint.recorded_at) : "Standby"}</strong>
                </div>
              </div>
              {focusSortie && (
                <div style={{ marginTop: "var(--s-3)" }}>
                  <Flight3D
                    telemetry={telemetry}
                    dispatchStatus={focusSortie.status}
                    dispatchId={focusSortie.dispatch_id}
                  />
                </div>
              )}
            </>
          )}
        </Panel>

        <Panel title="Configured Kinematic Envelope" badge={<SimulatedBadge label="FLIGHT.PY" />}>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Parameter</th>
                  <th>Limit</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Max Ground Speed</td>
                  <td className="num">{SIM_FLIGHT_LIMITS.maxSpeedMps.toFixed(1)} m/s</td>
                  <td className="small muted">Limits.max_speed</td>
                </tr>
                <tr>
                  <td>Max Horizontal Accel</td>
                  <td className="num">{SIM_FLIGHT_LIMITS.maxAccelMps2.toFixed(1)} m/s²</td>
                  <td className="small muted">Limits.max_accel</td>
                </tr>
                <tr>
                  <td>Max Climb / Descent</td>
                  <td className="num">
                    {SIM_FLIGHT_LIMITS.maxClimbMps.toFixed(1)} / {SIM_FLIGHT_LIMITS.maxDescentMps.toFixed(1)} m/s
                  </td>
                  <td className="small muted">Limits.max_climb / max_descent</td>
                </tr>
                <tr>
                  <td>Max Yaw Rate</td>
                  <td className="num">{SIM_FLIGHT_LIMITS.maxYawRateDegS.toFixed(0)} deg/s</td>
                  <td className="small muted">Limits.max_yaw_rate</td>
                </tr>
                <tr>
                  <td>Min Horizontal Clearance Alt</td>
                  <td className="num">{SIM_FLIGHT_LIMITS.minClearanceM.toFixed(1)} m</td>
                  <td className="small muted">Limits.min_clearance_m</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Panel>
      </div>

      <div className="ops-grid-2">
        <Panel
          title="SIM-UAS-01 Sortie History"
          actions={
            <button type="button" className="btn-secondary btn-sm" onClick={() => navigate("/missions")}>
              Open Mission Queue
            </button>
          }
        >
          <DataTable
            columns={sortieColumns}
            rows={pagedSorties}
            rowKey={(d) => d.dispatch_id}
            loading={loadingDispatches}
            onRowClick={(d) => navigate(`/incidents?selected=${encodeURIComponent(d.incident_id)}`)}
            emptyMessage="No simulated sorties recorded yet."
            testId="fleet-sortie-table"
          />
          {dispatches.length > PAGE_SIZE && (
            <Pagination total={dispatches.length} limit={PAGE_SIZE} offset={offset} onOffsetChange={setOffset} />
          )}
        </Panel>

        <Panel
          title="Physical Hardware Fleet & Maintenance"
          badge={<AvailabilityBadge availability="live" />}
        >
          {fleetDrones.length === 0 ? (
            <EmptyState
              icon="shield"
              title="Hardware integration pending"
              hint="No fleet units returned by GET /fleet/drones."
            />
          ) : (
            <div className="ops-priority-list" data-testid="fleet-registry-list">
              {fleetDrones.map((unit) => (
                <article key={unit.drone_id} className="ops-priority-item">
                  <div className="ops-card-head">
                    <div className="row" style={{ margin: 0 }}>
                      <strong>{unit.callsign}</strong>
                      <span className="small muted">{unit.model_name}</span>
                      {unit.is_simulated && <SimulatedBadge label="SIM" />}
                    </div>
                    <StatusBadge status={unit.status} />
                  </div>
                  {unit.notes && <div className="small muted">{unit.notes}</div>}
                  <div className="ops-meta-list">
                    <span>Battery: <strong>{unit.battery_pct}%</strong></span>
                    <span>GPS HDOP: <strong>{unit.gps_hdop.toFixed(1)}</strong></span>
                    <span>RF Link: <strong>{unit.rf_link_pct}%</strong></span>
                    <span>Maint: {fmtTime(unit.last_maintenance_at)}</span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
