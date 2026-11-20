import type {
  Approval, AuditEvent, DensityResponse, Dispatch, Features, Incident, IncidentDetail, LoginResponse, Metrics, Page, Report, Scenario,
  TelemetryPoint, User,
} from "../types";
import { newIdempotencyKey, request } from "./client";

export const api = {
  login: (username: string, password: string) =>
    request<LoginResponse>("/auth/session", { method: "POST", body: { username, password } }),
  logout: () => request<void>("/auth/session", { method: "DELETE" }),
  me: () => request<User>("/users/me"),
  features: () => request<Features>("/features"),

  incidents: () => request<Page<Incident>>("/incidents", { query: { limit: 100 } }),
  incident: (id: string) => request<IncidentDetail>(`/incidents/${id}`),
  input: (id: string) =>
    request<{ input_id: string; transcript: string | null; processing_status: string; source_type: string; source_priority: number; received_at: string }>(`/inputs/${id}`),
  metrics: (id: string) => request<Metrics>(`/incidents/${id}/metrics`),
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
    return request<{ input_id: string; incident_id: string }>("/inputs/audio", { method: "POST", form });
  },
  submitReport: (transcript: string, videoFeedId?: string) =>
    request<{ input_id: string; incident_id: string }>("/inputs/reports", {
      method: "POST",
      body: { source: "walkie_talkie", transcript, ...(videoFeedId ? { video_feed_id: videoFeedId } : {}) },
    }),
  registerFeed: (fixture: string, label: string, location?: { latitude: number; longitude: number }) =>
    request<{ input_id: string }>("/inputs/video-feeds", {
      method: "POST",
      body: { source_type: "cctv", label, stream_uri: fixture, ...(location ? { location, location_verified: true } : {}) },
    }),

  density: (id: string) => request<DensityResponse>(`/incidents/${id}/density`),
  runDensity: (id: string, sources: string[]) =>
    request<{ status: string }>(`/incidents/${id}/analysis/density`, { method: "POST", body: { sources } }),

  dispatches: (id: string) => request<{ dispatches: Dispatch[] }>(`/incidents/${id}/dispatches`),
  /** A fresh Idempotency-Key per user action; callers retrying the same action should reuse the key. */
  dispatch: (id: string, target: { latitude: number; longitude: number } | undefined, key: string = newIdempotencyKey()) =>
    request<{ dispatch_id: string; status: string }>(`/incidents/${id}/dispatches`, {
      method: "POST",
      body: { mode: "simulation", operator_confirmed: true, ...(target ? { target } : {}) },
      idempotencyKey: key,
    }),
  cancelDispatch: (id: string) => request<Dispatch>(`/dispatches/${id}/cancel`, { method: "POST" }),
  telemetry: (id: string) => request<{ telemetry: TelemetryPoint[] }>(`/dispatches/${id}/telemetry`),

  reports: (id: string) => request<{ reports: Report[] }>(`/incidents/${id}/reports`),
  createReport: (id: string) => request<Report>(`/incidents/${id}/reports`, { method: "POST", body: {} }),
  shareReport: (reportId: string, sharedWith: string[]) =>
    request<{ shared_with: string[] }>(`/reports/${reportId}/share`, { method: "POST", body: { shared_with: sharedWith } }),

  audit: (q: { incident_id?: string; action?: string; result?: string }) =>
    request<Page<AuditEvent>>("/audit-events", { query: { ...q, limit: 200 } }),

  requestApproval: (incidentId: string, reason: string) =>
    request<Approval>(`/incidents/${incidentId}/approvals`, { method: "POST", body: { action_type: "face_match", reason } }),
  decideApproval: (approvalId: string, decision: "approved" | "rejected", reason: string) =>
    request<Approval>(`/approvals/${approvalId}/decision`, { method: "POST", body: { decision, reason } }),
};
