# CipherCop 2026 — Backend & Real-Time Integration Map (`BACKEND_INTEGRATION_MAP.md`)

**Base API Path:** `/api/v1`  
**Source of Truth Inspected:** `backend/app/api/routes/*.py`, `backend/app/api/websocket.py`, `backend/app/schemas/{requests,serializers,common}.py`, `backend/app/core/{permissions,errors,middleware}.py`

---

## 1. Conventions & Error Normalization

- **Auth Header:** `Authorization: Bearer <jwt>` (HS256; `sub`, `jti`, `iat`, `exp`; role always read live from `users` table).
- **Idempotency:** `Idempotency-Key` header supported on `POST /incidents/{incident_id}/dispatches` (replay returns `Idempotent-Replay: true`; body mismatch returns `409 IDEMPOTENCY_CONFLICT`).
- **Correlation:** `X-Request-ID` header propagated on every request/response.
- **Standard Error Envelope (`ApiError`):**
  ```json
  { "error": { "code": "<ERROR_CODE>", "message": "...", "details": {}, "request_id": "uuid" } }
  ```
  **13 Stable Error Codes:** `UNAUTHENTICATED`, `FORBIDDEN`, `VALIDATION_ERROR`, `LOCATION_UNRESOLVED`, `LOCATION_AMBIGUOUS`, `SOURCE_UNAVAILABLE`, `ANALYSIS_FAILED`, `DISPATCH_NOT_ALLOWED`, `APPROVAL_REQUIRED`, `APPROVAL_INVALID`, `SCENARIO_NOT_ELIGIBLE`, `IDEMPOTENCY_CONFLICT`, `RESOURCE_NOT_FOUND`.
- **Rate Limit Buckets:** `auth` (`20/min` default), `ingest` (`60/min`), `analysis` (`30/min`) -> `429 VALIDATION_ERROR`.

---

## 2. Verified Active Backend Endpoints (32 REST + 1 WebSocket)

### 2.1 System & Health (`routes/health.py`)
| Method | Path | Auth / Permission | Request / Query | Response Shape | Errors | Frontend Feature |
|---|---|---|---|---|---|---|
| `GET` | `/health` | Public | — | `{ status: "ok" }` | `503` on DB failure | Topbar health indicator / Landing status |
| `GET` | `/features` | Public | — | `{ face_match_enabled, demo_mode, drone_mode: "simulation" }` | — | AuthContext, Login demo mode, P2 gate |

### 2.2 Authentication & Current User (`routes/auth.py`)
| Method | Path | Auth / Permission | Request Schema | Response Schema | Errors | Frontend Feature |
|---|---|---|---|---|---|---|
| `POST` | `/auth/session` | Public (`rate_limit_auth`) | `LoginRequest { username, password }` | `{ access_token, token_type: "bearer", expires_at, user }` | `401`, `422`, `429` | Login screen, Session expiry tracking |
| `DELETE` | `/auth/session` | Bearer (`get_current_user`) | — | `204 No Content` (revokes `jti` + audits) | `401` | Logout action |
| `GET` | `/users/me` | Bearer (`get_current_user`) | — | `{ id, username, display_name, role, permissions[] }` | `401` | Session recovery, RBAC nav, Profile |

