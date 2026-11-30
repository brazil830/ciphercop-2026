import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../../api/endpoints";
import { EmptyState, ErrorBanner, SimulatedBadge } from "../../components/Common";
import { PageHeader } from "../../components/navigation/PageHeader";
import { isScopedRole, PERMISSIONS } from "../../constants/permissions";
import { useFetch } from "../../hooks/useFetch";
import type { Incident } from "../../types";
import { can, useAuth } from "../../app/AuthContext";
import { useScopedRealtime } from "../../app/layouts/ConsoleLayout";
import { useRealtime } from "../../app/providers/RealtimeProvider";
import { ApprovalPanel } from "../approvals/ApprovalPanel";
import { AuditPanel } from "../audit/AuditPanel";
import { DensityPanel } from "../density/DensityPanel";
import { DispatchPanel } from "../drone/DispatchPanel";
import { MapView } from "../map/MapView";
import { ReportPanel } from "../reports/ReportPanel";
import { EvidenceTimeline } from "./EvidenceTimeline";
import { IncidentQueue } from "./IncidentQueue";
import { DemoCamera, NewInput } from "./NewInput";
import { ReviewPanel } from "./ReviewPanel";

export type WorkspaceMode = "control_room" | "incidents" | "reports";

const MODE_META: Record<WorkspaceMode, { title: string; subtitle: string }> = {
  control_room: {
    title: "Control Room Operations",
    subtitle: "Multi-source incident intake, geospatial verification, crowd density analysis, and simulated drone dispatch.",
  },
  incidents: {
    title: "Incident Management",
    subtitle: "Active incident triage queue, field radio transcript intake, and evidence timeline.",
  },
  reports: {
    title: "Shared Reports & Field Access",
    subtitle: "Authorized operational reports and scenario summaries scoped to your role.",
  },
};

