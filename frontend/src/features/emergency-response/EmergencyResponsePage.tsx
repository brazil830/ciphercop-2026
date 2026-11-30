import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { api } from "../../api/endpoints";
import { can, useAuth } from "../../app/AuthContext";
import { useRealtime } from "../../app/providers/RealtimeProvider";
import {
  AvailabilityBadge,
  Badge,
  EmptyState,
  ErrorBanner,
  Panel,
  Skeleton,
  StatCard,
  StatusBadge,
} from "../../components/Common";
import { ConfirmDialog } from "../../components/feedback/ConfirmDialog";
import { SearchBar } from "../../components/forms/SearchBar";
import { PageHeader } from "../../components/navigation/PageHeader";
import { PERMISSIONS } from "../../constants/permissions";
import { useFetch } from "../../hooks/useFetch";
import type { Dispatch, Incident } from "../../types";
import { fmtCoord, fmtTime } from "../../utils/format";
import { TERMINAL_INCIDENT_STATUSES } from "../dashboard/dashboardMetrics";
import { ACTIVE_DISPATCH_STATUSES } from "../missions/missionUtils";

type PriorityTier = "critical" | "high" | "elevated" | "monitoring";
type TierFilter = "all" | PriorityTier;

const TIER_ORDER: Record<PriorityTier, number> = {
  critical: 0,
  high: 1,
  elevated: 2,
  monitoring: 3,
};

const TIER_LABEL: Record<PriorityTier, string> = {
  critical: "Critical Priority",
  high: "High Priority",
  elevated: "Elevated Triage",
  monitoring: "Active Monitoring",
};

interface PrioritizedIncident {
  incident: Incident;
  tier: PriorityTier;
  reason: string;
  latestDispatch: Dispatch | null;
}