### 2.3 Ingestion (`routes/inputs.py`, all `rate_limit_ingest`)
| Method | Path | Auth / Permission | Request Schema | Response Schema | Errors | Frontend Feature |
|---|---|---|---|---|---|---|
| `POST` | `/inputs/audio` | `input.submit` | Multipart `file` (`.wav/.mp3/.m4a/.ogg/.flac/.webm/.aac`), optional `source_id`, `reported_at`, `incident_hint`, `video_feed_id` | `202 { input_id, incident_id, processing_status: "queued", correlation_id }` | `401, 403, 404, 413, 422, 429` | Incident/Input Intake (Walkie-Talkie) |
| `POST` | `/inputs/reports` | `input.submit_report` | `ReportInput { source: "walkie_talkie"\|"public_info", transcript, reported_at?, reported_by?, video_feed_id? }` | `202 { input_id, incident_id, processing_status: "queued", correlation_id }` | `401, 403, 404, 422, 429` | Manual Radio Report (`operator` & `field_officer`) |
| `POST` | `/inputs/video-feeds` | `input.submit` | `VideoFeedInput { source_type: "cctv"\|"drone_feed", label, stream_uri, location?, location_verified }` | `201 { input_id, source_type, label, stream_registered: true, processing_status, correlation_id }` | `401, 403, 422, 429` | Camera/Feed Registration (Note: URI never echoed) |
| `POST` | `/inputs/public-tips` | `input.submit_report` | `PublicTipInput { text, reported_at?, location_text?, incident_id? }` | `202 { input_id, incident_id, verification_status: "unverified", source_priority: 3, processing_status, correlation_id }` | `401, 403, 404, 422, 429` | Incident Detail / Public Tip Attachment |

### 2.4 Incidents & Triage (`routes/incidents.py`)
| Method | Path | Auth / Permission | Request / Query Schema | Response Schema | Errors | Frontend Feature |
|---|---|---|---|---|---|---|
| `GET` | `/incidents` | `incident.view` (scoped for `field_officer`) | `?status=&scenario=&location_status=&limit=50(1..200)&offset=0` | `{ items: Incident[], total, limit, offset }` | `401, 403, 422` | Dashboard KPIs, Incident Queue, Map |
| `POST` | `/incidents` | `incident.create` | `IncidentCreate { reported_location_text?, latitude?, longitude?, location_source?, location_status?, candidate_count?, input_ids[] }` | `201 Incident` | `401, 403, 404, 422` | Direct Incident Creation |
| `GET` | `/incidents/{id}` | `incident.view` + visible | Path `incident_id` | `IncidentDetail { ...Incident, observations: Observation[] }` | `401, 403, 404` | Incident Detail, Evidence Timeline |
| `GET` | `/incidents/{id}/observations` | `incident.view` + visible | Path `incident_id` | `{ incident_id, observations: Observation[] }` | `401, 403, 404` | AI Surveillance / Evidence Timeline refresh |
| `PATCH` | `/incidents/{id}` | `incident.update` + visible | `IncidentPatch { reported_location_text?, status? }` | `Incident` | `401, 403, 404, 409, 422` | Incident status transitions (`completed`/`cancelled`/etc.) |
| `POST` | `/incidents/{id}/classify` | `incident.classify` + visible | `ClassifyRequest { scenario, operator_confirmed: true, reason? }` | `Incident` | `401, 403, 404, 422` | Scenario Review & AI Classification Confirmation |
| `POST` | `/incidents/{id}/resolve-location` | `incident.correct_location` + visible | `ResolveLocationRequest { latitude, longitude, operator_confirmed: true, reason? }` | `Incident` | `401, 403, 404, 422` | Location Ambiguity Picker / Map Pin Correction |

