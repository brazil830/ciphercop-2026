import { Bell } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useRealtime } from "../../app/providers/RealtimeProvider";
import { fmtTime } from "../../utils/format";
import { Badge } from "../common/Badge";

export function NotificationPanel() {
  const { notifications, unreadCount, markAllRead } = useRealtime();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="dropdown" ref={rootRef}>
      <button
        type="button"
        className="btn-ghost btn-sm"
        aria-label={`Notifications (${unreadCount} unread)`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Bell size={16} aria-hidden="true" />
        {unreadCount > 0 && <Badge tone="warn">{unreadCount}</Badge>}
      </button>
      {open && (
        <div className="popover-panel" role="dialog" aria-label="Notification feed">
          <div className="modal-header" style={{ padding: "var(--s-2) var(--s-3)" }}>
            <strong>Live Notifications</strong>
            <div className="row" style={{ margin: 0 }}>
              {unreadCount > 0 && (
                <button type="button" className="btn-ghost btn-sm" onClick={markAllRead}>
                  Mark read
                </button>
              )}
              <Link to="/notifications" className="small" onClick={() => setOpen(false)}>
                View all
              </Link>
            </div>
          </div>
          <div style={{ padding: "var(--s-2) var(--s-3)" }}>
            {notifications.length === 0 ? (
              <p className="muted small">No real-time operational events received in this session.</p>
            ) : (
              <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "var(--s-2)" }}>
                {notifications.slice(0, 8).map((n) => (
                  <li
                    key={n.id}
                    style={{
                      paddingBottom: "var(--s-2)",
                      borderBottom: "1px solid var(--c-border)",
                      fontSize: "var(--t-sm)",
                    }}
                  >
                    <div className="row" style={{ margin: 0, justifyContent: "space-between" }}>
                      <strong>{n.title}</strong>
                      {!n.read && <Badge tone={n.severity === "ok" ? "ok" : n.severity}>new</Badge>}
                    </div>
                    <div className="muted small">{n.detail}</div>
                    <div className="muted small num">{fmtTime(n.occurredAt)}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
