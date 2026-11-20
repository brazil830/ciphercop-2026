# CipherCop 2026 — Smart Public Safety Drone Platform

A human-in-the-loop public safety control-room platform that ingests multi-source incident signals (police walkie-talkie audio, CCTV/video feeds, manual reports, and public tips), transcribes and extracts structured incident details, resolves geospatial locations, estimates crowd density with real AI models, dispatches a physics-simulated 3D software drone under operator control, and generates scenario-specific reports with full auditability.

> **Important Scope Notice:** Drone flights, telemetry, and cell-tower density data are **software-simulated** and visibly labelled as such throughout the API and UI. Real drone hardware dispatch is explicitly refused. Face matching (P2) is **disabled by default** and contains no face-recognition model in this build.

---

## Current Stage of the Project

**Stage:** **End-to-End Working Prototype (MVP + P1 Complete, Real AI Defaults Active)**

All core P0 and P1 workflows, backend services, real local ML inference pipelines (Whisper & YOLOv8n), physics-based 3D drone simulation, role-based access control, append-only auditing, and the redesigned React operations console have been built and verified.

### Development Summary (What Has Been Built Till Now)

| Area | Status | What Is Implemented |
|---|---|---|
| **Backend Foundation** | Complete | FastAPI modular monolith (`/api/v1`), SQLAlchemy 2.0 + Alembic migrations (SQLite default; PostgreSQL/PostGIS migration branch included), JWT authentication, server-side RBAC, request correlation IDs, rate limiting, structured logging with secret/media redaction, and static SPA hosting of `frontend/dist`. |
| **Speech & Extraction Pipeline** | Complete (Real ML Default) | OpenAI Whisper (`base`, CPU) transcribes real spoken audio end-to-end (`SPEECH_BACKEND=whisper`). Structured parser extracts incident type, place references, and facts. Silence/noise produces `needs_review`; corrupt audio or missing weights fail visibly; manual transcript entry is supported. |
| **Geospatial & Location Engine** | Complete (Offline Gazetteer) | Offline fixture gazetteer resolving unique, ambiguous, and unknown locations to GeoJSON `[lon, lat]` and H3 cells (resolution 9). Ambiguous or unresolved locations block drone dispatch until operator confirmation/correction. |
| **Video & Crowd Density Analysis** | Complete (Real ML Default) | Ultralytics YOLOv8n (`yolov8n.pt`) + OpenCV frame decoding counts people in images, surveillance clips, and drone-rendered camera frames (`DENSITY_BACKEND=yolo`), producing `low`/`medium`/`high` density bands with provenance and confidence. Seeded cell-tower simulator provides labelled cross-check comparison. |
| **3D Software Drone Simulation** | Complete (Software Simulation) | Point-mass 3D kinematic flight engine (local East/North/Up metres) enforcing speed, acceleration, climb/descent, yaw rate, and clearance limits across take-off, transit, orbit, return, and landing. Renders synthetic aerial camera frames analysed by YOLO. Supports out-of-range refusal, cancellation, and idempotent dispatch requests. |
| **Scenario Workflows & Reports** | Complete | Distinct workflows and structured reports for **Crowd**, **Protest** (strictly no face identification), and **Crime Scene** (operator-reviewable perimeter map annotation + controlled report sharing with field officers). |
| **Control-Room Operations Console** | Complete (Redesigned UI) | React 18 + TypeScript + Vite operations console with MapLibre GL map (incidents, cameras, H3 density cells, drone route/position, perimeter overlays), interactive 3D flight-track canvas (`Flight3D`), live WebSocket updates with REST reconnect refetch, evidence timeline, review/density/dispatch/report/audit panels, and role-scoped views. |
| **P2 Governance Gate (Face Matching)** | Gated / Disabled | Routes are unmounted when `FACE_MATCH_ENABLED=false` (default). When enabled in tests, enforces kill switch, crime-scene-only policy, two-person supervisor approval with TTL, and audit logging. No face-recognition model or watchlist exists; jobs only record `queued`. |
| **Automated Test Suite & Tooling** | Verified | **213 backend tests** (`pytest`, including real-media Whisper/YOLO/3D-drone tests) and **26 frontend tests** (`vitest` + Testing Library) passing, plus PowerShell setup, dev, reset, test, model-fetch, and demo runner scripts. |

