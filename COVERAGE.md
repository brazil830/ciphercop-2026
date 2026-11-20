# Requirements coverage matrix

Status: **covered** = implemented and tested; **partial** = implemented with a stated gap; **not covered** = not built. Backend tests are in `backend/tests`, frontend tests in `frontend/src/**/*.test.*`. Verification results are at the end.

## Functional requirements

| ID | Pri | Status | Notes |
|---|---|---|---|
| FR1 | P0 | covered (mock speech) / partial (real Whisper) | Mock sidecar speech adapter tested end to end. `WhisperAdapter` is import-guarded and untested (ml extra not installed). Unclear audio yields needs_review. |
| FR2 | P0 | covered | Offline fixture gazetteer, unique/ambiguous/unknown, GeoJSON [lon,lat], H3. Live geocoding provider not built. |
| FR3 | P0 | covered (fixture model) / partial (YOLO) | OpenCV blob counter on recorded clips. `YoloAdapter` import-guarded, untested. Webcam capture not implemented; allowlisted RTSP not exercised against a real stream. |
| FR4 | P1 | covered | Seeded simulator, labelled simulated, comparison status. Not live telecom data. |
| FR5 | P0 | covered | Rule-based proposal, operator review/correct. |
| FR6 | P0 | covered (simulation) / not covered (real drone) | Simulated mission, route, telemetry, cancel. Real drone mode refused. |
| FR7 | P0 | covered | Aerial fixture analysed; report with findings, density, limitations, suggestions. |
| FR8 | P1 | covered | Protest report, no identification. |
| FR9 | P1 | covered | Perimeter suggestion annotation, report sharing to field officers. |
| FR10 | P2 | partial | Gated and tested (scenario, flag, approval, supervisor, kill switch). No face-recognition model exists; a job only records `queued`. Disabled by default. |
| FR11 | P0 | covered | Dashboard map with incident, camera, density cell, drone route/position and perimeter layers; WebSocket updates with reconnect refetch. |
| FR12 | P1 | covered | Append-only audit for success and denied actions; audit timeline with filters. |

## Non-functional requirements

| Area | Status | Notes |
|---|---|---|
| Reliability / visible failure | covered | Stage failure and feed-unavailable states; no fabricated estimates. |
| Traceability | covered | Observations and estimates carry source, model, confidence, timestamps. |
| Usability | covered | Single control-room screen; simulated items labelled. Not usability-tested with real operators. |
| Security | covered | Server-side RBAC, deny by default; see checklist. |
| Privacy | covered / partial | No face recognition outside gated path. Retention policy not set (open question 5). |
| Real-time | covered | WebSocket with per-role scope. Delivery is best effort; clients refetch after reconnect. |
| Degraded operation | covered | Manual transcript and location entry. |

## Demo metrics

| Metric | Status |
|---|---|
| Input-to-dispatch under 60 s | measured by `scripts/run_demo.py` (see results below); fixture adapters only, not representative of real models |
| 3 of 3 scenarios | covered (run_demo) |
| Face recognition outside crime scene = 0 | covered |
| 100% dispatches logged | covered |

## Test plan (docs/testing.md)

| Tests | Status | Where |
|---|---|---|
| P0-01..P0-12 | covered | `test_pipeline.py`, `test_density_video.py`, `test_drone_reports.py`, `test_dispatch_audit.py`. P0-11 covered by backend event tests plus frontend WebSocket tests; no browser-level test. |
| P1-01..P1-06 | covered | `test_density_video.py`, `test_drone_reports.py` |
| P2-01..P2-06 | covered (gating) | `test_policy_security.py`, `test_face_match_migrations.py`. P2-06 records an unverified-lead job only. |
| P2-07 read match result audited | not covered | No match result exists in this build. |
| Security and negative tests | covered | `test_policy_security.py`, `test_auth_errors.py`, `test_inputs.py`, `test_dispatch_audit.py`, `test_websocket.py`. "Sensitive media references not exposed" covered for stream credentials. |
| Geospatial tests | covered | `test_geo_incidents.py`, `test_pipeline.py` |
| Video/model tests | partial | Empty scene, interruption, density bands vs labelled synthetic frames. Daylight/low-light, angles and occlusion are not tested; no real model evaluated. |
| E2E scenarios and performance | covered | `test_e2e_scenarios.py` |
| Frontend | covered | API errors, role rendering, dispatch disabled, SIMULATED labels, WS reconnect, face-match UI absent, audit filter, map pins |

## Security checklist (docs/security-privacy.md section 10)

| Item | Status |
|---|---|
| Unauthenticated calls rejected | covered |
| Field officers cannot dispatch | covered |
| Operators cannot approve own request | covered |
| Crowd/protest cannot invoke face matching | covered |
| Face matching disabled by default | covered |
| Invalid/ambiguous location blocks dispatch | covered |
| Media URLs and credentials not exposed | covered |
| Audit for successful and denied actions | covered |
| WebSocket enforces REST access policy | covered |
| Secrets/media absent from logs | covered (log redaction test); no full log review |

## Explicitly not covered

Real drone integration, real Whisper/YOLO model validation, webcam capture, live RTSP verification, P2 face-recognition model and watchlist data, retention/deletion jobs, PostgreSQL/PostGIS runtime (migration branch present, not executed against a database), browser end-to-end tests, rate limiting across multiple processes (in-process limiter), TLS/deployment hardening, legal/aviation approvals.

## Verification results

Integration verification on a clean setup (Windows, Python 3.12.10, Node 24):

- `scripts/setup.ps1`: succeeded.
- `scripts/test.ps1`: 174 backend tests passed, 23 frontend tests passed, frontend type check and production build succeeded.
- `scripts/reset_demo.ps1`, backend started, `backend/.venv/Scripts/python scripts/run_demo.py`: 3/3 scenarios, 0 face matches outside crime scene, 3/3 dispatches audited. Measured input-to-dispatch was about 0.6 s per scenario with fixture adapters (simulated, not representative of real models). `--failure-demo` was not run in this pass.