export function EmergencyResponsePage() {
  const { user } = useAuth();
  const { subscribe, onReconnectSubscribe } = useRealtime();
  const navigate = useNavigate();

  const [refreshTick, setRefreshTick] = useState(0);
  const [search, setSearch] = useState("");
  const [tierFilter, setTierFilter] = useState<TierFilter>("all");
  const [actionError, setActionError] = useState<Error | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmPatch, setConfirmPatch] = useState<{ incident: Incident; status: "completed" | "cancelled" } | null>(null);

  const canViewDispatches = can(user, PERMISSIONS.DISPATCH_VIEW);
  const canUpdateIncident = can(user, PERMISSIONS.INCIDENT_UPDATE);

  const reloadAll = useCallback(() => {
    setRefreshTick((k) => k + 1);
  }, []);

  useEffect(() => {
    const unsub = subscribe("*", (ev) => {
      if (ev.event_type.startsWith("incident.") || ev.event_type.startsWith("dispatch.")) {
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
  const respondersFetch = useFetch(() => api.emergencyResponders(), [refreshTick]);
  const responders = respondersFetch.data?.items ?? [];

  const toggleResponderAssignment = async (responderId: string, currentIncidentId: string | null) => {
    setActionError(null);
    setBusyId(responderId);
    try {
      const targetIncId = currentIncidentId ? null : (openIncidents[0]?.id ?? null);
      await api.assignEmergencyResponder(responderId, {
        incident_id: targetIncId,
        status: targetIncId ? "dispatched" : "available",
      });
      reloadAll();
    } catch (err) {
      setActionError(err as Error);
    } finally {
      setBusyId(null);
    }
  };

  const openIncidents = useMemo(
    () => incidents.filter((i) => !TERMINAL_INCIDENT_STATUSES.has(i.status)),
    [incidents],
  );

  const candidateKey = useMemo(
    () => openIncidents.slice(0, 12).map((i) => i.id).join(","),
    [openIncidents],
  );

  const [dispatchMap, setDispatchMap] = useState<Record<string, Dispatch[]>>({});

  useEffect(() => {
    const ids = candidateKey ? candidateKey.split(",") : [];
    if (!canViewDispatches || ids.length === 0) {
      setDispatchMap({});
      return;
    }
    let alive = true;
    Promise.allSettled(ids.map((id) => api.dispatches(id))).then((results) => {
      if (!alive) return;
      const next: Record<string, Dispatch[]> = {};
      results.forEach((r, idx) => {
        if (r.status === "fulfilled") {
          next[ids[idx]] = r.value.dispatches;
        }
      });
      setDispatchMap(next);
    });
    return () => {
      alive = false;
    };
  }, [canViewDispatches, candidateKey, refreshTick]);

  const prioritized = useMemo<PrioritizedIncident[]>(() => {
    const items = openIncidents.map((inc): PrioritizedIncident => {
      const dispatches = dispatchMap[inc.id] ?? [];
      const latestDispatch = dispatches[0] ?? null;
      const hasFailedDispatch = dispatches.some((d) => d.status === "failed");

      if (hasFailedDispatch) {
        return {
          incident: inc,
          tier: "critical",
          reason: "Simulated dispatch failed — manual triage required",
          latestDispatch,
        };
      }
      if (inc.scenario === "crime_scene" && inc.status !== "dispatched") {
        return {
          incident: inc,
          tier: "critical",
          reason: "Crime-scene priority awaiting aerial dispatch or review",
          latestDispatch,
        };
      }
      if (inc.location.resolution_status === "unresolved" || inc.location.resolution_status === "ambiguous") {
        return {
          incident: inc,
          tier: "high",
          reason: `Location ${inc.location.resolution_status} — operator coordinate confirmation needed`,
          latestDispatch,
        };
      }
      if (inc.status === "awaiting_review" || inc.status === "received" || inc.status === "processing") {
        return {
          incident: inc,
          tier: "elevated",
          reason: `Incident ${inc.status.replace(/_/g, " ")}`,
          latestDispatch,
        };
      }
      return {
        incident: inc,
        tier: "monitoring",
        reason: inc.status === "dispatched" ? "Active simulated drone sortie in progress" : "Ready for dispatch",
        latestDispatch,
      };
    });

    items.sort((a, b) => {
      if (a.tier !== b.tier) return TIER_ORDER[a.tier] - TIER_ORDER[b.tier];
      return Date.parse(b.incident.updated_at) - Date.parse(a.incident.updated_at);
    });
    return items;
  }, [openIncidents, dispatchMap]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return prioritized.filter((item) => {
      if (tierFilter !== "all" && item.tier !== tierFilter) return false;
      if (q) {
        const hay = `${item.incident.id} ${item.incident.reported_location ?? ""} ${item.incident.scenario ?? ""} ${item.reason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [prioritized, tierFilter, search]);

  const patchStatus = async (incidentId: string, status: string) => {
    setActionError(null);
    setBusyId(incidentId);
    try {
      await api.patchIncident(incidentId, { status });
      reloadAll();
    } catch (err) {
      setActionError(err as Error);
    } finally {
      setBusyId(null);
    }
  };

  const confirmTerminalPatch = async () => {
    if (!confirmPatch) return;
    const target = confirmPatch;
    setConfirmPatch(null);
    await patchStatus(target.incident.id, target.status);
  };

  const criticalCount = prioritized.filter((p) => p.tier === "critical").length;
  const unresolvedCount = openIncidents.filter(
    (i) => i.location.resolution_status === "unresolved" || i.location.resolution_status === "ambiguous",
  ).length;
  const activeDispatchCount = Object.values(dispatchMap)
    .flat()
    .filter((d) => ACTIVE_DISPATCH_STATUSES.has(d.status)).length;

  return (
    <div className="ops-page">
      <PageHeader
        title="Emergency Response Coordination"
        subtitle="Real-time priority triage for active incidents alongside external CAD responder status."
        badge={
          <div className="row" style={{ margin: 0 }}>
            <AvailabilityBadge availability="live" />
          </div>
        }
        actions={
          <button type="button" className="btn-secondary btn-sm" onClick={reloadAll} aria-label="Refresh emergency queue">
            <RefreshCw size={13} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        }
      />

      <ErrorBanner error={incidentsFetch.error ?? actionError} onRetry={reloadAll} />

      <div className="stat-grid">
        <StatCard label="Open Incidents" value={openIncidents.length} meta="Excluding completed & cancelled" />
        <StatCard label="Critical Priority" value={criticalCount} meta="Crime-scene or failed dispatch" />
        <StatCard label="Location Unconfirmed" value={unresolvedCount} meta="Awaiting operator pin" />
        <StatCard label="Active Aerial Support" value={canViewDispatches ? activeDispatchCount : "—"} meta={canViewDispatches ? "Simulated sorties active" : "Restricted by role"} />
      </div>

      <div className="ops-split">
        <Panel title="Priority Incident Queue" badge={<Badge tone={criticalCount > 0 ? "critical" : "neutral"}>{visible.length}</Badge>}>
          <div className="ops-filter-row" style={{ paddingTop: "var(--s-2)" }}>
            <SearchBar value={search} onChange={setSearch} placeholder="Search incident, location, reason..." ariaLabel="Search emergency queue" />
            <div className="ops-chip-group" role="group" aria-label="Priority tier filter">
              {(["all", "critical", "high", "elevated", "monitoring"] as TierFilter[]).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  aria-pressed={tierFilter === tier}
                  className={`ops-chip-btn ${tierFilter === tier ? "active" : ""}`.trim()}
                  onClick={() => setTierFilter(tier)}
                >
                  {tier === "all" ? "All Open" : TIER_LABEL[tier]}
                </button>
              ))}
            </div>
          </div>

          {incidentsFetch.loading && !incidentsFetch.data ? (
            <Skeleton lines={5} />
          ) : visible.length === 0 ? (
            <EmptyState icon="shield" title="No open emergency items match" hint="Closed/completed incidents and resolved items do not trigger active emergency triage." />
          ) : (
            <div className="ops-priority-list" data-testid="emergency-priority-list">
              {visible.map(({ incident, tier, reason, latestDispatch }) => (
                <article key={incident.id} className={`ops-priority-item tier-${tier}`}>
                  <div className="ops-card-head">
                    <div className="row" style={{ margin: 0, gap: 6 }}>
                      <AlertTriangle size={14} aria-hidden="true" />
                      <strong>{incident.reported_location ?? `Incident ${incident.id.slice(0, 8)}`}</strong>
                      <span className="mono small muted">{incident.id.slice(0, 8)}</span>
                    </div>
                    <div className="row" style={{ margin: 0 }}>
                      <Badge tone={tier === "critical" ? "critical" : tier === "high" ? "warn" : tier === "monitoring" ? "ok" : "info"}>
                        {TIER_LABEL[tier]}
                      </Badge>
                      <StatusBadge status={incident.status} />
                    </div>
                  </div>
                  <div className="small">{reason}</div>
                  <div className="ops-meta-list">
                    <span>Scenario: {incident.scenario ? incident.scenario.replace(/_/g, " ") : "Unclassified"}</span>
                    <span>Coords: {fmtCoord(incident.location.latitude, incident.location.longitude)}</span>
                    {latestDispatch && <span>Latest Dispatch: {latestDispatch.status.replace(/_/g, " ")}</span>}
                    <span>Updated: {fmtTime(incident.updated_at)}</span>
                  </div>
                  <div className="ops-card-actions">
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      onClick={() => navigate(`/incidents?selected=${encodeURIComponent(incident.id)}`)}
                    >
                      Open Triage
                    </button>
                    {canViewDispatches && (
                      <button type="button" className="btn-secondary btn-sm" onClick={() => navigate("/missions")}>
                        Missions
                      </button>
                    )}
                    {canUpdateIncident && incident.status !== "ready_for_dispatch" && incident.status !== "dispatched" && (
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        disabled={busyId === incident.id}
                        onClick={() => patchStatus(incident.id, "ready_for_dispatch")}
                      >
                        Mark Ready
                      </button>
                    )}
                    {canUpdateIncident && (
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        disabled={busyId === incident.id}
                        onClick={() => setConfirmPatch({ incident, status: "completed" })}
                      >
                        Complete
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </Panel>

        <Panel
          title="External Responder Dispatch & Comms"
          badge={<AvailabilityBadge availability={responders.length > 0 ? "live" : "backend_pending"} />}
        >
          {responders.length === 0 ? (
            <>
              <div className="banner banner-info" role="status">
                Ground responder dispatch tables, external CAD/911 webhook integration, live responder GPS sharing, and acknowledgement SLAs require backend endpoints not yet present in this API.
              </div>
              <h4 style={{ marginTop: "var(--s-3)" }}>Available Field Coordination Today</h4>
              <ul className="small muted" style={{ paddingLeft: "var(--s-4)", margin: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                <li>
                  <strong>Field Officer Sharing:</strong> Share confirmed reports with field units via{" "}
                  <code>POST /reports/&#123;id&#125;/share</code> inside Reports or Control Room.
                </li>
                <li>
                  <strong>Field Transcript Intake:</strong> Field officers submit live situation reports via{" "}
                  <code>POST /inputs/reports</code> without exposing restricted control-room controls.
                </li>
                <li>
                  <strong>Simulated Aerial Overflight:</strong> Operators assign simulated drone support once incident location &amp; scenario are verified.
                </li>
              </ul>
            </>
          ) : (
            <div className="ops-priority-list" data-testid="emergency-responders-list">
              {responders.map((unit) => (
                <article key={unit.responder_id} className="ops-priority-item">
                  <div className="ops-card-head">
                    <div className="row" style={{ margin: 0 }}>
                      <strong>{unit.callsign}</strong>
                      <span className="small muted">{unit.unit_name}</span>
                    </div>
                    <StatusBadge status={unit.status} />
                  </div>
                  <div className="ops-meta-list">
                    <span>Agency: <strong>{unit.agency_type.replace(/_/g, " ")}</strong></span>
                    <span>Coords: {fmtCoord(unit.location.latitude, unit.location.longitude)}</span>
                    <span>SLA: {unit.sla_target_sec}s</span>
                    {unit.assigned_incident_id && (
                      <span>Assigned: <code className="mono">{unit.assigned_incident_id.slice(0, 8)}</code></span>
                    )}
                  </div>
                  <div className="ops-card-actions">
                    <span className="small muted">Ack: {unit.last_ack_at ? fmtTime(unit.last_ack_at) : "—"}</span>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      disabled={busyId === unit.responder_id}
                      onClick={() => void toggleResponderAssignment(unit.responder_id, unit.assigned_incident_id)}
                    >
                      {unit.assigned_incident_id ? "Release Unit" : "Assign to Top Incident"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <ConfirmDialog
        open={Boolean(confirmPatch)}
        title={`Mark incident ${confirmPatch?.status ?? ""}?`}
        confirmLabel="Confirm Status Update"
        busy={Boolean(confirmPatch && busyId === confirmPatch.incident.id)}
        message={
          confirmPatch
            ? `Transition incident ${confirmPatch.incident.id.slice(0, 8)} to "${confirmPatch.status}"? Closed incidents leave the active emergency queue.`
            : ""
        }
        onConfirm={confirmTerminalPatch}
        onCancel={() => setConfirmPatch(null)}
      />
    </div>
  );
}
