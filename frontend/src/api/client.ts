import type { ApiErrorShape } from "../types";

export const API_BASE: string = (import.meta.env?.VITE_API_BASE as string | undefined) || "/api/v1";
const DEFAULT_TIMEOUT_MS = 20000;

/** Error carrying the backend's stable machine-readable code (api-contracts section 13). */
export class ApiError extends Error {
  code: string;
  status: number;
  details: Record<string, unknown> | null;
  requestId: string | null;

  constructor(code: string, message: string, status: number, details: Record<string, unknown> | null = null, requestId: string | null = null) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
    this.requestId = requestId;
  }
}

let token: string | null = null;
let onUnauthenticated: (() => void) | null = null;

export function setToken(value: string | null): void {
  token = value;
}
export function getToken(): string | null {
  return token;
}
export function setUnauthenticatedHandler(fn: (() => void) | null): void {
  onUnauthenticated = fn;
}

export async function parseError(res: Response): Promise<ApiError> {
  let body: Partial<ApiErrorShape> | null = null;
  try {
    body = (await res.json()) as Partial<ApiErrorShape>;
  } catch {
    body = null;
  }
  const e = body?.error;
  if (e && typeof e.code === "string") {
    return new ApiError(e.code, e.message ?? res.statusText, res.status, (e.details as Record<string, unknown>) ?? null, e.request_id ?? null);
  }
  return new ApiError("HTTP_ERROR", res.statusText || `HTTP ${res.status}`, res.status);
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  form?: FormData;
  query?: Record<string, string | number | undefined | null>;
  idempotencyKey?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Retries apply ONLY to safe idempotent GET/HEAD calls, never mutations. */
  retries?: number;
}

export function buildUrl(path: string, query?: RequestOptions["query"]): string {
  const qs = new URLSearchParams();
  Object.entries(query ?? {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
  });
  const s = qs.toString();
  return `${API_BASE}${path}${s ? `?${s}` : ""}`;
}

function isIdempotentMethod(method: string): boolean {
  const m = method.toUpperCase();
  return m === "GET" || m === "HEAD";
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = (opts.method ?? "GET").toUpperCase();
  const headers: Record<string, string> = {};
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  let body: BodyInit | undefined;
  if (opts.form) {
    body = opts.form;
  } else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }

  const maxAttempts = isIdempotentMethod(method) ? Math.max(1, (opts.retries ?? 0) + 1) : 1;
  const url = buildUrl(path, opts.query);
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    let timedOut = false;
    const onExternalAbort = () => controller.abort();
    if (opts.signal) {
      if (opts.signal.aborted) controller.abort();
      else opts.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
    const timer = timeoutMs > 0 ? setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs) : null;

    let res: Response;
    try {
      res = await fetch(url, { method, headers, body, signal: controller.signal });
    } catch (err) {
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onExternalAbort);
      if (timedOut) {
        if (attempt < maxAttempts) continue;
        throw new ApiError("REQUEST_TIMEOUT", "Request timed out.", 408);
      }
      if (err instanceof DOMException && err.name === "AbortError") {
        throw new ApiError("REQUEST_ABORTED", "Request cancelled.", 0);
      }
      if (attempt < maxAttempts) continue;
      throw new ApiError("NETWORK_ERROR", "Backend unreachable.", 0);
    }
    if (timer) clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onExternalAbort);

    if (!res.ok) {
      const err = await parseError(res);
      if (err.code === "UNAUTHENTICATED" && token && path !== "/auth/session") onUnauthenticated?.();
      if (attempt < maxAttempts && res.status >= 500) continue;
      throw err;
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }
  throw new ApiError("NETWORK_ERROR", "Backend unreachable.", 0);
}

export function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
