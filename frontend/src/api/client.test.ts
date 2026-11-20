import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, parseError, request, setToken } from "./client";
import { api } from "./endpoints";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setToken(null);
});

describe("API client error parsing", () => {
  it("parses the documented error shape", async () => {
    const res = jsonResponse({ error: { code: "LOCATION_AMBIGUOUS", message: "needs confirmation", details: { candidate_count: 2 }, request_id: "r-1" } }, 409);
    const err = await parseError(res);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("LOCATION_AMBIGUOUS");
    expect(err.status).toBe(409);
    expect(err.details).toEqual({ candidate_count: 2 });
    expect(err.requestId).toBe("r-1");
  });

  it("falls back to HTTP_ERROR for non-conforming bodies", async () => {
    const err = await parseError(new Response("<html>bad gateway</html>", { status: 502, statusText: "Bad Gateway" }));
    expect(err.code).toBe("HTTP_ERROR");
    expect(err.status).toBe(502);
  });

  it("throws ApiError from request() and reports unreachable backend", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ error: { code: "FORBIDDEN", message: "no" } }, 403)));
    await expect(request("/x")).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fail")));
    await expect(request("/x")).rejects.toMatchObject({ code: "NETWORK_ERROR" });
  });

  it("retries safe GET calls on 5xx when enabled, but never retries POST mutations", async () => {
    const getMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: { code: "SOURCE_UNAVAILABLE", message: "busy" } }, 503))
      .mockResolvedValueOnce(jsonResponse({ status: "ok" }, 200));
    vi.stubGlobal("fetch", getMock);
    const ok = await request<{ status: string }>("/health", { retries: 1 });
    expect(ok).toEqual({ status: "ok" });
    expect(getMock).toHaveBeenCalledTimes(2);

    const postMock = vi.fn().mockResolvedValue(jsonResponse({ error: { code: "SOURCE_UNAVAILABLE", message: "down" } }, 503));
    vi.stubGlobal("fetch", postMock);
    await expect(request("/incidents/1/dispatches", { method: "POST", body: {}, retries: 2 })).rejects.toMatchObject({ status: 503 });
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  it("aborts slow requests and normalizes REQUEST_TIMEOUT", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        });
      }),
    );
    const pending = request("/slow", { timeoutMs: 25 });
    const caught = pending.catch((err) => err);
    await vi.advanceTimersByTimeAsync(30);
    const err = await caught;
    expect(err).toMatchObject({ code: "REQUEST_TIMEOUT", status: 408 });
  });
});

describe("API client requests", () => {
  it("adds the bearer token and an Idempotency-Key on dispatch", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ dispatch_id: "d1", status: "queued" }, 202));
    vi.stubGlobal("fetch", fetchMock);
    setToken("tok-123");
    await api.dispatch("inc-1", undefined, "key-abc");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/incidents/inc-1/dispatches");
    expect(init.headers["Authorization"]).toBe("Bearer tok-123");
    expect(init.headers["Idempotency-Key"]).toBe("key-abc");
    expect(JSON.parse(init.body)).toMatchObject({ mode: "simulation", operator_confirmed: true });
  });

  it("generates a distinct Idempotency-Key per dispatch action", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => jsonResponse({ dispatch_id: "d", status: "queued" }, 202));
    vi.stubGlobal("fetch", fetchMock);
    await api.dispatch("inc-1", undefined);
    await api.dispatch("inc-1", undefined);
    const keys = fetchMock.mock.calls.map((c) => c[1].headers["Idempotency-Key"]);
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).not.toBe(keys[1]);
  });

  it("does not send an Authorization header when signed out", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ face_match_enabled: false, demo_mode: true, drone_mode: "simulation" }));
    vi.stubGlobal("fetch", fetchMock);
    await api.features();
    expect(fetchMock.mock.calls[0][1].headers["Authorization"]).toBeUndefined();
  });

  it("calls newly integrated REST endpoints with expected paths and methods", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => jsonResponse({ ok: true }, 200));
    vi.stubGlobal("fetch", fetchMock);
    setToken("tok-xyz");

    await api.health();
    await api.wsTicket();
    await api.createIncident({ reported_location_text: "Marina Beach" });
    await api.patchIncident("inc-1", { status: "ready_for_dispatch" });
    await api.observations("inc-1");
    await api.submitPublicTip({ text: "Suspicious smoke", location_text: "Marina Beach" });
    await api.dispatchDetail("disp-1");
    await api.reportDetail("rep-1");
    await api.incidentAudit("inc-1", { limit: 50 });
    await api.getApproval("app-1");
    await api.createFaceMatchJob("inc-1", "app-1", "wl-1");

    const calls = fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? "GET"} ${url}`);
    expect(calls).toEqual([
      "GET /api/v1/health",
      "POST /api/v1/auth/ws-ticket",
      "POST /api/v1/incidents",
      "PATCH /api/v1/incidents/inc-1",
      "GET /api/v1/incidents/inc-1/observations",
      "POST /api/v1/inputs/public-tips",
      "GET /api/v1/dispatches/disp-1",
      "GET /api/v1/reports/rep-1",
      "GET /api/v1/incidents/inc-1/audit-events?limit=50",
      "GET /api/v1/approvals/app-1",
      "POST /api/v1/incidents/inc-1/face-match-jobs",
    ]);
  });
});