### 2.5 Density Analysis & Pipeline Metrics (`routes/analysis.py`)
| Method | Path | Auth / Permission | Request Schema | Response Schema | Errors | Frontend Feature |
|---|---|---|---|---|---|---|
| `POST` | `/incidents/{id}/analysis/density` | `analysis.run` + visible (`rate_limit_analysis`) | `DensityAnalysisRequest? { input_id?, sources: ["cctv"\|"cell_tower"], cell_tower_scale? }` | `202 { incident_id, status: "queued", feed_input_id, correlation_id }` | `401, 403, 404, 409 SOURCE_UNAVAILABLE, 422, 429` | Density Analysis & Cell-Tower Simulator |
| `GET` | `/incidents/{id}/density` | `incident.view` + visible | — | `{ incident_id, estimates[], comparison_status, selected_source, source_status[], limitations[] }` | `401, 403, 404` | AI Surveillance, Density Panel, H3 Map Layer |
| `GET` | `/incidents/{id}/metrics` | `incident.view` + visible | — | `{ incident_id, inputs: [{ input_id, source_type, processing_status, stages, stage_status, failed_stages, durations_s }], failed_stages, total_input_to_dispatch_s }` | `401, 403, 404` | Pipeline Health, Stage Failures, Latency Metrics |
| `GET` | `/inputs/{input_id}` | `incident.view` (no `sees_all` bypass if unattached) | — | `{ input_id, incident_id, source_type, source_priority, processing_status, transcript, received_at, provenance }` | `401, 403, 404` | Transcript Review & Evidence Metadata (`original_filename` stripped) |
| `POST` | `/incidents/{id}/transcript` | `incident.update` + visible | `TranscriptEntry { transcript }` | `202 { input_id, incident_id, processing_status: "queued", correlation_id }` | `401, 403, 404, 422` | Degraded Mode Manual Transcript Re-run |

### 2.6 Simulated Drone Dispatch & Telemetry (`routes/dispatches.py`)
| Method | Path | Auth / Permission | Request Schema | Response Schema | Errors | Frontend Feature |
|---|---|---|---|---|---|---|
| `POST` | `/incidents/{id}/dispatches` | `dispatch.initiate` + visible | `DispatchCreate { mode: "simulation", target?, operator_confirmed: true }` + `Idempotency-Key` | `202 { dispatch_id, status, mode: "simulation", incident_id, is_simulated: true }` | `401, 403, 404, 409 (DISPATCH_NOT_ALLOWED / LOCATION_* / IDEMPOTENCY_CONFLICT), 422` | Mission/Dispatch Wizard, Live Operations |
| `GET` | `/dispatches/{id}` | `dispatch.view` + visible | — | `Dispatch` | `401, 403, 404` | Mission Detail |
| `GET` | `/dispatches/{id}/telemetry` | `dispatch.view` + visible | — | `{ dispatch_id, is_simulated: true, telemetry: TelemetryPoint[] }` | `401, 403, 404` | Live Operations, Map Route/Drone, `Flight3D` |
| `POST` | `/dispatches/{id}/cancel` | `dispatch.initiate` + visible | — | `Dispatch` (`status: "cancelled"`) | `401, 403, 404, 409` | Emergency Abort / Mission Cancellation |
| `GET` | `/incidents/{id}/dispatches` | `dispatch.view` + visible | — | `{ incident_id, dispatches: Dispatch[] }` | `401, 403, 404` | Mission History & Live Operations |

### 2.7 Reports & Sharing (`routes/reports.py`)
| Method | Path | Auth / Permission | Request Schema | Response Schema | Errors | Frontend Feature |
|---|---|---|---|---|---|---|
| `POST` | `/incidents/{id}/reports` | `report.create` + visible | `ReportCreate? { scenario? }` | `201 Report { report_id, incident_id, scenario, summary, findings[], density, suggested_response[], limitations[], annotations[], created_by, created_at }` | `401, 403, 404, 409 SCENARIO_NOT_ELIGIBLE, 500` | Report Generation |
| `GET` | `/incidents/{id}/reports` | `report.view` (share-filtered for `field_officer`) | — | `{ incident_id, reports: Report[] }` | `401, 403, 404` | Reports View & Perimeter Map Overlays |
| `GET` | `/reports/{id}` | `report.view` (share-checked) | — | `Report` | `401, 403, 404` | Report Detail View & Print/Export |
| `POST` | `/reports/{id}/share` | `report.share` + visible | `ReportShareBody { shared_with: string[] }` | `{ report_id, incident_id, shared_with: user_id[] }` | `401, 403, 404, 422` (targets must be active `field_officer`) | Report Sharing to Field Officers |