---

## Current Features, Functionalities & Capabilities

### 1. Multi-Source Signal Ingestion & Precedence
- **Walkie-talkie audio upload** (`POST /api/v1/inputs/audio`, Priority 1): Validates file extension, MIME type, size limit, and magic bytes before storing in controlled media storage and triggering the async pipeline.
- **Manual / operator reports** (`POST /api/v1/inputs/reports`): Degraded-mode fallback for entering transcripts directly when audio or speech transcription is unavailable.
- **Video feed registration** (`POST /api/v1/inputs/video-feeds`, Priority 2): Registers local clips or allowlisted `rtsp`/`rtmp` stream references (with SSRF hostname allowlisting via `ALLOWED_STREAM_HOSTS`); stream credentials/URIs are never echoed back or exposed in API responses.
- **Public tips** (`POST /api/v1/inputs/public-tips`, Priority 3): Stored as `unverified` and attached for review without overwriting higher-priority locations.
- **Conflict preservation**: All observations are stored independently with source, timestamp, model, and confidence; conflicting evidence is retained and surfaced in the evidence timeline rather than suppressed.

### 2. Speech Transcription, Extraction & Geospatial Resolution
- **Real Whisper transcription**: `WhisperAdapter` runs Whisper `base` on CPU (weights in `models/base.pt`). A deterministic mock sidecar adapter (`SPEECH_BACKEND=mock`) remains available for fast offline test suites.
- **Location verification gate**: Extracted places are geocoded against the offline gazetteer (`GEOCODER=fixture`). Incidents with `ambiguous` or `unresolved` locations cannot be dispatched until an operator confirms or corrects coordinates on the map/review panel.
- **H3 spatial indexing**: Resolved locations and dispatch targets are indexed to Uber H3 cells (`H3_RESOLUTION=9`).

### 3. Video Crowd Density & Cell-Tower Cross-Check
- **Real YOLOv8n person detection**: `YoloAdapter` (`models/yolov8n.pt`) counts people in photos, surveillance videos, and simulated aerial frames. Degraded video conditions (low light, low resolution, compression, occlusion) are tested to never over-count. Missing feeds or missing weights produce visible `feed_unavailable` / `ANALYSIS_FAILED` states instead of fabricated estimates.
- **Simulated cell-tower comparison**: Seeded simulator generates clearly labelled `SIMULATED` cell-tower density readings and compares them against CCTV estimates.

### 4. Operator-Authorised 3D Software Drone Dispatch
- **Human-in-the-loop enforcement**: Requires `dispatch.initiate` permission, `operator_confirmed: true`, a resolved/confirmed location, an open incident, and `mode: "simulation"` (real drone mode is rejected with `409`). Supports `Idempotency-Key` headers to prevent duplicate dispatches.
- **3D kinematic flight engine**: Computes real-time position (`east`, `north`, `altitude_m`), ground speed, climb rate, heading, and camera gimbal yaw/pitch through `takeoff`, `en_route`, `on_station`, `returning`, and `completed` phases.
- **Aerial feed analysis**: On-station samples render camera frames that are analysed by YOLO and persisted as aerial density observations.
- **Interactive 3D track viewer**: Operators can inspect the 3D flight trajectory directly in the dashboard (`Flight3D` canvas with drag-to-orbit and vertical exaggeration).

### 5. Scenario-Specific Workflows & Reporting
- **Crowd**: Combines CCTV, simulated cell-tower, and aerial density findings into crowd management recommendations.
- **Protest**: Generates protest context, density summary, and response suggestions while enforcing a backend policy block against any face-identification workflow.
- **Crime Scene**: Generates scene details and an operator-reviewable perimeter suggestion (`PERIMETER_RADIUS_M=75` default) rendered on the MapLibre map, and supports sharing reports with specific `field_officer` accounts.

### 6. Security, RBAC & Append-Only Audit Trail
- **Deny-by-default server-side RBAC** across four roles:
  - `operator`: Submit inputs, review/classify incidents, correct locations, run analysis, initiate simulated dispatches, create/share reports, request P2 approvals, view limited audit logs.
  - `supervisor`: All operator capabilities plus deciding P2 approvals (cannot self-approve own requests) and viewing all audit logs.
  - `field_officer`: Scoped strictly to incidents/reports explicitly shared with them (`Shared reports` view) and submitting field reports. Cannot dispatch drones.
  - `admin`: User management and full audit visibility (configurable extra permissions).
