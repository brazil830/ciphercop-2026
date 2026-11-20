# CipherCop 2026 — Known Limitations & Scope Boundaries (`KNOWN_LIMITATIONS.md`)

**Updated:** 2026-11-20 (Phase 10 Final Verification Update)  
**Purpose:** Maintain complete engineering honesty regarding resolved technical debt vs. remaining simulated capabilities, missing hardware/backend integrations, model boundaries, and open governance questions (`OPEN_QUESTIONS.md`).

---

## 1. Phase 0 Technical Debt & Security Findings Resolved in Phases 1–9

The following baseline defects identified in Phase 0 have been **resolved and verified**:
- **`FE-01` (Monolithic UI / No Routing / Light-Only):** Replaced with a 24-route `React.lazy` code-split architecture, 19-item collapsible sidebar shell, and WCAG 2.2 AA Light + Dark mode design system (initial JS shell reduced by **77.5% gzip**).
- **`FE-02` (`SpaFiles` Deep-Route 404 & Windows Path Separator Bug):** Fixed in `backend/app/main.py` with cross-platform backslash normalization (`\` -> `/`) so deep client routes serve `index.html` while unknown `/api/*` paths return JSON `404`.
- **`FE-03` (WebSocket Refetch Storm):** Fixed via event-targeted state counters so `drone.telemetry_updated` ticks refresh only telemetry rather than 9 REST endpoints.
- **`FE-07` (`field_officer` Blocked from `NewInput`):** Fixed so `field_officer` (`input.submit_report`) can submit manual field reports and public tips.
- **`FE-08` (Ephemeral `Idempotency-Key` & Missing Custom Target Coords):** Fixed in `DispatchPanel` and `MissionWizard` with sticky `Idempotency-Key` reuse across retries, custom target coordinate override, and `>10s` `STALE TELEMETRY` alerts.
- **`FE-09` (`ReviewPanel` Stale Form State Across Incident Switches):** Fixed via `useEffect` reset keyed on `incident.id`.
- **`SEC-01` (JWT in WebSocket Query String):** Mitigated via single-use 30s-TTL `POST /api/v1/auth/ws-ticket` (`?ticket=...`).
- **`SEC-02` (Ignored Token Expiry):** Fixed with persisted `expires_at`, live countdown, 5-minute warning banner, and 401 session recovery.
- **`SEC-03` (Missing HTTP Security Headers):** Fixed via `SecurityHeadersMiddleware` (`CSP`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, conditional `HSTS`).
- **`SEC-05` (Dummy Hash PBKDF2 Timing Discrepancy):** Fixed via 240,000-iteration `_dummy_hash()`.
- **`SEC-06` (`GET /incidents/{id}/audit-events` Missing Ownership Filter):** Fixed via shared `_apply_audit_scope()`.
- **`SEC-07` (`LoginScreen` 3-Role `<select>` Lock):** Fixed with arbitrary username input + 4 quick-role demo chips (including `admin`).

---

## 2. Drone Hardware & Aviation Safety Limitations (`SIMULATED` / `HARDWARE INTEGRATION PENDING`)
- **Software Simulation Only:** All drone dispatches run exclusively through the deterministic 3D point-mass kinematic flight engine (`backend/app/services/drone/flight.py`, `drone-flight-engine-v1`) and camera renderer (`camera.py`). The database enforces `CheckConstraint("mode IN ('simulation')")`, and `POST /incidents/{id}/dispatches` rejects non-simulation requests with `409 DISPATCH_NOT_ALLOWED`.
- **No Physical Aircraft Adapter:** There is no MAVLink, DJI SDK, ArduPilot, PX4, or live RTMP drone telemetry integration.
- **Simulated Sensor Health:** Physical telemetry fields required for real operations—battery SoC/voltage, GPS satellite lock/HDOP, RF RSSI, wind speed, obstacle avoidance, and hardware pre-flight checks—do not exist in the backend `TelemetryPoint` schema and are explicitly displayed as `HARDWARE INTEGRATION PENDING` in `/fleet` and `/live-operations`.
- **No Aviation/Legal Approvals:** This software does not grant DGCA, FAA, or local law-enforcement flight authorization (`OPEN_QUESTIONS.md #1, #6`).

---

## 3. AI, Speech & Computer Vision Limitations
- **Speech-to-Text (`WhisperAdapter`):** Uses local CPU Whisper `base` (`models/base.pt`). Accuracy on noisy field radio traffic, regional accents, or non-English Indian languages has not been formally benchmarked.
- **Rule-Based Extraction:** Entity and location extraction (`backend/app/services/extraction/__init__.py`) uses deterministic keyword counts and English preposition regexes—not an NLP/NER model—so phrasing outside expected patterns requires manual operator review.
- **Person Detection Only (`YoloAdapter`):** Runs COCO class `0` (`person`) detection via YOLOv8n (`models/yolov8n.pt`) on sampled frames. Dense crowds, heavy occlusion, high-altitude oblique angles, and low light reduce recall.
- **Missing Multi-Class AI Detectors:** There are **no** backend ML models or inference pipelines for **vehicle detection, fire/smoke detection, accident detection, or anomaly detection** (explicitly marked `BACKEND INTEGRATION PENDING` in `/ai-surveillance`).
- **Drone Camera Ground Projection:** During simulated missions, `SceneRenderer` projects recorded sample footage (`media/samples/vtest.avi`) onto a flat ground plane at the target coordinates—this is synthetic viewpoint geometry, not live aerial video.
- **P2 Facial Recognition Disabled:** `FACE_MATCH_ENABLED=false` by default; `face_match_jobs` table and approval routes are unmounted (`404`); no InsightFace/ArcFace model, embeddings store, or authorized watchlist exists (`OPEN_QUESTIONS.md`).

---

## 4. Geospatial & External Data Limitations
- **Offline Fixture Gazetteer:** Geocoding (`FixtureGeocoder`) resolves exact normalized place names/aliases against only **4 synthetic Chennai places** (`backend/fixtures/gazetteer.json`). Unconfigured landmarks return `unresolved` and require manual operator coordinates.
- **Offline Blank Map Style Default:** MapLibre GL defaults to a local offline-safe canvas background (`blankStyle()` in `MapView.tsx`) when `VITE_TILE_URL` is unset. Street/satellite tiles require configuring `VITE_TILE_URL`.
- **Simulated Cell-Tower Density:** `simulate_cell_tower()` generates seeded synthetic estimates (`is_simulated=True`)—no live telecom carrier API exists (`OPEN_QUESTIONS.md #4`).
- **No Live Webcam / Unverified RTSP:** Webcam ingestion is not implemented; `rtsp`/`rtmp` stream URIs are validated for SSRF allowlisting (`ALLOWED_STREAM_HOSTS`) but have not been verified against physical network cameras.

---

## 5. Missing Backend Operational Domains (`BACKEND INTEGRATION PENDING`)
To preserve existing backend contracts (§11), the FastAPI backend does **not** implement persistence or endpoints for the following domains, which are explicitly isolated and badged `BACKEND INTEGRATION PENDING` in the UI:
1. Self-service user registration, password reset, OTP, or email verification (`users` are seed/admin provisioned).
2. Server-side organization registry or user onboarding verification persistence (display preferences persist locally in `localStorage`).
3. Persistent camera/video feed listing (`GET /inputs/video-feeds` does not exist; `POST /inputs/video-feeds` registers feeds per session).
4. Physical drone fleet CRUD registry, maintenance logs, and multi-vehicle assignment.
5. Separate standalone Mission entities beyond the `Incident` + `Dispatch` lifecycle.
6. External CAD emergency responder assignment or two-way emergency-service acknowledgement.
7. Per-bounding-box AI detection feedback persistence beyond incident scenario/location confirmation.
8. Binary media streaming/download endpoints or server-side cryptographic hash-chain verification (`Input.storage_ref` is withheld by security policy).
9. Historical data warehouse analytics endpoints beyond live aggregation over fetched `/incidents`, `/dispatches`, `/metrics`, and `/audit-events`.
10. Admin CRUD endpoints for Users, Organizations, Roles, System Settings, and persistent Notification feeds.

---

## 6. Infrastructure & Verification Environment Limitations
- **Database Runtime:** Default deployment uses local SQLite (`backend/data/ciphercop.db`). PostgreSQL 16 + PostGIS 3.4 `docker-compose.yml` and Alembic hooks exist but have not been runtime-verified against a live PostGIS container in this environment.
- **Single-Process In-Memory State (`SEC-08`):** `EventBus` (`websocket.py`), `WsTicketStore` (`auth.py`), and `SlidingWindowLimiter` (`middleware.py`) reside in Python process memory; Uvicorn must run with `--workers 1` unless backed by Redis.
- **Revoked Token Pruning & Data Retention (`SEC-04`, `SEC-10`):** Automated cleanup of expired `revoked_tokens` and formal data-retention schedules (`OPEN_QUESTIONS.md #5`) require scheduled operational jobs once agency retention policies are finalized.
- **Host Browser Automation Availability:** During Phase 8 verification, the `chrome_devtools` MCP server could not connect to a local Chrome instance because `C:\Users\manik\AppData\Local\Google\Chrome\User Data\DevToolsActivePort` was not present on the host. Multi-route E2E workflow verification was executed deterministically via Vitest (`E2EWorkflows.test.tsx`, `SecurityA11yPerf.test.tsx`, `App.test.tsx`).
