# CipherCop 2026 — Smart Public Safety Drone Platform

Implementation documentation for the CipherCop 2026 Smart Public Safety Drone Platform, based on the supplied six-page PRD dated 18 November 2026.

## Product purpose

A police control-room platform that converts walkie-talkie reports, CCTV feeds and public information into geospatial incident context, crowd-density estimates, a drone dispatch workflow and scenario-specific reports.

**Primary user:** Control-room operator  
**Other users:** Field officer and supervisor  
**MVP approach:** Simulated drone dispatch and recorded/simulated aerial footage unless a real, approved drone integration is available.

## Documentation map

| File | Purpose |
|---|---|
| `docs/requirements.md` | Scope, users, scenarios, functional and non-functional requirements |
| `docs/architecture.md` | System components, boundaries, data flow and deployment topology |
| `docs/api-contracts.md` | REST and WebSocket contracts, request/response examples and error model |
| `docs/data-model.md` | Core entities, PostgreSQL/PostGIS schema and relationships |
| `docs/ai-video-pipeline.md` | Speech, location extraction, video analysis and density estimation |
| `docs/security-privacy.md` | Roles, approvals, privacy boundaries, audit and retention controls |
| `docs/testing.md` | Unit, integration, security, acceptance and scenario test cases |
| `docs/implementation-plan.md` | Dependency-ordered build plan aligned to P0/P1/P2 |
| `docs/demo-runbook.md` | Reproducible demonstration steps and success checks |

## Proposed technology stack

- **Frontend:** React
- **Backend:** Python, FastAPI, WebSockets
- **Video:** OpenCV; RTSP or webcam input
- **Detection/density:** YOLO plus a crowd-counting model
- **Speech-to-text:** Whisper
- **Geospatial:** PostgreSQL, PostGIS, H3, MapLibre
- **Face recognition:** InsightFace / ArcFace, P2 only and crime-scene-only
- **Drone:** Simulated flight path; optional real drone over RTMP if available and approved

The stack is the PRD's proposed stack, not a claim that integrations or model performance have already been validated.

## Build principles

1. Deliver the crowd scenario end to end before expanding to protest and crime-scene branches.
2. Keep drone dispatch simulated by default. Do not imply that a simulated dispatch controls a physical aircraft.
3. Keep source provenance and confidence visible. A model output is an estimate, not ground truth.
4. Never run facial recognition on crowd or protest footage.
5. Facial recognition is P2, restricted to the crime-scene branch, an authorised watchlist and explicit supervisor approval. A match is only an investigative lead for human verification.
6. Require an authorised human operator to initiate dispatch. Do not implement automatic enforcement.
7. Log dispatches, approvals and any permitted matching activity.
8. Treat cell-tower density as simulated data in the demo unless a legitimate, authorised data source is provided.

## Suggested local development order

1. Read `docs/requirements.md` and confirm open questions.
2. Implement the database and API foundations in `docs/data-model.md` and `docs/api-contracts.md`.
3. Build the crowd scenario according to `docs/implementation-plan.md`.
4. Add the control-room map and live status stream.
5. Add protest and crime-scene reporting.
6. Add P2 facial-recognition workflow only if time, lawful authority, data governance and supervisor approval are established.

## Quick start (Windows PowerShell)

```powershell
powershell -File scripts/setup.ps1     # venv, backend deps, .env with generated SECRET_KEY, npm install
powershell -File scripts/dev.ps1       # resets the demo DB, starts backend :8000 and frontend :5173
backend/.venv/Scripts/python scripts/run_demo.py --failure-demo   # drives the 3 scenarios via the API and prints metrics
powershell -File scripts/test.ps1      # backend pytest, frontend vitest, frontend build
```

Open http://localhost:5173 and sign in as `operator`, `field_officer` or `supervisor` (passwords: `DEMO_*_PASSWORD` in `.env`). Submit a fixture from `backend/fixtures/audio` and follow `docs/demo-runbook.md`. After `npm run build` in `frontend/`, the backend serves `frontend/dist` itself, so the UI is also at http://localhost:8000. API docs: http://localhost:8000/api/v1/docs.

## Layout

- `backend/` FastAPI app (`app/`), Alembic migrations, tests, synthetic fixtures. Default DB is SQLite (`backend/data`); optional PostgreSQL/PostGIS via `docker-compose.yml` (set `POSTGRES_PASSWORD`, `DATABASE_URL`).
- `frontend/` React + Vite + TypeScript + MapLibre control-room dashboard (`VITE_API_BASE`, optional `VITE_TILE_URL`).
- `scripts/` setup, test, dev, reset_demo, make_fixtures, run_demo.

## Configuration

Copy `.env.example` to `.env` (setup does this). Key settings: `SECRET_KEY`, `DATABASE_URL`, `CORS_ORIGINS`, `FACE_MATCH_ENABLED` (default false), `H3_RESOLUTION`, `SPEECH_BACKEND`, `GEOCODER`, `DENSITY_BACKEND`, `DEMO_*_PASSWORD`. Never commit `.env`. See `DEMO_CONFIG.md`.

## Limitations

Speech (Whisper) and density/person detection (YOLO) run real models by default (backend `[ml]` extra, weights via `scripts/fetch_models.py`), tested against real media in `media/samples`. The drone dispatch is a software simulation shown in a 3D flight view, and the cell-tower density is simulated; both are labelled as such, and geocoding uses a local gazetteer. `SPEECH_BACKEND=mock` and `DENSITY_BACKEND=fixture` remain as explicit legacy opt-ins. No face-recognition model exists; the P2 gate is enforced but disabled by default. See `COVERAGE.md` for the full requirement status and `OPEN_QUESTIONS.md` for unresolved PRD decisions.

## Important scope notes

The source PRD leaves the footage/match-data retention period undecided and asks whether a simulated software prototype is acceptable to the organisers. These are unresolved decisions, not settled requirements. See `docs/requirements.md`.

This package is engineering documentation, not legal advice, operational authorisation, aviation approval or permission to process real personal data.
