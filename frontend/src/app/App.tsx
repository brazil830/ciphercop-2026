import { useCallback, useState } from "react";
import { api } from "../api/endpoints";
import { EmptyState, ErrorBanner, SimulatedBadge } from "../components/Common";
import { Icon, IconName } from "../components/Icon";
import { DensityPanel } from "../features/density/DensityPanel";
import { DispatchPanel } from "../features/drone/DispatchPanel";
import { ApprovalPanel } from "../features/approvals/ApprovalPanel";
import { AuditPanel } from "../features/audit/AuditPanel";
import { EvidenceTimeline } from "../features/incidents/EvidenceTimeline";
import { IncidentQueue } from "../features/incidents/IncidentQueue";
import { DemoCamera, NewInput } from "../features/incidents/NewInput";
import { ReviewPanel } from "../features/incidents/ReviewPanel";
import { MapView } from "../features/map/MapView";
import { ReportPanel } from "../features/reports/ReportPanel";
import { useFetch } from "../hooks/useFetch";
import { useWebSocket } from "../hooks/useWebSocket";
import type { Incident, User } from "../types";
import { AuthProvider, can, useAuth } from "./AuthContext";
import { LoginScreen } from "./LoginScreen";

export type NavItem = "control_room" | "shared_reports";
const NAV_META: Record<NavItem, { label: string; icon: IconName }> = {
  control_room: { label: "Control room", icon: "control" },
  shared_reports: { label: "Shared reports", icon: "reports" },
};

/** Role-aware navigation. Field officers only get the shared-reports view; the backend enforces the same scope. */
export function navForRole(user: User): NavItem[] {
  if (user.role === "field_officer") return ["shared_reports"];
  return ["control_room"];
}

function Dashboard({ user }: { user: User }) {
  const { token, features, logout } = useAuth();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [cameras, setCameras] = useState<DemoCamera[]>([]);
  const bump = useCallback(() => setRefreshKey((k) => k + 1), []);

  const isOfficer = user.role === "field_officer";
  const controlRoom = navForRole(user).includes("control_room");
  const list = useFetch(() => api.incidents(), [refreshKey]);
  const incidents: Incident[] = list.data?.items ?? [];
  const wsState = useWebSocket({
    token,
    scopeAll: !isOfficer,
    incidentIds: isOfficer ? incidents.map((i) => i.id) : undefined,
    onEvent: bump,
    onReconnect: bump, // state may have changed while disconnected: refetch over REST
  });

  const detail = useFetch(() => (selectedId ? api.incident(selectedId) : Promise.resolve(null)), [selectedId, refreshKey]);
  const density = useFetch(() => (selectedId && controlRoom ? api.density(selectedId) : Promise.resolve(null)), [selectedId, refreshKey, controlRoom]);
  const dispatches = useFetch(() => (selectedId && can(user, "dispatch.view") ? api.dispatches(selectedId) : Promise.resolve(null)), [selectedId, refreshKey]);
  const current = dispatches.data?.dispatches[0];
  const telemetry = useFetch(() => (current ? api.telemetry(current.dispatch_id) : Promise.resolve(null)), [current?.dispatch_id, current?.status, refreshKey]);
  const reports = useFetch(() => (selectedId && can(user, "report.view") ? api.reports(selectedId) : Promise.resolve(null)), [selectedId, refreshKey]);

  const selected = detail.data;
  const perimeters = (reports.data?.reports ?? []).flatMap((r) => r.annotations);
  const mapCameras = cameras.map((c) => ({ id: c.id, label: c.label, latitude: c.latitude, longitude: c.longitude }));

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="shield" size={16} />
          </span>
          <span className="brand-text">CipherCop</span>
        </div>
        <nav className="nav" aria-label="Primary">
          {navForRole(user).map((item) => (
            <span key={item} className="nav-item" aria-current="page" title={NAV_META[item].label}>
              <Icon name={NAV_META[item].icon} />
              <span className="nav-label">{NAV_META[item].label}</span>
            </span>
          ))}
        </nav>
        <div className="sidebar-foot">Simulated data only</div>
      </aside>
      <div className="main">
        <header className="topbar">
          <span className="topbar-title">{controlRoom ? "Control room" : "Shared reports"}</span>
          <SimulatedBadge label="DEMO ENVIRONMENT" />
          <span className="spacer" />
          <span className={`conn conn-${wsState === "open" ? "ok" : "warn"}`}>
            <span className={`dot dot-${wsState === "open" ? "ok" : "warn"}`} aria-hidden="true" />
            <span>{wsState === "open" ? "Live" : "Reconnecting"}</span>
            <span className="muted small" data-testid="ws-state">
              {wsState}
            </span>
          </span>
          <div className="user-menu">
            <span className="avatar" aria-hidden="true">
              {user.display_name.slice(0, 1).toUpperCase()}
            </span>
            <div>
              <div className="user-name">{user.display_name}</div>
              <div className="user-role">{user.role.replace("_", " ")}</div>
            </div>
            <button className="btn-secondary btn-sm" onClick={logout}>
              Sign out
            </button>
          </div>
        </header>
        <div className="workspace">
      <ErrorBanner error={list.error} onRetry={list.reload} />
      <div className={controlRoom ? "layout" : "layout no-center"}>
        <aside className="left">
          {can(user, "input.submit") && (
            <NewInput
              onCreated={(id) => {
                setSelectedId(id);
                bump();
              }}
              onCamera={(c) => setCameras((cs) => (cs.some((x) => x.id === c.id) ? cs : [...cs, c]))}
            />
          )}
          <IncidentQueue incidents={incidents} selectedId={selectedId} onSelect={setSelectedId} loading={list.loading && !list.data} />
        </aside>
        {controlRoom && (
          <main className="center">
            <MapView incidents={incidents} selected={selected ?? null} cameras={mapCameras} estimates={density.data?.estimates ?? []} telemetry={telemetry.data?.telemetry ?? []} perimeters={perimeters} onSelect={setSelectedId} />
            {selected && <EvidenceTimeline observations={selected.observations} />}
          </main>
        )}
        <aside className="right">
          {!selected && <EmptyState icon="inbox" title="No incident selected" hint="Choose an incident from the queue to see review, density, dispatch and reports." />}
          {selected && controlRoom && (
            <>
              <ReviewPanel incident={selected} canReview={can(user, "incident.classify")} onChanged={bump} refreshKey={refreshKey} />
              <DensityPanel incidentId={selected.id} density={density.data} canRun={can(user, "analysis.run")} onChanged={bump} />
              <DispatchPanel incident={selected} dispatches={dispatches.data?.dispatches ?? []} telemetry={telemetry.data?.telemetry ?? []} canDispatch={can(user, "dispatch.initiate")} onChanged={bump} />
            </>
          )}
          {selected && can(user, "report.view") && (
            <ReportPanel incidentId={selected.id} reports={reports.data?.reports ?? []} canCreate={can(user, "report.create")} canShare={can(user, "report.share")} canView onChanged={bump} />
          )}
          {selected && controlRoom && <ApprovalPanel incident={selected} features={features} user={user} />}
          {selected && controlRoom && <AuditPanel incidentId={selected.id} user={user} refreshKey={refreshKey} />}
        </aside>
      </div>
        </div>
      </div>
    </div>
  );
}

function Shell() {
  const { user } = useAuth();
  return user ? <Dashboard user={user} /> : <LoginScreen />;
}

export function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}
