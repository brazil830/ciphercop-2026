import { useEffect, useRef, useState } from "react";
import { API_BASE } from "../api/client";
import type { WsEvent } from "../types";

export type WsState = "connecting" | "open" | "closed";

export function wsUrl(value: string, param: "token" | "ticket" = "token"): string {
  const base = API_BASE.startsWith("http") ? API_BASE : `${window.location.origin}${API_BASE}`;
  return `${base.replace(/^http/, "ws")}/ws?${param}=${encodeURIComponent(value)}`;
}

export interface UseWebSocketOptions {
  token: string | null;
  /** Operators/supervisors subscribe to every incident; field officers pass incidentIds only. */
  scopeAll: boolean;
  incidentIds?: string[];
  /** Optional short-lived single-use ticket fetcher so bearer JWT stays out of WS URLs. */
  getTicket?: () => Promise<string | null>;
  onEvent: (e: WsEvent) => void;
  /** Called after every reconnect (not the first connect): refetch current state via REST. */
  onReconnect: () => void;
  createSocket?: (url: string) => WebSocket;
  baseDelayMs?: number;
  maxDelayMs?: number;
  heartbeatMs?: number;
}

const SEEN_LIMIT = 500;

export function useWebSocket(opts: UseWebSocketOptions): WsState {
  const [state, setState] = useState<WsState>("closed");
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const { token, scopeAll } = opts;
  const idsKey = (opts.incidentIds ?? []).join(",");

  useEffect(() => {
    if (!token) {
      setState("closed");
      return;
    }
    let stopped = false;
    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let attempt = 0;
    let everOpened = false;
    const seen = new Set<string>();
    const seenOrder: string[] = [];

    const stopHeartbeat = () => {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    };

    const openSocket = (url: string) => {
      if (stopped) return;
      const o = optsRef.current;
      socket = (o.createSocket ?? ((u: string) => new WebSocket(u)))(url);
      socket.onopen = () => {
        attempt = 0;
        setState("open");
        if (scopeAll) socket?.send(JSON.stringify({ action: "subscribe", scope: "all" }));
        (optsRef.current.incidentIds ?? []).forEach((id) => socket?.send(JSON.stringify({ action: "subscribe", incident_id: id })));
        const hb = optsRef.current.heartbeatMs ?? 30000;
        stopHeartbeat();
        if (hb > 0) {
          heartbeatTimer = setInterval(() => {
            if (socket && (socket.readyState === undefined || socket.readyState === 1)) {
              socket.send(JSON.stringify({ action: "ping" }));
            }
          }, hb);
        }
        if (everOpened) optsRef.current.onReconnect(); // events may have been missed while disconnected
        everOpened = true;
      };
      socket.onmessage = (m: MessageEvent) => {
        let ev: WsEvent;
        try {
          ev = JSON.parse(m.data as string) as WsEvent;
        } catch {
          return;
        }
        if (!ev.event_id || seen.has(ev.event_id)) return; // de-duplicate
        seen.add(ev.event_id);
        seenOrder.push(ev.event_id);
        if (seenOrder.length > SEEN_LIMIT) seen.delete(seenOrder.shift() as string);
        optsRef.current.onEvent(ev);
      };
      socket.onclose = (ev?: CloseEvent) => {
        stopHeartbeat();
        setState("closed");
        if (ev?.code === 4401) {
          stopped = true;
          return;
        }
        if (stopped) return;
        const base = optsRef.current.baseDelayMs ?? 1000;
        const max = optsRef.current.maxDelayMs ?? 15000;
        const delay = Math.min(max, base * 2 ** attempt);
        attempt += 1;
        timer = setTimeout(() => {
          void connect();
        }, delay);
      };
      socket.onerror = () => socket?.close();
    };

    const connect = () => {
      if (stopped) return;
      setState("connecting");
      const getTicketFn = optsRef.current.getTicket;
      if (!getTicketFn) {
        openSocket(wsUrl(token, "token"));
        return;
      }
      return getTicketFn()
        .then((ticket) => {
          if (stopped) return;
          openSocket(ticket ? wsUrl(ticket, "ticket") : wsUrl(token, "token"));
        })
        .catch(() => {
          if (!stopped) openSocket(wsUrl(token, "token"));
        });
    };

    void connect();
    return () => {
      stopped = true;
      stopHeartbeat();
      if (timer) clearTimeout(timer);
      if (socket) {
        socket.onclose = null;
        socket.close();
      }
    };
  }, [token, scopeAll, idsKey]);

  return state;
}
