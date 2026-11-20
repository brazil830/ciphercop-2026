import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWebSocket } from "./useWebSocket";
import type { WsEvent } from "../types";

class FakeSocket {
  static instances: FakeSocket[] = [];
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: ((ev?: { code?: number }) => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeSocket.instances.push(this);
  }
  send(d: string) {
    this.sent.push(d);
  }
  close(code?: number) {
    this.onclose?.(code ? { code } : undefined);
  }
  open() {
    this.onopen?.();
  }
  emit(e: Partial<WsEvent>) {
    this.onmessage?.({ data: JSON.stringify(e) });
  }
}

function Harness({
  onEvent,
  onReconnect,
  heartbeatMs,
  getTicket,
}: {
  onEvent: (e: WsEvent) => void;
  onReconnect: () => void;
  heartbeatMs?: number;
  getTicket?: () => Promise<string | null>;
}) {
  useWebSocket({
    token: "tok",
    scopeAll: true,
    getTicket,
    onEvent,
    onReconnect,
    createSocket: (u) => new FakeSocket(u) as unknown as WebSocket,
    baseDelayMs: 10,
    maxDelayMs: 10,
    heartbeatMs,
  });
  return null;
}

beforeEach(() => {
  FakeSocket.instances = [];
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("useWebSocket", () => {
  it("subscribes on open, de-duplicates events and refetches (onReconnect) only after a reconnect", () => {
    const onEvent = vi.fn();
    const onReconnect = vi.fn();
    render(<Harness onEvent={onEvent} onReconnect={onReconnect} />);
    const first = FakeSocket.instances[0];
    expect(first.url).toContain("/ws?token=tok");
    act(() => first.open());
    expect(JSON.parse(first.sent[0])).toEqual({ action: "subscribe", scope: "all" });
    expect(onReconnect).not.toHaveBeenCalled(); // first connect is not a reconnect

    act(() => first.emit({ event_id: "e1", event_type: "dispatch.status_changed" }));
    act(() => first.emit({ event_id: "e1", event_type: "dispatch.status_changed" })); // duplicate
    act(() => first.emit({ event_id: "e2", event_type: "density.updated" }));
    expect(onEvent).toHaveBeenCalledTimes(2);

    act(() => first.close()); // connection lost
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(FakeSocket.instances).toHaveLength(2); // reconnect attempted
    const second = FakeSocket.instances[1];
    act(() => second.open());
    expect(onReconnect).toHaveBeenCalledTimes(1); // state refetched via REST
    expect(JSON.parse(second.sent[0])).toEqual({ action: "subscribe", scope: "all" });
    act(() => second.emit({ event_id: "e2", event_type: "density.updated" })); // still de-duplicated across reconnects
    expect(onEvent).toHaveBeenCalledTimes(2);
  });

  it("sends ping heartbeat while open and stops it on unmount", () => {
    const { unmount } = render(<Harness onEvent={vi.fn()} onReconnect={vi.fn()} heartbeatMs={100} />);
    const sock = FakeSocket.instances[0];
    act(() => sock.open());
    act(() => {
      vi.advanceTimersByTime(250);
    });
    const pings = sock.sent.map((s) => JSON.parse(s)).filter((m) => m.action === "ping");
    expect(pings.length).toBe(2);
    unmount();
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(sock.sent.map((s) => JSON.parse(s)).filter((m) => m.action === "ping").length).toBe(2);
  });

  it("uses short-lived WS ticket instead of bearer token when getTicket succeeds, falls back on failure, and stops on 4401", async () => {
    const getTicket = vi.fn().mockResolvedValueOnce("tkt-123").mockRejectedValueOnce(new Error("down"));
    render(<Harness onEvent={vi.fn()} onReconnect={vi.fn()} getTicket={getTicket} />);

    await act(async () => {
      await Promise.resolve();
    });

    expect(FakeSocket.instances).toHaveLength(1);
    expect(FakeSocket.instances[0].url).toContain("/ws?ticket=tkt-123");
    expect(FakeSocket.instances[0].url).not.toContain("token=tok");

    act(() => FakeSocket.instances[0].close());
    await act(async () => {
      vi.advanceTimersByTime(20);
      await Promise.resolve();
    });

    expect(FakeSocket.instances).toHaveLength(2);
    expect(FakeSocket.instances[1].url).toContain("/ws?token=tok");

    act(() => FakeSocket.instances[1].close(4401));
    await act(async () => {
      vi.advanceTimersByTime(100);
      await Promise.resolve();
    });
    expect(FakeSocket.instances).toHaveLength(2); // stopped reconnecting on 4401
  });
});
