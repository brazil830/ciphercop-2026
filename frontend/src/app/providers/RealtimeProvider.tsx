import { createContext, ReactNode, useCallback, useContext, useMemo, useRef, useState } from "react";
import { api } from "../../api/endpoints";
import { useWebSocket, WsState } from "../../hooks/useWebSocket";
import type { NotificationItem, ToastTone, WsEvent } from "../../types";

const CONTROL_EVENTS = new Set(["system.connected", "pong", "subscription.confirmed", "subscription.denied", "error"]);
const MAX_NOTIFICATIONS = 100;

interface RealtimeValue {
  wsState: WsState;
  lastEventAt: string | null;
  notifications: NotificationItem[];
  unreadCount: number;
  markAllRead: () => void;
  subscribe: (eventTypes: readonly string[] | "*", handler: (event: WsEvent) => void) => () => void;
  onReconnectSubscribe: (handler: () => void) => () => void;
}

const RealtimeCtx = createContext<RealtimeValue | null>(null);

function describeEvent(ev: WsEvent): { title: string; detail: string; severity: ToastTone } {
  const iid = ev.incident_id ? `Incident ${ev.incident_id.slice(0, 8)}` : "System";
  switch (ev.event_type) {
    case "incident.created":
      return { title: "New incident opened", detail: `${iid} queued for processing`, severity: "info" };
    case "incident.location_resolved":
      return { title: "Incident location resolved", detail: `${iid} coordinates ready`, severity: "ok" };
    case "incident.classification_proposed":
      return { title: "Classification proposed", detail: `${iid} proposed as ${String(ev.payload?.proposed_scenario ?? "unknown")}`, severity: "info" };
    case "density.updated":
      return { title: "Density estimate updated", detail: `${iid} (${String(ev.payload?.source ?? "source")}: ${String(ev.payload?.density_level ?? "n/a")})`, severity: ev.payload?.density_level === "high" ? "warn" : "info" };
    case "dispatch.requested":
      return { title: "Simulated drone dispatched", detail: `${iid} mission queued`, severity: "info" };
    case "dispatch.status_changed":
      return {
        title: `Drone status: ${String(ev.payload?.status ?? "updated").replace(/_/g, " ")}`,
        detail: `${iid}${ev.payload?.failure_reason ? ` (${String(ev.payload.failure_reason)})` : ""}`,
        severity: ev.payload?.status === "failed" ? "critical" : "info",
      };
    case "report.created":
      return { title: "Scenario report generated", detail: `${iid} (${String(ev.payload?.scenario ?? "")})`, severity: "ok" };
    case "approval.requested":
      return { title: "Supervisor approval requested", detail: `${iid} P2 approval pending`, severity: "warn" };
    case "approval.decided":
      return { title: "Supervisor approval decided", detail: `${iid}: ${String(ev.payload?.status ?? "")}`, severity: "info" };
    default:
      return { title: ev.event_type, detail: iid, severity: "info" };
  }
}

export function RealtimeProvider({
  token,
  scopeAll,
  incidentIds,
  children,
}: {
  token: string | null;
  scopeAll: boolean;
  incidentIds?: string[];
  children: ReactNode;
}) {
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const listenersRef = useRef(new Set<{ types: readonly string[] | "*"; fn: (e: WsEvent) => void }>());
  const reconnectRef = useRef(new Set<() => void>());

  const onEvent = useCallback((ev: WsEvent) => {
    if (CONTROL_EVENTS.has(ev.event_type)) return;
    setLastEventAt(ev.occurred_at);
    if (ev.event_type !== "drone.telemetry_updated") {
      const desc = describeEvent(ev);
      setNotifications((prev) => [
        {
          id: ev.event_id,
          eventType: ev.event_type,
          incidentId: ev.incident_id,
          title: desc.title,
          detail: desc.detail,
          severity: desc.severity,
          occurredAt: ev.occurred_at,
          read: false,
        },
        ...prev.slice(0, MAX_NOTIFICATIONS - 1),
      ]);
    }
    listenersRef.current.forEach((entry) => {
      if (entry.types === "*" || entry.types.includes(ev.event_type)) {
        entry.fn(ev);
      }
    });
  }, []);

  const onReconnect = useCallback(() => {
    reconnectRef.current.forEach((fn) => fn());
  }, []);

  const getTicket = useCallback(
    () =>
      api
        .wsTicket()
        .then((r) => r.ticket)
        .catch(() => null),
    [],
  );

  const wsState = useWebSocket({ token, scopeAll, incidentIds, getTicket, onEvent, onReconnect });

  const subscribe = useCallback((types: readonly string[] | "*", fn: (event: WsEvent) => void) => {
    const entry = { types, fn };
    listenersRef.current.add(entry);
    return () => {
      listenersRef.current.delete(entry);
    };
  }, []);

  const onReconnectSubscribe = useCallback((fn: () => void) => {
    reconnectRef.current.add(fn);
    return () => {
      reconnectRef.current.delete(fn);
    };
  }, []);

  const markAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => (n.read ? n : { ...n, read: true })));
  }, []);

  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  const value = useMemo(
    () => ({ wsState, lastEventAt, notifications, unreadCount, markAllRead, subscribe, onReconnectSubscribe }),
    [wsState, lastEventAt, notifications, unreadCount, markAllRead, subscribe, onReconnectSubscribe],
  );
  return <RealtimeCtx.Provider value={value}>{children}</RealtimeCtx.Provider>;
}

export function useRealtime(): RealtimeValue {
  const ctx = useContext(RealtimeCtx);
  if (!ctx) throw new Error("useRealtime outside RealtimeProvider");
  return ctx;
}
