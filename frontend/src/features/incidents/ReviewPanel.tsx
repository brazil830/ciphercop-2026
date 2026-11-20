import { FormEvent, useEffect, useState } from "react";
import { api } from "../../api/endpoints";
import { ErrorBanner, Panel, SimulatedBadge, Skeleton } from "../../components/Common";
import { useFetch } from "../../hooks/useFetch";
import type { IncidentDetail, Observation, Scenario } from "../../types";
import { fmtConfidence, fmtCoord, LOCATION_LABEL, STAGE_LABEL } from "../../utils/format";

const SCENARIOS: Scenario[] = ["crowd", "protest", "crime_scene"];
const PATCH_STATUSES = [
  "processing",
  "awaiting_review",
  "ready_for_dispatch",
  "completed",
  "cancelled",
] as const;

export function latest(obs: Observation[], type: string): Observation | undefined {
  return [...obs].filter((o) => o.observation_type === type).sort((a, b) => b.observed_at.localeCompare(a.observed_at))[0];
}

interface Candidate {
  latitude: number;
  longitude: number;
  label?: string | null;
}

/** Transcript, extracted fields with confidence, location review (correction form + ambiguous candidate picker), classification review, and workflow patch. */
export function ReviewPanel({
  incident,
  canReview,
  canUpdate = false,
  onChanged,
  refreshKey,
}: {
  incident: IncidentDetail;
  canReview: boolean;
  canUpdate?: boolean;
  onChanged: () => void;
  refreshKey: number;
}) {
  const metrics = useFetch(() => api.metrics(incident.id), [incident.id, refreshKey]);
  const first = metrics.data?.inputs[0];
  const input = useFetch(() => (first ? api.input(first.input_id) : Promise.resolve(null)), [first?.input_id, refreshKey]);
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");
  const [reason, setReason] = useState("");
  const [manual, setManual] = useState("");
  const [patchStatus, setPatchStatus] = useState("");
  const [patchLocation, setPatchLocation] = useState(incident.reported_location ?? "");
  const [patchNotice, setPatchNotice] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);

  // Reset all incident-specific draft inputs when switching incidents (fixes FE-09).
  useEffect(() => {
    setLat("");
    setLon("");
    setReason("");
    setManual("");
    setPatchStatus("");
    setPatchLocation(incident.reported_location ?? "");
    setPatchNotice(null);
    setError(null);
  }, [incident.id]);

  const classification = latest(incident.observations, "classification");
  const location = latest(incident.observations, "location");
  const candidates: Candidate[] = (location?.value?.candidates as Candidate[] | undefined) ?? [];
  const ambiguous = incident.location.resolution_status === "ambiguous";
  const unresolved = incident.location.resolution_status === "unresolved";
  const failedStages = first ? Object.entries(first.stage_status).filter(([, v]) => v.status === "failed" || v.status === "needs_review") : [];

  const act = async (fn: () => Promise<unknown>, successNote?: string) => {
    setError(null);
    setPatchNotice(null);
    try {
      await fn();
      if (successNote) setPatchNotice(successNote);
      onChanged();
    } catch (e) {
      setError(e as Error);
    }
  };

  const submitCorrection = (e: FormEvent) => {
    e.preventDefault();
    const la = Number(lat);
    const lo = Number(lon);
    if (!Number.isFinite(la) || !Number.isFinite(lo) || la < -90 || la > 90 || lo < -180 || lo > 180) {
      setError(new Error("Latitude must be within [-90, 90] and longitude within [-180, 180]."));
      return;
    }
    void act(() => api.resolveLocation(incident.id, la, lo, reason || "Operator-confirmed location"));
  };

  const submitWorkflowPatch = (e: FormEvent) => {
    e.preventDefault();
    const locChanged = patchLocation.trim() !== (incident.reported_location ?? "") && patchLocation.trim() !== "";
    const statusChanged = patchStatus !== "" && patchStatus !== incident.status;
    if (!locChanged && !statusChanged) {
      setError(new Error("Select a new status or update reported location text before saving."));
      return;
    }
    void act(
      () =>
        api.patchIncident(incident.id, {
          ...(statusChanged ? { status: patchStatus } : {}),
          ...(locChanged ? { reported_location_text: patchLocation.trim() } : {}),
        }),
      "Incident metadata updated.",
    );
  };

  return (
    <Panel title="Transcript, extraction and review">
      <ErrorBanner error={error} />
      <ErrorBanner error={metrics.error ?? input.error} onRetry={() => { metrics.reload(); input.reload(); }} />
      {patchNotice && (
        <div className="banner banner-ok" role="status">
          {patchNotice}
        </div>
      )}
      {first && first.processing_status !== "succeeded" && (
        <div className="banner banner-warn" role="status" data-testid="stage-failure">
          Processing status: <strong>{first.processing_status}</strong>
          {failedStages.length > 0 && (
            <ul>
              {failedStages.map(([k, v]) => (
                <li key={k}>
                  {STAGE_LABEL[k] ?? k}: {v.status}
                  {v.reason ? ` (${v.reason})` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <h4>Transcript</h4>
      {metrics.loading && !metrics.data ? (
        <Skeleton lines={2} />
      ) : (
        <p className="transcript">{input.data?.transcript || <span className="muted">No transcript available.</span>}</p>
      )}
      {location?.is_simulated && <SimulatedBadge label="FIXTURE SPEECH/GEOCODER" />}

      <h4>Extracted fields</h4>
      <dl className="fields">
        <dt>Incident type candidate</dt>
        <dd>
          {classification?.value?.incident_type_candidate ?? "none"} <span className="muted">confidence {fmtConfidence(classification?.confidence)}</span>
        </dd>
        <dt>Location text</dt>
        <dd>{(classification?.value?.location_text as string) ?? incident.reported_location ?? "none"}</dd>
        <dt>Location status</dt>
        <dd>
          {LOCATION_LABEL[incident.location.resolution_status]} {location?.model_name && <span className="muted">via {location.model_name}</span>}
        </dd>
        <dt>Coordinates</dt>
        <dd>{fmtCoord(incident.location.latitude, incident.location.longitude)}</dd>
        {classification?.value?.needs_operator_review && (
          <>
            <dt>Review</dt>
            <dd>Extraction flagged for operator review</dd>
          </>
        )}
      </dl>

      {canReview && (ambiguous || unresolved) && (
        <div data-testid="location-review">
          <h4>{ambiguous ? "Ambiguous location: pick a candidate or enter coordinates" : "Location unresolved: enter confirmed coordinates"}</h4>
          {candidates.length > 0 && (
            <ul className="candidates">
              {candidates.map((c) => (
                <li key={`${c.latitude},${c.longitude}`}>
                  <button type="button" onClick={() => act(() => api.resolveLocation(incident.id, c.latitude, c.longitude, `Picked candidate ${c.label ?? ""}`.trim()))}>
                    Use {c.label ?? "candidate"} ({fmtCoord(c.latitude, c.longitude)})
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={submitCorrection} className="row">
            <input aria-label="Latitude" placeholder="Latitude" value={lat} onChange={(e) => setLat(e.target.value)} />
            <input aria-label="Longitude" placeholder="Longitude" value={lon} onChange={(e) => setLon(e.target.value)} />
            <input aria-label="Reason" placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            <button type="submit">Confirm location</button>
          </form>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manual.trim()) void act(() => api.enterTranscript(incident.id, manual.trim()));
            }}
            className="row"
          >
            <input aria-label="Manual transcript" placeholder="Manual transcript entry" value={manual} onChange={(e) => setManual(e.target.value)} />
            <button type="submit">Re-run with transcript</button>
          </form>
        </div>
      )}
      {canReview && !ambiguous && !unresolved && (
        <details>
          <summary>Correct location</summary>
          <form onSubmit={submitCorrection} className="row">
            <input aria-label="Latitude" placeholder="Latitude" value={lat} onChange={(e) => setLat(e.target.value)} />
            <input aria-label="Longitude" placeholder="Longitude" value={lon} onChange={(e) => setLon(e.target.value)} />
            <input aria-label="Reason" placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            <button type="submit">Confirm corrected location</button>
          </form>
        </details>
      )}

      <h4>Classification review</h4>
      <p>
        Proposed: <strong>{(classification?.value?.proposed_scenario as string) ?? "none"}</strong> · Confirmed: <strong>{incident.scenario ?? "not yet"}</strong>
      </p>
      {canReview && (
        <div className="row">
          {SCENARIOS.map((s) => (
            <button key={s} type="button" className={incident.scenario === s ? "selected" : ""} onClick={() => act(() => api.classify(incident.id, s, "Operator review"))}>
              Confirm {s.replace("_", " ")}
            </button>
          ))}
        </div>
      )}

      {canUpdate && (
        <details>
          <summary>Incident workflow status</summary>
          <form onSubmit={submitWorkflowPatch} style={{ marginTop: "var(--s-2)" }}>
            <label>
              Update status
              <select aria-label="Workflow status" value={patchStatus} onChange={(e) => setPatchStatus(e.target.value)}>
                <option value="">Keep current ({incident.status.replace(/_/g, " ")})</option>
                {PATCH_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Reported location description
              <input
                aria-label="Reported location description"
                value={patchLocation}
                onChange={(e) => setPatchLocation(e.target.value)}
                maxLength={500}
              />
            </label>
            <button type="submit" className="btn-secondary btn-sm">
              Save incident update
            </button>
          </form>
        </details>
      )}
    </Panel>
  );
}
