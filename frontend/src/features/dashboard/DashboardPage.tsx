import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  Clock,
  Flame,
  Navigation,
  Radio,
  RefreshCw,
  ShieldAlert,
  Wrench,
} from "lucide-react";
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
  StatCard,
  StatusBadge,
} from "../../components/Common";
import { BarChart } from "../../components/charts/BarChart";
import { DonutChart } from "../../components/charts/DonutChart";
import { Column, DataTable } from "../../components/data-display/DataTable";
import { Timeline, TimelineEntry } from "../../components/data-display/Timeline";
import { PageHeader } from "../../components/navigation/PageHeader";
import { PERMISSIONS } from "../../constants/permissions";
import { useFetch } from "../../hooks/useFetch";
import type { Dispatch, Incident, SortState } from "../../types";
import { fmtCoord, fmtTime } from "../../utils/format";
import { MapView } from "../map/MapView";
import {
  ACTIVE_DISPATCH_STATUSES,
  computeDashboardKpis,
  computeOperationalStats,
  DATE_RANGE_OPTIONS,
  DateRangeKey,
  deriveEmergencyAlerts,
  deriveFleetRows,
  filterByDateRange,
  FleetUnitRow,
  formatFreshness,
} from "./dashboardMetrics";

const MAX_DISPATCH_INCIDENTS = 8;

