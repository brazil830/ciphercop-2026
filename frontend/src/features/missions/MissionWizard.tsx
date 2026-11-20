import { useEffect, useRef, useState } from "react";
import { newIdempotencyKey } from "../../api/client";
import { api } from "../../api/endpoints";
import { EmptyState, ErrorBanner, Panel, SimulatedBadge, SimulatedBanner, StatusBadge } from "../../components/Common";
import type { Incident } from "../../types";
import { fmtCoord } from "../../utils/format";
import {
  DEFAULT_LAUNCH_ORIGIN,
  dispatchBlockReason,
  haversineMeters,
  isDispatchReady,
  SIM_FLIGHT_LIMITS,
  validateTargetCoordinates,
} from "./missionUtils";

const STEPS = [
  { id: 1, label: "Incident" },
  { id: 2, label: "Coordinates" },
  { id: 3, label: "Flight Profile" },
  { id: 4, label: "Safety Interlock" },
  { id: 5, label: "Dispatch" },
] as const;

export function MissionWizard({
  incidents,
  canDispatch,
  onOpenIncident,
  onDispatched,
}: {
  incidents: Incident[];
  canDispatch: boolean;
  onOpenIncident: (incidentId: string) => void;
  onDispatched: (dispatchId: string, incidentId: string) => void;
}) {
  const [step, setStep] = useState<number>(1);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string>("");
  const [overrideCoords, setOverrideCoords] = useState(false);
  const [latInput, setLatInput] = useState("");
  const [lonInput, setLonInput] = useState("");
  const [targetVerified, setTargetVerified] = useState(false);
  const [operatorConfirmed, setOperatorConfirmed] = useState(false);
  const [simAcknowledged, setSimAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const idempotencyKeyRef = useRef<string | null>(null);

  const readyIncidents = incidents.filter(isDispatchReady);
  const blockedIncidents = incidents.filter((i) => !isDispatchReady(i));
  const selectedIncident = readyIncidents.find((i) => i.id === selectedIncidentId) ?? null;

  useEffect(() => {
    idempotencyKeyRef.current = null;
    setOverrideCoords(false);
    setTargetVerified(false);
    setOperatorConfirmed(false);
    setSimAcknowledged(false);
    setError(null);
    if (selectedIncident) {
      setLatInput(selectedIncident.location.latitude !== null ? String(selectedIncident.location.latitude) : "");
      setLonInput(selectedIncident.location.longitude !== null ? String(selectedIncident.location.longitude) : "");
    } else {
      setLatInput("");
      setLonInput("");
    }
  }, [selectedIncidentId, selectedIncident?.location.latitude, selectedIncident?.location.longitude]);

  const coordCheck = overrideCoords
    ? validateTargetCoordinates(latInput, lonInput)
    : selectedIncident && selectedIncident.location.latitude !== null && selectedIncident.location.longitude !== null
      ? {
          valid: true,
          latitude: selectedIncident.location.latitude,
          longitude: selectedIncident.location.longitude,
          error: null,
        }
      : { valid: false, latitude: null, longitude: null, error: "Incident coordinates missing." };

  const distanceM =
    coordCheck.valid && coordCheck.latitude !== null && coordCheck.longitude !== null
      ? Math.round(
          haversineMeters(
            DEFAULT_LAUNCH_ORIGIN.latitude,
            DEFAULT_LAUNCH_ORIGIN.longitude,
            coordCheck.latitude,
            coordCheck.longitude,
          ),
        )
      : null;

  const interlockComplete = targetVerified && operatorConfirmed && simAcknowledged;

  const canAdvance =
    (step === 1 && Boolean(selectedIncident)) ||
    (step === 2 && coordCheck.valid) ||
    step === 3 ||
    (step === 4 && interlockComplete);

  const submitMission = async () => {
    if (!selectedIncident || !coordCheck.valid || !interlockComplete || !canDispatch) return;
    setError(null);
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = newIdempotencyKey();
    }
    setBusy(true);
    try {
      const target =
        overrideCoords && coordCheck.latitude !== null && coordCheck.longitude !== null
          ? { latitude: coordCheck.latitude, longitude: coordCheck.longitude }
          : undefined;
      const res = await api.dispatch(selectedIncident.id, target, idempotencyKeyRef.current);
      idempotencyKeyRef.current = null;
      setStep(1);
      setSelectedIncidentId("");
      onDispatched(res.dispatch_id, selectedIncident.id);
    } catch (err) {
      setError(err as Error);
    } finally {
      setBusy(false);
    }
  };

  if (!canDispatch) {
    return (
      <Panel title="Create simulated mission" badge={<SimulatedBadge />}>
        <div className="banner banner-warn" role="alert">
          Mission creation requires <code>dispatch.initiate</code> permission. Your current role can inspect existing missions and telemetry only.
        </div>
      </Panel>
    );
  }

  return (
    <Panel title="Mission Dispatch Wizard" badge={<SimulatedBadge label="SIMULATION ENGINE" />}>
      <div className="ops-wizard">
        <SimulatedBanner>
          Missions dispatched from this wizard execute exclusively on software engine{" "}
          <code>{SIM_FLIGHT_LIMITS.modelName}</code>. Physical drone mode is rejected by server policy (409).
        </SimulatedBanner>

        <ol className="ops-stepper" aria-label="Mission creation steps">
          {STEPS.map((s) => (
            <li
              key={s.id}
              className={`ops-step-pill ${step === s.id ? "active" : step > s.id ? "done" : ""}`.trim()}
            >
              <span className="ops-step-num" aria-hidden="true">
                <span>{s.id}</span>
              </span>
              <span>{s.label}</span>
            </li>
          ))}
        </ol>

        <ErrorBanner error={error} />

        {step === 1 && (
          <div>
            <h4>1. Select a dispatch-ready incident</h4>
            {readyIncidents.length === 0 ? (
              <EmptyState
                icon="inbox"
                title="No dispatch-ready incidents"
                hint="Resolve incident coordinates and confirm scenario classification in Incident Management first."
              />
            ) : (
              <div className="ops-selectable-list" role="radiogroup" aria-label="Dispatch-ready incidents">
                {readyIncidents.map((inc) => (
                  <button
                    key={inc.id}
                    type="button"
                    role="radio"
                    aria-checked={selectedIncidentId === inc.id}
                    className={`ops-selectable-row ${selectedIncidentId === inc.id ? "selected" : ""}`.trim()}
                    onClick={() => setSelectedIncidentId(inc.id)}
                  >
                    <div>
                      <strong>{inc.reported_location ?? `Incident ${inc.id.slice(0, 8)}`}</strong>
                      <div className="small muted">
                        <span className="mono">{inc.id.slice(0, 8)}</span> · {inc.scenario?.replace(/_/g, " ")} ·{" "}
                        {fmtCoord(inc.location.latitude, inc.location.longitude)}
                      </div>
                    </div>
                    <StatusBadge status={inc.status} />
                  </button>
                ))}
              </div>
            )}

            {blockedIncidents.length > 0 && (
              <details style={{ marginTop: "var(--s-3)" }}>
                <summary className="small muted">
                  {blockedIncidents.length} incident{blockedIncidents.length === 1 ? "" : "s"} blocked from dispatch
                </summary>
                <div className="ops-priority-list" style={{ marginTop: "var(--s-2)" }}>
                  {blockedIncidents.slice(0, 5).map((inc) => (
                    <div key={inc.id} className="ops-priority-item tier-high">
                      <div className="ops-card-head">
                        <span className="small">
                          <strong className="mono">{inc.id.slice(0, 8)}</strong> — {inc.reported_location ?? "No location"}
                        </span>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() => onOpenIncident(inc.id)}
                        >
                          Resolve in Incidents
                        </button>
                      </div>
                      <span className="small muted">{dispatchBlockReason(inc)}</span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        )}

        {step === 2 && selectedIncident && (
          <div>
            <h4>2. Target Coordinates & Range Check</h4>
            <p className="small muted">
              Default incident target:{" "}
              <strong>{fmtCoord(selectedIncident.location.latitude, selectedIncident.location.longitude)}</strong>
            </p>
            <label className="ops-check-row" style={{ marginBottom: "var(--s-3)" }}>
              <input
                type="checkbox"
                checked={overrideCoords}
                onChange={(e) => setOverrideCoords(e.target.checked)}
              />
              <span className="small">Override mission target coordinates manually</span>
            </label>
            {overrideCoords && (
              <div className="ops-inline-form" style={{ marginBottom: "var(--s-3)" }}>
                <label>
                  Target latitude
                  <input
                    aria-label="Mission target latitude"
                    value={latInput}
                    onChange={(e) => setLatInput(e.target.value)}
                  />
                </label>
                <label>
                  Target longitude
                  <input
                    aria-label="Mission target longitude"
                    value={lonInput}
                    onChange={(e) => setLonInput(e.target.value)}
                  />
                </label>
              </div>
            )}
            {coordCheck.error && (
              <div className="banner banner-error" role="alert">
                {coordCheck.error}
              </div>
            )}
            {distanceM !== null && (
              <div className="ops-spec-grid">
                <div className="ops-spec-card">
                  <span>Launch Reference</span>
                  <strong>{DEFAULT_LAUNCH_ORIGIN.label}</strong>
                </div>
                <div className="ops-spec-card">
                  <span>Great-Circle Distance</span>
                  <strong>{distanceM >= 1000 ? `${(distanceM / 1000).toFixed(2)} km` : `${distanceM} m`}</strong>
                </div>
              </div>
            )}
          </div>
        )}

        {step === 3 && (
          <div>
            <h4>3. Simulated Flight Envelope ({SIM_FLIGHT_LIMITS.modelName})</h4>
            <p className="small muted">
              Backend kinematic integration computes 3D trajectory waypoints under the fixed flight envelope below.
            </p>
            <div className="ops-spec-grid">
              <div className="ops-spec-card">
                <span>Max Ground Speed</span>
                <strong>{SIM_FLIGHT_LIMITS.maxSpeedMps.toFixed(1)} m/s</strong>
              </div>
              <div className="ops-spec-card">
                <span>Max Acceleration</span>
                <strong>{SIM_FLIGHT_LIMITS.maxAccelMps2.toFixed(1)} m/s²</strong>
              </div>
              <div className="ops-spec-card">
                <span>Max Climb Rate</span>
                <strong>{SIM_FLIGHT_LIMITS.maxClimbMps.toFixed(1)} m/s</strong>
              </div>
              <div className="ops-spec-card">
                <span>Max Descent Rate</span>
                <strong>{SIM_FLIGHT_LIMITS.maxDescentMps.toFixed(1)} m/s</strong>
              </div>
              <div className="ops-spec-card">
                <span>Max Yaw Rate</span>
                <strong>{SIM_FLIGHT_LIMITS.maxYawRateDegS.toFixed(0)} deg/s</strong>
              </div>
              <div className="ops-spec-card">
                <span>Min Clearance Alt</span>
                <strong>{SIM_FLIGHT_LIMITS.minClearanceM.toFixed(1)} m</strong>
              </div>
            </div>
          </div>
        )}

        {step === 4 && (
          <div>
            <h4>4. Human-in-the-Loop Safety Interlock</h4>
            <p className="small muted">All three operator acknowledgements are required before dispatching.</p>
            <div className="ops-check-list">
              <label className="ops-check-row">
                <input
                  type="checkbox"
                  checked={targetVerified}
                  onChange={(e) => setTargetVerified(e.target.checked)}
                />
                <span className="small">
                  I have verified target coordinates{" "}
                  <strong>{fmtCoord(coordCheck.latitude, coordCheck.longitude)}</strong> against the incident location.
                </span>
              </label>
              <label className="ops-check-row">
                <input
                  type="checkbox"
                  checked={operatorConfirmed}
                  onChange={(e) => setOperatorConfirmed(e.target.checked)}
                />
                <span className="small">
                  I confirm this dispatch is an explicit human operator decision (<code>operator_confirmed: true</code>).
                </span>
              </label>
              <label className="ops-check-row">
                <input
                  type="checkbox"
                  checked={simAcknowledged}
                  onChange={(e) => setSimAcknowledged(e.target.checked)}
                />
                <span className="small">
                  I acknowledge this mission executes exclusively in simulation mode with no real aircraft control.
                </span>
              </label>
            </div>
          </div>
        )}

        {step === 5 && selectedIncident && (
          <div>
            <h4>5. Final Review & Simulated Dispatch</h4>
            <dl className="fields">
              <dt>Incident</dt>
              <dd>
                <span className="mono">{selectedIncident.id}</span> · {selectedIncident.scenario?.replace(/_/g, " ")}
              </dd>
              <dt>Reported location</dt>
              <dd>{selectedIncident.reported_location ?? "—"}</dd>
              <dt>Target coordinates</dt>
              <dd>{fmtCoord(coordCheck.latitude, coordCheck.longitude)}</dd>
              <dt>Execution mode</dt>
              <dd>
                <code>simulation</code> ({SIM_FLIGHT_LIMITS.modelName})
              </dd>
              <dt>Estimated distance</dt>
              <dd>{distanceM !== null ? `${distanceM} m` : "n/a"}</dd>
            </dl>
          </div>
        )}

        <div className="row" style={{ justifyContent: "space-between", marginTop: "var(--s-2)" }}>
          <button
            type="button"
            className="btn-secondary"
            disabled={step === 1 || busy}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
          >
            Previous
          </button>
          <div className="row" style={{ margin: 0 }}>
            {step < 5 ? (
              <button
                type="button"
                className="btn-primary"
                disabled={!canAdvance}
                onClick={() => setStep((s) => Math.min(5, s + 1))}
              >
                Continue
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary"
                disabled={!interlockComplete || busy}
                onClick={submitMission}
              >
                {busy ? "Dispatching..." : "Dispatch Simulated Mission"}
              </button>
            )}
          </div>
        </div>
      </div>
    </Panel>
  );
}
