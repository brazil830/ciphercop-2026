# CipherCop 2026 — Project Technical Audit (`PROJECT_AUDIT.md`)

**Audit Date:** 2026-11-20  
**Scope:** Phase 0 complete codebase inspection prior to any UI/UX or engineering changes  
**Repository Root:** `c:\Users\manik\Downloads\CipherCop_2026`

---

## 1. Executive Summary

CipherCop 2026 is currently a **working P0/P1 control-room prototype** built as a FastAPI modular monolith (`backend/`) paired with a React 18 + TypeScript + Vite single-screen operations console (`frontend/`). It is **not** a generic template; it implements genuine end-to-end workflows for multi-source incident ingestion, Whisper speech-to-text, rule-based entity/location extraction, offline gazetteer geocoding, YOLOv8n + OpenCV person counting, physics-based 3D software drone flight simulation, scenario-specific reports (`crowd`, `protest`, `crime_scene`), deny-by-default RBAC, WebSocket live updates, and append-only audit logging.

However, transforming the current prototype into the requested **enterprise Public Safety Drone Operations Platform** reveals substantial functional, architectural, UX, and security gaps:

1. **Architecture & UX Scope Gap:** The current frontend is a 1-screen, 3-pane workspace with no client-side router, no dark mode, no landing page, no onboarding, no fleet/mission/emergency/evidence/analytics/admin modules, and no reusable modal/toast/filter/pagination system.
2. **Backend Coverage Gap:** Only **incident triage, input ingestion, density estimation, simulated dispatch/telemetry, scenario reports, P2 approval gating, and audit event viewing** have backend APIs (32 active REST endpoints + 1 WebSocket + 4 P2-gated endpoints). Dedicated enterprise domains—user registration/password recovery/OTP, organization onboarding, drone fleet registry/health, separate mission workflows, multi-class AI surveillance (vehicle/fire/accident/human verification), emergency response team dispatch, evidence gallery/media streaming, cross-incident analytics exports, and admin CRUD—have **no backend endpoints or database tables**.
3. **Security & Technical Debt:** Audit inspection identified 10 security/auth/privacy findings (`SEC-01`–`SEC-10`, including WebSocket `?token=` query parameter exposure, `sessionStorage` JWT storage, missing HTTP security headers, PBKDF2 dummy-hash timing discrepancy, `incident_audit` missing ownership scope for `audit.view_limited`, and login dropdown blocking `admin` login) and 10 frontend/codebase technical debt items (`FE-01`–`FE-10`).

---

## 2. Git State, Runtime Environment & Local Assets

### 2.1 Git Status & Repository Protection
- **Active Branch:** `master`
- **HEAD Commit:** `3a1aaba` (`chore: cross-FEAT integration verification (no code changes)`)
- **Pre-existing Uncommitted User Changes:**
  - `M README.md` — Modified locally by the user prior to Phase 0 audit (updated documentation overview and quick-start instructions). Must be preserved untouched.
- **Untracked Files:** None prior to Phase 0 deliverables.

### 2.2 Runtime & Package Inventory
| Component | Verified Version / Stack |
|---|---|
| Operating System | Windows |
| Python | `3.12.10` (`backend/.venv`) |
| Node.js / npm | `v24.16.0` / `11.16.0` |
| Backend Core | `fastapi 0.165.0`, `uvicorn 0.54.0`, `SQLAlchemy 2.1.9`, `alembic 1.20.1`, `pydantic 2.14.4`, `pydantic-settings 2.16.3`, `PyJWT 2.15.1`, `h3 4.5.1`, `websockets 17.4`, `opencv-python-headless 5.1.0.95`, `numpy 2.5.5` |
| Backend ML (`[ml]`) | `openai-whisper 20250625`, `ultralytics 8.4.216`, `torch 2.15.0`, `torchvision 0.29.2`, `imageio-ffmpeg 0.8.1` |
| Backend Test Deps | `pytest 9.2.0`, `pytest-asyncio 1.5.0`, `httpx 0.28.1` |
| Frontend Core | `react 18.3.1`, `react-dom 18.3.1`, `maplibre-gl 4.7.1`, `h3-js 4.5.0`, `typescript 5.9.3`, `vite 5.4.21` |
| Frontend Test Deps | `vitest 2.1.9`, `jsdom 25.0.1`, `@testing-library/react 16.3.3`, `@testing-library/jest-dom 6.9.1`, `@testing-library/user-event 14.6.13` |
| Missing Tooling | No ESLint/Prettier in `frontend/package.json`; no `ruff`/`mypy` in `backend/pyproject.toml`; no Playwright/Cypress browser E2E runner |