export function DashboardPage() {
  const { user, features } = useAuth();
  const { wsState, lastEventAt, subscribe, onReconnectSubscribe } = useRealtime();
  const navigate = useNavigate();

  const [dateRange, setDateRange] = useState<DateRangeKey>("all");
  const [refreshTick, setRefreshTick] = useState(0);
  const [dispatchTick, setDispatchTick] = useState(0);
  const [telemetryTick, setTelemetryTick] = useState(0);
  const [selectedMapIncidentId, setSelectedMapIncidentId] = useState<string | null>(null);
  const [lastSyncedMs, setLastSyncedMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [missionSort, setMissionSort] = useState<SortState>({ key: "created_at", direction: "desc" });
  const [incidentSort, setIncidentSort] = useState<SortState>({ key: "updated_at", direction: "desc" });

  const canViewDispatches = can(user, PERMISSIONS.DISPATCH_VIEW);
  const canViewAudit = can(user, PERMISSIONS.AUDIT_VIEW_LIMITED) || can(user, PERMISSIONS.AUDIT_VIEW_ALL);

  const handleRefresh = useCallback(() => {
    setRefreshTick((k) => k + 1);
    setDispatchTick((k) => k + 1);
    setTelemetryTick((k) => k + 1);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const unsub = subscribe("*", (ev) => {
      switch (ev.event_type) {
        case "drone.telemetry_updated":
          setTelemetryTick((k) => k + 1);
          break;
        case "dispatch.requested":
        case "dispatch.status_changed":
          setDispatchTick((k) => k + 1);
          setTelemetryTick((k) => k + 1);
          setRefreshTick((k) => k + 1);
          break;
        default:
          setRefreshTick((k) => k + 1);
      }
    });
    const unsubReconnect = onReconnectSubscribe(handleRefresh);
    return () => {
      unsub();
      unsubReconnect();
    };
  }, [subscribe, onReconnectSubscribe, handleRefresh]);

  const healthFetch = useFetch(() => api.health(), [refreshTick]);
  const incidentsFetch = useFetch(() => api.incidents({ limit: 100 }), [refreshTick]);
  const fleetFetch = useFetch(() => api.fleetDrones(), [refreshTick]);
  const auditFetch = useFetch(
    () => (canViewAudit ? api.audit({ limit: 12 }) : Promise.resolve(null)),
    [refreshTick, canViewAudit, user?.id],
  );

  const allIncidents = incidentsFetch.data?.items ?? [];

  useEffect(() => {
    if (!incidentsFetch.loading && (incidentsFetch.data || incidentsFetch.error)) {
      const t = Date.now();
      setLastSyncedMs(t);
      setNowMs(t);
    }
  }, [incidentsFetch.loading, incidentsFetch.data, incidentsFetch.error]);

  const candidateKey = useMemo(() => {
    const dispatched = allIncidents.filter((i) => i.status === "dispatched");
    const others = allIncidents.filter((i) => i.status !== "dispatched");
    return [...dispatched, ...others]
      .slice(0, MAX_DISPATCH_INCIDENTS)
      .map((i) => i.id)
      .join(",");
  }, [allIncidents]);

  const [dispatches, setDispatches] = useState<Dispatch[]>([]);
  const [dispatchesLoading, setDispatchesLoading] = useState(false);

  useEffect(() => {
    const ids = candidateKey ? candidateKey.split(",") : [];
    if (!canViewDispatches || ids.length === 0) {
      setDispatches([]);
      setDispatchesLoading(false);
      return;
    }
    let alive = true;
    setDispatchesLoading(true);
    Promise.allSettled(ids.map((id) => api.dispatches(id)))
      .then((results) => {
        if (!alive) return;
        const collected: Dispatch[] = [];
        const seen = new Set<string>();
        for (const res of results) {
          if (res.status === "fulfilled") {
            for (const d of res.value.dispatches) {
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
        if (alive) setDispatchesLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [canViewDispatches, candidateKey, dispatchTick]);

  const filteredIncidents = useMemo(
    () => filterByDateRange(allIncidents, dateRange, nowMs),
    [allIncidents, dateRange, nowMs],
  );
  const filteredDispatches = useMemo(
    () => filterByDateRange(dispatches, dateRange, nowMs),
    [dispatches, dateRange, nowMs],
  );
  const filteredAudit = useMemo(
    () => filterByDateRange(auditFetch.data?.items ?? [], dateRange, nowMs),
    [auditFetch.data?.items, dateRange, nowMs],
  );

  const focusedDispatch = useMemo(() => {
    return (
      filteredDispatches.find((d) => ACTIVE_DISPATCH_STATUSES.has(d.status)) ??
      filteredDispatches[0] ??
      null
    );
  }, [filteredDispatches]);

  const telemetryFetch = useFetch(
    () => (focusedDispatch ? api.telemetry(focusedDispatch.dispatch_id) : Promise.resolve(null)),
    [focusedDispatch?.dispatch_id, focusedDispatch?.status, telemetryTick],
  );

  const telemetryPoints = telemetryFetch.data?.telemetry ?? [];
  const latestTelemetry = telemetryPoints.length > 0 ? telemetryPoints[telemetryPoints.length - 1] : null;

  const selectedMapIncident = useMemo(() => {
    if (selectedMapIncidentId) {
      return filteredIncidents.find((i) => i.id === selectedMapIncidentId) ?? null;
    }
    if (focusedDispatch) {
      return filteredIncidents.find((i) => i.id === focusedDispatch.incident_id) ?? filteredIncidents[0] ?? null;
    }
    return filteredIncidents[0] ?? null;
  }, [filteredIncidents, selectedMapIncidentId, focusedDispatch]);

  const alerts = useMemo(
    () => deriveEmergencyAlerts(filteredIncidents, filteredDispatches),
    [filteredIncidents, filteredDispatches],
  );

  const fleetRows = useMemo(
    () => deriveFleetRows(filteredDispatches, latestTelemetry, features?.drone_mode ?? "simulation"),
    [filteredDispatches, latestTelemetry, features?.drone_mode],
  );

  const kpis = useMemo(
    () =>
      computeDashboardKpis({
        incidents: filteredIncidents,
        dispatches: filteredDispatches,
        alerts,
        canViewDispatches,
        droneMode: features?.drone_mode ?? "simulation",
        healthStatus: healthFetch.data?.status ?? null,
        wsState,
        fleetSummary: fleetFetch.data?.summary ?? null,
      }),
    [filteredIncidents, filteredDispatches, alerts, canViewDispatches, features?.drone_mode, healthFetch.data?.status, wsState, fleetFetch.data?.summary],
  );

  const stats = useMemo(
    () => computeOperationalStats(filteredIncidents, filteredDispatches),
    [filteredIncidents, filteredDispatches],
  );

  const sortedMissions = useMemo(() => {
    const rows = [...filteredDispatches];
    rows.sort((a, b) => {
      const av =
        missionSort.key === "status"
          ? a.status
          : missionSort.key === "mode"
            ? a.mode
            : String(Date.parse(a.created_at) || 0);
      const bv =
        missionSort.key === "status"
          ? b.status
          : missionSort.key === "mode"
            ? b.mode
            : String(Date.parse(b.created_at) || 0);
      const cmp =
        missionSort.key === "created_at"
          ? (Date.parse(a.created_at) || 0) - (Date.parse(b.created_at) || 0)
          : av.localeCompare(bv);
      return missionSort.direction === "asc" ? cmp : -cmp;
    });
    return rows.slice(0, 8);
  }, [filteredDispatches, missionSort]);

  const sortedIncidents = useMemo(() => {
    const rows = [...filteredIncidents];
    rows.sort((a, b) => {
      if (incidentSort.key === "status") {
        const cmp = a.status.localeCompare(b.status);
        return incidentSort.direction === "asc" ? cmp : -cmp;
      }
      if (incidentSort.key === "scenario") {
        const cmp = (a.scenario ?? "z").localeCompare(b.scenario ?? "z");
        return incidentSort.direction === "asc" ? cmp : -cmp;
      }
      const cmp = (Date.parse(a.updated_at) || 0) - (Date.parse(b.updated_at) || 0);
      return incidentSort.direction === "asc" ? cmp : -cmp;
    });
    return rows.slice(0, 8);
  }, [filteredIncidents, incidentSort]);

  const timelineEntries: TimelineEntry[] = useMemo(
    () =>
      filteredAudit.map((ev) => ({
        id: ev.id,
        header: (
          <div className="row" style={{ margin: 0, justifyContent: "space-between" }}>
            <strong className="small">{ev.action.replace(/_/g, " ")}</strong>
            <StatusBadge status={ev.result} />
          </div>
        ),
        body: (
          <span className="small">
            {ev.target_type ? `${ev.target_type}` : "system"}
            {ev.incident_id ? ` · Incident ${ev.incident_id.slice(0, 8)}` : ""}
            {ev.reason ? ` — ${ev.reason}` : ""}
          </span>
        ),
        meta: fmtTime(ev.created_at),
      })),
    [filteredAudit],
  );

  const missionColumns: Column<Dispatch>[] = [
    {
      key: "dispatch_id",
      header: "Dispatch ID",
      render: (d) => <span className="mono">{d.dispatch_id.slice(0, 8)}</span>,
    },
    {
      key: "incident_id",
      header: "Incident",
      render: (d) => <span className="mono">{d.incident_id.slice(0, 8)}</span>,
    },
    {
      key: "status",
      header: "Status",
      sortable: true,
      render: (d) => <StatusBadge status={d.status} />,
    },
    {
      key: "mode",
      header: "Mode",
      sortable: true,
      render: (d) => (d.is_simulated ? <SimulatedBadge label={d.mode.toUpperCase()} /> : <Badge>{d.mode}</Badge>),
    },
    {
      key: "created_at",
      header: "Created",
      sortable: true,
      render: (d) => <span className="small muted num">{fmtTime(d.created_at)}</span>,
    },
  ];

  const incidentColumns: Column<Incident>[] = [
    {
      key: "id",
      header: "Incident",
      render: (i) => <span className="mono">{i.id.slice(0, 8)}</span>,
    },
    {
      key: "scenario",
      header: "Scenario",
      sortable: true,
      render: (i) => <span className="small">{i.scenario ? i.scenario.replace(/_/g, " ") : "Unclassified"}</span>,
    },
    {
      key: "location",
      header: "Location",
      render: (i) => (
        <span className="small">
          {i.reported_location ?? fmtCoord(i.location.latitude, i.location.longitude)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      sortable: true,
      render: (i) => <StatusBadge status={i.status} />,
    },
    {
      key: "updated_at",
      header: "Updated",
      sortable: true,
      render: (i) => <span className="small muted num">{fmtTime(i.updated_at)}</span>,
    },
  ];

  const openIncidentWorkspace = useCallback(
    (incidentId: string) => {
      navigate(`/incidents?selected=${encodeURIComponent(incidentId)}`);
    },
    [navigate],
  );

  const freshnessLabel = formatFreshness(lastEventAt ?? lastSyncedMs, nowMs);
  const isInitialLoading = incidentsFetch.loading && !incidentsFetch.data;

  return (
    <div className="dash-page">
      <PageHeader
        title="Command Center Dashboard"
        subtitle="Operational aerial readiness, live incident tracking, and simulated dispatch telemetry."
        badge={
          <div className="row" style={{ margin: 0 }}>
            <AvailabilityBadge availability="live" />
            <SimulatedBadge label="SIMULATED DRONE & TELECOM" />
          </div>
        }
        actions={
          <div className="dash-toolbar">
            <div className="dash-range-group" role="group" aria-label="Date range filter">
              {DATE_RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  data-testid={`range-${opt.key}`}
                  aria-pressed={dateRange === opt.key}
                  className={`dash-range-btn ${dateRange === opt.key ? "active" : ""}`.trim()}
                  onClick={() => setDateRange(opt.key)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="dash-freshness" data-testid="dashboard-freshness">
              <Radio size={13} aria-hidden="true" />
              <span>Synced {freshnessLabel}</span>
            </span>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={handleRefresh}
              aria-label="Refresh dashboard"
            >
              <RefreshCw size={13} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      <ErrorBanner error={incidentsFetch.error ?? healthFetch.error} onRetry={handleRefresh} />

      {/* Section 1: 8 KPI Summary Cards */}
      <section aria-label="Key Performance Indicators">
        {isInitialLoading ? (
          <div className="dash-kpi-grid" aria-busy="true" aria-label="Loading metrics">
            {Array.from({ length: 8 }, (_, idx) => (
              <div className="stat-card" key={idx}>
                <Skeleton lines={2} />
              </div>
            ))}
          </div>
        ) : (
          <div className="dash-kpi-grid">
            <StatCard
              label="Active Missions"
              value={kpis.activeMissions}
              meta={kpis.activeMissionsMeta}
              icon={<Navigation size={15} aria-hidden="true" />}
            />
            <StatCard
              label="Total Registered Drones"
              value={kpis.totalDronesLabel}
              meta={kpis.totalDronesMeta}
              badge={<SimulatedBadge label="SIM" />}
            />
            <StatCard
              label="Active vs Available Drones"
              value={kpis.activeVsAvailableLabel}
              meta={kpis.activeVsAvailableMeta}
              icon={<Activity size={15} aria-hidden="true" />}
            />
            <StatCard
              label="Maintenance Drones"
              value={kpis.maintenanceDronesLabel}
              meta={kpis.maintenanceDronesMeta}
              icon={<Wrench size={15} aria-hidden="true" />}
            />
            <StatCard
              label="Open Incidents"
              value={kpis.openIncidents}
              meta={kpis.openIncidentsMeta}
              icon={<Flame size={15} aria-hidden="true" />}
            />
            <StatCard
              label="Emergency Alerts"
              value={kpis.emergencyAlertsCount}
              meta={kpis.emergencyAlertsMeta}
              icon={<ShieldAlert size={15} aria-hidden="true" />}
            />
            <StatCard
              label="Avg Response Time"
              value={kpis.avgResponseLabel}
              meta={kpis.avgResponseMeta}
              icon={<Clock size={15} aria-hidden="true" />}
            />
            <StatCard
              label="System Health"
              value={kpis.systemHealthLabel}
              meta={kpis.systemHealthMeta}
              badge={<Badge tone={kpis.systemHealthTone}>{kpis.systemHealthTone.toUpperCase()}</Badge>}
            />
          </div>
        )}
      </section>

      {/* Section 2 & 3: Live Drone Map + Emergency Alerts */}
      <div className="dash-grid-main">
        <div className="dash-map-panel">
          <Panel
            title="Live Drone Map"
            badge={<SimulatedBadge label="SIMULATED TELEMETRY" />}
            actions={
              <div className="row" style={{ margin: 0 }}>
                {selectedMapIncident && (
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => openIncidentWorkspace(selectedMapIncident.id)}
                  >
                    Open Incident {selectedMapIncident.id.slice(0, 8)}
                  </button>
                )}
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  onClick={() => navigate("/live-operations")}
                >
                  Live Operations
                </button>
              </div>
            }
          >
            <MapView
              incidents={filteredIncidents}
              selected={selectedMapIncident}
              cameras={[]}
              estimates={[]}
              telemetry={telemetryPoints}
              perimeters={[]}
              onSelect={setSelectedMapIncidentId}
            />
            <div className="dash-telemetry-strip" aria-label="Focused drone telemetry">
              <div className="dash-telemetry-metric">
                <span>Focused Unit</span>
                <strong>{focusedDispatch ? "SIM-UAS-01 (Sim)" : "Standby"}</strong>
              </div>
              <div className="dash-telemetry-metric">
                <span>Dispatch Status</span>
                <strong>{focusedDispatch ? focusedDispatch.status.replace(/_/g, " ") : "No active sort"}</strong>
              </div>
              <div className="dash-telemetry-metric">
                <span>Altitude</span>
                <strong>{latestTelemetry?.altitude_m != null ? `${latestTelemetry.altitude_m.toFixed(1)} m` : "—"}</strong>
              </div>
              <div className="dash-telemetry-metric">
                <span>Ground Speed</span>
                <strong>{latestTelemetry?.speed_mps != null ? `${latestTelemetry.speed_mps.toFixed(1)} m/s` : "—"}</strong>
              </div>
              <div className="dash-telemetry-metric">
                <span>Heading</span>
                <strong>{latestTelemetry?.heading_deg != null ? `${Math.round(latestTelemetry.heading_deg)}°` : "—"}</strong>
              </div>
            </div>
          </Panel>
        </div>

        <Panel
          title="Emergency Alerts"
          badge={<Badge tone={alerts.some((a) => a.severity === "critical") ? "critical" : "neutral"}>{alerts.length}</Badge>}
          actions={
            <button type="button" className="btn-secondary btn-sm" onClick={() => navigate("/emergency")}>
              Emergency Desk
            </button>
          }
        >
          {alerts.length === 0 ? (
            <EmptyState
              icon="shield"
              title="No active emergency alerts"
              hint="Failed dispatches, crime-scene priorities, and unresolved locations appear here."
            />
          ) : (
            <div className="dash-alert-list" data-testid="emergency-alerts-list">
              {alerts.slice(0, 10).map((alert) => (
                <div key={alert.id} className={`dash-alert-item severity-${alert.severity}`}>
                  <div className="dash-alert-head">
                    <span className="row" style={{ margin: 0, gap: 6 }}>
                      <AlertTriangle size={14} aria-hidden="true" />
                      <strong className="small">{alert.category}</strong>
                    </span>
                    <StatusBadge status={alert.severity === "critical" ? "failed" : "awaiting_review"} kind={alert.severity === "critical" ? "critical" : "warn"} />
                  </div>
                  <div className="small">{alert.title}</div>
                  <div className="dash-alert-actions">
                    <span className="small muted">{alert.detail}</span>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => openIncidentWorkspace(alert.incidentId)}
                    >
                      Triage
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {/* Section 4 & 5: Active Missions Table & Recent Incident Reports Table */}
      <div className="dash-grid-tables">
        <Panel
          title="Active & Recent Missions"
          badge={<SimulatedBadge label="SIMULATED" />}
          actions={
            <button type="button" className="btn-secondary btn-sm" onClick={() => navigate("/missions")}>
              View Missions
            </button>
          }
        >
          {!canViewDispatches ? (
            <div className="banner banner-info" role="status">
              Detailed dispatch telemetry is hidden because your role lacks <code>dispatch.view</code>. You can still inspect open incidents in the queue.
            </div>
          ) : (
            <DataTable
              columns={missionColumns}
              rows={sortedMissions}
              rowKey={(d) => d.dispatch_id}
              loading={dispatchesLoading}
              sort={missionSort}
              onSort={setMissionSort}
              emptyMessage="No simulated dispatches recorded in the selected time range."
              onRowClick={(d) => openIncidentWorkspace(d.incident_id)}
              testId="dashboard-missions-table"
            />
          )}
        </Panel>

        <Panel
          title="Recent Incident Reports"
          actions={
            <button type="button" className="btn-secondary btn-sm" onClick={() => navigate("/incidents")}>
              Open Queue
            </button>
          }
        >
          <DataTable
            columns={incidentColumns}
            rows={sortedIncidents}
            rowKey={(i) => i.id}
            loading={incidentsFetch.loading && !incidentsFetch.data}
            sort={incidentSort}
            onSort={setIncidentSort}
            emptyMessage="No incidents found in the selected time range."
            onRowClick={(i) => openIncidentWorkspace(i.id)}
            testId="dashboard-incidents-table"
          />
        </Panel>
      </div>

      {/* Section 6, 7 & 8: Fleet Status, Mission Activity Timeline, Operational Statistics */}
      <div className="dash-grid-bottom">
        <Panel
          title="Drone Fleet Status Summary"
          badge={<AvailabilityBadge availability="hardware_pending" />}
          actions={
            <button type="button" className="btn-secondary btn-sm" onClick={() => navigate("/fleet")}>
              Fleet View
            </button>
          }
        >
          <div className="dash-fleet-list" data-testid="fleet-summary-list">
            {fleetRows.map((unit: FleetUnitRow) => (
              <div key={unit.id} className="dash-fleet-row">
                <div className="dash-fleet-top">
                  <div className="row" style={{ margin: 0 }}>
                    <strong>{unit.callsign}</strong>
                    {unit.kind === "simulated" ? (
                      <SimulatedBadge label="SIMULATED" />
                    ) : (
                      <AvailabilityBadge availability="hardware_pending" />
                    )}
                  </div>
                  <StatusBadge status={unit.status} />
                </div>
                <p className="small muted" style={{ margin: 0 }}>
                  {unit.note}
                </p>
                {unit.kind === "simulated" && (
                  <div className="dash-fleet-specs">
                    <span>Alt: {unit.altitudeM != null ? `${unit.altitudeM.toFixed(1)}m` : "—"}</span>
                    <span>Spd: {unit.speedMps != null ? `${unit.speedMps.toFixed(1)}m/s` : "—"}</span>
                    <span>Hdg: {unit.headingDeg != null ? `${Math.round(unit.headingDeg)}°` : "—"}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Panel>

        <Panel
          title="Recent Mission Activity Timeline"
          actions={
            canViewAudit ? (
              <button type="button" className="btn-secondary btn-sm" onClick={() => navigate("/admin/audit-logs")}>
                Audit Logs
              </button>
            ) : undefined
          }
        >
          {!canViewAudit ? (
            <div className="banner banner-info" role="status">
              Audit activity stream requires <code>audit.view_limited</code> or <code>audit.view_all</code> permission.
            </div>
          ) : auditFetch.error ? (
            <ErrorBanner error={auditFetch.error} onRetry={auditFetch.reload} />
          ) : auditFetch.loading && !auditFetch.data ? (
            <Skeleton lines={4} />
          ) : (
            <div className="dash-timeline-scroll" data-testid="dashboard-activity-timeline">
              <Timeline
                entries={timelineEntries}
                emptyMessage="No audit or mission activity in the selected time range."
              />
            </div>
          )}
        </Panel>

        <Panel title="Operational Statistics">
          <div className="dash-stats-stack">
            <div className="dash-chart-block">
              <h4>Incidents by Scenario</h4>
              <DonutChart
                segments={stats.scenarioSegments}
                centerValue={filteredIncidents.length}
                centerLabel="Incidents"
                emptyMessage="No incidents in selected range."
              />
            </div>
            <div className="dash-chart-block">
              <h4>Incidents by Workflow Status</h4>
              <BarChart bars={stats.statusBars} emptyMessage="No status breakdown in selected range." />
            </div>
            {stats.dispatchBars.length > 0 && (
              <div className="dash-chart-block">
                <h4>Simulated Dispatch Outcomes</h4>
                <BarChart bars={stats.dispatchBars} />
              </div>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
