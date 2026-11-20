import { useState } from "react";
import { api } from "../../api/endpoints";
import { EmptyState, ErrorBanner, Panel, SimulatedBadge, SimulatedBanner } from "../../components/Common";
import type { Dispatch, Incident, TelemetryPoint } from "../../types";
import { Flight3D } from "./Flight3D";
import { fmtCoord, fmtTime, hasPrecisePin } from "../../utils/format";

const ACTIVE = new Set(["queued", "takeoff", "en_route", "on_station", "returning"]);

export function dispatchDisabledReason(incident: Incident, canDispatch: boolean): string | null {
  if (!canDispatch) return "Your role cannot initiate dispatch.";
  if (!hasPrecisePin(incident)) return "Dispatch disabled: the location is not resolved or confirmed.";
  if (!incident.scenario) return "Confirm the scenario classification first.";
  return null;
}

export function TelemetryView({ dispatch, telemetry }: { dispatch: Dispatch; telemetry: TelemetryPoint[] }) {
  const last = telemetry[telemetry.length - 1];
  return (
    <div>
      <SimulatedBanner>Simulated mission {dispatch.dispatch_id.slice(0, 8)}: not a real drone, not a real flight.</SimulatedBanner>
      <p>
        Status: <strong>{dispatch.status.replace(/_/g, " ")}</strong> <SimulatedBadge /> · model {dispatch.model_name}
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
      <Flight3D telemetry={telemetry} />
    </div>
  );
}

export function DispatchPanel({
  incident, dispatches, telemetry, canDispatch, onChanged,
}: { incident: Incident; dispatches: Dispatch[]; telemetry: TelemetryPoint[]; canDispatch: boolean; onChanged: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const current = dispatches[0];
  const disabledReason = dispatchDisabledReason(incident, canDispatch);
  const active = current && ACTIVE.has(current.status);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.dispatch(incident.id, undefined);
      setConfirming(false);
      onChanged();
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    setError(null);
    try {
      await api.cancelDispatch(current.dispatch_id);
      onChanged();
    } catch (e) {
      setError(e as Error);
    }
  };

  return (
    <Panel title="Drone dispatch (simulation)" badge={<SimulatedBadge />}>
      <ErrorBanner error={error} />
      <SimulatedBanner>Drone missions, route and telemetry are simulated. No physical aircraft is controlled.</SimulatedBanner>
      <div className="row">
        <button className="btn-primary" disabled={disabledReason !== null || !!active} onClick={() => setConfirming(true)} title={disabledReason ?? undefined}>
          Dispatch simulated drone
        </button>
        {active && canDispatch && <button className="btn-danger" onClick={cancel}>Cancel mission</button>}
      </div>
      {disabledReason && <p className="muted small" data-testid="dispatch-disabled-reason">{disabledReason}</p>}
      {confirming && (
        <div className="dialog" role="dialog" aria-label="Confirm dispatch">
          <p>
            Confirm a <strong>simulated</strong> drone dispatch to {fmtCoord(incident.location.latitude, incident.location.longitude)}? You are initiating this as a human operator.
          </p>
          <div className="row">
            <button className="btn-primary" onClick={confirm} disabled={busy}>
              Confirm dispatch
            </button>
            <button className="btn-secondary" onClick={() => setConfirming(false)}>Back</button>
          </div>
        </div>
      )}
      {current ? <TelemetryView dispatch={current} telemetry={telemetry} /> : <EmptyState icon="control" title="No mission dispatched" hint="Dispatch a simulated drone once the location and scenario are confirmed." />}
    </Panel>
  );
}
