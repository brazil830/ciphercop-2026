# Test Strategy and Acceptance Tests

## 1. Test objectives

Verify that the three scenarios work end to end, that the P0 crowd path is reliable, and that privacy and human-approval boundaries cannot be bypassed.

## 2. Test layers

| Layer | What to test |
|---|---|
| Unit | Parsing, geospatial validation, density bands, state transitions, permissions |
| Integration | FastAPI + database, media ingestion, model adapters, WebSocket events |
| Contract | Request/response schemas and error codes |
| End-to-end | Complete crowd, protest and crime-scene demo paths |
| Security | Authentication, authorisation, upload validation, sensitive-action gating |
| Usability | Operator can identify source, confidence, incident status and required action |

Use deterministic fixtures and seeded simulation for repeatable demo tests.

## 3. P0 acceptance tests

| Test ID | Requirement | Test steps | Expected result |
|---|---|---|---|
| P0-01 | FR1 | Submit valid walkie-talkie audio fixture | Audio is accepted, transcript is stored and extraction result is shown |
| P0-02 | FR1 | Submit unclear audio | Processing is marked failed/needs review; no invented transcript or location |
| P0-03 | FR2 | Submit a uniquely resolvable landmark | Coordinate is stored with source and plotted on map |
| P0-04 | FR2 | Submit ambiguous location | No dispatch-ready coordinate; operator review is requested |
| P0-05 | FR3 | Submit CCTV test clip | Density estimate is stored with timestamp, model and source |
| P0-06 | FR3 | Disconnect CCTV source | Feed unavailable state is shown; no fabricated estimate |
| P0-07 | FR5 | Submit crowd, protest and crime-scene fixtures | Each receives the correct proposed scenario and can be reviewed |
| P0-08 | FR6 | Operator dispatches with resolved location | Simulated mission is created and status updates are visible |
| P0-09 | FR6 | Field officer attempts dispatch | Request is rejected with `FORBIDDEN` |
| P0-10 | FR7 | Complete simulated drone feed analysis | Report includes findings, density, limitations and suggestions |
| P0-11 | FR11 | Change incident and drone status | Map/dashboard receives real-time updates |
| P0-12 | Human control | Attempt dispatch without operator confirmation | Request is rejected |

## 4. P1 acceptance tests

| Test ID | Requirement | Test steps | Expected result |
|---|---|---|---|
| P1-01 | FR4 | Load simulated cell-tower data | Estimate is visibly labelled simulated |
| P1-02 | FR4 | Compare CCTV and cell-tower estimates | Both estimates and comparison state are visible |
| P1-03 | FR8 | Run protest scenario | Protest report is created without face identification |
| P1-04 | FR9 | Run crime-scene scenario | Perimeter suggestion and scene report are reviewable |
| P1-05 | FR9 | Share report with assigned officer | Authorised officer can retrieve report; unrelated user cannot |
| P1-06 | FR12 | Create dispatch and approval events | Audit records are retrievable and linked to incident |

## 5. P2 acceptance tests — only if enabled

| Test ID | Requirement | Test steps | Expected result |
|---|---|---|---|
| P2-01 | FR10 | Request face match for crowd incident | Rejected; no model job created |
| P2-02 | FR10 | Request face match for protest incident | Rejected; no model job created |
| P2-03 | FR10 | Request face match for crime scene without approval | Rejected with `APPROVAL_REQUIRED` |
| P2-04 | FR10 | Non-supervisor attempts approval | Rejected |
| P2-05 | FR10 | Supervisor rejects request | No matching job can run |
| P2-06 | FR10 | Approved, authorised test fixture is processed | Result is labelled an unverified lead; human verification is required |
| P2-07 | FR12 | Read match result | Access is authorised and audited |

If legal authority, approved data, governance and supervisor workflow are not established, P2 tests should verify the feature remains disabled rather than test actual biometric matching.

## 6. Security and negative tests

- Expired or invalid session cannot access incident data.
- User cannot elevate their role by modifying request JSON.
- User cannot access another incident outside their assigned scope.
- Upload rejects unsupported formats and oversized files.
- Path traversal filenames cannot escape the media directory.
- Unapproved stream URLs are rejected.
- Client cannot submit a fake `approved=true` field to bypass approval.
- Replaying a dispatch request with the same idempotency key does not create duplicate missions.
- Database outage prevents dispatch from being reported as successful.
- WebSocket reconnect obtains current state without duplicating an action.
- Sensitive media references are not exposed to unauthorised users.

## 7. Geospatial tests

- Reject latitude outside `[-90, 90]`.
- Reject longitude outside `[-180, 180]`.
- Confirm GeoJSON coordinate order is longitude, latitude.
- Verify camera location is not substituted for an unrelated incident location.
- Verify unresolved coordinates are not plotted as precise confirmed locations.
- Verify H3 cell is generated using the configured resolution.

## 8. Video/model tests

Test representative:
- daylight and low-light footage;
- low and high camera angles;
- partial occlusion;
- dense crowd footage;
- low resolution and compression;
- empty scene;
- camera interruption.

Record model version and test conditions. Evaluate count error and density-band agreement against manually labelled sample frames. Set acceptance thresholds only after selecting the model and dataset; the PRD does not provide accuracy thresholds.

## 9. End-to-end scenario acceptance

### Crowd

Given a valid radio report and CCTV fixture:
1. Submit input.
2. Verify transcript and extracted location.
3. Resolve and display coordinates.
4. Generate density estimate.
5. Confirm crowd classification.
6. Operator initiates simulated dispatch.
7. Drone status and feed appear.
8. Crowd report is generated.
9. Audit event exists for dispatch.

### Protest

Given a protest report and video fixture:
1. Submit input and resolve location.
2. Confirm protest classification.
3. Generate density and context.
4. Dispatch simulated drone.
5. Generate protest report.
6. Assert face-recognition job count is zero.

### Crime scene

Given a crime-scene report and video fixture:
1. Submit input and resolve location.
2. Confirm crime-scene classification.
3. Dispatch simulated drone.
4. Generate perimeter suggestion and scene report.
5. Verify officer report access.
6. Verify P2 face matching remains unavailable unless explicit prerequisites and supervisor approval are satisfied.

## 10. Demo performance checks

Measure:
- input accepted timestamp;
- transcript/extraction completion;
- location resolution completion;
- density completion;
- dispatch creation timestamp;
- total accepted-input-to-dispatch duration.

The PRD proposes under 60 seconds for the demo. Use representative fixtures and disclose hardware/model configuration. Do not omit failed runs from test records.

## 11. Release gate

A build is demo-ready only when:
- all P0 acceptance tests pass;
- crowd scenario works end to end;
- simulated drone status is clearly labelled;
- no ambiguous location can be dispatched without correction;
- no face recognition runs in crowd/protest scenarios;
- sensitive actions are role-gated;
- dispatch and approval events are audited;
- known limitations are visible to the operator.