- **WebSocket scoping**: Live WebSocket channel (`/api/v1/ws`) enforces the same authentication and role-based incident visibility as REST endpoints.
- **Append-only audit log**: Records both **successful** and **denied** actions (dispatches, approvals, report shares, permission denials) with actor, timestamp, target, reason, and correlation ID.

---

## Real vs. Simulated vs. Not Yet Built

| Capability | Current Implementation | Notes / Gaps |
|---|---|---|
| Speech-to-text | **Real** (Whisper `base`, CPU) | Field-audio accuracy not formally benchmarked; legacy `mock` sidecar kept for test suites. |
| Crowd / person counting | **Real** (YOLOv8n + OpenCV) | Live webcam capture not built; allowlisted RTSP not verified against a live camera stream. |
| Drone flight & aerial camera | **Software-simulated** (3D physics + rendered frames) | Real drone hardware integration is explicitly refused and out of scope until aviation/legal approvals exist. |
| Cell-tower density | **Simulated** (seeded simulator) | No live telecom API integration. |
| Geocoding | **Offline fixture gazetteer** | Live external geocoding provider not built. |
| Map tiles | **Offline blank style default** | Supports any raster tile template via `VITE_TILE_URL` in `frontend/.env`; overlays work offline. |
| Database | **SQLite default** | PostgreSQL/PostGIS `docker-compose.yml` and Alembic migration branch exist, but runtime testing has been on SQLite. |
| Face matching (P2) | **Disabled by default** | Policy/approval gating tested; no face-recognition model or watchlist data exists. |
| Production hardening | **Not yet built** | Retention/deletion jobs (see `OPEN_QUESTIONS.md`), multi-process rate limiting, browser E2E tests, and TLS/deployment hardening are not built. |

---

## Architecture & Tech Stack

- **Backend:** Python 3.12+, FastAPI, Uvicorn, SQLAlchemy 2.0, Alembic, Pydantic v2, PyJWT, OpenCV, NumPy, Uber H3 (`h3`), WebSockets, OpenAI Whisper, Ultralytics YOLOv8.
- **Frontend:** React 18, TypeScript, Vite, MapLibre GL JS, `h3-js`, Vitest + React Testing Library.
- **Database:** SQLite (default local runtime) / PostgreSQL 16 + PostGIS 3.4 (optional via Docker Compose).

### Repository Layout

```text
CipherCop_2026/
├── backend/
│   ├── app/
│   │   ├── api/            # REST routes (/api/v1/*) & WebSocket endpoint
│   │   ├── core/           # Config, JWT auth, RBAC permissions, logging, middleware, events
│   │   ├── domain/         # Access scoping, constants, scenario policy
│   │   ├── infrastructure/ # SQLAlchemy models, DB session/seed, Whisper/YOLO adapters, media storage
│   │   ├── schemas/        # Pydantic request/response schemas & serializers
│   │   ├── services/       # Ingestion, speech, extraction, geospatial, density, 3D drone, reporting, audit
│   │   └── workers/        # Background task runner
│   ├── migrations/         # Alembic migrations (SQLite + PostGIS branch)
│   └── tests/              # 213 pytest tests (unit, API, security, E2E, real-media paths)
├── frontend/
│   └── src/
│       ├── api/            # Typed REST client & endpoints
│       ├── app/            # App shell, AuthContext, LoginScreen, styles
│       ├── components/     # Shared UI components & icons
│       ├── features/       # incidents, map, density, drone (+ Flight3D), reports, approvals, audit
│       └── hooks/          # useFetch, useWebSocket (with reconnect refetch)
├── models/                 # Local ML weights (base.pt, yolov8n.pt via fetch_models.py)
├── media/samples/          # Real spoken WAV samples, real test images & surveillance video
├── scripts/                # PowerShell & Python setup, dev, reset, test, fixture & demo scripts
├── docs/                   # PRD, requirements, architecture, API contracts, data model, security, testing, runbook
├── docker-compose.yml      # Optional PostgreSQL/PostGIS service
├── COVERAGE.md             # Requirements & test coverage matrix
├── DEMO_CONFIG.md          # Synthetic demo fixtures & adapter reference
└── OPEN_QUESTIONS.md       # Unresolved project & governance decisions
```

