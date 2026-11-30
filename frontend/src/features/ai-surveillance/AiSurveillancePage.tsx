import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { RefreshCw, ShieldCheck } from "lucide-react";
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
import { MetricBar } from "../../components/charts/MetricBar";
import { Column, DataTable } from "../../components/data-display/DataTable";
import { PageHeader } from "../../components/navigation/PageHeader";
import { PERMISSIONS } from "../../constants/permissions";
import { useFetch } from "../../hooks/useFetch";
import type { Observation, Scenario } from "../../types";
import { fmtConfidence, fmtTime, STAGE_LABEL } from "../../utils/format";
import { DensityView } from "../density/DensityPanel";

type AiTab = "density" | "speech" | "verification";
const SCENARIOS: Scenario[] = ["crowd", "protest", "crime_scene"];

export function AiSurveillancePage() {
  const { user, features } = useAuth();
  const { subscribe, onReconnectSubscribe } = useRealtime();
  const navigate = useNavigate();

  const [tab, setTab] = useState<AiTab>("density");
  const [refreshTick, setRefreshTick] = useState(0);
  const [selectedId, setSelectedId] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<Error | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState("all");

  const canRunDensity = can(user, PERMISSIONS.ANALYSIS_RUN);
  const canClassify = can(user, PERMISSIONS.INCIDENT_CLASSIFY);

  const reloadAll = useCallback(() => {
    setRefreshTick((k) => k + 1);
  }, []);

  useEffect(() => {
    const unsub = subscribe("*", (ev) => {
      if (
        ev.event_type === "density.updated" ||
        ev.event_type.startsWith("incident.")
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
  const incidents = incidentsFetch.data?.items ?? [];

  useEffect(() => {
    if (!selectedId && incidents.length > 0) {
      setSelectedId(incidents[0].id);
    }
  }, [incidents, selectedId]);

  const activeIncidentId = selectedId || incidents[0]?.id || null;

  const detailFetch = useFetch(
    () => (activeIncidentId ? api.incident(activeIncidentId) : Promise.resolve(null)),
    [activeIncidentId, refreshTick],
  );
  const densityFetch = useFetch(
    () => (activeIncidentId ? api.density(activeIncidentId) : Promise.resolve(null)),
    [activeIncidentId, refreshTick],
  );
  const metricsFetch = useFetch(
    () => (activeIncidentId ? api.metrics(activeIncidentId) : Promise.resolve(null)),
    [activeIncidentId, refreshTick],
  );
  const detectionsFetch = useFetch(
    () => (activeIncidentId ? api.aiDetections(activeIncidentId) : Promise.resolve(null)),
    [activeIncidentId, refreshTick],
  );
  const detections = detectionsFetch.data?.items ?? [];

  const handleReviewDetection = async (detectionId: string, reviewStatus: "verified" | "false_positive") => {
    setBusy(true);
    setActionError(null);
    try {
      await api.reviewAiDetection(detectionId, reviewStatus);
      setActionNotice(`Detection marked as ${reviewStatus.replace(/_/g, " ")}.`);
      reloadAll();
    } catch (err) {
      setActionError(err as Error);
    } finally {
      setBusy(false);
    }
  };

  const firstInputId = metricsFetch.data?.inputs[0]?.input_id ?? null;
  const inputFetch = useFetch(
    () => (firstInputId ? api.input(firstInputId) : Promise.resolve(null)),
    [firstInputId, refreshTick],
  );

  const observations = detailFetch.data?.observations ?? [];
  const classificationObs = useMemo(
    () =>
      [...observations]
        .filter((o) => o.observation_type === "classification")
        .sort((a, b) => b.observed_at.localeCompare(a.observed_at))[0] ?? null,
    [observations],
  );

  const filteredObservations = useMemo(() => {
    if (sourceFilter === "all") return observations;
    return observations.filter((o) => o.source === sourceFilter);
  }, [observations, sourceFilter]);

  const runAnalysis = async (sources: string[]) => {
    if (!activeIncidentId) return;
    setBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      await api.runDensity(activeIncidentId, sources);
      setActionNotice(`Density analysis executed (${sources.join(" + ")}).`);
      reloadAll();
    } catch (err) {
      setActionError(err as Error);
    } finally {
      setBusy(false);
    }
  };

  const confirmScenario = async (scenario: Scenario) => {
    if (!activeIncidentId) return;
    setBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      await api.classify(activeIncidentId, scenario, "AI Surveillance operator verification");
      setActionNotice(`Scenario verified as "${scenario.replace(/_/g, " ")}".`);
      reloadAll();
    } catch (err) {
      setActionError(err as Error);
    } finally {
      setBusy(false);
    }
  };

  const obsColumns: Column<Observation>[] = [
    {
      key: "observation_type",
      header: "Type",
      render: (o) => <strong>{o.observation_type}</strong>,
    },
    {
      key: "source",
      header: "Source",
      render: (o) => (
        <span className="row" style={{ margin: 0 }}>
          <span>{o.source}</span>
          {o.is_simulated && <SimulatedBadge label="SIM" />}
        </span>
      ),
    },
    {
      key: "model_name",
      header: "Model",
      render: (o) => <span className="small mono">{o.model_name ?? "rule/system"}</span>,
    },
    {
      key: "confidence",
      header: "Confidence",
      render: (o) => <span className="num small">{fmtConfidence(o.confidence)}</span>,
    },
    {
      key: "review_status",
      header: "Review Status",
      render: (o) => <StatusBadge status={o.review_status} />,
    },
    {
      key: "observed_at",
      header: "Observed",
      render: (o) => <span className="small muted num">{fmtTime(o.observed_at)}</span>,
    },
  ];

  const tabs: TabOption<AiTab>[] = [
    { id: "density", label: "YOLO Crowd & Aerial Density", badge: densityFetch.data?.estimates.length ?? 0 },
    { id: "speech", label: "Whisper Speech & Classification" },
    { id: "verification", label: "Observations & Policy", badge: observations.length },
  ];

  const primaryInputMetric = metricsFetch.data?.inputs[0] ?? null;

  return (
    <div className="ops-page">
      <PageHeader
        title="AI Surveillance & Human Verification"
        subtitle="YOLOv8n crowd density inference, Whisper base speech extraction, and strict human-in-the-loop review."
        badge={
          <div className="row" style={{ margin: 0 }}>
            <AvailabilityBadge availability="live" />
            <SimulatedBadge label="CELL-TOWER SIMULATED" />
          </div>
        }
        actions={
          <button type="button" className="btn-secondary btn-sm" onClick={reloadAll} aria-label="Refresh AI surveillance">
            <RefreshCw size={13} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        }
      />

      <ErrorBanner error={incidentsFetch.error ?? detailFetch.error ?? densityFetch.error ?? actionError} onRetry={reloadAll} />
      {actionNotice && (
        <div className="banner banner-ok" role="status">
          {actionNotice}
        </div>
      )}

      <Panel title="Target Incident Selection">
        <div className="ops-filter-row" style={{ paddingTop: "var(--s-2)", marginBottom: 0 }}>
          <label style={{ flex: 1, minWidth: 260 }}>
            Incident under AI review
            <select
              aria-label="Select incident for AI analysis"
              value={activeIncidentId ?? ""}
              onChange={(e) => {
                setSelectedId(e.target.value);
                setActionNotice(null);
                setActionError(null);
              }}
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
              Open Full Incident Workspace
            </button>
          )}
        </div>
      </Panel>

      <div className="stat-grid">
        <StatCard
          label="Scenario Confirmation"
          value={detailFetch.data?.scenario ? detailFetch.data.scenario.replace(/_/g, " ") : "Unconfirmed"}
          meta={
            classificationObs?.value?.proposed_scenario
              ? `Proposed: ${String(classificationObs.value.proposed_scenario)}`
              : "No proposal recorded"
          }
        />
        <StatCard
          label="Pipeline Status"
          value={primaryInputMetric?.processing_status ?? "No input"}
          meta={
            metricsFetch.data?.total_input_to_dispatch_s != null
              ? `Input→Dispatch: ${metricsFetch.data.total_input_to_dispatch_s.toFixed(1)}s`
              : "Latency recorded once dispatched"
          }
        />
        <StatCard
          label="Density Estimates"
          value={densityFetch.data?.estimates.length ?? 0}
          meta={`Selected source: ${densityFetch.data?.selected_source ?? "none"}`}
        />
        <StatCard
          label="Biometric Matching"
          value={features?.face_match_enabled ? "P2 Gated" : "Disabled"}
          meta="Zero silent facial recognition enforced"
          badge={<ShieldCheck size={15} aria-hidden="true" />}
        />
      </div>

      <Tabs tabs={tabs} active={tab} onChange={setTab} ariaLabel="AI surveillance views" />

      {!activeIncidentId ? (
        <Panel title="No incident available">
          <EmptyState icon="search" title="No incidents found" hint="Submit an incident audio or transcript first." />
        </Panel>
      ) : (
        <>
          {tab === "density" && (
            <Panel
              title="YOLOv8n Crowd & Aerial Density Analysis"
              badge={<SimulatedBadge label="CELL-TOWER SIMULATED" />}
              actions={
                canRunDensity && (
                  <div className="row" style={{ margin: 0 }}>
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      disabled={busy}
                      onClick={() => runAnalysis(["cctv"])}
                    >
                      Run CCTV YOLO Analysis
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      disabled={busy}
                      onClick={() => runAnalysis(["cctv", "cell_tower"])}
                    >
                      Compare CCTV + Cell Tower (Sim)
                    </button>
                  </div>
                )
              }
            >
              {densityFetch.loading && !densityFetch.data ? (
                <Skeleton lines={4} />
              ) : densityFetch.data ? (
                <DensityView density={densityFetch.data} />
              ) : (
                <EmptyState icon="search" title="Density unavailable" />
              )}
            </Panel>
          )}

          {tab === "speech" && (
            <div className="ops-grid-2">
              <Panel title="Whisper Base Speech Transcript & Stages">
                <h4>Transcribed Audio / Radio Text</h4>
                {inputFetch.loading && !inputFetch.data && firstInputId ? (
                  <Skeleton lines={2} />
                ) : (
                  <p className="transcript" data-testid="ai-transcript">
                    {inputFetch.data?.transcript ?? <span className="muted">No input transcript associated yet.</span>}
                  </p>
                )}
                {primaryInputMetric && (
                  <>
                    <h4 style={{ marginTop: "var(--s-3)" }}>Processing Stages</h4>
                    {Object.entries(primaryInputMetric.stage_status).map(([stage, info]) => {
                      const dur = primaryInputMetric.durations_s[stage];
                      return (
                        <div key={stage} style={{ marginBottom: "var(--s-2)" }}>
                          <div className="ops-card-head">
                            <span className="small">{STAGE_LABEL[stage] ?? stage}</span>
                            <span className="row" style={{ margin: 0 }}>
                              <StatusBadge status={info.status} />
                              {dur != null && <span className="small muted num">{dur.toFixed(2)}s</span>}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </>
                )}
              </Panel>

              <Panel title="Scenario Extraction & Operator Verification">
                {classificationObs ? (
                  <>
                    <dl className="fields">
                      <dt>Candidate label</dt>
                      <dd>{String(classificationObs.value?.incident_type_candidate ?? "none")}</dd>
                      <dt>Proposed scenario</dt>
                      <dd>
                        <strong>{String(classificationObs.value?.proposed_scenario ?? "none")}</strong>
                      </dd>
                      <dt>Model</dt>
                      <dd className="mono">{classificationObs.model_name ?? "rule-extractor"}</dd>
                    </dl>
                    <div style={{ marginTop: "var(--s-3)" }}>
                      <MetricBar
                        label="Extraction Confidence"
                        value={Math.round((classificationObs.confidence ?? 0) * 100)}
                        max={100}
                        display={fmtConfidence(classificationObs.confidence)}
                      />
                    </div>
                  </>
                ) : (
                  <p className="small muted">No automated classification observation yet.</p>
                )}

                <h4 style={{ marginTop: "var(--s-3)" }}>Confirm Incident Classification</h4>
                {canClassify ? (
                  <div className="row">
                    {SCENARIOS.map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        className={detailFetch.data?.scenario === sc ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
                        disabled={busy}
                        onClick={() => confirmScenario(sc)}
                      >
                        Confirm {sc.replace(/_/g, " ")}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="small muted">Your role cannot classify incidents.</p>
                )}
              </Panel>
            </div>
          )}

          {tab === "verification" && (
            <div className="ops-page" style={{ gap: "var(--s-3)" }}>
              <Panel
                title="AI & Sensor Observation Log"
                actions={
                  <select aria-label="Filter observation source" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
                    <option value="all">All sources</option>
                    <option value="walkie_talkie">walkie talkie</option>
                    <option value="cctv">cctv</option>
                    <option value="drone_feed">drone feed</option>
                    <option value="public_info">public info</option>
                    <option value="cell_tower">cell tower</option>
                  </select>
                }
              >
                <DataTable
                  columns={obsColumns}
                  rows={filteredObservations}
                  rowKey={(o) => o.id}
                  loading={detailFetch.loading && !detailFetch.data}
                  emptyMessage="No AI or sensor observations recorded for this incident."
                  testId="ai-observations-table"
                />
              </Panel>

              <div className="ops-grid-2">
                <Panel title="Biometric Safety & Governance Boundary" badge={<Badge tone="neutral">POLICY ACTIVE</Badge>}>
                  <p className="small" style={{ margin: 0 }}>
                    Automated facial recognition is disabled by default (<code>face_match_enabled: {String(features?.face_match_enabled ?? false)}</code>) and strictly prohibited for <code>protest</code> incidents. Model outputs are advisory estimates requiring human confirmation.
                  </p>
                </Panel>
                <Panel
                  title="Multi-Class Object Detectors"
                  badge={<AvailabilityBadge availability={detections.length > 0 ? "live" : "backend_pending"} />}
                >
                  {detections.length === 0 ? (
                    <p className="small muted" style={{ margin: 0 }}>
                      Standalone Vehicle, Fire/Smoke, and Traffic Accident classifiers plus persistent per-detection <code>verified / false_positive / rejected</code> endpoints are not mounted in this backend release. Only active YOLOv8n person detection and Whisper speech outputs are displayed above.
                    </p>
                  ) : (
                    <div className="ops-priority-list" data-testid="ai-multiclass-detections">
                      {detections.map((det) => (
                        <article key={det.detection_id} className="ops-priority-item">
                          <div className="ops-card-head">
                            <div className="row" style={{ margin: 0 }}>
                              <strong>{det.detector_class.replace(/_/g, " ")}</strong>
                              <span className="small mono muted">{det.model_name}</span>
                            </div>
                            <StatusBadge status={det.review_status} />
                          </div>
                          <div className="small">{det.label}</div>
                          <div className="ops-card-actions">
                            <span className="small muted">
                              Count: <strong>{det.count_estimate}</strong> · Confidence: <strong>{fmtConfidence(det.confidence)}</strong>
                            </span>
                            <div className="row" style={{ margin: 0 }}>
                              <button
                                type="button"
                                className="btn-secondary btn-sm"
                                disabled={busy || det.review_status === "verified"}
                                onClick={() => void handleReviewDetection(det.detection_id, "verified")}
                              >
                                Verify
                              </button>
                              <button
                                type="button"
                                className="btn-secondary btn-sm"
                                disabled={busy || det.review_status === "false_positive"}
                                onClick={() => void handleReviewDetection(det.detection_id, "false_positive")}
                              >
                                False Positive
                              </button>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </Panel>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
