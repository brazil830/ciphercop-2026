# Demo Runbook

## 1. Purpose

Provide a repeatable demonstration of the PRD's three scenarios. The crowd workflow is the primary MVP path; protest and crime-scene branches demonstrate the additional scenario-specific behaviour.

## 2. Demo environment

Required:
- React control-room dashboard.
- FastAPI backend.
- PostgreSQL with PostGIS.
- Configured test users for operator, field officer and supervisor.
- Sample walkie-talkie audio or transcript fixtures.
- CCTV/webcam/recorded video fixture.
- Recorded or simulated aerial footage.
- Simulated drone adapter.
- Seeded incident and map data.

Optional:
- Simulated cell-tower observations for P1.
- Real RTSP feed if stable and authorised.

All generated data and simulated telemetry must be visibly labelled as demo/simulated.

Where to open it: the dashboard is at http://localhost:5173 in dev mode. After `npm run build` in `frontend/`, the backend serves `frontend/dist` and the dashboard is at http://localhost:8000. API docs are at http://localhost:8000/api/v1/docs.

## 3. Pre-demo checklist

- [ ] Database migrations applied.
- [ ] Backend health check passes.
- [ ] Frontend loads and can authenticate.
- [ ] Operator, field-officer and supervisor roles are configured.
- [ ] Audio fixture is accessible.
- [ ] CCTV fixture plays and produces frames.
- [ ] Geocoding fixture/provider is available.
- [ ] Map tiles load or offline map fallback is ready.
- [ ] Drone simulator is reset.
- [ ] WebSocket updates work.
- [ ] Audit log is empty or seeded with clearly marked demo records.
- [ ] Face recognition is disabled unless all P2 prerequisites are formally met.
- [ ] Network and media dependencies have been tested immediately before the demo.

## 4. Crowd scenario — primary demo

1. Sign in as control-room operator.
2. Submit the prepared walkie-talkie audio.
3. Show the transcript and extracted location.
4. Confirm the resolved location on the map.
5. Show the CCTV feed and density estimate.
6. Show source timestamp, model and confidence/limitations.
7. Confirm the crowd scenario.
8. Select simulated drone dispatch and confirm.
9. Show mission ID, route and live status.
10. Show the associated aerial feed and analysis.
11. Generate and open the crowd report.
12. Open the audit timeline and show the dispatch event.

Expected result: a complete crowd incident from signal to report, with operator-controlled simulated dispatch.

## 5. Protest scenario

1. Submit the protest fixture.
2. Resolve the incident location.
3. Confirm protest classification.
4. Show video-derived density and supported protest context.
5. Initiate simulated dispatch as operator.
6. Generate the protest report.
7. Demonstrate that the face-recognition action is unavailable.
8. If possible, show a negative API test proving a protest incident cannot start a face-match job.

Expected result: protest information, solution suggestions and density, without face identification.

## 6. Crime-scene scenario

1. Submit the crime-scene fixture.
2. Resolve and confirm the location.
3. Confirm crime-scene classification.
4. Initiate simulated dispatch.
5. Show the proposed perimeter as an operator-reviewable map annotation.
6. Generate the scene report.
7. Share the report with an authorised field-officer account.
8. Demonstrate the P2 approval gate. If P2 is not fully authorised and implemented, show that matching remains disabled.

Expected result: secured-perimeter suggestion, scene details and information available to authorised officers. Do not present a perimeter as an automatically enforced cordon.

## 7. Failure demonstration (optional)

Show one controlled failure:
- ambiguous location blocks dispatch; or
- CCTV disconnect produces an unavailable state rather than a fake estimate.

This demonstrates safe handling of uncertainty.

## 8. Demo metrics to record

| Metric | Measurement |
|---|---|
| Input-to-dispatch time | Accepted input timestamp to persisted simulated dispatch timestamp |
| Scenario completion | Completed end-to-end scenario count / 3 |
| Face recognition outside crime scene | Must be 0 |
| Dispatches, matches and approvals logged | Logged required events / total such events |

The PRD's proposed target is under 60 seconds from input to dispatch. Record actual results and hardware/configuration; do not claim the target was met without measurement.

## 9. Recovery plan

| Problem | Recovery |
|---|---|
| Live microphone/audio fails | Use prepared audio fixture or transcript input |
| Geocoder/network fails | Use preconfigured, clearly labelled demo location fixture |
| CCTV feed fails | Switch to recorded local clip |
| Model inference is slow | Use a lower-resolution prepared clip or cached demo result, clearly labelled |
| Map tiles fail | Use offline/local map setup if prepared |
| WebSocket disconnects | Reconnect and refresh incident state |
| Drone simulator fails | Reset simulator and replay seeded mission |
| Report generation fails | Retry from persisted observations; do not invent findings |

## 10. Claims to avoid during presentation

- Do not call simulated drone telemetry a real flight.
- Do not call synthetic cell-tower data live telecom data.
- Do not claim a crowd count is exact unless independently validated.
- Do not claim face matching proves identity.
- Do not claim the system autonomously makes police decisions.
- Do not claim legal or aviation approval that has not been obtained.

## 11. Final sign-off

- [ ] Crowd end-to-end path passed.
- [ ] Protest end-to-end path passed.
- [ ] Crime-scene end-to-end path passed.
- [ ] Simulation is clearly labelled.
- [ ] No face recognition outside crime scenes.
- [ ] Human operator controls dispatch.
- [ ] P2 approval gate is enforced or feature remains disabled.
- [ ] Dispatches and approvals are audited.
- [ ] Known limitations and open questions are disclosed.
