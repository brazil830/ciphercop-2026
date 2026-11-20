import type {
  Approval, AuditEvent, DensityResponse, Dispatch, Features, HealthResponse, Incident, IncidentDetail, LocationStatus, LoginResponse,
  Metrics, Observation, Page, Report, Scenario, TelemetryPoint, User,
} from "../types";
import { newIdempotencyKey, request } from "./client";

export interface IncidentListQuery {
  status?: string;
  scenario?: Scenario | "";
  location_status?: LocationStatus | "";
  limit?: number;
  offset?: number;
}

export const api = {
  health: () => request<HealthResponse>("/health", { retries: 1 }),
  login: (username: string, password: string) =>
    request<LoginResponse>("/auth/session", { method: "POST", body: { username, password } }),
  logout: () => request<void>("/auth/session", { method: "DELETE" }),
  wsTicket: () => request<{ ticket: string; expires_at: string; ttl_seconds: number }>("/auth/ws-ticket", { method: "POST" }),
  me: () => request<User>("/users/me", { retries: 1 }),
  features: () => request<Features>("/features", { retries: 1 }),

  incidents: (q: IncidentListQuery = {}) =>
    request<Page<Incident>>("/incidents", { query: { limit: 100, ...q }, retries: 1 }),
  createIncident: (body: {
    reported_location_text?: string;
    latitude?: number;
    longitude?: number;
    location_source?: string;
    location_status?: "unresolved" | "ambiguous";
    input_ids?: string[];
  }) => request<Incident>("/incidents", { method: "POST", body }),
  incident: (id: string) => request<IncidentDetail>(`/incidents/${id}`, { retries: 1 }),
  patchIncident: (id: string, body: { reported_location_text?: string; status?: string }) =>
    request<Incident>(`/incidents/${id}`, { method: "PATCH", body }),
  observations: (id: string) => request<{ incident_id: string; observations: Observation[] }>(`/incidents/${id}/observations`, { retries: 1 }),
  input: (id: string) =>
    request<{ input_id: string; incident_id: string | null; transcript: string | null; processing_status: string; source_type: string; source_priority: number; received_at: string; provenance?: Record<string, unknown> }>(
      `/inputs/${id}`,
      { retries: 1 },
    ),
  metrics: (id: string) => request<Metrics>(`/incidents/${id}/metrics`, { retries: 1 }),
  classify: (id: string, scenario: Scenario, reason?: string) =>
    request<Incident>(`/incidents/${id}/classify`, { method: "POST", body: { scenario, operator_confirmed: true, reason } }),
  resolveLocation: (id: string, latitude: number, longitude: number, reason?: string) =>
    request<Incident>(`/incidents/${id}/resolve-location`, { method: "POST", body: { latitude, longitude, operator_confirmed: true, reason } }),
  enterTranscript: (id: string, transcript: string) =>
    request<{ input_id: string }>(`/incidents/${id}/transcript`, { method: "POST", body: { transcript } }),

  submitAudio: (file: File, videoFeedId?: string) => {
    const form = new FormData();
    form.append("file", file);
    if (videoFeedId) form.append("video_feed_id", videoFeedId);
    return request<{ input_id: string; incident_id: string }>("/inputs/audio", { method: "POST", form, timeoutMs: 45000 });
  },
  submitReport: (transcript: string, videoFeedId?: string) =>
    request<{ input_id: string; incident_id: string }>("/inputs/reports", {
      method: "POST",
      body: { source: "walkie_talkie", transcript, ...(videoFeedId ? { video_feed_id: videoFeedId } : {}) },
    }),
  submitPublicTip: (body: { text: string; location_text?: string; incident_id?: string }) =>
    request<{ input_id: string; incident_id: string | null; verification_status: string }>("/inputs/public-tips", {
      method: "POST",
      body,
    }),
  registerFeed: (fixture: string, label: string, location?: { latitude: number; longitude: number }) =>
    request<{ input_id: string }>("/inputs/video-feeds", {
      method: "POST",
      body: { source_type: "cctv", label, stream_uri: fixture, ...(location ? { location, location_verified: true } : {}) },
    }),

  density: (id: string) => request<DensityResponse>(`/incidents/${id}/density`, { retries: 1 }),
  runDensity: (id: string, sources: string[]) =>
    request<{ status: string }>(`/incidents/${id}/analysis/density`, { method: "POST", body: { sources } }),

  dispatches: (id: string) => request<{ dispatches: Dispatch[] }>(`/incidents/${id}/dispatches`, { retries: 1 }),
  dispatchDetail: (id: string) => request<Dispatch>(`/dispatches/${id}`, { retries: 1 }),
  /** A fresh Idempotency-Key per user action; callers retrying the same action should reuse the key. */
  dispatch: (id: string, target: { latitude: number; longitude: number } | undefined, key: string = newIdempotencyKey()) =>
    request<{ dispatch_id: string; status: string }>(`/incidents/${id}/dispatches`, {
      method: "POST",
      body: { mode: "simulation", operator_confirmed: true, ...(target ? { target } : {}) },
      idempotencyKey: key,
    }),
  cancelDispatch: (id: string) => request<Dispatch>(`/dispatches/${id}/cancel`, { method: "POST" }),
  telemetry: (id: string) => request<{ telemetry: TelemetryPoint[] }>(`/dispatches/${id}/telemetry`, { retries: 1 }),

  reports: (id: string) => request<{ reports: Report[] }>(`/incidents/${id}/reports`, { retries: 1 }),
  reportDetail: (id: string) => request<Report>(`/reports/${id}`, { retries: 1 }),
  createReport: (id: string) => request<Report>(`/incidents/${id}/reports`, { method: "POST", body: {} }),
  shareReport: (reportId: string, sharedWith: string[]) =>
    request<{ shared_with: string[] }>(`/reports/${reportId}/share`, { method: "POST", body: { shared_with: sharedWith } }),

  audit: (q: { incident_id?: string; action?: string; result?: string; limit?: number; offset?: number }) =>
    request<Page<AuditEvent>>("/audit-events", { query: { limit: 200, ...q }, retries: 1 }),
  incidentAudit: (incidentId: string, q: { limit?: number; offset?: number } = {}) =>
    request<Page<AuditEvent>>(`/incidents/${incidentId}/audit-events`, { query: { limit: 200, ...q }, retries: 1 }),

  requestApproval: (incidentId: string, reason: string) =>
    request<Approval>(`/incidents/${incidentId}/approvals`, { method: "POST", body: { action_type: "face_match", reason } }),
  getApproval: (approvalId: string) => request<Approval>(`/approvals/${approvalId}`, { retries: 1 }),
  decideApproval: (approvalId: string, decision: "approved" | "rejected", reason: string) =>
    request<Approval>(`/approvals/${approvalId}/decision`, { method: "POST", body: { decision, reason } }),
  createFaceMatchJob: (incidentId: string, approvalId: string, watchlistReference: string) =>
    request<{ job_id: string; incident_id: string; status: string; created_at: string; note: string }>(
      `/incidents/${incidentId}/face-match-jobs`,
      { method: "POST", body: { approval_id: approvalId, watchlist_reference: watchlistReference } },
    ),
};
