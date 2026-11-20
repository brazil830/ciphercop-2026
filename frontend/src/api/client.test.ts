import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, parseError, request, setToken } from "./client";
import { api } from "./endpoints";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

afterEach(() => {
  vi.unstubAllGlobals();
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
});
