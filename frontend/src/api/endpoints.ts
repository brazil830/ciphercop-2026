import type {
  AdminUserRecord, AiDetection, Approval, AuditEvent, DensityResponse, Dispatch, DroneFleetResponse, DroneUnit,
  EmergencyResponder, EvidenceIntegrityResponse, Features, GeofenceZone, HealthResponse, Incident, IncidentDetail,
  LocationStatus, LoginResponse, Metrics, MissionTemplate, MissionWaypoint, Observation, OrganizationRecord, Page,
  RegisteredVideoFeed, Report, Role, Scenario, TelemetryPoint, User,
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

  missionTemplates: () => request<{ items: MissionTemplate[]; total: number }>("/missions", { retries: 1 }),
  createMissionTemplate: (body: {
    name: string;
    scenario: Scenario;
    waypoints: MissionWaypoint[];
    cruise_speed_mps?: number;
    altitude_m?: number;
    orbit_radius_m?: number;
  }) => request<MissionTemplate>("/missions", { method: "POST", body }),

  fleetDrones: () => request<DroneFleetResponse>("/fleet/drones", { retries: 1 }),
  registerFleetDrone: (body: {
    callsign: string;
    model_name: string;
    unit_type?: string;
    status?: string;
    battery_pct?: number;
    notes?: string;
  }) => request<DroneUnit>("/fleet/drones", { method: "POST", body }),

  emergencyResponders: () => request<{ items: EmergencyResponder[]; total: number }>("/emergency/responders", { retries: 1 }),
  assignEmergencyResponder: (responderId: string, body: { incident_id: string | null; status?: string }) =>
    request<EmergencyResponder>(`/emergency/responders/${responderId}/assign`, { method: "POST", body }),

  aiDetections: (incidentId?: string) =>
    request<{ items: AiDetection[]; total: number }>("/ai-detections", {
      query: incidentId ? { incident_id: incidentId } : {},
      retries: 1,
    }),
  reviewAiDetection: (detectionId: string, review_status: "verified" | "false_positive" | "rejected" | "unreviewed") =>
    request<AiDetection>(`/ai-detections/${detectionId}`, { method: "PATCH", body: { review_status } }),

  evidenceIntegrity: (incidentId: string) =>
    request<EvidenceIntegrityResponse>(`/incidents/${incidentId}/evidence-integrity`, { retries: 1 }),

  geofences: () => request<{ items: GeofenceZone[]; total: number }>("/geofences", { retries: 1 }),
  videoFeeds: () => request<{ items: RegisteredVideoFeed[]; total: number }>("/video-feeds", { retries: 1 }),

  adminUsers: () => request<{ items: AdminUserRecord[]; total: number }>("/admin/users", { retries: 1 }),
  createAdminUser: (body: { username: string; display_name: string; role: Role; password?: string }) =>
    request<AdminUserRecord>("/admin/users", { method: "POST", body }),

  adminOrganizations: () => request<{ items: OrganizationRecord[]; primary: OrganizationRecord | null }>("/admin/organizations", { retries: 1 }),
  updateAdminOrganization: (body: {
    agency_name: string;
    ori_code?: string;
    jurisdiction: string;
    agency_type?: string;
    contact_unit?: string;
  }) => request<OrganizationRecord>("/admin/organizations", { method: "PUT", body }),

  adminSettings: () => request<{ key: string; settings: Record<string, any>; updated_at: string }>("/admin/settings", { retries: 1 }),
  patchAdminSettings: (body: Record<string, any>) =>
    request<{ key: string; settings: Record<string, any>; updated_at: string }>("/admin/settings", { method: "PATCH", body }),

  serverNotifications: () =>
    request<{
      items: {
        id: string;
        event_type: string;
        incident_id: string | null;
        title: string;
        detail: string;
        severity: "ok" | "warn" | "critical" | "info";
        occurred_at: string;
      }[];
      total: number;
    }>("/notifications", { retries: 1 }),
};
