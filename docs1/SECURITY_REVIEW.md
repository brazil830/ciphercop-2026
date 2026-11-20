# CipherCop 2026 — Security & Privacy Review (`SECURITY_REVIEW.md`)

**Date:** 2026-11-20  
**Scope:** Full-Stack Public Safety Drone Operations Platform (`backend/app/*` + `frontend/src/*` + `frontend/dist/*`)

---

## 1. Phase 0 Security Finding Resolution Matrix (`SEC-01` – `SEC-10`)

| ID | Phase 0 Finding | Severity | Resolution / Mitigation Implemented | Verification Evidence |
|---|---|---|---|---|
| `SEC-01` | WebSocket authentication passed long-lived Bearer JWT in `?token=` query string | Medium | Added thread-safe, single-use, 30s-TTL `WsTicketStore` + `POST /api/v1/auth/ws-ticket` ([`auth.py`](file:///c:/Users/manik/Downloads/CipherCop_2026/backend/app/core/auth.py), [`routes/auth.py`](file:///c:/Users/manik/Downloads/CipherCop_2026/backend/app/api/routes/auth.py), [`websocket.py`](file:///c:/Users/manik/Downloads/CipherCop_2026/backend/app/api/websocket.py)). Frontend [`useWebSocket.ts`](file:///c:/Users/manik/Downloads/CipherCop_2026/frontend/src/hooks/useWebSocket.ts) exchanges a short-lived single-use `?ticket=` before connecting and halts reconnect loops on close code `4401`. | `test_security_hardening.py::test_ws_ticket_endpoint_and_single_use_websocket_handshake`, `useWebSocket.test.tsx` |
| `SEC-02` | Frontend stored JWT in `sessionStorage` and ignored `expires_at` | Medium | Upgraded [`AuthContext.tsx`](file:///c:/Users/manik/Downloads/CipherCop_2026/frontend/src/app/AuthContext.tsx) to persist `expires_at`, compute `secondsUntilExpiry`, surface a 5-minute expiration warning strip in [`ConsoleLayout.tsx`](file:///c:/Users/manik/Downloads/CipherCop_2026/frontend/src/app/layouts/ConsoleLayout.tsx), auto-clear expired tokens, and display a `sessionExpired` banner on [`LoginScreen.tsx`](file:///c:/Users/manik/Downloads/CipherCop_2026/frontend/src/app/LoginScreen.tsx).Zero XSS sink exposure verified across `frontend/src`. | `AuthPages.test.tsx`, `SecurityA11yPerf.test.tsx` |
| `SEC-03` | Missing HTTP security response headers (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`) | Medium | Implemented `SecurityHeadersMiddleware` + `build_security_headers` in [`middleware.py`](file:///c:/Users/manik/Downloads/CipherCop_2026/backend/app/core/middleware.py) and registered it in [`main.py`](file:///c:/Users/manik/Downloads/CipherCop_2026/backend/app/main.py) (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, MapLibre-compatible `Content-Security-Policy`, and conditional `Strict-Transport-Security`). | `test_security_hardening.py::test_http_response_includes_security_headers` |
| `SEC-04` | `revoked_tokens` table grows without automatic TTL pruning | Low | Documented operational maintenance task in `DEPLOYMENT_GUIDE.md` & `KNOWN_LIMITATIONS.md`; tokens include indexed `expires_at` column for scheduled SQL cleanup. | `test_auth_errors.py::test_logout_revokes_token` |
| `SEC-05` | `_DUMMY_HASH` in `backend/app/core/auth.py` used `1,000` PBKDF2 iterations vs `240,000` for real users (timing side-channel) | Low–Medium | Replaced static 1,000-iteration dummy hash with lazy `@lru_cache(maxsize=1)` `_dummy_hash()` using full `PBKDF2_ITERATIONS` (`240,000`) in [`backend/app/core/auth.py`](file:///c:/Users/manik/Downloads/CipherCop_2026/backend/app/core/auth.py). | `test_security_hardening.py::test_dummy_hash_matches_pbkdf2_iterations` |
| `SEC-06` | `GET /incidents/{incident_id}/audit-events` omitted the `audit.view_limited` ownership filter enforced on `GET /audit-events` | Low–Medium | Extracted `_apply_audit_scope(stmt, user)` in [`backend/app/api/routes/audit.py`](file:///c:/Users/manik/Downloads/CipherCop_2026/backend/app/api/routes/audit.py) and applied it to both `/audit-events` and `/incidents/{incident_id}/audit-events`. | `test_security_hardening.py::test_incident_audit_endpoint_filters_other_actor_events_for_operator` |
| `SEC-07` | `LoginScreen.tsx` used a 3-role `<select>` (`operator`, `supervisor`, `field_officer`), blocking `admin` login in the UI | Medium | Replaced `<select>` with a standard text username input plus optional quick-fill role chips (`operator`, `supervisor`, `field_officer`, `admin`) in [`LoginScreen.tsx`](file:///c:/Users/manik/Downloads/CipherCop_2026/frontend/src/app/LoginScreen.tsx). | `AuthPages.test.tsx`, `LoginScreen.test.tsx` |
| `SEC-08` | In-memory `SlidingWindowLimiter` and `EventBus` are process-local | Low–Medium | Documented single-worker deployment requirement (`--workers 1`) in `DEPLOYMENT_GUIDE.md` and `KNOWN_LIMITATIONS.md`. | `test_auth_errors.py::test_login_rate_limited` |
| `SEC-09` | Unattached `Input` (`incident_id=None`) returns `403` in `GET /inputs/{input_id}` | Low | All UI evidence/input queries (`AiSurveillancePage`, `EvidenceManagementPage`, `ReviewPanel`) fetch inputs linked via `GET /incidents/{id}/metrics`, ensuring attached `incident_id` visibility. | `EvidenceManagementPage.test.tsx` |
| `SEC-10` | No server-side retention or automated deletion policy (`OPEN_QUESTIONS.md #5`) | Governance | Documented in `KNOWN_LIMITATIONS.md` and `SystemSettingsPage.tsx` governance status panel. | `AdminPages.test.tsx` |

---

## 2. Core Security & Privacy Controls Verified

1. **Authentication & Server-Side RBAC Enforcement:**
   - Passwords hashed with PBKDF2-HMAC-SHA256 (`240,000` iterations) and verified via `hmac.compare_digest`.
   - `LoginRequest` rejects client-supplied `role` fields (`extra="forbid"`); user roles and permissions are loaded live from the database on every request.
   - Frontend route guards (`ProtectedRoute`, `RoleRoute`) guide navigation UX, while backend dependencies (`require_permission`, `can_view_incident`, `can_view_report`) independently enforce every REST and WebSocket operation.
2. **Sensitive Data & Evidence Protection:**
   - Server filesystem paths (`Input.storage_ref`) and raw RTSP stream URIs (`VideoFeedInput.stream_uri`) are never echoed in API responses (`serialize_input` omits `storage_ref` and strips `original_filename` from provenance).
   - `RedactingFormatter` in `backend/app/core/logging.py` redacts `Authorization`, `password`, `token`, `secret`, `transcript`, and `stream_uri` fields from structured logs.
   - Zero `.env` secrets or demo passwords appear in built frontend assets (`0` matches across all `51` files in `frontend/dist/assets/`).
3. **Input Validation, Output Encoding & Upload Safety:**
   - Audio uploads enforce `MAX_UPLOAD_MB`, extension and MIME allowlists, container magic-byte checks, and UUID storage filenames.
   - Video feed ingestion enforces `ALLOWED_STREAM_HOSTS` SSRF allowlisting and rejects path traversal (`../`).
   - React JSX output encoding is used across all components (`0` uses of `dangerouslySetInnerHTML`, `eval`, or `innerHTML`), verified against `<script>` and `<img onerror>` payloads in `SecurityA11yPerf.test.tsx`.
   - CSV exports in `exportUtils.ts` neutralize spreadsheet formula injection (`=`, `+`, `@`, non-numeric `-`).
4. **Biometric & Operational Safety Guardrails:**
   - Facial recognition is disabled by default (`FACE_MATCH_ENABLED=false`), leaving `/approvals` and `/face-match-jobs` unmounted (`404`).
   - Protest scenario policy unconditionally prohibits biometric identification even if `FACE_MATCH_ENABLED=true`.
   - Simulated drone dispatch requires resolved/confirmed coordinates, confirmed scenario classification, explicit `operator_confirmed: true`, and an `Idempotency-Key`.