### 2.3 Local Configuration, Models, Media & Build Artifacts
- **`.env` Keys Present (13 keys):** `SECRET_KEY`, `DATABASE_URL`, `CORS_ORIGINS`, `MEDIA_DIR`, `MAX_UPLOAD_MB`, `ALLOWED_STREAM_HOSTS`, `FACE_MATCH_ENABLED`, `H3_RESOLUTION`, `DEMO_MODE`, `DEMO_OPERATOR_PASSWORD`, `DEMO_FIELD_OFFICER_PASSWORD`, `DEMO_SUPERVISOR_PASSWORD`, `DEMO_ADMIN_PASSWORD`. Newer `.env.example` settings (`SPEECH_BACKEND`, `GEOCODER`, `DENSITY_BACKEND`, `DRONE_SIM_STEP_SECONDS`, `WORKERS_INLINE`, etc.) fall back to Pydantic defaults in [`backend/app/core/config.py`](file:///c:/Users/manik/Downloads/CipherCop_2026/backend/app/core/config.py).
- **Local ML Weights (`models/`):**
  - `models/base.pt` — `145,262,807` bytes (OpenAI Whisper `base`)
  - `models/yolov8n.pt` — `6,549,796` bytes (Ultralytics YOLOv8n)
- **Sample Media (`media/samples/`):** `crowd_report.wav`, `protest_report.wav`, `crime_scene_report.wav`, `ambiguous_location.wav`, `noise.wav`, `vtest.avi`, `bus.jpg`, `zidane.jpg`.
- **Prebuilt Frontend Bundle (`frontend/dist/`):**
  - `frontend/dist/index.html` (`521` B)
  - `frontend/dist/assets/index-gEPeU1gE.js` (`1,207,355` B — single unsplit eager bundle)
  - `frontend/dist/assets/index-BD-a-Ik7.css` (`81,632` B)

---

## 3. Existing Architecture Analysis

### 3.1 Backend Architecture (`backend/app/`)
The backend is a well-structured modular monolith mounted under `/api/v1` in [`backend/app/main.py`](file:///c:/Users/manik/Downloads/CipherCop_2026/backend/app/main.py):

- **API Layer (`app/api/`):**
  - `routes/health.py` (2 routes): `GET /health`, `GET /features`
  - `routes/auth.py` (3 routes): `POST /auth/session`, `DELETE /auth/session`, `GET /users/me`
  - `routes/incidents.py` (7 routes): list, create, get detail + observations, list observations, patch status/location text, classify scenario, resolve/confirm location
  - `routes/inputs.py` (4 routes): multipart audio upload (`202`), manual transcript report (`202`), video feed/stream reference registration (`201`), public tip submission (`202`)
  - `routes/analysis.py` (5 routes): trigger density analysis (`202`), get density view, get pipeline metrics, get input status/transcript, submit manual transcript (`202`)
  - `routes/dispatches.py` (5 routes): create simulated dispatch (`202`, `Idempotency-Key`), get dispatch, get telemetry points, cancel dispatch, list incident dispatches
  - `routes/reports.py` (4 routes): create scenario report (`201`), list incident reports, get report, share report with `field_officer`
  - `routes/audit.py` (2 routes): search audit events, incident audit events
  - `routes/approvals.py` (4 P2 routes, unmounted when `FACE_MATCH_ENABLED=false`): request approval, get approval, supervisor decision, create queued face-match job
  - `websocket.py` (1 WS route): `/api/v1/ws`
  - Root/Static in `main.py`: `GET /favicon.ico` (`204`), `SpaFiles` mounted at `/` serving `frontend/dist`.
- **Core (`app/core/`):**
  - `config.py`: `Settings` (`pydantic-settings`) with `validate_for_runtime()` enforcing non-default 32+ char `SECRET_KEY` when `DEMO_MODE=false`.
  - `auth.py`: PBKDF2-SHA256 (`240,000` iterations), HS256 JWT with `sub`, `jti`, `iat`, `exp` (deliberately omits `role`; role is queried from `users` on every request), `RevokedToken` table check on logout.
  - `permissions.py`: Deny-by-default RBAC across 4 roles (`operator`, `field_officer`, `supervisor`, `admin`) and 18 permission strings; records audit row on every `403` denial.
  - `errors.py`: Normalized error envelope `{ error: { code, message, details, request_id } }` across 13 stable `ERROR_CODES`; SQLAlchemy exceptions fail closed as `503 SOURCE_UNAVAILABLE`.
  - `middleware.py`: `RequestIdMiddleware` (`X-Request-ID`) and in-memory `SlidingWindowLimiter` (`auth`, `ingest`, `analysis` buckets).
  - `logging.py`: JSON formatter redacting RTSP/RTMP URIs, Bearer tokens, JWTs, passwords, and sensitive keys.
  - `events.py`: Thread-safe in-process `EventBus` pushing 11 domain event types to subscribed WebSockets.
- **Domain (`app/domain/`):**
  - `constants.py`: Canonical enums for roles, scenarios, statuses, priorities (`walkie_talkie: 1`, `cctv/drone_feed: 2`, `public_info/cell_tower: 3`).
  - `access.py`: Row-level scoping for `field_officer` (`SCOPED_ROLES`), returning `404` for unshared incidents so existence is never leaked.
  - `scenario_policy.py`: Enforces that `face_match` is eligible only for `crime_scene` + `FACE_MATCH_ENABLED` + supervisor approval.
- **Database (`app/infrastructure/database/` & `migrations/`):**
  - 14 SQLAlchemy 2.0 ORM models in `models.py` (13 tables created by default; `face_match_jobs` created only when `FACE_MATCH_ENABLED=true`): `User`, `RevokedToken`, `Incident`, `Input`, `Observation`, `DensityEstimate`, `Dispatch`, `TelemetryPoint`, `Report`, `ReportShare`, `Approval`, `FaceMatchJob`, `IdempotencyKey`, `AuditEvent`.
  - `AuditEvent` is append-only at ORM level via SQLAlchemy `before_update`/`before_delete` listeners raising `AuditImmutableError`.
  - `Dispatch` enforces `CheckConstraint("mode IN ('simulation')")`.
  - 2 Alembic migrations (`0001_initial_schema.py` with PostgreSQL/PostGIS `GENERATED ALWAYS` `geography(Point,4326)` columns and GIST indexes; `0002_telemetry_3d_state.py`). Runtime has been exercised on SQLite (`backend/data/ciphercop.db`); PostgreSQL/PostGIS has not been runtime-tested.
- **Services & ML Adapters (`app/services/`, `app/infrastructure/`, `app/workers/`):**
  - `speech.py`: `WhisperAdapter` (CPU Whisper `base`, `is_simulated=False`, drops segments with `no_speech_prob > 0.6` or `avg_logprob < -1.0`) and legacy `MockSpeechAdapter` (SHA-256 sidecar matcher).
  - `extraction/__init__.py`: Deterministic keyword/regex extractor (`rule-based-extractor-v1`) proposing `crowd`/`protest`/`crime_scene`, location phrase, direction hint, and `HH:MM` time.
  - `geospatial/geocoder.py` & `locations.py`: Offline `FixtureGeocoder` reading 4 Chennai landmarks from `backend/fixtures/gazetteer.json` (`Central Bus Stand`, `Town Hall`, `Riverside Park Gate`, and intentionally ambiguous `Market Road` north/south). Source-priority resolver preserves conflicts as `location_conflict` observations.
  - `video/__init__.py`: OpenCV frame sampler with path containment (`fixtures_dir`, `samples_dir`, `media_dir/drone`), `ALLOWED_STREAM_HOSTS` SSRF guard, and `secretref://` env-var indirection.
  - `density.py`: `YoloAdapter` (real CPU YOLOv8n COCO class `0` person detection, temporal median smoothing) and legacy `FixtureDensityModel`; seeded `simulate_cell_tower()` (`is_simulated=True`); H3 + time-window comparison (`close`, `material_difference`, `not_comparable`, `one_source_only`).
  - `drone/flight.py`, `camera.py`, `simulator.py`: Point-mass 3D kinematic flight engine in local East/North/Up metres enforcing max speed/accel/climb/descent/yaw and `min_clearance_m`; `SceneRenderer` projects `media/samples/vtest.avi` onto a 3D ground plane via camera homography and feeds rendered aerial AVI frames to YOLO.
  - `reporting/__init__.py`: Generates scenario-specific reports with evidence links, advisory suggestions, crime-scene circular perimeter GeoJSON (`75m` default), and mandatory limitations.
  - `workers/runner.py`: 4-thread `ThreadPoolExecutor` (`WORKERS_INLINE=true` in tests).

### 3.2 Frontend Architecture (`frontend/src/`)
The frontend (`27` source files + `6` test files, `1,207 KB` built JS) is organized as:
- **Entry & Auth:** `main.tsx`, `app/App.tsx`, `app/AuthContext.tsx`, `app/LoginScreen.tsx`, `app/styles.css`.
- **API & Hooks:** `api/client.ts`, `api/endpoints.ts`, `hooks/useFetch.ts`, `hooks/useWebSocket.ts`, `types/index.ts`, `utils/format.ts`.
- **Shared Components:** `components/Common.tsx` (`SimulatedBadge`, `SimulatedBanner`, `ErrorBanner`, `Panel`, `EmptyState`, `Skeleton`, `StatusBadge`), `components/Icon.tsx` (10 inline SVG paths).
- **Features:**
  - `incidents/`: `NewInput.tsx`, `IncidentQueue.tsx`, `ReviewPanel.tsx`, `EvidenceTimeline.tsx`
  - `map/`: `MapView.tsx` (MapLibre GL JS blank offline style + optional `VITE_TILE_URL`), `mapData.ts`
  - `density/`: `DensityPanel.tsx`
  - `drone/`: `DispatchPanel.tsx`, `Flight3D.tsx` (2D Canvas perspective projection)
  - `reports/`: `ReportPanel.tsx`
  - `approvals/`: `ApprovalPanel.tsx`
  - `audit/`: `AuditPanel.tsx`

---

## 4. Verified Baseline Build & Test Results

| Check | Command | Observed Result | Notes |
|---|---|---|---|
| Frontend TypeScript | `npx tsc --noEmit` | **PASS** (0 errors) | Strict mode enabled (`noUnusedLocals`, `noUnusedParameters`) |
| Frontend Unit Tests | `npx vitest run` | **PASS** (`6` files, `29/29` tests, `4.73s`) | `jsdom` emits expected `HTMLCanvasElement.prototype.getContext` stderr log in `Flight3D.test.tsx` |
| Backend Test Collection | `pytest --collect-only -q` | **217 tests collected** (16 files) | 1 warning: `StarletteDeprecationWarning` (`httpx` / `TestClient`) |
| Backend Pure Unit Subset | `pytest ... -k "test_matrix or ..."` | **PASS** (`16/16` selected tests, `0.78s`) | Verified RBAC matrix, log redaction, face-match policy, audio resample, 3D flight/camera math |
| Backend `TestClient` Suites | `pytest -q` | **Blocked inside Windows sandbox** | `socket.socketpair()` inside `anyio`/Starlette `TestClient` hangs under sandbox isolation; must be run unsandboxed via `scripts/test.ps1` |
| Browser E2E Suite | n/a | **Not implemented** | No browser automation test suite exists in repo |

---

## 5. Security, Privacy & Access-Control Findings

| ID | Severity | Location | Finding |
|---|---|---|---|
| `SEC-01` | **High** | `backend/app/api/websocket.py:69`, `frontend/src/hooks/useWebSocket.ts:9` | JWT is transmitted in the WebSocket query string (`?token=...`), exposing bearer tokens in HTTP server, reverse-proxy, and browser history logs. |
| `SEC-02` | **High** | `frontend/src/app/AuthContext.tsx:16,56` | Access token is persisted in `sessionStorage` (`ciphercop.session`), readable by any XSS script; `expires_at` returned by `/auth/session` is ignored with no proactive expiry warning or session-expired message on 401 eviction. |
| `SEC-03` | **Medium** | `backend/app/main.py` | No HTTP security headers middleware (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`). |
| `SEC-04` | **Medium** | `backend/app/core/middleware.py:43-79` | `SlidingWindowLimiter` stores hits in process-local RAM (cannot scale across multiple workers) and keys solely on `request.client.host`. |
| `SEC-05` | **Medium** | `backend/app/core/auth.py:16,39` | `_DUMMY_HASH` uses `1,000` PBKDF2 iterations while real user hashes use `240,000` iterations (`~1.4s` measured locally vs `<10ms`), creating a timing oracle for username enumeration. |
| `SEC-06` | **Medium** | `backend/app/api/routes/audit.py:54-63` | `GET /incidents/{incident_id}/audit-events` checks `get_visible_incident` but omits the `audit.view_limited` ownership filter applied on `GET /audit-events` (lines 42–44), allowing an `operator` to read audit records on incidents created by other operators. |
| `SEC-07` | **Medium** | `frontend/src/app/LoginScreen.tsx:6-10,58` | Sign-in form forces a 3-option `<select>` (`operator`, `field_officer`, `supervisor`), making `admin` and any non-demo username impossible to sign into from the UI. |
| `SEC-08` | **Low/Med** | `models.py:88-91`, `OPEN_QUESTIONS.md #5` | `revoked_tokens` rows accumulate without a cleanup job; media/footage/audit retention policies are undefined (deferred per PRD Open Question 5). |
| `SEC-09` | **Low** | `backend/app/services/ingestion/validation.py:41-43` | `check_audio_magic` validates only `.wav` (`RIFF`/`WAVE`); `.mp3`, `.m4a`, `.ogg`, `.flac`, `.webm`, `.aac` rely solely on extension/Content-Type until async ffmpeg decoding. |
| `SEC-10` | **Info** | `backend/app/core/config.py:20` | `CORS_ORIGINS` defaults to `http://localhost:5173`; `allow_credentials=False`. Acceptable for local dev; requires strict production origin configuration. |

---

## 6. Frontend & Codebase Technical Debt

| ID | Area | Finding & Impact |
|---|---|---|
| `FE-01` | Navigation & Routing | Single-screen `App.tsx` with a hardcoded non-interactive 1-item sidebar `<span>`. No router, URL state, breadcrumbs, or multi-module views. |
| `FE-02` | SPA Deep-Link Serving | `SpaFiles` (`backend/app/main.py:29-35,99`) wraps `StaticFiles(html=True)` without falling back to `index.html` on unmatched client-side paths (e.g. `/dashboard`, `/missions`), causing 404 on browser refresh at `:8000`. |
| `FE-03` | Real-Time Storm | `App.tsx:38,48` passes `bump` directly to `onEvent` on every WebSocket message. During a simulated drone flight (~30+ telemetry events), each tick triggers up to 9 REST refetches (`incidents`, `incident`, `density`, `dispatches`, `telemetry`, `reports`, `metrics`, `input`, `audit`). |
| `FE-04` | Ephemeral Cameras | Registered CCTV `cameras` (`App.tsx:37`) live only in component memory; refreshing the browser loses all registered camera pins because there is no `GET /inputs/video-feeds` endpoint. |
| `FE-05` | Unused Backend APIs | 8 active backend endpoints are not wired in `frontend/src/api/endpoints.ts` or UI: `GET /health`, `POST /incidents`, `PATCH /incidents/{id}`, `GET /incidents/{id}/observations`, `POST /inputs/public-tips`, `GET /dispatches/{id}`, `GET /reports/{id}`, `GET /incidents/{id}/audit-events`. |
| `FE-06` | Enterprise UX Gaps | Missing dark mode; no `ErrorBoundary`; no toast/notification center; no queue search, filter, sort, or pagination (`limit=100` hardcoded); inline dispatch confirmation dialog lacks focus trapping/Escape handling; no stale-telemetry indicator; no offline banner; 1.21 MB unsplit bundle. |
| `FE-07` | Permission Gating Bug | `field_officer` has backend permission `input.submit_report` (`permissions.py:43`), yet `App.tsx:111` hides `NewInput` unless the user has `input.submit`—preventing field officers from submitting reports in the UI. |
| `FE-08` | Dispatch UX & Idempotency | `DispatchPanel.tsx` hardcodes `target: undefined` (preventing custom target coordinates), generates a new `Idempotency-Key` on every click instead of holding a key per logical dispatch attempt across retries, and displays only `dispatches[0]`. |
| `FE-09` | Stale Form State | `ReviewPanel.tsx` and `ApprovalPanel.tsx` retain local input values (`lat`, `lon`, `reason`, `manual`) when selecting a different incident. |
| `FE-10` | Documentation Drift | `README.md` cites 213 backend / 26 frontend tests (actual: 217 collected / 29 passing); `DEMO_CONFIG.md` still describes `mock`/`fixture` defaults while `.env.example` & `config.py` default to `whisper`/`yolo`; `.env.example:19` comment says `DENSITY_BACKEND=yolo` instead of `fixture`; `scripts/run_demo.py:234` prints outdated "mock sidecar speech / fixture blob-counter" text even when running Whisper/YOLO. |

---

## 7. Files to Modify vs. Keep Unchanged

### 7.1 Files to Preserve Unchanged (Unless Explicitly Approved)
- `README.md` (uncommitted user changes — do not overwrite)
- `docs/*` (historical PRD and design specs — reference only)
- `OPEN_QUESTIONS.md` (governance decisions — read-only unless user resolves an item)
- `backend/migrations/*` & `backend/app/infrastructure/database/models.py` (preserve existing schema unless backend extensions are approved)
- `backend/app/services/drone/{flight,camera,simulator}.py`, `backend/app/infrastructure/model_adapters/*`, `backend/app/services/{speech,extraction,geospatial,density,reporting,audit}/*` (working verified domain engines)
- `backend/fixtures/*`, `media/samples/*`, `models/*`

### 7.2 Files Requiring Modification or Creation (Pending Approval)
- **Frontend (`frontend/src/`):** Refactor from flat 3-pane prototype into modular feature architecture (`app/`, `components/`, `features/`, `services/`, `hooks/`, `contexts/`, `types/`, `schemas/`, `utilities/`, `constants/`, `styles/`), preserving all existing working capabilities and keeping existing Vitest tests passing/updated.
- **Backend (Only Approved Surgical Fixes / Approved Extensions):**
  - `backend/app/main.py` (SPA route fallback in `SpaFiles` + security headers middleware)
  - `backend/app/core/auth.py` (`_DUMMY_HASH` iteration parity `SEC-05`)
  - `backend/app/api/routes/audit.py` (apply `audit.view_limited` scoping on `incident_audit` `SEC-06`)
  - Optional/Approval-Gated: WS ticket auth (`SEC-01`), `GET /inputs/video-feeds`, and any approved new domain endpoints (see `IMPLEMENTATION_ROADMAP.md` Approval Gate).

---

## 8. Cross-References
- Existing documentation: [`docs/architecture.md`](file:///c:/Users/manik/Downloads/CipherCop_2026/docs/architecture.md), [`docs/security-privacy.md`](file:///c:/Users/manik/Downloads/CipherCop_2026/docs/security-privacy.md), [`COVERAGE.md`](file:///c:/Users/manik/Downloads/CipherCop_2026/COVERAGE.md), [`OPEN_QUESTIONS.md`](file:///c:/Users/manik/Downloads/CipherCop_2026/OPEN_QUESTIONS.md).
- Companion Phase 0 plans: [`FRONTEND_REDESIGN_PLAN.md`](file:///c:/Users/manik/Downloads/CipherCop_2026/FRONTEND_REDESIGN_PLAN.md), [`BACKEND_INTEGRATION_MAP.md`](file:///c:/Users/manik/Downloads/CipherCop_2026/BACKEND_INTEGRATION_MAP.md), [`FEATURE_COMPLETION_MATRIX.md`](file:///c:/Users/manik/Downloads/CipherCop_2026/FEATURE_COMPLETION_MATRIX.md), [`IMPLEMENTATION_ROADMAP.md`](file:///c:/Users/manik/Downloads/CipherCop_2026/IMPLEMENTATION_ROADMAP.md).
