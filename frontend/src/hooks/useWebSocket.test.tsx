import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWebSocket } from "./useWebSocket";
import type { WsEvent } from "../types";

class FakeSocket {
  static instances: FakeSocket[] = [];
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeSocket.instances.push(this);
  }
  send(d: string) {
    this.sent.push(d);
  }
  close() {
    this.onclose?.();
  }
  open() {
    this.onopen?.();
  }
  emit(e: Partial<WsEvent>) {
    this.onmessage?.({ data: JSON.stringify(e) });
  }
}

function Harness({ onEvent, onReconnect }: { onEvent: (e: WsEvent) => void; onReconnect: () => void }) {
  useWebSocket({ token: "tok", scopeAll: true, onEvent, onReconnect, createSocket: (u) => new FakeSocket(u) as unknown as WebSocket, baseDelayMs: 10, maxDelayMs: 10 });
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
});
