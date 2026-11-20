# Implementation Plan

## 1. Delivery strategy

Follow the PRD's stated approach: build the crowd scenario end to end first, then add protest and crime-scene workflows. Keep the drone simulated for the hackathon unless an approved real integration is confirmed.

Priorities:
- P0: required for demo.
- P1: should be completed after P0 is stable.
- P2: only if time and governance permit.

## 2. Phase 0 — Confirm the demo boundary

Tasks:
- Confirm whether simulated drone feeds are accepted by organisers.
- Confirm screening requirements and available datasets/APIs.
- Confirm whether simulated cell-tower data is accepted.
- Select audio, CCTV and aerial-video fixtures.
- Decide whether the demo is fully local or uses network services.
- Define the demo operator and supervisor accounts.

Deliverable: a written demo configuration and a list of unresolved assumptions.

## 3. Phase 1 — Foundations

Build:
- React application shell and control-room layout.
- FastAPI application and API versioning.
- PostgreSQL/PostGIS database and migrations.
- Authentication and role checks.
- Incident/input/observation data models.
- Audit-event writer.
- WebSocket connection and event envelope.
- Configuration and structured logging.

Exit criteria:
- Users can authenticate.
- Incidents and inputs can be stored.
- Role checks are enforced server-side.
- WebSocket clients receive a test event.
- Sensitive actions cannot execute without permission.

## 4. Phase 2 — P0 crowd pipeline

Build in this order:

1. **Input ingestion:** accept audio and transcript fixtures.
2. **Speech-to-text:** integrate Whisper and store transcript metadata.
3. **Extraction:** extract incident type and location text.
4. **Geospatial resolution:** resolve coordinates; add operator correction for ambiguity.
5. **Video ingestion:** read webcam, RTSP or recorded video with OpenCV.
6. **Density estimation:** integrate YOLO/crowd-counting adapter and persist estimates.
7. **Classification:** propose crowd/protest/crime-scene classification and enable operator review.
8. **Map:** render incident, camera, density layer and status.
9. **Drone simulation:** operator-triggered mission, route, telemetry and state updates.
10. **Drone-feed analysis:** associate video with mission and create findings.
11. **Report:** generate crowd report with evidence and limitations.
12. **Audit:** verify dispatch event is persisted.

Exit criteria:
- Crowd scenario works end to end.
- Under-60-second proposed dispatch target is measured on the demo setup.
- No guessed coordinate is dispatchable.
- All simulation outputs are labelled.

## 5. Phase 3 — P1 extensions

### Cell-tower simulation
- Create a clearly labelled fixture generator.
- Generate synthetic density observations for configured cells.
- Compare with CCTV estimates only for aligned time and area.
- Display disagreement and source priority.

### Protest workflow
- Add protest-specific report template and context extraction.
- Reuse density, map and simulated dispatch services.
- Add tests proving facial recognition is never invoked.

### Crime-scene workflow
- Add perimeter annotation for operator review.
- Add scene-detail extraction from supported inputs.
- Add report sharing to authorised field officers.
- Keep face matching disabled unless P2 prerequisites are met.

### Audit UI
- Add incident audit timeline.
- Add filters by actor, action, result and time.
- Restrict visibility by role.

## 6. Phase 4 — P2 gated capability

Do not begin this phase merely to make the feature list appear complete.

Prerequisites:
- Confirmed lawful authority and organisational approval.
- Approved watchlist and documented purpose.
- Approved data handling and retention policy.
- Supervisor approval workflow.
- Restricted storage and access model.
- Human verification process.
- Bias, accuracy and operational evaluation plan.
- Tested kill switch.

If any prerequisite is missing, leave the feature disabled and demonstrate the approval gate only.

## 7. Suggested task breakdown

| Workstream | P0/P1/P2 | Dependencies |
|---|---:|---|
| Backend foundation and auth | P0 | None |
| Database and incident API | P0 | Backend foundation |
| Audio ingestion/transcription | P0 | Input API |
| Location extraction/geocoding | P0 | Transcription |
| CCTV ingest and density | P0 | Video adapter |
| Control-room map | P0 | Incident and geospatial API |
| Simulated drone | P0 | Incident location and dispatch API |
| Drone-feed report | P0 | Drone simulation and video pipeline |
| WebSocket live updates | P0 | Event model |
| Cell-tower simulator | P1 | Density model |
| Protest report | P1 | Scenario routing |
| Crime-scene perimeter/report | P1 | Scenario routing and map |
| Field-officer report access | P1 | Auth and report service |
| Audit log UI | P1 | Audit service |
| Face-match workflow | P2 | All governance prerequisites |

## 8. Recommended team ownership

For a four-person team, suggested ownership:
- **Member A — Backend/data:** FastAPI, database, auth, incident and audit APIs.
- **Member B — AI/video:** Whisper, extraction, OpenCV, detection and density.
- **Member C — Frontend/geospatial:** React, MapLibre, map layers, incident and drone UI.
- **Member D — Integration/testing/demo:** simulated drone, WebSockets, end-to-end tests, fixtures and runbook.

These are suggested workstreams; team members may pair on integration.

## 9. Definition of done

A feature is complete only when:
- API/schema and UI are integrated;
- validation and failure states exist;
- role and privacy checks are tested;
- source provenance and simulation status are visible;
- audit event is written where required;
- acceptance tests pass;
- setup and demo instructions are updated.

## 10. Hackathon timeline from the PRD

| Date | PRD milestone |
|---|---|
| 18 Nov 2026 | Register on official site (recommended deadline) |
| 20 Nov 2026 | Screening 1: idea and PRD; show crowd flow design |
| 25 Nov 2026 | Screening 2: working crowd scenario with live map and simulated drone |
| 30 Nov–1 Dec 2026 | Finals in Hyderabad: all three scenarios in live demo |

The PRD notes that organisers had not published the exact requirements for each screening round. Confirm them rather than assuming.

## 11. Scope-control rules

- Do not build a public-facing app; it is outside the PRD.
- Do not build drone hardware.
- Do not integrate a real drone merely for visual completeness.
- Do not add facial recognition to crowd/protest workflows.
- Do not spend P0 time on P2 matching.
- Do not add unrelated analytics, user-management complexity or generic AI-agent orchestration unless a requirement needs it.
- Prefer deterministic fixtures and a stable demo over fragile live external dependencies.