### 2.8 Audit Trail (`routes/audit.py`)
| Method | Path | Auth / Permission | Query Schema | Response Schema | Errors | Frontend Feature |
|---|---|---|---|---|---|---|
| `GET` | `/audit-events` | `audit.view_all` or `audit.view_limited` | `?incident_id=&action=&result=&limit=50(1..200)&offset=0` | `{ items: AuditEvent[], total, limit, offset }` | `401, 403, 422` | Global Audit Logs Admin View + Incident Audit |
| `GET` | `/incidents/{id}/audit-events` | `_audit_user` + visible (**SEC-06 gap**: missing limited scope filter) | `?limit=50(1..200)&offset=0` | `{ items: AuditEvent[], total, limit, offset }` | `401, 403, 404, 422` | Incident Audit Timeline |

### 2.9 P2 Gated Approvals & Face Match (`routes/approvals.py` — Unmounted by Default)
Mounted **only** when `FACE_MATCH_ENABLED=true`. Returns `404` otherwise.
- `POST /incidents/{id}/approvals` (`approval.request`, `crime_scene` only)
- `GET /approvals/{approval_id}` (`approval.request`)
- `POST /approvals/{approval_id}/decision` (`approval.decide`, blocks self-approval)
- `POST /incidents/{id}/face-match-jobs` (`approval.request`, `crime_scene` + valid unexpired approval + `AUTHORISED_WATCHLISTS` check; creates queued job record only, no biometric model)

---

## 3. Real-Time WebSocket Contract (`WS /api/v1/ws`)

- **Connection:** `ws(s)://<host>/api/v1/ws?token=<jwt>` (Close code `4401` on invalid/revoked/expired token).
- **Client Frames:**
  - `{"action": "subscribe", "scope": "all"}` (denied for `field_officer`, emits `subscription.denied`)
  - `{"action": "subscribe", "incident_id": "<uuid>"}` (visibility checked via `can_view_incident`)
  - `{"action": "unsubscribe", ...}`
  - `{"action": "ping"}` -> server replies `pong`
- **Server Event Envelope:** `{ event_id, event_type, occurred_at, correlation_id, incident_id, payload }`
- **Domain Events:** `incident.created`, `incident.updated`, `incident.location_resolved`, `incident.classification_proposed`, `density.updated`, `dispatch.requested`, `dispatch.status_changed`, `drone.telemetry_updated`, `report.created`, `approval.requested`, `approval.decided`.
- **Frontend Strategy:**
  - Keep `event_id` LRU deduplication (500 IDs), exponential backoff (`1s -> 15s`), periodic `ping` heartbeat (`30s`), and `onReconnect` REST state resync.
  - Replace global `refreshKey++` storm (`FE-03`) with targeted query/subscription callbacks so telemetry ticks only refresh active dispatch telemetry instead of triggering full incident/audit/report reloads.

---

## 4. Missing Backend Integrations (Explicit Pending Registry)

The following Prompt features have **no backend APIs or database tables** in the current repository. Frontend services will define typed interfaces separated under `services/api/` vs. `services/providers/devSimulation/` (used only where explicitly labelled as simulation/pending, never claiming real backend persistence):

