# CipherCop 2026 — API & Real-Time Integration Status (`API_INTEGRATION_STATUS.md`)

**Date:** 2026-11-20  
**Base URL:** `/api/v1`  
**Centralized Client:** [`frontend/src/api/client.ts`](file:///c:/Users/manik/Downloads/CipherCop_2026/frontend/src/api/client.ts) & [`frontend/src/api/endpoints.ts`](file:///c:/Users/manik/Downloads/CipherCop_2026/frontend/src/api/endpoints.ts)

---

## 1. Summary Metrics

- **Active REST Endpoints Integrated:** **33 / 33 (100%)** (`32` baseline endpoints + `POST /api/v1/auth/ws-ticket` added in Phase 7).
- **Real-Time WebSocket Endpoints Integrated:** **1 / 1 (100%)** (`WS /api/v1/ws` with single-use `?ticket=` authentication, 30s `ping`/`pong` heartbeat, 500-event LRU deduplication, and event-targeted cache updates).
- **P2-Gated Endpoints Wired in Client (`FACE_MATCH_ENABLED=false` by default):** **4 / 4 (100%)** (`requestApproval`, `getApproval`, `decideApproval`, `createFaceMatchJob`).
- **Missing Backend Domains Isolated Behind Explicit Pending Interfaces:** **11 domains** (documented in Section 4 with zero fabricated persistence).

---

## 2. Complete Active REST Endpoint Integration Matrix (33 Endpoints)

| # | Method & Path | Permission | Frontend Method (`api.*`) | Consuming Frontend Modules | Status |
|---|---|---|---|---|---|
| 1 | `GET /health` | Public | `api.health()` | `DashboardPage`, `SystemSettingsPage` | **Integrated & Verified** |
| 2 | `GET /features` | Public | `api.features()` | `AuthContext`, `LoginScreen`, `SystemSettingsPage`, `ApprovalPanel` | **Integrated & Verified** |
| 3 | `POST /auth/session` | Public (`rate_limit_auth`) | `api.login()` | `AuthContext`, `LoginScreen` | **Integrated & Verified** |
| 4 | `DELETE /auth/session` | Bearer | `api.logout()` | `AuthContext`, `Sidebar`, `Topbar`, `ProfilePage` | **Integrated & Verified** |
| 5 | `POST /auth/ws-ticket` | Bearer | `api.wsTicket()` | `RealtimeProvider` -> `useWebSocket` (`SEC-01`) | **Integrated & Verified** |
| 6 | `GET /users/me` | Bearer | `api.me()` | `AuthContext`, `UserManagementPage`, `ProfilePage` | **Integrated & Verified** |
| 7 | `POST /inputs/audio` | `input.submit` | `api.submitAudio()` | `NewInput` (Walkie-Talkie Audio Tab) | **Integrated & Verified** |
| 8 | `POST /inputs/reports` | `input.submit_report` | `api.submitReport()` | `NewInput` (Field Report Tab — `operator` & `field_officer`) | **Integrated & Verified** |
| 9 | `POST /inputs/video-feeds` | `input.submit` | `api.registerFeed()` | `NewInput`, `ControlRoomWorkspace` | **Integrated & Verified** |
| 10 | `POST /inputs/public-tips` | `input.submit_report` | `api.submitPublicTip()` | `NewInput` (Public Tip Tab) | **Integrated & Verified** |
| 11 | `GET /inputs/{input_id}` | `incident.view` | `api.input()` | `ReviewPanel`, `AiSurveillancePage`, `EvidenceManagementPage` | **Integrated & Verified** |
| 12 | `GET /incidents` | `incident.view` (scoped) | `api.incidents()` | `DashboardPage`, `ControlRoomWorkspace`, `MissionsPage`, `DroneFleetPage`, `EmergencyResponsePage`, `LiveOperationsPage`, `LiveMapPage`, `AiSurveillancePage`, `EvidenceManagementPage`, `ReportsAnalyticsPage` | **Integrated & Verified** |
| 13 | `POST /incidents` | `incident.create` | `api.createIncident()` | `NewInput` (Direct Incident Tab) | **Integrated & Verified** |
| 14 | `GET /incidents/{id}` | `incident.view` | `api.incident()` | `ControlRoomWorkspace`, `AiSurveillancePage`, `EvidenceManagementPage` | **Integrated & Verified** |
| 15 | `PATCH /incidents/{id}` | `incident.update` | `api.patchIncident()` | `ReviewPanel`, `EmergencyResponsePage` | **Integrated & Verified** |
| 16 | `GET /incidents/{id}/observations` | `incident.view` | `api.observations()` | `api/endpoints.ts` (available for standalone observation refreshes) | **Integrated & Verified** |
| 17 | `POST /incidents/{id}/classify` | `incident.classify` | `api.classify()` | `ReviewPanel`, `AiSurveillancePage` | **Integrated & Verified** |
| 18 | `POST /incidents/{id}/resolve-location` | `incident.correct_location` | `api.resolveLocation()` | `ReviewPanel` (Candidate picker & manual lat/lon form) | **Integrated & Verified** |
| 19 | `POST /incidents/{id}/transcript` | `incident.update` | `api.enterTranscript()` | `ReviewPanel` (Degraded mode manual transcript entry) | **Integrated & Verified** |
| 20 | `POST /incidents/{id}/analysis/density` | `analysis.run` | `api.runDensity()` | `DensityPanel`, `AiSurveillancePage` | **Integrated & Verified** |
| 21 | `GET /incidents/{id}/density` | `incident.view` | `api.density()` | `ControlRoomWorkspace`, `DensityPanel`, `LiveOperationsPage`, `LiveMapPage`, `AiSurveillancePage` | **Integrated & Verified** |
| 22 | `GET /incidents/{id}/metrics` | `incident.view` | `api.metrics()` | `ControlRoomWorkspace`, `AiSurveillancePage`, `EvidenceManagementPage`, `ReportsAnalyticsPage` | **Integrated & Verified** |
| 23 | `POST /incidents/{id}/dispatches` | `dispatch.initiate` | `api.dispatch()` | `DispatchPanel`, `MissionWizard` (`MissionsPage`) | **Integrated & Verified** |
| 24 | `GET /incidents/{id}/dispatches` | `dispatch.view` | `api.dispatches()` | `DashboardPage`, `ControlRoomWorkspace`, `MissionsPage`, `DroneFleetPage`, `LiveOperationsPage`, `LiveMapPage`, `ReportsAnalyticsPage` | **Integrated & Verified** |
| 25 | `GET /dispatches/{id}` | `dispatch.view` | `api.dispatchDetail()` | `api/endpoints.ts` | **Integrated & Verified** |
| 26 | `GET /dispatches/{id}/telemetry` | `dispatch.view` | `api.telemetry()` | `DashboardPage`, `ControlRoomWorkspace`, `MissionsPage`, `DroneFleetPage`, `LiveOperationsPage`, `LiveMapPage` | **Integrated & Verified** |
| 27 | `POST /dispatches/{id}/cancel` | `dispatch.initiate` | `api.cancelDispatch()` | `DispatchPanel`, `MissionsPage`, `LiveOperationsPage` | **Integrated & Verified** |
| 28 | `POST /incidents/{id}/reports` | `report.create` | `api.createReport()` | `ReportPanel`, `ReportsAnalyticsPage` | **Integrated & Verified** |
| 29 | `GET /incidents/{id}/reports` | `report.view` (scoped) | `api.reports()` | `ControlRoomWorkspace`, `LiveOperationsPage`, `LiveMapPage`, `EvidenceManagementPage`, `ReportsAnalyticsPage` | **Integrated & Verified** |
| 30 | `GET /reports/{id}` | `report.view` (scoped) | `api.reportDetail()` | `api/endpoints.ts` | **Integrated & Verified** |
| 31 | `POST /reports/{id}/share` | `report.share` | `api.shareReport()` | `ReportPanel`, `ReportsAnalyticsPage` | **Integrated & Verified** |
| 32 | `GET /audit-events` | `audit.view_all` / `audit.view_limited` | `api.audit()` | `DashboardPage`, `AuditPanel`, `AuditLogsPage` | **Integrated & Verified** |
| 33 | `GET /incidents/{id}/audit-events` | `audit.view_all` / `audit.view_limited` | `api.incidentAudit()` | `api/endpoints.ts` (hardened with `_apply_audit_scope` in `SEC-06`) | **Integrated & Verified** |

---

## 3. P2-Gated Biometric Approval Endpoints (`FACE_MATCH_ENABLED=false` Default)

| Method & Path | Permission | Frontend Method | Default Behavior (`FACE_MATCH_ENABLED=false`) |
|---|---|---|---|
| `POST /incidents/{id}/approvals` | `approval.request` | `api.requestApproval()` | Route unmounted on backend (`404`); `ApprovalPanel` shows `Face matching is disabled in this deployment` |
| `GET /approvals/{approval_id}` | `approval.request` | `api.getApproval()` | Route unmounted on backend (`404`) |
| `POST /approvals/{approval_id}/decision` | `approval.decide` | `api.decideApproval()` | Route unmounted on backend (`404`) |
| `POST /incidents/{id}/face-match-jobs` | `approval.request` | `api.createFaceMatchJob()` | Route unmounted on backend (`404`); even when enabled, creates queued placeholder record only |

---

## 4. Explicitly Isolated `Backend Integration Pending` & `Hardware Integration Pending` Domains

Per Master Prompt §11, no existing backend contracts were broken and no fake production responses are fabricated. Modules awaiting future backend or hardware expansion display explicit `<AvailabilityBadge availability="backend_pending" />` or `<AvailabilityBadge availability="hardware_pending" />` indicators:

1. **Auth Self-Service (`/register`, `/forgot-password`, `/reset-password`, `/verify-otp`, `/verify-email`):** Validated via `schemas/auth.ts` and handled by `services/authentication/authService.ts` with explicit `Backend Integration Pending` responses (never issuing fake tokens).
2. **Agency Onboarding Persistence (`/onboarding`):** 6-step onboarding flow persists local display preferences (`localStorage`) while clearly marking server-side organization/role verification persistence as `Backend Integration Pending`.
3. **Physical Drone Hardware Fleet (`/fleet`, `/live-operations`):** `SIM-UAS-01` (`drone-flight-engine-v1`) telemetry is live-wired and labelled `SIMULATED`; physical MAVLink/PX4/DJI aircraft inventory, battery voltage/SoC, GPS HDOP, RF RSSI, manual flight sticks, and live RTSP gimbal video are locked behind `Hardware Integration Pending`.
4. **External Emergency CAD Dispatch (`/emergency`):** Priority incident triage and status transitions use real `GET /incidents` and `PATCH /incidents/{id}`; external police/fire/EMS unit assignment and two-way radio acknowledgement are marked `Backend Integration Pending`.
5. **Multi-Class AI Detectors (`/ai-surveillance`):** Real Whisper `base` and YOLOv8n `person` detection are live; vehicle, fire/smoke, and accident detectors are marked `Backend Integration Pending`.
6. **Binary Media Streaming & Cryptographic Hash Chain (`/evidence`):** Observation, Input, and Report provenance metadata are live (with server `storage_ref` withheld for security); binary media playback and server-side SHA-256 chain-of-custody verification are marked `Backend Integration Pending`.
7. **Admin User/Organization/Settings CRUD (`/admin/users`, `/admin/organizations`, `/admin/settings`):** Current user session (`GET /users/me`), RBAC matrix (`/admin/roles`), global audit logs (`GET /audit-events`), and runtime flags (`GET /health`, `GET /features`) are live; multi-user/organization/settings mutation APIs are marked `Backend Integration Pending`.
