import { useEffect, useRef, useState } from "react";
import { newIdempotencyKey } from "../../api/client";
import { api } from "../../api/endpoints";
import { Badge, EmptyState, ErrorBanner, Panel, SimulatedBadge, SimulatedBanner } from "../../components/Common";
import type { Dispatch, Incident, TelemetryPoint } from "../../types";
import { Flight3D } from "./Flight3D";
import { fmtCoord, fmtTime, hasPrecisePin } from "../../utils/format";

const ACTIVE = new Set(["queued", "takeoff", "en_route", "on_station", "returning"]);
const STALE_TELEMETRY_MS = 10_000;

export function dispatchDisabledReason(incident: Incident, canDispatch: boolean): string | null {
  if (!canDispatch) return "Your role cannot initiate dispatch.";
  if (!hasPrecisePin(incident)) return "Dispatch disabled: the location is not resolved or confirmed.";
  if (!incident.scenario) return "Confirm the scenario classification first.";
  return null;
}

export function TelemetryView({ dispatch, telemetry }: { dispatch: Dispatch; telemetry: TelemetryPoint[] }) {
  const last = telemetry[telemetry.length - 1];
  const ageMs = last?.recorded_at ? Date.now() - Date.parse(last.recorded_at) : null;
  const isStale = Boolean(ACTIVE.has(dispatch.status) && ageMs !== null && !Number.isNaN(ageMs) && ageMs > STALE_TELEMETRY_MS);

  return (
    <div>
      <SimulatedBanner>Simulated mission {dispatch.dispatch_id.slice(0, 8)}: not a real drone, not a real flight.</SimulatedBanner>
      <p className="row" style={{ marginTop: 0 }}>
        <span>
          Status: <strong>{dispatch.status.replace(/_/g, " ")}</strong>
        </span>
        <SimulatedBadge />
        <span className="muted small">· model {dispatch.model_name}</span>
        {isStale && ageMs !== null && (
          <Badge tone="warn">STALE TELEMETRY ({Math.round(ageMs / 1000)}s)</Badge>
        )}
      </p>
      {dispatch.failure_reason && <div className="banner banner-error">Mission failed: {dispatch.failure_reason}</div>}
      {last ? (
        <dl className="fields" data-testid="telemetry">
          <dt>Position</dt>
          <dd>{fmtCoord(last.latitude, last.longitude)}</dd>
          <dt>Altitude / speed / heading</dt>
          <dd>
            {last.altitude_m ?? "n/a"} m · {last.speed_mps ?? "n/a"} m/s · {last.heading_deg ?? "n/a"}°
          </dd>
          <dt>Local position (E / N / up)</dt>
          <dd>
            {last.position_m ? `${last.position_m.east} m / ${last.position_m.north} m / ${last.altitude_m} m` : "n/a"}, climb{" "}
            {last.climb_rate_mps ?? "n/a"} m/s, camera pitch {last.camera_pitch_deg ?? "n/a"} deg
          </dd>
          <dt>Recorded</dt>
          <dd>
            {fmtTime(last.recorded_at)} ({telemetry.length} simulated points)
          </dd>
        </dl>
      ) : (
        <EmptyState icon="refresh" title="No telemetry yet" hint="Position data appears once the mission starts." />
      )}
      <Flight3D telemetry={telemetry} dispatchStatus={dispatch.status} dispatchId={dispatch.dispatch_id} />
    </div>
  );
}