---

## Quick Start (Windows / PowerShell)

### 1. Prerequisites
- Python 3.12+
- Node.js 20+ (tested on Node 24) and `npm`
- Optional: Docker Desktop (only if running PostgreSQL/PostGIS instead of default SQLite)

### 2. Install Dependencies & Environment
```powershell
.\scripts\setup.ps1
```
This creates `backend/.venv`, installs backend dependencies including `[dev,ml]` (Whisper, Ultralytics, pytest), generates `.env` from `.env.example` with a random `SECRET_KEY`, and runs `npm install` in `frontend/`.

### 3. Download ML Model Weights (Whisper `base` + YOLOv8n)
```powershell
.\backend\.venv\Scripts\python.exe scripts\fetch_models.py
```
Downloads `base.pt` and `yolov8n.pt` into `models/`.

### 4. Start the Platform (Dev Mode)

#### Option A: Automated Launcher Script (Backend `:8000` + Frontend `:5173`)
```powershell
# Reset/seed the demo database and start both backend and frontend dev servers:
.\scripts\dev.ps1

# Or start without resetting existing database data:
.\scripts\dev.ps1 -NoReset
```

#### Option B: Run Backend and Frontend Manually in Separate Terminals
**Terminal 1 — Backend API (`http://localhost:8000`):**
```powershell
Push-Location backend
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1
Pop-Location
```

**Terminal 2 — Frontend Operations Console (`http://localhost:5173`):**
```powershell
Push-Location frontend
npm run dev
Pop-Location
```

#### Option C: Single-Port Production Mode (FastAPI Serving Built UI on `:8000`)
```powershell
# 1. Build the frontend bundle into frontend/dist
Push-Location frontend
npm run build
Pop-Location

# 2. Run the FastAPI server (automatically serves frontend/dist at /)
Push-Location backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1
Pop-Location
```

#### Application URLs
- **Operations Console (Vite Dev Server):** http://localhost:5173
- **Single-Port UI (when `frontend/dist` is built):** http://localhost:8000
- **Backend API & Swagger Docs:** http://localhost:8000/api/v1/docs

**Demo Accounts** (created when `DEMO_MODE=true`; passwords configured via `DEMO_*_PASSWORD` in `.env`):
- `operator` (`operator-demo-pass`) — Control-room operator
- `supervisor` (`supervisor-demo-pass`) — Control-room supervisor
- `field_officer` (`field-demo-pass`) — Field officer (scoped to shared reports only)
- `admin` (`admin-demo-pass`) — Administrator

### 5. Run Tests & Demo Verification
```powershell
# Run all backend pytest suites, frontend vitest suites, TypeScript check, and production build
.\scripts\test.ps1

# Run backend tests only
Push-Location backend; .\.venv\Scripts\python.exe -m pytest -q; Pop-Location

# Run frontend tests only
Push-Location frontend; npm test -- --run; Pop-Location

# Reset demo fixtures, database, and media (stop backend first before resetting)
.\scripts\reset_demo.ps1

# Run automated 3-scenario demo script (with backend running on :8000)
.\backend\.venv\Scripts\python.exe scripts\run_demo.py

# Run demo script including degraded/failure-path verification
.\backend\.venv\Scripts\python.exe scripts\run_demo.py --failure-demo
```

---

## Documentation

- [PRD — Smart Public Safety Drone Platform](docs/PRD%20Smart%20Public%20Safety%20Drone%20Platform%20(CipherCop%202026).md)
- [Requirements](docs/requirements.md) & [Requirements Coverage Matrix](COVERAGE.md)
- [System Architecture](docs/architecture.md)
- [API Contracts](docs/api-contracts.md)
- [Data Model](docs/data-model.md)
- [AI & Video Pipeline](docs/ai-video-pipeline.md)
- [Security & Privacy](docs/security-privacy.md)
- [Testing Plan](docs/testing.md)
- [Demo Runbook](docs/demo-runbook.md) & [Demo Configuration](DEMO_CONFIG.md)
- [Open Questions](OPEN_QUESTIONS.md)
