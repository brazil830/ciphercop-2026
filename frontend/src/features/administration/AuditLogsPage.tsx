import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Download, RefreshCw } from "lucide-react";
import { api } from "../../api/endpoints";
import { can, useAuth } from "../../app/AuthContext";
import {
  AvailabilityBadge,
  Badge,
  EmptyState,
  ErrorBanner,
  Panel,
  StatusBadge,
} from "../../components/Common";
import { Column, DataTable } from "../../components/data-display/DataTable";
import { Pagination } from "../../components/data-display/Pagination";
import { FilterBar } from "../../components/forms/FilterBar";
import { PageHeader } from "../../components/navigation/PageHeader";
import { PERMISSIONS } from "../../constants/permissions";
import { useFetch } from "../../hooks/useFetch";
import type { AuditEvent } from "../../types";
import { fmtTime } from "../../utils/format";
import { AuditFilters, EMPTY_FILTERS, filterAudit } from "../audit/AuditPanel";
import { downloadTextFile, toCsv } from "../analytics/exportUtils";

const PAGE_SIZE = 50;

export function AuditLogsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [refreshTick, setRefreshTick] = useState(0);
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_FILTERS);
  const [incidentFilter, setIncidentFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  const hasGlobalAudit = can(user, PERMISSIONS.AUDIT_VIEW_ALL);

  const reloadAll = useCallback(() => {
    setRefreshTick((k) => k + 1);
  }, []);

  const auditFetch = useFetch(
    () =>
      api.audit({
        incident_id: incidentFilter.trim() || undefined,
        action: filters.action.trim() || undefined,
        result: filters.result || undefined,
        limit: PAGE_SIZE,
        offset,
      }),
    [incidentFilter, filters.action, filters.result, offset, refreshTick],
  );

  const serverItems = auditFetch.data?.items ?? [];
  const total = auditFetch.data?.total ?? 0;
  const shown = filterAudit(serverItems, filters);
  const selectedEvent = shown.find((e) => e.id === selectedEventId) ?? shown[0] ?? null;

  const hasActiveFilters =
    filters.actor !== "" ||
    filters.action !== "" ||
    filters.result !== "" ||
    filters.from !== "" ||
    filters.to !== "" ||
    incidentFilter.trim() !== "";

  const resetFilters = () => {
    setFilters(EMPTY_FILTERS);
    setIncidentFilter("");
    setOffset(0);
  };

  const exportCsv = () => {
    const csv = toCsv(
      ["id", "created_at", "action", "result", "actor_user_id", "incident_id", "target_type", "target_id", "reason", "correlation_id"],
      shown.map((e) => [
        e.id,
        e.created_at,
        e.action,
        e.result,
        e.actor_user_id ?? "system",
        e.incident_id ?? "",
        e.target_type ?? "",
        e.target_id ?? "",
        e.reason ?? "",
        e.correlation_id ?? "",
      ]),
    );
    downloadTextFile("ciphercop-audit-logs.csv", csv, "text/csv;charset=utf-8");
  };

  const exportJson = () => {
    downloadTextFile(
      "ciphercop-audit-logs.json",
      JSON.stringify({ exported_at: new Date().toISOString(), count: shown.length, events: shown }, null, 2),
      "application/json",
    );
  };

  const columns: Column<AuditEvent>[] = [
    { key: "created_at", header: "Time", render: (e) => <span className="num small">{fmtTime(e.created_at)}</span> },
    {
      key: "action",
      header: "Action",
      render: (e) => (
        <div>
          <strong>{e.action}</strong>
          {e.reason && <div className="small muted">{e.reason}</div>}
        </div>
      ),
    },
    { key: "result", header: "Result", render: (e) => <StatusBadge status={e.result} /> },
    {
      key: "actor_user_id",
      header: "Actor",
      render: (e) => <span className="mono small">{e.actor_user_id ? e.actor_user_id.slice(0, 8) : "system"}</span>,
    },
    {
      key: "incident_id",
      header: "Incident",
      render: (e) => (e.incident_id ? <span className="mono small">{e.incident_id.slice(0, 8)}</span> : <span className="muted">—</span>),
    },
    {
      key: "target",
      header: "Target",
      render: (e) => (
        <span className="small muted">{e.target_type ? `${e.target_type} ${e.target_id?.slice(0, 8) ?? ""}` : "—"}</span>
      ),
    },
  ];

  return (
    <div className="ops-page">
      <PageHeader
        title="Audit Logs Explorer"
        subtitle="Immutable append-only operational, RBAC denial, and safety decision trail from GET /audit-events."
        badge={
          <div className="row" style={{ margin: 0 }}>
            <AvailabilityBadge availability="live" />
            <Badge tone={hasGlobalAudit ? "info" : "neutral"}>
              {hasGlobalAudit ? "GLOBAL SCOPE (audit.view_all)" : "LIMITED SCOPE (audit.view_limited)"}
            </Badge>
          </div>
        }
        actions={
          <div className="row" style={{ margin: 0 }}>
            <button type="button" className="btn-secondary btn-sm" onClick={exportCsv} disabled={shown.length === 0}>
              <Download size={13} aria-hidden="true" />
              <span>Export CSV</span>
            </button>
            <button type="button" className="btn-secondary btn-sm" onClick={exportJson} disabled={shown.length === 0}>
              <Download size={13} aria-hidden="true" />
              <span>Export JSON</span>
            </button>
            <button type="button" className="btn-secondary btn-sm" onClick={reloadAll} aria-label="Refresh audit logs">
              <RefreshCw size={13} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      <ErrorBanner error={auditFetch.error} onRetry={reloadAll} />

      <div className="ops-split">
        <Panel title={`Audit Trail (${total} total records)`}>
          <div style={{ paddingTop: "var(--s-2)" }}>
            <FilterBar hasActiveFilters={hasActiveFilters} onReset={resetFilters}>
              <input
                aria-label="Filter incident id"
                placeholder="Incident UUID"
                value={incidentFilter}
                onChange={(e) => {
                  setIncidentFilter(e.target.value);
                  setOffset(0);
                }}
                style={{ width: 150 }}
              />
              <input
                aria-label="Filter actor"
                placeholder="Actor id / system"
                value={filters.actor}
                onChange={(e) => setFilters((f) => ({ ...f, actor: e.target.value }))}
                style={{ width: 135 }}
              />
              <input
                aria-label="Filter action"
                placeholder="Action (e.g. dispatch)"
                value={filters.action}
                onChange={(e) => {
                  setFilters((f) => ({ ...f, action: e.target.value }));
                  setOffset(0);
                }}
                style={{ width: 150 }}
              />
              <select
                aria-label="Filter result"
                value={filters.result}
                onChange={(e) => {
                  setFilters((f) => ({ ...f, result: e.target.value }));
                  setOffset(0);
                }}
              >
                <option value="">Any result</option>
                <option value="success">success</option>
                <option value="denied">denied</option>
                <option value="failure">failure</option>
              </select>
              <input
                aria-label="Filter from"
                type="datetime-local"
                value={filters.from}
                onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))}
              />
              <input
                aria-label="Filter to"
                type="datetime-local"
                value={filters.to}
                onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))}
              />
            </FilterBar>
          </div>
          <DataTable
            columns={columns}
            rows={shown}
            rowKey={(e) => e.id}
            loading={auditFetch.loading && !auditFetch.data}
            selectedKey={selectedEvent?.id ?? null}
            onRowClick={(e) => setSelectedEventId(e.id)}
            emptyMessage="No audit events match the selected filters."
            testId="global-audit-table"
          />
          {total > PAGE_SIZE && (
            <Pagination total={total} limit={PAGE_SIZE} offset={offset} onOffsetChange={setOffset} />
          )}
        </Panel>

        <Panel
          title="Audit Event Inspector"
          actions={
            selectedEvent?.incident_id && (
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => navigate(`/incidents?selected=${encodeURIComponent(selectedEvent.incident_id!)}`)}
              >
                Open Incident
              </button>
            )
          }
        >
          {!selectedEvent ? (
            <EmptyState icon="reports" title="No audit event selected" hint="Select a row from the audit trail to inspect correlation IDs and metadata." />
          ) : (
            <div data-testid="audit-inspector">
              <dl className="fields">
                <dt>Event ID</dt>
                <dd className="mono">{selectedEvent.id}</dd>
                <dt>Action / Result</dt>
                <dd>
                  <strong>{selectedEvent.action}</strong> (<StatusBadge status={selectedEvent.result} />)
                </dd>
                <dt>Actor User ID</dt>
                <dd className="mono">{selectedEvent.actor_user_id ?? "system"}</dd>
                <dt>Correlation ID</dt>
                <dd className="mono">{selectedEvent.correlation_id ?? "—"}</dd>
                <dt>Reason</dt>
                <dd>{selectedEvent.reason ?? "—"}</dd>
                <dt>Timestamp</dt>
                <dd>{fmtTime(selectedEvent.created_at)}</dd>
              </dl>
              <h4 style={{ marginTop: "var(--s-3)" }}>Event Metadata JSON</h4>
              <pre className="ops-mono-pre">{JSON.stringify(selectedEvent.metadata ?? {}, null, 2)}</pre>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
