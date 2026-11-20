// Shapes mirror docs/api-contracts.md and backend/app/schemas/serializers.py.

export type Role = "operator" | "field_officer" | "supervisor" | "admin";
export type Scenario = "crowd" | "protest" | "crime_scene";
export type LocationStatus = "unresolved" | "ambiguous" | "resolved" | "operator_confirmed";
export type DispatchStatus = "queued" | "takeoff" | "en_route" | "on_station" | "returning" | "completed" | "failed" | "cancelled";

export type ThemeMode = "light" | "dark";
export type ToastTone = "ok" | "warn" | "critical" | "info";
export type SortDirection = "asc" | "desc";
export type ModuleAvailability = "live" | "simulated" | "backend_pending" | "hardware_pending" | "disabled";

export interface User {
  id: string;
  username: string;
  display_name: string;
  role: Role;
  permissions: string[];
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  expires_at: string;
  user: User;
}

export interface HealthResponse {
  status: string;
}

export interface Incident {
  id: string;
  status: string;
  scenario: Scenario | null;
  reported_location: string | null;
  location: {
    latitude: number | null;
    longitude: number | null;
    resolution_status: LocationStatus;
    source: string | null;
  };
  geometry: { type: "Point"; coordinates: [number, number] } | null; // [lon, lat]
  h3_cell: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Observation {
  id: string;
  incident_id: string;
  input_id: string | null;
  observation_type: string;
  value: Record<string, any> | null;
  source: string;
  confidence: number | null;
  observed_at: string;
  model_name: string | null;
  is_simulated: boolean;
  review_status: string;
}

export interface IncidentDetail extends Incident {
  observations: Observation[];
}

export interface DensityEstimate {
  id: string;
  source: "cctv" | "cell_tower" | "drone_feed" | string;
  people_count_estimate: number | null;
  density_level: string | null;
  confidence: number | null;
  observed_at: string;
  model_name: string | null;
  is_simulated: boolean;
  h3_cell: string | null;
  input_id: string | null;
  preferred: boolean;
}

export type ComparisonStatus = "close" | "material_difference" | "not_comparable" | "one_source_only";

export interface DensityResponse {
  incident_id: string;
  estimates: DensityEstimate[];
  comparison_status: ComparisonStatus | null;
  selected_source: string | null;
  source_status: { input_id: string | null; source: string; state: string; reason: string | null; observed_at: string }[];
  limitations: string[];
}

export interface Dispatch {
  dispatch_id: string;
  incident_id: string;
  status: DispatchStatus;
  mode: string;
  is_simulated: boolean;
  model_name: string;
  target: { latitude: number; longitude: number };
  requested_by: string;
  operator_confirmed_at?: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  failure_reason: string | null;
}

export interface TelemetryPoint {
  id: string;
  dispatch_id: string;
  status: string;
  latitude: number;
  longitude: number;
  geometry: { type: "Point"; coordinates: [number, number] };
  altitude_m: number | null;
  speed_mps: number | null;
  heading_deg: number | null;
  position_m?: { east: number | null; north: number | null; up: number | null };
  climb_rate_mps?: number | null;
  camera_pitch_deg?: number | null;
  flight_time_s?: number | null;
  recorded_at: string;
  is_simulated: boolean;
  model_name: string;
}

export interface Report {
  report_id: string;
  incident_id: string;
  scenario: Scenario;
  summary: string;
  findings: Record<string, any>[];
  density: Record<string, any> | null;
  suggested_response: { text: string; advisory?: boolean; requires_operator_decision?: boolean }[];
  limitations: string[];
  annotations: any[];
  created_by: string | null;
  created_at: string;
}

export interface AuditEvent {
  id: string;
  actor_user_id: string | null;
  incident_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  result: "success" | "denied" | "failure" | string;
  reason: string | null;
  correlation_id: string | null;
  metadata: Record<string, any> | null;
  created_at: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface Metrics {
  incident_id: string;
  failed_stages: string[];
  total_input_to_dispatch_s: number | null;
  inputs: {
    input_id: string;
    source_type: string;
    processing_status: string;
    stages: Record<string, string>;
    stage_status: Record<string, { status: string; reason?: string }>;
    failed_stages: string[];
    durations_s: Record<string, number | null>;
  }[];
}

export interface Approval {
  approval_id: string;
  incident_id: string;
  action_type: string;
  status: string;
  requested_by: string;
  decided_by: string | null;
  reason: string | null;
  created_at?: string;
  decided_at?: string | null;
  expires_at?: string;
}

export interface Features {
  face_match_enabled: boolean;
  demo_mode: boolean;
  drone_mode: string;
}

export interface WsEvent {
  event_id: string;
  event_type: string;
  occurred_at: string;
  correlation_id: string;
  incident_id: string | null;
  payload: Record<string, any>;
}

export interface ApiErrorShape {
  error: { code: string; message: string; details?: Record<string, unknown> | null; request_id?: string };
}

export interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  message?: string;
}

export interface NotificationItem {
  id: string;
  eventType: string;
  incidentId: string | null;
  title: string;
  detail: string;
  severity: ToastTone;
  occurredAt: string;
  read: boolean;
}

export interface SortState {
  key: string;
  direction: SortDirection;
}

export interface RoleMetadata {
  role: Role;
  label: string;
  enterpriseMapping: string;
  description: string;
  defaultPath: string;
  scoped: boolean;
}