export function ControlRoomWorkspace({ mode = "control_room" }: { mode?: WorkspaceMode }) {
  const { user, features } = useAuth();
  const { subscribe, onReconnectSubscribe } = useRealtime();
  const { setScopedIncidentIds } = useScopedRealtime();

  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedId, setSelectedIdState] = useState<string | null>(() => searchParams.get("selected"));
  const [selectedDispatchId, setSelectedDispatchId] = useState<string | null>(null);
  const [cameras, setCameras] = useState<DemoCamera[]>([]);

  useEffect(() => {
    setSelectedDispatchId(null);
  }, [selectedId]);

  useEffect(() => {
    const paramId = searchParams.get("selected");
    if (paramId) {
      setSelectedIdState((prev) => (prev === paramId ? prev : paramId));
    }
  }, [searchParams]);

  const setSelectedId = useCallback(
    (id: string | null) => {
      setSelectedIdState(id);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (id) next.set("selected", id);
          else next.delete("selected");
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const [incidentsTick, setIncidentsTick] = useState(0);
  const [detailTick, setDetailTick] = useState(0);
  const [densityTick, setDensityTick] = useState(0);
  const [dispatchTick, setDispatchTick] = useState(0);
  const [telemetryTick, setTelemetryTick] = useState(0);
  const [reportsTick, setReportsTick] = useState(0);
  const [auditTick, setAuditTick] = useState(0);

  const bumpAll = useCallback(() => {
    setIncidentsTick((k) => k + 1);
    setDetailTick((k) => k + 1);
    setDensityTick((k) => k + 1);
    setDispatchTick((k) => k + 1);
    setTelemetryTick((k) => k + 1);
    setReportsTick((k) => k + 1);
    setAuditTick((k) => k + 1);
  }, []);

  // Targeted WebSocket event routing (fixes FE-03: telemetry ticks no longer trigger 9x REST reloads).
  useEffect(() => {
    const unsub = subscribe("*", (ev) => {
      switch (ev.event_type) {
        case "incident.created":
        case "incident.updated":
        case "incident.location_resolved":
        case "incident.classification_proposed":
          setIncidentsTick((k) => k + 1);
          if (!selectedId || ev.incident_id === selectedId) {
            setDetailTick((k) => k + 1);
            setAuditTick((k) => k + 1);
          }
          break;
        case "density.updated":
          if (!selectedId || ev.incident_id === selectedId) {
            setDensityTick((k) => k + 1);
            setDetailTick((k) => k + 1);
          }
          break;
        case "dispatch.requested":
        case "dispatch.status_changed":
          if (!selectedId || ev.incident_id === selectedId) {
            setDispatchTick((k) => k + 1);
            setTelemetryTick((k) => k + 1);
            setAuditTick((k) => k + 1);
          }
          break;
        case "drone.telemetry_updated":
          if (!selectedId || ev.incident_id === selectedId) {
            setTelemetryTick((k) => k + 1);
          }
          break;
        case "report.created":
          if (!selectedId || ev.incident_id === selectedId) {
            setReportsTick((k) => k + 1);
            setAuditTick((k) => k + 1);
          }
          break;
        case "approval.requested":
        case "approval.decided":
          if (!selectedId || ev.incident_id === selectedId) {
            setDetailTick((k) => k + 1);
            setAuditTick((k) => k + 1);
          }
          break;
        default:
          bumpAll();
      }
    });
    const unsubReconnect = onReconnectSubscribe(bumpAll);
    return () => {
      unsub();
      unsubReconnect();
    };
  }, [subscribe, onReconnectSubscribe, selectedId, bumpAll]);

  const scoped = isScopedRole(user);
  const controlRoom = !scoped;

  const list = useFetch(() => api.incidents(), [incidentsTick]);
  const incidents: Incident[] = list.data?.items ?? [];

  useEffect(() => {
    if (scoped) {
      setScopedIncidentIds(incidents.map((i) => i.id));
    }
  }, [scoped, incidents, setScopedIncidentIds]);

  const detail = useFetch(() => (selectedId ? api.incident(selectedId) : Promise.resolve(null)), [selectedId, detailTick]);
  const density = useFetch(
    () => (selectedId && controlRoom ? api.density(selectedId) : Promise.resolve(null)),
    [selectedId, densityTick, controlRoom],
  );
  const dispatches = useFetch(
    () => (selectedId && can(user, PERMISSIONS.DISPATCH_VIEW) ? api.dispatches(selectedId) : Promise.resolve(null)),
    [selectedId, dispatchTick, user?.id],
  );
  const current =
    dispatches.data?.dispatches.find((d) => d.dispatch_id === selectedDispatchId) ?? dispatches.data?.dispatches[0];
  const isCurrentActive = Boolean(
    current && ["queued", "takeoff", "en_route", "on_station", "returning"].includes(current.status),
  );
  useEffect(() => {
    if (!isCurrentActive) return;
    const id = window.setInterval(() => {
      setTelemetryTick((k) => k + 1);
      setDispatchTick((k) => k + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isCurrentActive]);
  const telemetry = useFetch(
    () => (current ? api.telemetry(current.dispatch_id) : Promise.resolve(null)),
    [current?.dispatch_id, current?.status, telemetryTick],
  );
  const reports = useFetch(
    () => (selectedId && can(user, PERMISSIONS.REPORT_VIEW) ? api.reports(selectedId) : Promise.resolve(null)),
    [selectedId, reportsTick, user?.id],
  );

  if (!user) return null;

  const selected = detail.data;
  const perimeters = (reports.data?.reports ?? []).flatMap((r) => r.annotations);
  const mapCameras = cameras.map((c) => ({ id: c.id, label: c.label, latitude: c.latitude, longitude: c.longitude }));
  const canSubmitMedia = can(user, PERMISSIONS.INPUT_SUBMIT);
  const canSubmitReport = canSubmitMedia || can(user, PERMISSIONS.INPUT_SUBMIT_REPORT);
  const canCreateIncident = can(user, PERMISSIONS.INCIDENT_CREATE);
  const meta = scoped ? MODE_META.reports : MODE_META[mode];

  return (
    <div>
      <PageHeader
        title={meta.title}
        subtitle={meta.subtitle}
        badge={controlRoom ? <SimulatedBadge label="SIMULATED DRONE & TELECOM" /> : undefined}
        actions={
          <button type="button" className="btn-secondary btn-sm" onClick={bumpAll}>
            Refresh
          </button>
        }
      />
      <ErrorBanner error={list.error} onRetry={list.reload} />
      <div className={controlRoom ? "layout" : "layout no-center"}>
        <aside className="left">
          {canSubmitReport && (
            <NewInput
              canSubmitMedia={canSubmitMedia}
              canCreateIncident={canCreateIncident}
              selectedIncidentId={selectedId}
              onCreated={(id) => {
                setSelectedId(id);
                bumpAll();
              }}
              onCamera={(c) => setCameras((cs) => (cs.some((x) => x.id === c.id) ? cs : [...cs, c]))}
            />
          )}
          <IncidentQueue incidents={incidents} selectedId={selectedId} onSelect={setSelectedId} loading={list.loading && !list.data} />
        </aside>
        {controlRoom && (
          <main className="center">
            <MapView
              incidents={incidents}
              selected={selected ?? null}
              cameras={mapCameras}
              estimates={density.data?.estimates ?? []}
              telemetry={telemetry.data?.telemetry ?? []}
              perimeters={perimeters}
              onSelect={setSelectedId}
            />
            {selected && <EvidenceTimeline observations={selected.observations} />}
          </main>
        )}
        <aside className="right">
          {!selected && (
            <EmptyState
              icon="inbox"
              title="No incident selected"
              hint={
                controlRoom
                  ? "Choose an incident from the queue to see review, density, dispatch and reports."
                  : "Choose an incident from the queue to inspect shared reports."
              }
            />
          )}
          {selected && controlRoom && (
            <>
              <ReviewPanel
                incident={selected}
                canReview={can(user, PERMISSIONS.INCIDENT_CLASSIFY)}
                canUpdate={can(user, PERMISSIONS.INCIDENT_UPDATE)}
                onChanged={bumpAll}
                refreshKey={detailTick}
              />
              <DensityPanel incidentId={selected.id} density={density.data} canRun={can(user, PERMISSIONS.ANALYSIS_RUN)} onChanged={bumpAll} />
              {can(user, PERMISSIONS.DISPATCH_VIEW) && (
                <DispatchPanel
                  incident={selected}
                  dispatches={dispatches.data?.dispatches ?? []}
                  telemetry={telemetry.data?.telemetry ?? []}
                  canDispatch={can(user, PERMISSIONS.DISPATCH_INITIATE)}
                  selectedDispatchId={current?.dispatch_id ?? null}
                  onSelectDispatch={setSelectedDispatchId}
                  onChanged={bumpAll}
                />
              )}
            </>
          )}
          {selected && can(user, PERMISSIONS.REPORT_VIEW) && (
            <ReportPanel
              incidentId={selected.id}
              reports={reports.data?.reports ?? []}
              canCreate={can(user, PERMISSIONS.REPORT_CREATE)}
              canShare={can(user, PERMISSIONS.REPORT_SHARE)}
              canView
              onChanged={bumpAll}
            />
          )}
          {selected && controlRoom && <ApprovalPanel incident={selected} features={features} user={user} />}
          {selected && controlRoom && <AuditPanel incidentId={selected.id} user={user} refreshKey={auditTick} />}
        </aside>
      </div>
    </div>
  );
}
