import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Download, RefreshCw } from "lucide-react";
import { api } from "../../api/endpoints";
import { can, useAuth } from "../../app/AuthContext";
import { useRealtime } from "../../app/providers/RealtimeProvider";
import {
  AvailabilityBadge,
  EmptyState,
  ErrorBanner,
  Panel,
  SimulatedBadge,
  Skeleton,
  StatCard,
} from "../../components/Common";
import { Tabs, TabOption } from "../../components/common/Tabs";
import { BarChart } from "../../components/charts/BarChart";
import { DonutChart } from "../../components/charts/DonutChart";
import { PageHeader } from "../../components/navigation/PageHeader";
import { PERMISSIONS } from "../../constants/permissions";
import { useFetch } from "../../hooks/useFetch";
import type { Dispatch } from "../../types";
import { fmtTime } from "../../utils/format";
import {
  computeOperationalStats,
  DATE_RANGE_OPTIONS,
  DateRangeKey,
  filterByDateRange,
} from "../dashboard/dashboardMetrics";
import { ReportPanel } from "../reports/ReportPanel";
import { downloadTextFile, toCsv } from "./exportUtils";

type ReportsTab = "reports" | "analytics";
const MAX_CANDIDATE_INCIDENTS = 12;

export function ReportsAnalyticsPage() {
  const { user } = useAuth();
  const { subscribe, onReconnectSubscribe } = useRealtime();
  const navigate = useNavigate();

  const [tab, setTab] = useState<ReportsTab>("reports");
  const [dateRange, setDateRange] = useState<DateRangeKey>("all");
  const [refreshTick, setRefreshTick] = useState(0);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string>("");

  const canViewDispatches = can(user, PERMISSIONS.DISPATCH_VIEW);
  const canCreateReport = can(user, PERMISSIONS.REPORT_CREATE);
  const canShareReport = can(user, PERMISSIONS.REPORT_SHARE);

  const reloadAll = useCallback(() => {
    setRefreshTick((k) => k + 1);
  }, []);

  useEffect(() => {
    const unsub = subscribe("*", (ev) => {
      if (
        ev.event_type === "report.created" ||
        ev.event_type.startsWith("incident.") ||
        ev.event_type.startsWith("dispatch.")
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

  const candidateKey = useMemo(() => {
    const dispatched = allIncidents.filter((i) => i.status === "dispatched");
    const others = allIncidents.filter((i) => i.status !== "dispatched");
    return [...dispatched, ...others]
      .slice(0, MAX_CANDIDATE_INCIDENTS)
      .map((i) => i.id)
      .join(",");
  }, [allIncidents]);

  const [dispatches, setDispatches] = useState<Dispatch[]>([]);

  useEffect(() => {
    const ids = candidateKey ? candidateKey.split(",") : [];
    if (!canViewDispatches || ids.length === 0) {
      setDispatches([]);
      return;
    }
    let alive = true;
    Promise.allSettled(ids.map((id) => api.dispatches(id))).then((results) => {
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
      setDispatches(collected);
    });
    return () => {
      alive = false;
    };
  }, [canViewDispatches, candidateKey, refreshTick]);

  const filteredIncidents = useMemo(
    () => filterByDateRange(allIncidents, dateRange),
    [allIncidents, dateRange],
  );
  const filteredDispatches = useMemo(
    () => filterByDateRange(dispatches, dateRange),
    [dispatches, dateRange],
  );

  useEffect(() => {
    if (!selectedIncidentId && allIncidents.length > 0) {
      setSelectedIncidentId(allIncidents[0].id);
    }
  }, [allIncidents, selectedIncidentId]);

  const activeIncidentId = selectedIncidentId || allIncidents[0]?.id || null;

  const reportsFetch = useFetch(
    () => (activeIncidentId ? api.reports(activeIncidentId) : Promise.resolve(null)),
    [activeIncidentId, refreshTick],
  );
  const metricsFetch = useFetch(
    () => (activeIncidentId ? api.metrics(activeIncidentId) : Promise.resolve(null)),
    [activeIncidentId, refreshTick],
  );

  const reports = reportsFetch.data?.reports ?? [];
  const stats = useMemo(
    () => computeOperationalStats(filteredIncidents, filteredDispatches),
    [filteredIncidents, filteredDispatches],
  );

  const dispatchedIncidentCount = filteredIncidents.filter((i) => i.status === "dispatched" || i.status === "completed").length;
  const dispatchRatePct =
    filteredIncidents.length > 0 ? `${Math.round((dispatchedIncidentCount / filteredIncidents.length) * 100)}%` : "0%";
  const latencySec = metricsFetch.data?.total_input_to_dispatch_s;

  const exportCsv = () => {
    const csv = toCsv(
      ["id", "status", "scenario", "reported_location", "resolution_status", "latitude", "longitude", "created_at", "updated_at"],
      filteredIncidents.map((i) => [
        i.id,
        i.status,
        i.scenario ?? "unclassified",
        i.reported_location ?? "",
        i.location.resolution_status,
        i.location.latitude,
        i.location.longitude,
        i.created_at,
        i.updated_at,
      ]),
    );
    downloadTextFile(`ciphercop-incidents-${dateRange}.csv`, csv, "text/csv;charset=utf-8");
  };

  const exportJson = () => {
    const payload = {
      exported_at: new Date().toISOString(),
      date_range: dateRange,
      incident_count: filteredIncidents.length,
      dispatch_count: filteredDispatches.length,
      selected_incident_id: activeIncidentId,
      selected_incident_reports: reports,
      incidents: filteredIncidents,
    };
    downloadTextFile(
      `ciphercop-analytics-${dateRange}.json`,
      JSON.stringify(payload, null, 2),
      "application/json",
    );
  };

  const tabs: TabOption<ReportsTab>[] = [
    { id: "reports", label: "Scenario Reports & Sharing", badge: reports.length },
    { id: "analytics", label: "Operational Analytics" },
  ];

  return (
    <div className="ops-page">
      <PageHeader
        title="Reports & Operational Analytics"
        subtitle="Scenario reports, controlled field-officer sharing, cross-incident metrics, and CSV/JSON exports."
        badge={
          <div className="row" style={{ margin: 0 }}>
            <AvailabilityBadge availability="live" />
            <AvailabilityBadge availability="backend_pending" />
          </div>
        }
        actions={
          <div className="dash-toolbar">
            <div className="dash-range-group" role="group" aria-label="Analytics date range">
              {DATE_RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={dateRange === opt.key}
                  className={`dash-range-btn ${dateRange === opt.key ? "active" : ""}`.trim()}
                  onClick={() => setDateRange(opt.key)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button type="button" className="btn-secondary btn-sm" onClick={exportCsv} disabled={filteredIncidents.length === 0}>
              <Download size={13} aria-hidden="true" />
              <span>Export CSV</span>
            </button>
            <button type="button" className="btn-secondary btn-sm" onClick={exportJson}>
              <Download size={13} aria-hidden="true" />
              <span>Export JSON</span>
            </button>
            <button type="button" className="btn-secondary btn-sm" onClick={reloadAll} aria-label="Refresh analytics">
              <RefreshCw size={13} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      <ErrorBanner error={incidentsFetch.error ?? reportsFetch.error} onRetry={reloadAll} />

      <div className="stat-grid">
        <StatCard label="Incidents in Range" value={filteredIncidents.length} meta={`Filter: ${dateRange}`} />
        <StatCard label="Dispatched / Completed" value={dispatchRatePct} meta={`${dispatchedIncidentCount} of ${filteredIncidents.length} incidents`} />
        <StatCard label="Selected Incident Reports" value={reports.length} meta={activeIncidentId ? `Case ${activeIncidentId.slice(0, 8)}` : "No incident selected"} />
        <StatCard
          label="Input → Dispatch Time"
          value={latencySec != null ? `${latencySec.toFixed(1)}s` : "N/A"}
          meta="Measured latency for selected case"
        />
      </div>

      <Tabs tabs={tabs} active={tab} onChange={setTab} ariaLabel="Reports and analytics sections" />

      {tab === "reports" && (
        <div className="ops-page" style={{ gap: "var(--s-3)" }}>
          <Panel title="Incident Case Selection">
            <div className="ops-filter-row" style={{ paddingTop: "var(--s-2)", marginBottom: 0 }}>
              <label style={{ flex: 1, minWidth: 260 }}>
                Incident case for reports
                <select
                  aria-label="Select incident for reports"
                  value={activeIncidentId ?? ""}
                  onChange={(e) => setSelectedIncidentId(e.target.value)}
                >
                  {allIncidents.length === 0 && <option value="">No incidents available</option>}
                  {allIncidents.map((inc) => (
                    <option key={inc.id} value={inc.id}>
                      {inc.id.slice(0, 8)} · {inc.reported_location ?? "No location"} ({inc.status.replace(/_/g, " ")})
                    </option>
                  ))}
                </select>
              </label>
              {activeIncidentId && (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => navigate(`/incidents?selected=${encodeURIComponent(activeIncidentId)}`)}
                >
                  Open Incident Workspace
                </button>
              )}
            </div>
          </Panel>

          {!activeIncidentId ? (
            <Panel title="Scenario Reports">
              <EmptyState icon="reports" title="No incidents available" hint="Create or ingest an incident before generating scenario reports." />
            </Panel>
          ) : reportsFetch.loading && !reportsFetch.data ? (
            <Panel title="Scenario Reports">
              <Skeleton lines={4} />
            </Panel>
          ) : (
            <ReportPanel
              incidentId={activeIncidentId}
              reports={reports}
              canCreate={canCreateReport}
              canShare={canShareReport}
              canView
              onChanged={reloadAll}
            />
          )}
        </div>
      )}

      {tab === "analytics" && (
        <div className="ops-page" style={{ gap: "var(--s-3)" }}>
          <div className="banner banner-info" role="status">
            Charts below aggregate live loaded <code>/incidents</code> ({filteredIncidents.length}) and simulated <code>/dispatches</code> ({filteredDispatches.length}) records. Dedicated server-side warehouse trend and PDF report-scheduling endpoints remain <strong>Backend Integration Pending</strong>.
          </div>

          <div className="ops-grid-2">
            <Panel title="Incident Breakdown by Scenario">
              <DonutChart
                segments={stats.scenarioSegments}
                centerValue={filteredIncidents.length}
                centerLabel="Incidents"
                emptyMessage="No incidents in the selected date range."
              />
            </Panel>

            <Panel title="Workflow Status & Simulated Sorties" badge={<SimulatedBadge label="DISPATCHES SIMULATED" />}>
              <div className="dash-stats-stack">
                <div className="dash-chart-block">
                  <h4>Incidents by Workflow Status</h4>
                  <BarChart bars={stats.statusBars} emptyMessage="No workflow breakdown available." />
                </div>
                <div className="dash-chart-block">
                  <h4>Simulated Dispatch Outcomes (Up to 12 Cases)</h4>
                  <BarChart bars={stats.dispatchBars} emptyMessage="No simulated dispatch records in scope." />
                </div>
              </div>
              <p className="small muted" style={{ marginTop: "var(--s-3)", marginBottom: 0 }}>
                Snapshot generated at {fmtTime(new Date().toISOString())}.
              </p>
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