| Module / Capability | Missing Backend Endpoints Needed | Current Safe Frontend Treatment |
|---|---|---|
| **Auth Self-Service** | `POST /auth/register`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/verify-otp`, `POST /auth/verify-email` | UI workflows implemented with client validation & clear **"Backend integration pending — provisioned accounts only"** notice; never issues fake tokens. |
| **Onboarding & Verification** | `GET/PUT /users/me/profile`, `POST /organizations`, `POST /onboarding/verify` | Multi-step onboarding UI showing verification checklist & dashboard preferences; local UI preferences stored in `localStorage`; role/org verification flagged as backend pending. |
| **Camera Registry Persistence** | `GET /inputs/video-feeds` | Retain session-created feeds + allow re-registering demo clips cleanly; note lack of persistent camera list API. |
| **Drone Fleet Registry** | `GET/POST /drones`, `GET /drones/{id}`, `GET /drones/{id}/maintenance`, battery/GPS/RF hardware adapter | Software simulation fleet unit (`drone-flight-engine-v1`) displayed with explicit `SIMULATED` badge; hardware fleet CRUD & live battery/GPS-HDOP marked `Hardware / Backend Integration Pending`. |
| **Standalone Mission Entity** | `GET/POST /missions`, `POST /missions/{id}/approve`, `/reject`, `/cancel` | Map operational missions cleanly to backend `Dispatch` + `Incident` lifecycle where backed, and clearly label extended mission-plan fields (operator assignment, boundary polygon approval) as backend pending. |
| **AI Multi-Class Verification** | `GET /ai-detections`, `PATCH /ai-detections/{id}/review` (verified / false-positive / rejected) | Display real Whisper & YOLOv8n `Observation` + `DensityEstimate` outputs from `/incidents/{id}` and `/density`; human review state for `classification`/`location` uses real `/classify` and `/resolve-location`; multi-class vehicle/fire/smoke/accident review queue explicitly labelled `Model/Backend Pending`. |
| **Emergency Response Dispatch** | `GET/POST /emergency-requests`, `POST /emergency-requests/{id}/assign` | Display critical/high-density incidents requiring response from real `/incidents` + `/density`; external responder team dispatch & comms acknowledgement explicitly labelled `Backend Integration Pending` (never implying real emergency services were contacted). |
| **Evidence Media & Provenance** | `GET /evidence`, `GET /inputs/{id}/media`, SHA-256 verification & access-log download | Display real `Input`, `Observation`, and `Report` metadata with honest provenance (`model_name`, `observed_at`, `source`); raw audio/video download & cryptographic hash verification marked `Backend Integration Pending` (respecting `SEC` rule: raw `storage_ref` paths are never exposed). |
| **Cross-Incident Analytics** | `GET /analytics/summary`, `GET /analytics/export` | Compute verified aggregate charts strictly from fetched `/incidents`, `/dispatches`, and `/audit-events` (with sample-size disclosure), avoiding fabricated historical data. |
| **Administration & Notifications** | `GET/POST/PATCH /admin/users`, `/admin/organizations`, `/admin/roles`, `/admin/settings`, `GET/PATCH /notifications` | **Audit Logs** (`/admin/audit-logs`) uses real `GET /audit-events`; **Roles & Permissions** displays live server RBAC matrix read-only; Users/Orgs/Settings CRUD & persistent Notifications marked `Backend Integration Pending`. |
| **Public Demo Requests** | `POST /public/demo-requests` | Landing page request-demo form validates input and shows explicit local submission preview / backend-pending confirmation. |

---

## 5. Recommended Surgical Backend Fixes (Pending Approval Gate)

1. **`FE-02` (`backend/app/main.py`):** Update `SpaFiles` so unknown non-API `GET`/`HEAD` routes without file extensions return `frontend/dist/index.html` (`200`) for client-side React Router support, while keeping `/api/*` returning JSON `404`.
2. **`SEC-05` (`backend/app/core/auth.py`):** Raise `_DUMMY_HASH` PBKDF2 iterations from `1000` to `PBKDF2_ITERATIONS` (`240_000`) to eliminate username-enumeration timing differences.
3. **`SEC-06` (`backend/app/api/routes/audit.py`):** Apply the `audit.view_limited` ownership filter (`actor_user_id == user.id` or `incident.created_by == user.id`) to `GET /incidents/{incident_id}/audit-events`.
4. **`SEC-03` (`backend/app/main.py`):** Add response security headers middleware (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, baseline `CSP`).
5. **`SEC-01` (`auth.py` + `websocket.py`):** Optional short-lived one-time WebSocket ticket endpoint (`POST /auth/ws-ticket`) to avoid logging long-lived JWTs in `?token=` query strings.
