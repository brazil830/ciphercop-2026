import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Download, Lock, RefreshCw } from "lucide-react";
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
  StatusBadge,
} from "../../components/Common";
import { Tabs, TabOption } from "../../components/common/Tabs";
import { Column, DataTable } from "../../components/data-display/DataTable";
import { Pagination } from "../../components/data-display/Pagination";
import { FilterBar } from "../../components/forms/FilterBar";
import { SearchBar } from "../../components/forms/SearchBar";
import { PageHeader } from "../../components/navigation/PageHeader";
import { PERMISSIONS } from "../../constants/permissions";
import { useFetch } from "../../hooks/useFetch";
import type { Observation, Report, SortState } from "../../types";
import { fmtConfidence, fmtTime } from "../../utils/format";

type EvidenceTab = "observations" | "inputs" | "reports" | "integrity";
const PAGE_SIZE = 8;

interface InputRecord {
  input_id: string;
  incident_id: string | null;
  transcript: string | null;
  processing_status: string;
  source_type: string;
  source_priority: number;
  received_at: string;
  provenance?: Record<string, unknown>;
}

export function EvidenceManagementPage() {
  const { user } = useAuth();
  const { subscribe, onReconnectSubscribe } = useRealtime();
  const navigate = useNavigate();

  const [tab, setTab] = useState<EvidenceTab>("observations");
  const [refreshTick, setRefreshTick] = useState(0);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string>("");
  const [selectedObsId, setSelectedObsId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [sort, setSort] = useState<SortState>({ key: "observed_at", direction: "desc" });
  const [offset, setOffset] = useState(0);

  const canViewReports = can(user, PERMISSIONS.REPORT_VIEW);

  const reloadAll = useCallback(() => {
    setRefreshTick((k) => k + 1);
  }, []);

  useEffect(() => {
    const unsub = subscribe("*", (ev) => {
      if (ev.event_type.startsWith("incident.") || ev.event_type === "density.updated" || ev.event_type === "report.created") {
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
  const incidents = incidentsFetch.data?.items ?? [];

  useEffect(() => {
    if (!selectedIncidentId && incidents.length > 0) {
      setSelectedIncidentId(incidents[0].id);
    }
  }, [incidents, selectedIncidentId]);

  const activeIncidentId = selectedIncidentId || incidents[0]?.id || null;

  const obsFetch = useFetch(
    () => (activeIncidentId ? api.observations(activeIncidentId) : Promise.resolve(null)),
    [activeIncidentId, refreshTick],
  );
  const metricsFetch = useFetch(
    () => (activeIncidentId ? api.metrics(activeIncidentId) : Promise.resolve(null)),
    [activeIncidentId, refreshTick],
  );
  const reportsFetch = useFetch(
    () => (activeIncidentId && canViewReports ? api.reports(activeIncidentId) : Promise.resolve(null)),
    [activeIncidentId, canViewReports, refreshTick],
  );
  const integrityFetch = useFetch(
    () => (activeIncidentId ? api.evidenceIntegrity(activeIncidentId) : Promise.resolve(null)),
    [activeIncidentId, refreshTick],
  );

  const inputIdsKey = useMemo(
    () =>
      (metricsFetch.data?.inputs ?? [])
        .slice(0, 5)
        .map((i) => i.input_id)
        .join(","),
    [metricsFetch.data?.inputs],
  );

  const [inputs, setInputs] = useState<InputRecord[]>([]);
  const [inputsLoading, setInputsLoading] = useState(false);

  useEffect(() => {
    const ids = inputIdsKey ? inputIdsKey.split(",") : [];
    if (ids.length === 0) {
      setInputs([]);
      setInputsLoading(false);
      return;
    }
    let alive = true;
    setInputsLoading(true);
    Promise.allSettled(ids.map((id) => api.input(id)))
      .then((results) => {
        if (!alive) return;
        const ok: InputRecord[] = [];
        for (const r of results) {
          if (r.status === "fulfilled") ok.push(r.value);
        }
        setInputs(ok);
      })
      .finally(() => {
        if (alive) setInputsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [inputIdsKey, refreshTick]);

  useEffect(() => {
    setOffset(0);
    setSelectedObsId(null);
  }, [activeIncidentId, search, sourceFilter]);

  const observations = obsFetch.data?.observations ?? [];
  const reports = reportsFetch.data?.reports ?? [];
  const failedStagesCount = metricsFetch.data?.failed_stages.length ?? 0;

  const filteredObs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = observations.filter((o) => {
      if (sourceFilter !== "all" && o.source !== sourceFilter) return false;
      if (q) {
        const hay = `${o.id} ${o.observation_type} ${o.source} ${o.model_name ?? ""} ${JSON.stringify(o.value ?? {})}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    rows.sort((a, b) => {
      let cmp = 0;
      if (sort.key === "source") cmp = a.source.localeCompare(b.source);
      else if (sort.key === "type") cmp = a.observation_type.localeCompare(b.observation_type);
      else cmp = a.observed_at.localeCompare(b.observed_at);
      return sort.direction === "asc" ? cmp : -cmp;
    });
    return rows;
  }, [observations, sourceFilter, search, sort]);

  const pagedObs = useMemo(() => filteredObs.slice(offset, offset + PAGE_SIZE), [filteredObs, offset]);
  const selectedObs = useMemo(
    () => filteredObs.find((o) => o.id === selectedObsId) ?? pagedObs[0] ?? null,
    [filteredObs, selectedObsId, pagedObs],
  );

  const exportProvenanceJson = () => {
    if (!activeIncidentId) return;
    const payload = {
      exported_at: new Date().toISOString(),
      incident_id: activeIncidentId,
      note: "Authorized provenance metadata export. Server storage_ref filesystem paths remain withheld by security policy.",
      inputs,
      observations,
      reports,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ciphercop-evidence-${activeIncidentId.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const obsColumns: Column<Observation>[] = [
    { key: "id", header: "Observation ID", render: (o) => <span className="mono">{o.id.slice(0, 8)}</span> },
    { key: "type", header: "Type", sortable: true, render: (o) => <strong>{o.observation_type}</strong> },
    {
      key: "source",
      header: "Source",
      sortable: true,
      render: (o) => (
        <span className="row" style={{ margin: 0 }}>
          <span>{o.source}</span>
          {o.is_simulated && <SimulatedBadge label="SIM" />}
        </span>
      ),
    },
    { key: "confidence", header: "Confidence", render: (o) => <span className="num small">{fmtConfidence(o.confidence)}</span> },
    { key: "review_status", header: "Review", render: (o) => <StatusBadge status={o.review_status} /> },
    { key: "observed_at", header: "Observed", sortable: true, render: (o) => <span className="small muted num">{fmtTime(o.observed_at)}</span> },
  ];

  const inputColumns: Column<InputRecord>[] = [
    { key: "input_id", header: "Input ID", render: (r) => <span className="mono">{r.input_id.slice(0, 8)}</span> },
    { key: "source_type", header: "Source Type", render: (r) => <strong>{r.source_type}</strong> },
    { key: "source_priority", header: "Priority", render: (r) => <span className="num">P{r.source_priority}</span> },
    { key: "processing_status", header: "Status", render: (r) => <StatusBadge status={r.processing_status} /> },
    {
      key: "transcript",
      header: "Transcript / Note",
      render: (r) => <span className="small">{r.transcript ?? <span className="muted">No text transcript</span>}</span>,
    },
    { key: "received_at", header: "Received", render: (r) => <span className="small muted num">{fmtTime(r.received_at)}</span> },
  ];

  const reportColumns: Column<Report>[] = [
    { key: "report_id", header: "Report ID", render: (r) => <span className="mono">{r.report_id.slice(0, 8)}</span> },
    { key: "scenario", header: "Scenario", render: (r) => <strong>{r.scenario.replace(/_/g, " ")}</strong> },
    { key: "summary", header: "Summary", render: (r) => <span className="small">{r.summary}</span> },
    { key: "findings", header: "Findings", render: (r) => <span className="num">{r.findings.length}</span> },
    { key: "created_at", header: "Created", render: (r) => <span className="small muted num">{fmtTime(r.created_at)}</span> },
  ];

  const tabs: TabOption<EvidenceTab>[] = [
    { id: "observations", label: "Observations", badge: observations.length },
    { id: "inputs", label: "Ingested Inputs", badge: inputs.length },
    { id: "reports", label: "Reports", badge: reports.length },
    { id: "integrity", label: "Media & Chain of Custody" },
  ];

  return (
    <div className="ops-page">
      <PageHeader
        title="Evidence Management"
        subtitle="Audit-traceable observation provenance, ingested source records, and controlled report metadata."
        badge={
          <div className="row" style={{ margin: 0 }}>
            <AvailabilityBadge availability="live" />
          </div>
        }
        actions={
          <div className="row" style={{ margin: 0 }}>
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={!activeIncidentId}
              onClick={exportProvenanceJson}
            >
              <Download size={13} aria-hidden="true" />
              <span>Export Metadata JSON</span>
            </button>
            <button type="button" className="btn-secondary btn-sm" onClick={reloadAll} aria-label="Refresh evidence">
              <RefreshCw size={13} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      <div className="banner banner-info" role="status">
        <Lock size={13} aria-hidden="true" style={{ verticalAlign: "text-bottom", marginRight: 6 }} />
        Server filesystem paths (<code>storage_ref</code>) and raw binary files are withheld from API responses by backend security policy.
      </div>

      <ErrorBanner error={incidentsFetch.error ?? obsFetch.error} onRetry={reloadAll} />

      <Panel title="Evidence Case Filter">
        <div className="ops-filter-row" style={{ paddingTop: "var(--s-2)", marginBottom: 0 }}>
          <label style={{ flex: 1, minWidth: 260 }}>
            Select incident case
            <select
              aria-label="Select incident case"
              value={activeIncidentId ?? ""}
              onChange={(e) => setSelectedIncidentId(e.target.value)}
            >
              {incidents.length === 0 && <option value="">No incidents available</option>}
              {incidents.map((inc) => (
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

      <div className="stat-grid">
        <StatCard label="Ingested Inputs" value={inputs.length} meta="Audio, walkie-talkie & fixture refs" />
        <StatCard label="Recorded Observations" value={observations.length} meta="Extracted, density & status logs" />
        <StatCard label="Scenario Reports" value={canViewReports ? reports.length : "Restricted"} meta="Authorized incident summaries" />
        <StatCard label="Failed Stages" value={failedStagesCount} meta="Logged transparently in metrics" />
      </div>

      <Tabs tabs={tabs} active={tab} onChange={setTab} ariaLabel="Evidence management sections" />

      {!activeIncidentId ? (
        <Panel title="No incident selected">
          <EmptyState icon="inbox" title="No incidents available" />
        </Panel>
      ) : (
        <>
          {tab === "observations" && (
            <div className="ops-split">
              <Panel title="Observation Provenance Records">
                <div style={{ paddingTop: "var(--s-2)" }}>
                  <div style={{ marginBottom: "var(--s-2)" }}>
                    <SearchBar
                      value={search}
                      onChange={setSearch}
                      placeholder="Search observation ID, model, payload..."
                      ariaLabel="Search observations"
                    />
                  </div>
                  <FilterBar
                    hasActiveFilters={search.trim() !== "" || sourceFilter !== "all"}
                    onReset={() => {
                      setSearch("");
                      setSourceFilter("all");
                    }}
                  >
                    <select aria-label="Filter evidence source" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
                      <option value="all">All sources</option>
                      <option value="walkie_talkie">walkie talkie</option>
                      <option value="cctv">cctv</option>
                      <option value="drone_feed">drone feed</option>
                      <option value="public_info">public info</option>
                      <option value="cell_tower">cell tower</option>
                    </select>
                  </FilterBar>
                </div>
                <DataTable
                  columns={obsColumns}
                  rows={pagedObs}
                  rowKey={(o) => o.id}
                  loading={obsFetch.loading && !obsFetch.data}
                  selectedKey={selectedObs?.id ?? null}
                  onRowClick={(o) => setSelectedObsId(o.id)}
                  sort={sort}
                  onSort={setSort}
                  emptyMessage="No observations match your filters."
                  testId="evidence-observations-table"
                />
                {filteredObs.length > PAGE_SIZE && (
                  <Pagination total={filteredObs.length} limit={PAGE_SIZE} offset={offset} onOffsetChange={setOffset} />
                )}
              </Panel>

              <Panel title="Observation Metadata Detail">
                {!selectedObs ? (
                  <EmptyState icon="reports" title="No observation selected" hint="Click any row to inspect structured evidence metadata." />
                ) : (
                  <div data-testid="evidence-detail">
                    <dl className="fields">
                      <dt>Observation ID</dt>
                      <dd className="mono">{selectedObs.id}</dd>
                      <dt>Type / Source</dt>
                      <dd>
                        {selectedObs.observation_type} · {selectedObs.source}
                      </dd>
                      <dt>Model / Simulated</dt>
                      <dd>
                        {selectedObs.model_name ?? "n/a"} · {selectedObs.is_simulated ? "SIMULATED" : "Live model"}
                      </dd>
                      <dt>Observed At</dt>
                      <dd>{fmtTime(selectedObs.observed_at)}</dd>
                    </dl>
                    <h4 style={{ marginTop: "var(--s-3)" }}>Structured Value Payload</h4>
                    <pre className="ops-mono-pre">{JSON.stringify(selectedObs.value ?? {}, null, 2)}</pre>
                  </div>
                )}
              </Panel>
            </div>
          )}

          {tab === "inputs" && (
            <Panel title="Ingested Input Records (Sanitized Provenance)">
              {inputsLoading && inputs.length === 0 ? (
                <Skeleton lines={4} />
              ) : (
                <DataTable
                  columns={inputColumns}
                  rows={inputs}
                  rowKey={(r) => r.input_id}
                  emptyMessage="No input provenance records linked to this incident."
                  testId="evidence-inputs-table"
                />
              )}
            </Panel>
          )}

          {tab === "reports" && (
            <Panel
              title="Authorized Scenario Reports"
              actions={
                <button type="button" className="btn-secondary btn-sm" onClick={() => navigate("/reports")}>
                  Open Reports View
                </button>
              }
            >
              {!canViewReports ? (
                <div className="banner banner-warn" role="status">
                  Your role lacks <code>report.view</code> permission.
                </div>
              ) : (
                <DataTable
                  columns={reportColumns}
                  rows={reports}
                  rowKey={(r) => r.report_id}
                  loading={reportsFetch.loading && !reportsFetch.data}
                  onRowClick={() => navigate("/reports")}
                  emptyMessage="No scenario reports generated for this incident yet."
                  testId="evidence-reports-table"
                />
              )}
            </Panel>
          )}

          {tab === "integrity" && (
            <Panel
              title="Binary Media Streaming, Hashing & Chain-of-Custody Exports"
              badge={<AvailabilityBadge availability={integrityFetch.data ? "live" : "backend_pending"} />}
            >
              {!integrityFetch.data ? (
                <EmptyState
                  icon="shield"
                  title="Backend integration pending"
                  hint="Authenticated audio/video media streaming endpoints, cryptographic SHA-256 checksum verification UI, and signed PDF/ZIP evidence bundle exports require dedicated backend APIs. Fake media galleries and synthetic file hashes are intentionally omitted."
                />
              ) : (
                <div data-testid="evidence-integrity-ledger">
                  <div className="banner banner-ok" role="status">
                    Cryptographic Chain Status: <strong>{integrityFetch.data.chain_status.toUpperCase()}</strong> · Head Digest:{" "}
                    <code className="mono">{integrityFetch.data.head_sha256.slice(0, 24)}...</code> ({integrityFetch.data.total_artifacts} artifacts verified)
                  </div>
                  <div className="ops-priority-list" style={{ marginTop: "var(--s-3)" }}>
                    {integrityFetch.data.records.map((rec) => (
                      <article key={rec.artifact_id} className="ops-priority-item">
                        <div className="ops-card-head">
                          <div className="row" style={{ margin: 0 }}>
                            <strong>{rec.artifact_type}</strong>
                            <span className="mono small muted">{rec.artifact_id.slice(0, 8)}</span>
                          </div>
                          <StatusBadge status={rec.verification_status} />
                        </div>
                        <div className="small muted">{rec.custody_note}</div>
                        <div className="ops-meta-list">
                          <span>SHA-256: <code className="mono">{rec.sha256.slice(0, 20)}...</code></span>
                          <span>Prev: <code className="mono">{rec.previous_sha256.slice(0, 16)}...</code></span>
                          <span>Recorded: {fmtTime(rec.recorded_at)}</span>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              )}
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
