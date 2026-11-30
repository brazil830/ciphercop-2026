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
  Skeleton,
  StatCard,
  StatusBadge,
} from "../../components/Common";
import { Tabs, TabOption } from "../../components/common/Tabs";
import { Column, DataTable } from "../../components/data-display/DataTable";
import { Pagination } from "../../components/data-display/Pagination";
import { ConfirmDialog } from "../../components/feedback/ConfirmDialog";
import { FilterBar } from "../../components/forms/FilterBar";
import { SearchBar } from "../../components/forms/SearchBar";
import { PageHeader } from "../../components/navigation/PageHeader";
import { PERMISSIONS } from "../../constants/permissions";
import { useFetch } from "../../hooks/useFetch";
import type { Dispatch, SortState } from "../../types";
import { fmtCoord, fmtTime } from "../../utils/format";
import { TelemetryView } from "../drone/DispatchPanel";
import { MissionWizard } from "./MissionWizard";
import {
  ACTIVE_DISPATCH_STATUSES,
  computeDispatchDurationSec,
  TERMINAL_DISPATCH_STATUSES,
} from "./missionUtils";

type MissionsTab = "queue" | "wizard" | "logs";
const PAGE_SIZE = 8;
const MAX_CANDIDATE_INCIDENTS = 12;

export function MissionsPage() {
  const { user } = useAuth();
  const { subscribe, onReconnectSubscribe } = useRealtime();
  const navigate = useNavigate();

  const [tab, setTab] = useState<MissionsTab>("queue");
  const [refreshTick, setRefreshTick] = useState(0);
  const [telemetryTick, setTelemetryTick] = useState(0);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useState<SortState>({ key: "created_at", direction: "desc" });
  const [selectedDispatchId, setSelectedDispatchId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Dispatch | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [actionError, setActionError] = useState<Error | null>(null);

  const canDispatch = can(user, PERMISSIONS.DISPATCH_INITIATE);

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
  const templatesFetch = useFetch(() => api.missionTemplates(), [refreshTick]);
  const templates = templatesFetch.data?.items ?? [];

  const candidateKey = useMemo(() => {
    const dispatched = incidents.filter((i) => i.status === "dispatched");
    const others = incidents.filter((i) => i.status !== "dispatched");
    return [...dispatched, ...others]
      .slice(0, MAX_CANDIDATE_INCIDENTS)
      .map((i) => i.id)
      .join(",");
  }, [incidents]);

  const [dispatches, setDispatches] = useState<Dispatch[]>([]);
  const [dispatchesLoading, setDispatchesLoading] = useState(false);

  useEffect(() => {
    const ids = candidateKey ? candidateKey.split(",") : [];
    if (ids.length === 0) {
      setDispatches([]);
      setDispatchesLoading(false);
      return;
    }
    let alive = true;
    setDispatchesLoading(true);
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
        if (alive) setDispatchesLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [candidateKey, refreshTick]);

  useEffect(() => {
    setOffset(0);
  }, [search, statusFilter, sort]);

  const incidentById = useMemo(() => new Map(incidents.map((i) => [i.id, i])), [incidents]);

  const selectedDispatch = useMemo(
    () => dispatches.find((d) => d.dispatch_id === selectedDispatchId) ?? dispatches[0] ?? null,
    [dispatches, selectedDispatchId],
  );

  const isSelectedActive = Boolean(selectedDispatch && ACTIVE_DISPATCH_STATUSES.has(selectedDispatch.status));
  useEffect(() => {
    if (!isSelectedActive) return;
    const id = window.setInterval(() => {
      setTelemetryTick((k) => k + 1);
      setRefreshTick((k) => k + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isSelectedActive]);

  const telemetryFetch = useFetch(
    () => (selectedDispatch ? api.telemetry(selectedDispatch.dispatch_id) : Promise.resolve(null)),
    [selectedDispatch?.dispatch_id, selectedDispatch?.status, telemetryTick],
  );

  const filteredDispatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = dispatches.filter((d) => {
      if (statusFilter === "active" && !ACTIVE_DISPATCH_STATUSES.has(d.status)) return false;
      if (statusFilter === "completed" && d.status !== "completed") return false;
      if (statusFilter === "failed" && d.status !== "failed") return false;
      if (statusFilter === "cancelled" && d.status !== "cancelled") return false;
      if (q) {
        const inc = incidentById.get(d.incident_id);
        const hay = `${d.dispatch_id} ${d.incident_id} ${d.status} ${inc?.reported_location ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sort.key === "status") cmp = a.status.localeCompare(b.status);
      else cmp = (Date.parse(a.created_at) || 0) - (Date.parse(b.created_at) || 0);
      return sort.direction === "asc" ? cmp : -cmp;
    });
    return list;
  }, [dispatches, statusFilter, search, sort, incidentById]);

  const pagedDispatches = useMemo(() => filteredDispatches.slice(offset, offset + PAGE_SIZE), [filteredDispatches, offset]);
  const terminalLogs = useMemo(() => dispatches.filter((d) => TERMINAL_DISPATCH_STATUSES.has(d.status)), [dispatches]);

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

  const activeCount = dispatches.filter((d) => ACTIVE_DISPATCH_STATUSES.has(d.status)).length;
  const completedCount = dispatches.filter((d) => d.status === "completed").length;
  const failedCount = dispatches.filter((d) => d.status === "failed").length;

  const tabs: TabOption<MissionsTab>[] = [
    { id: "queue", label: "Mission Queue", badge: dispatches.length },
    { id: "wizard", label: "Create Mission" },
    { id: "logs", label: "Flight Logs", badge: terminalLogs.length },
  ];

  const queueColumns: Column<Dispatch>[] = [
    {
      key: "dispatch_id",
      header: "Mission ID",
      render: (d) => <span className="mono">{d.dispatch_id.slice(0, 8)}</span>,
    },
    {
      key: "incident_id",
      header: "Incident",
      render: (d) => {
        const inc = incidentById.get(d.incident_id);
        return (
          <div>
            <div className="small">{inc?.reported_location ?? d.incident_id.slice(0, 8)}</div>
            <div className="small muted mono">{d.incident_id.slice(0, 8)}</div>
          </div>
        );
      },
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
      render: (d) => (d.is_simulated ? <SimulatedBadge label={d.mode.toUpperCase()} /> : <Badge>{d.mode}</Badge>),
    },
    {
      key: "created_at",
      header: "Created",
      sortable: true,
      render: (d) => <span className="small muted num">{fmtTime(d.created_at)}</span>,
    },
  ];

  const logColumns: Column<Dispatch>[] = [
    ...queueColumns.slice(0, 3),
    {
      key: "duration",
      header: "Duration",
      render: (d) => {
        const dur = computeDispatchDurationSec(d);
        return <span className="num small">{dur !== null ? `${dur.toFixed(1)} s` : "—"}</span>;
      },
    },
    {
      key: "failure_reason",
      header: "Outcome / Reason",
      render: (d) => <span className="small muted">{d.failure_reason ?? d.model_name}</span>,
    },
  ];

  return (
    <div className="ops-page">
      <PageHeader
        title="Mission Management"
        subtitle="Simulated aerial mission lifecycle, multi-step dispatch creation wizard, and completed flight logs."
        badge={
          <div className="row" style={{ margin: 0 }}>
            <SimulatedBadge label="SIMULATED DISPATCH" />
            <AvailabilityBadge availability="live" />
          </div>
        }
        actions={
          <button type="button" className="btn-secondary btn-sm" onClick={reloadAll} aria-label="Refresh missions">
            <RefreshCw size={13} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        }
      />

      <div className="banner banner-info" role="status">
        Mission execution routes through <code>POST /incidents/&#123;id&#125;/dispatches</code> in simulation mode alongside{" "}
        <strong>{templates.length}</strong> multi-waypoint patrol templates synced via <code>GET /missions</code>.
      </div>

      <ErrorBanner error={incidentsFetch.error ?? actionError} onRetry={reloadAll} />

      <div className="stat-grid">
        <StatCard label="Active Missions (Sim)" value={activeCount} meta="Queued through returning phases" />
        <StatCard label="Completed Missions" value={completedCount} meta="Landed simulated sorties" />
        <StatCard label="Failed Dispatches" value={failedCount} meta="Kinematic refusal or error" />
        <StatCard label="Total In Scope" value={dispatches.length} meta={`Across ${incidents.length} loaded incidents`} />
      </div>

      <Tabs tabs={tabs} active={tab} onChange={setTab} ariaLabel="Mission management views" />

      {tab === "queue" && (
        <div className="ops-split">
          <Panel title="Simulated Missions">
            <div style={{ paddingTop: "var(--s-2)" }}>
              <div style={{ marginBottom: "var(--s-2)" }}>
                <SearchBar
                  value={search}
                  onChange={setSearch}
                  placeholder="Search mission ID, incident ID, location..."
                  ariaLabel="Search missions"
                />
              </div>
              <FilterBar
                hasActiveFilters={search.trim() !== "" || statusFilter !== "all"}
                onReset={() => {
                  setSearch("");
                  setStatusFilter("all");
                }}
              >
                <select aria-label="Filter mission status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="all">All statuses</option>
                  <option value="active">Active</option>
                  <option value="completed">Completed</option>
                  <option value="failed">Failed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </FilterBar>
            </div>
            {incidentsFetch.loading && !incidentsFetch.data ? (
              <Skeleton lines={5} />
            ) : (
              <>
                <DataTable
                  columns={queueColumns}
                  rows={pagedDispatches}
                  rowKey={(d) => d.dispatch_id}
                  loading={dispatchesLoading}
                  selectedKey={selectedDispatch?.dispatch_id ?? null}
                  onRowClick={(d) => setSelectedDispatchId(d.dispatch_id)}
                  sort={sort}
                  onSort={setSort}
                  emptyMessage="No missions match your filters."
                  testId="missions-queue-table"
                />
                {filteredDispatches.length > PAGE_SIZE && (
                  <Pagination total={filteredDispatches.length} limit={PAGE_SIZE} offset={offset} onOffsetChange={setOffset} />
                )}
              </>
            )}
          </Panel>

          <Panel
            title="Mission Telemetry & Controls"
            actions={
              selectedDispatch && (
                <div className="row" style={{ margin: 0 }}>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => navigate(`/incidents?selected=${encodeURIComponent(selectedDispatch.incident_id)}`)}
                  >
                    Open Incident
                  </button>
                  {canDispatch && ACTIVE_DISPATCH_STATUSES.has(selectedDispatch.status) && (
                    <button type="button" className="btn-danger btn-sm" onClick={() => setCancelTarget(selectedDispatch)}>
                      Cancel Mission
                    </button>
                  )}
                </div>
              )
            }
          >
            {!selectedDispatch ? (
              <EmptyState icon="control" title="No mission selected" hint="Select a mission row or create a new simulated dispatch." />
            ) : (
              <div>
                <dl className="fields" style={{ marginBottom: "var(--s-3)" }}>
                  <dt>Dispatch ID</dt>
                  <dd className="mono">{selectedDispatch.dispatch_id}</dd>
                  <dt>Target Coordinates</dt>
                  <dd>{fmtCoord(selectedDispatch.target.latitude, selectedDispatch.target.longitude)}</dd>
                  <dt>Started / Completed</dt>
                  <dd className="small">
                    {fmtTime(selectedDispatch.started_at)} → {fmtTime(selectedDispatch.completed_at)}
                  </dd>
                </dl>
                <TelemetryView dispatch={selectedDispatch} telemetry={telemetryFetch.data?.telemetry ?? []} />
              </div>
            )}
          </Panel>
        </div>
      )}

      {tab === "wizard" && (
        <MissionWizard
          incidents={incidents}
          canDispatch={canDispatch}
          onOpenIncident={(id) => navigate(`/incidents?selected=${encodeURIComponent(id)}`)}
          onDispatched={(dispatchId) => {
            setSelectedDispatchId(dispatchId);
            setTab("queue");
            reloadAll();
          }}
        />
      )}

      {tab === "logs" && (
        <Panel title="Completed, Failed & Cancelled Sortie Logs" badge={<SimulatedBadge />}>
          <DataTable
            columns={logColumns}
            rows={terminalLogs}
            rowKey={(d) => d.dispatch_id}
            selectedKey={selectedDispatch?.dispatch_id ?? null}
            onRowClick={(d) => {
              setSelectedDispatchId(d.dispatch_id);
              setTab("queue");
            }}
            emptyMessage="No completed, failed, or cancelled dispatches recorded yet."
            testId="missions-logs-table"
          />
        </Panel>
      )}

      {templates.length > 0 && (
        <Panel
          title="Multi-Waypoint Patrol Mission Templates (GET /missions)"
          badge={<AvailabilityBadge availability="live" />}
        >
          <div className="ops-priority-list" data-testid="mission-templates-list">
            {templates.map((tpl) => (
              <article key={tpl.mission_id} className="ops-priority-item">
                <div className="ops-card-head">
                  <div className="row" style={{ margin: 0 }}>
                    <strong>{tpl.name}</strong>
                    <Badge tone="info">{tpl.scenario.replace(/_/g, " ")}</Badge>
                  </div>
                  <StatusBadge status={tpl.status} />
                </div>
                <div className="ops-meta-list">
                  <span>Waypoints: <strong>{tpl.waypoints.length}</strong></span>
                  <span>Cruise: <strong>{tpl.cruise_speed_mps.toFixed(1)} m/s</strong></span>
                  <span>Altitude: <strong>{tpl.altitude_m.toFixed(0)} m</strong></span>
                  <span>Orbit Radius: <strong>{tpl.orbit_radius_m.toFixed(0)} m</strong></span>
                </div>
              </article>
            ))}
          </div>
        </Panel>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel simulated mission?"
        danger
        busy={cancelBusy}
        confirmLabel="Abort & Return"
        message={
          cancelTarget
            ? `Cancel simulated dispatch ${cancelTarget.dispatch_id.slice(0, 8)} for incident ${cancelTarget.incident_id.slice(0, 8)}?`
            : ""
        }
        onConfirm={confirmCancel}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}
