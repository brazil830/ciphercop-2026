import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCheck } from "lucide-react";
import { api } from "../../api/endpoints";
import { useRealtime } from "../../app/providers/RealtimeProvider";
import { AvailabilityBadge, Badge, EmptyState, Panel } from "../../components/Common";
import { SearchBar } from "../../components/forms/SearchBar";
import { PageHeader } from "../../components/navigation/PageHeader";
import { useFetch } from "../../hooks/useFetch";
import type { NotificationItem, ToastTone } from "../../types";
import { fmtTime } from "../../utils/format";

type SeverityFilter = "all" | ToastTone;

export function NotificationsPage() {
  const { wsState, lastEventAt, notifications, unreadCount, markAllRead } = useRealtime();
  const navigate = useNavigate();
  const serverFetch = useFetch(() => api.serverNotifications(), [notifications.length]);

  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>("all");
  const [search, setSearch] = useState("");

  const mergedNotifications = useMemo<NotificationItem[]>(() => {
    const serverItems: NotificationItem[] = (serverFetch.data?.items ?? []).map((s) => ({
      id: s.id,
      eventType: s.event_type,
      incidentId: s.incident_id,
      title: s.title,
      detail: s.detail,
      severity: s.severity,
      occurredAt: s.occurred_at,
      read: true,
    }));
    const seen = new Set(notifications.map((n) => n.id));
    return [...notifications, ...serverItems.filter((s) => !seen.has(s.id))];
  }, [notifications, serverFetch.data?.items]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mergedNotifications.filter((n) => {
      if (severityFilter !== "all" && n.severity !== severityFilter) return false;
      if (q) {
        const hay = `${n.title} ${n.detail} ${n.eventType} ${n.incidentId ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [mergedNotifications, severityFilter, search]);

  return (
    <div className="ops-page">
      <PageHeader
        title="Notifications & Live Event Feed"
        subtitle="Real-time WebSocket operational notifications captured during your active session."
        badge={
          <div className="row" style={{ margin: 0 }}>
            <AvailabilityBadge availability="live" />
            <Badge tone={wsState === "open" ? "ok" : "warn"}>WS: {wsState}</Badge>
            <Badge tone={unreadCount > 0 ? "warn" : "neutral"}>{unreadCount} unread</Badge>
          </div>
        }
        actions={
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={unreadCount === 0}
            onClick={markAllRead}
          >
            <CheckCheck size={13} aria-hidden="true" />
            <span>Mark all read</span>
          </button>
        }
      />

      <div className="banner banner-info" role="status">
        Session notifications stream over <code>/api/v1/ws</code> in real time (last event:{" "}
        <strong>{lastEventAt ? fmtTime(lastEventAt) : "synced"}</strong>) and merge with persistent server history from <code>GET /notifications</code>.
      </div>

      <Panel title="Session Notifications" badge={<Badge tone="neutral">{visible.length}</Badge>}>
        <div className="ops-filter-row" style={{ paddingTop: "var(--s-2)" }}>
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder="Filter alerts, event types, incident IDs..."
            ariaLabel="Search notifications"
          />
          <div className="ops-chip-group" role="group" aria-label="Filter notification severity">
            {(["all", "critical", "warn", "info", "ok"] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                aria-pressed={severityFilter === sev}
                className={`ops-chip-btn ${severityFilter === sev ? "active" : ""}`.trim()}
                onClick={() => setSeverityFilter(sev)}
              >
                {sev === "all" ? "All" : sev.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {visible.length === 0 ? (
          <EmptyState
            icon="inbox"
            title="No notifications in view"
            hint="WebSocket incident, density, dispatch, approval, and report events will appear here automatically."
          />
        ) : (
          <div className="ops-priority-list" data-testid="notifications-list">
            {visible.map((n) => (
              <article key={n.id} className={`ops-priority-item tier-${n.severity === "critical" ? "critical" : n.severity === "warn" ? "high" : "monitoring"}`}>
                <div className="ops-card-head">
                  <div className="row" style={{ margin: 0 }}>
                    <strong>{n.title}</strong>
                    {!n.read && <Badge tone="info">UNREAD</Badge>}
                  </div>
                  <div className="row" style={{ margin: 0 }}>
                    <Badge tone={n.severity}>{n.severity.toUpperCase()}</Badge>
                    <span className="small muted num">{fmtTime(n.occurredAt)}</span>
                  </div>
                </div>
                <div className="small">{n.detail}</div>
                <div className="ops-card-actions">
                  <span className="mono small muted">{n.eventType}</span>
                  {n.incidentId && (
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => navigate(`/incidents?selected=${encodeURIComponent(n.incidentId!)}`)}
                    >
                      Open Incident
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