export function DispatchPanel({
  incident,
  dispatches,
  telemetry,
  canDispatch,
  onChanged,
  selectedDispatchId,
  onSelectDispatch,
}: {
  incident: Incident;
  dispatches: Dispatch[];
  telemetry: TelemetryPoint[];
  canDispatch: boolean;
  onChanged: () => void;
  selectedDispatchId?: string | null;
  onSelectDispatch?: (dispatchId: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [useCustomTarget, setUseCustomTarget] = useState(false);
  const [targetLat, setTargetLat] = useState("");
  const [targetLon, setTargetLon] = useState("");
  const [localSelectedId, setLocalSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  // Preserve Idempotency-Key across failed retries of the same dispatch dialog (FE-08).
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    setConfirming(false);
    setUseCustomTarget(false);
    setTargetLat(incident.location.latitude !== null ? String(incident.location.latitude) : "");
    setTargetLon(incident.location.longitude !== null ? String(incident.location.longitude) : "");
    setLocalSelectedId(null);
    setError(null);
    idempotencyKeyRef.current = null;
  }, [incident.id, incident.location.latitude, incident.location.longitude]);

  const activeSelection = selectedDispatchId ?? localSelectedId;
  const current = dispatches.find((d) => d.dispatch_id === activeSelection) ?? dispatches[0];
  const disabledReason = dispatchDisabledReason(incident, canDispatch);
  const anyActive = dispatches.some((d) => ACTIVE.has(d.status));
  const currentActive = Boolean(current && ACTIVE.has(current.status));

  const openConfirm = () => {
    idempotencyKeyRef.current = newIdempotencyKey();
    setUseCustomTarget(false);
    setTargetLat(incident.location.latitude !== null ? String(incident.location.latitude) : "");
    setTargetLon(incident.location.longitude !== null ? String(incident.location.longitude) : "");
    setError(null);
    setConfirming(true);
  };

  const closeConfirm = () => {
    idempotencyKeyRef.current = null;
    setConfirming(false);
  };

  const confirm = async () => {
    setError(null);
    let target: { latitude: number; longitude: number } | undefined;
    if (useCustomTarget) {
      const la = Number(targetLat);
      const lo = Number(targetLon);
      if (!Number.isFinite(la) || !Number.isFinite(lo) || la < -90 || la > 90 || lo < -180 || lo > 180 || targetLat.trim() === "" || targetLon.trim() === "") {
        setError(new Error("Custom target latitude must be in [-90, 90] and longitude in [-180, 180]."));
        return;
      }
      target = { latitude: la, longitude: lo };
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = newIdempotencyKey();
    }

    setBusy(true);
    try {
      await api.dispatch(incident.id, target, idempotencyKeyRef.current);
      idempotencyKeyRef.current = null;
      setConfirming(false);
      onChanged();
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!current) return;
    setError(null);
    try {
      await api.cancelDispatch(current.dispatch_id);
      onChanged();
    } catch (e) {
      setError(e as Error);
    }
  };

  const handleHistoryChange = (dispatchId: string) => {
    setLocalSelectedId(dispatchId);
    onSelectDispatch?.(dispatchId);
  };

  return (
    <Panel title="Drone dispatch (simulation)" badge={<SimulatedBadge />}>
      <ErrorBanner error={error} />
      <SimulatedBanner>Drone missions, route and telemetry are simulated. No physical aircraft is controlled.</SimulatedBanner>
      <div className="row">
        <button type="button" className="btn-primary" disabled={disabledReason !== null || anyActive} onClick={openConfirm} title={disabledReason ?? undefined}>
          Dispatch simulated drone
        </button>
        {currentActive && canDispatch && (
          <button type="button" className="btn-danger" onClick={cancel}>
            Cancel mission
          </button>
        )}
      </div>
      {disabledReason && (
        <p className="muted small" data-testid="dispatch-disabled-reason">
          {disabledReason}
        </p>
      )}
      {confirming && (
        <div className="dialog" role="dialog" aria-label="Confirm dispatch">
          <p>
            Confirm a <strong>simulated</strong> drone dispatch to {useCustomTarget ? `${targetLat || "?"}, ${targetLon || "?"}` : fmtCoord(incident.location.latitude, incident.location.longitude)}? You are initiating this as a human operator.
          </p>
          <label className="ops-check-row" style={{ marginBottom: "var(--s-2)" }}>
            <input type="checkbox" checked={useCustomTarget} onChange={(e) => setUseCustomTarget(e.target.checked)} />
            <span className="small">Override target coordinates</span>
          </label>
          {useCustomTarget && (
            <div className="ops-inline-form" style={{ marginBottom: "var(--s-2)" }}>
              <label>
                Target latitude
                <input aria-label="Target latitude" value={targetLat} onChange={(e) => setTargetLat(e.target.value)} />
              </label>
              <label>
                Target longitude
                <input aria-label="Target longitude" value={targetLon} onChange={(e) => setTargetLon(e.target.value)} />
              </label>
            </div>
          )}
          <div className="row">
            <button type="button" className="btn-primary" onClick={confirm} disabled={busy}>
              Confirm dispatch
            </button>
            <button type="button" className="btn-secondary" onClick={closeConfirm}>
              Back
            </button>
          </div>
        </div>
      )}
      {dispatches.length > 1 && (
        <label style={{ marginBottom: "var(--s-2)" }}>
          Dispatch history ({dispatches.length} runs)
          <select aria-label="Dispatch history" value={current?.dispatch_id ?? ""} onChange={(e) => handleHistoryChange(e.target.value)}>
            {dispatches.map((d) => (
              <option key={d.dispatch_id} value={d.dispatch_id}>
                {d.dispatch_id.slice(0, 8)} · {d.status.replace(/_/g, " ")} · {fmtTime(d.created_at)}
              </option>
            ))}
          </select>
        </label>
      )}
      {current ? (
        <TelemetryView dispatch={current} telemetry={telemetry} />
      ) : (
        <EmptyState icon="control" title="No mission dispatched" hint="Dispatch a simulated drone once the location and scenario are confirmed." />
      )}
    </Panel>
  );
}
