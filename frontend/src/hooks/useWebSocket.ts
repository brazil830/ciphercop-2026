import { useEffect, useRef, useState } from "react";
import { API_BASE } from "../api/client";
import type { WsEvent } from "../types";

export type WsState = "connecting" | "open" | "closed";

export function wsUrl(token: string): string {
  const base = API_BASE.startsWith("http") ? API_BASE : `${window.location.origin}${API_BASE}`;
  return `${base.replace(/^http/, "ws")}/ws?token=${encodeURIComponent(token)}`;
}

export interface UseWebSocketOptions {
  token: string | null;
  /** Operators/supervisors subscribe to every incident; field officers pass incidentIds only. */
  scopeAll: boolean;
  incidentIds?: string[];
  onEvent: (e: WsEvent) => void;
  /** Called after every reconnect (not the first connect): refetch current state via REST. */
  onReconnect: () => void;
  createSocket?: (url: string) => WebSocket;
  baseDelayMs?: number;
  maxDelayMs?: number;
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
    let attempt = 0;
    let everOpened = false;
    const seen = new Set<string>();
    const seenOrder: string[] = [];

    const connect = () => {
      const o = optsRef.current;
      setState("connecting");
      socket = (o.createSocket ?? ((u: string) => new WebSocket(u)))(wsUrl(token));
      socket.onopen = () => {
        attempt = 0;
        setState("open");
        if (scopeAll) socket?.send(JSON.stringify({ action: "subscribe", scope: "all" }));
        (optsRef.current.incidentIds ?? []).forEach((id) => socket?.send(JSON.stringify({ action: "subscribe", incident_id: id })));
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
      socket.onclose = () => {
        setState("closed");
        if (stopped) return;
        const base = optsRef.current.baseDelayMs ?? 1000;
        const max = optsRef.current.maxDelayMs ?? 15000;
        const delay = Math.min(max, base * 2 ** attempt);
        attempt += 1;
        timer = setTimeout(connect, delay);
      };
      socket.onerror = () => socket?.close();
    };
    connect();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (socket) {
        socket.onclose = null;
        socket.close();
      }
    };
  }, [token, scopeAll, idsKey]);

  return state;
}
