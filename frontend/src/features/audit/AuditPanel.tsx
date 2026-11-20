import { useState } from "react";
import { api } from "../../api/endpoints";
import { ErrorBanner, Panel, Skeleton } from "../../components/Common";
import { useFetch } from "../../hooks/useFetch";
import type { AuditEvent, User } from "../../types";
import { fmtTime } from "../../utils/format";

export interface AuditFilters {
  actor: string;
  action: string;
  result: string;
  from: string; // ISO date/time or ""
  to: string;
}

export const EMPTY_FILTERS: AuditFilters = { actor: "", action: "", result: "", from: "", to: "" };

/** Pure filter used by the panel (actor and time are filtered client-side; action/result are also sent to the API). */
export function filterAudit(events: AuditEvent[], f: AuditFilters): AuditEvent[] {
  const from = f.from ? new Date(f.from).getTime() : null;
  const to = f.to ? new Date(f.to).getTime() : null;
  return events.filter((e) => {
    if (f.actor && !(e.actor_user_id ?? "system").toLowerCase().includes(f.actor.toLowerCase())) return false;
    if (f.action && !e.action.toLowerCase().includes(f.action.toLowerCase())) return false;
    if (f.result && e.result !== f.result) return false;
    const t = new Date(e.created_at).getTime();
    if (from !== null && t < from) return false;
    if (to !== null && t > to) return false;
    return true;
  });
}

export function canViewAudit(user: User): boolean {
  return user.permissions.includes("audit.view_limited") || user.permissions.includes("audit.view_all");
}

export function AuditList({ events, filters, onFilters }: { events: AuditEvent[]; filters: AuditFilters; onFilters: (f: AuditFilters) => void }) {
  const set = (k: keyof AuditFilters) => (e: { target: { value: string } }) => onFilters({ ...filters, [k]: e.target.value });
  const shown = filterAudit(events, filters);
  return (
    <>
      <div className="row filters">
        <input aria-label="Filter actor" placeholder="Actor id" value={filters.actor} onChange={set("actor")} />
        <input aria-label="Filter action" placeholder="Action" value={filters.action} onChange={set("action")} />
        <select aria-label="Filter result" value={filters.result} onChange={set("result")}>
          <option value="">Any result</option>
          <option value="success">success</option>
          <option value="denied">denied</option>
          <option value="failure">failure</option>
        </select>
        <input aria-label="Filter from" type="datetime-local" value={filters.from} onChange={set("from")} />
        <input aria-label="Filter to" type="datetime-local" value={filters.to} onChange={set("to")} />
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Action</th>
              <th>Result</th>
              <th>Actor</th>
              <th>Target</th>
            </tr>
          </thead>
          <tbody data-testid="audit-list">
            {shown.map((e) => (
              <tr key={e.id}>
                <td className="num">{fmtTime(e.created_at)}</td>
                <td>
                  <strong>{e.action}</strong>
                  {e.reason && <div className="muted small">{e.reason}</div>}
                </td>
                <td>
                  <span className={`chip chip-${e.result}`}>{e.result}</span>
                </td>
                <td className="mono">{e.actor_user_id ? e.actor_user_id.slice(0, 8) : "system"}</td>
                <td>{e.target_type ? `${e.target_type} ${e.target_id?.slice(0, 8) ?? ""}` : "-"}</td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={5} className="empty-cell">
                  No audit events match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>    </>
  );
}

export function AuditPanel({ incidentId, user, refreshKey }: { incidentId: string; user: User; refreshKey: number }) {
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_FILTERS);
  const allowed = canViewAudit(user);
  const data = useFetch(() => (allowed ? api.audit({ incident_id: incidentId, result: filters.result || undefined }) : Promise.resolve(null)), [incidentId, refreshKey, filters.result, allowed]);
  if (!allowed) {
    return (
      <Panel title="Audit timeline">
        <p className="muted">Audit history is not available for your role.</p>
      </Panel>
    );
  }
  return (
    <Panel title="Audit timeline">
      <ErrorBanner error={data.error} onRetry={data.reload} />
      {data.loading && !data.data && <Skeleton lines={4} />}
      <AuditList events={data.data?.items ?? []} filters={filters} onFilters={setFilters} />
    </Panel>
  );
}
