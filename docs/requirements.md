# Product and System Requirements

## 1. Product definition

CipherCop 2026 is a police control-room platform for turning incident signals into map coordinates, crowd-density intelligence, a drone dispatch workflow and an incident report.

The system is intended for police personnel, not the general public.

### Problem

Information about incidents may be distributed across radio calls, CCTV and public reports. Officers need a consolidated view of where an incident is occurring and how serious it may be before responding.

### Product outcome

A control-room operator can review an incident, see its location and supporting evidence, initiate a simulated drone dispatch, monitor the drone feed/status and receive a scenario-specific report.

## 2. Users and permissions

| User | System role | Primary needs |
|---|---|---|
| Control-room operator | Primary user | One map for alerts, density and drone status; initiate dispatch |
| Field officer | Report sender/report recipient | Submit walkie-talkie information and receive concise location, crowd-size and risk information |
| Supervisor | Approval and oversight | Approve sensitive actions and review audit records |

Authentication and role enforcement are required before operational use. The exact identity provider and organisational provisioning process are not specified in the source PRD.

## 3. Scenarios

| Scenario | Drone | Live law-and-order context | Geospatial intelligence | Facial recognition | Returned report |
|---|---:|---:|---:|---:|---|
| Crowd | Yes | Yes | Yes | No | Suggested response and density |
| Protest | Yes | Yes | Yes | No | Protest information, suggested response and density |
| Crime scene | Yes | Yes | Yes | Yes, gated P2 only | Secured perimeter, scene details and information for officers |

### Scenario boundaries

- Crowd and protest workflows must not identify individuals.
- Facial recognition must not be invoked in crowd or protest workflows, including shared preprocessing or background jobs.
- Crime-scene face matching is not part of the P0 MVP. It is P2 and requires an authorised watchlist plus supervisor approval.
- No model output may autonomously trigger enforcement or determine guilt, identity or threat status.

## 4. Input sources and priority

| Priority | Source | PRD-defined use |
|---:|---|---|
| 1 | Police walkie-talkie | Reported location and incident type; starts the pipeline |
| 2 | CCTV | Crowd-density estimate at the location |
| 3 | Public information | Additional context, tips and public reports |

Cell-tower data is an additional density signal. The PRD states that it is to be simulated in the demo and compared with CCTV density. When sources disagree, the PRD says the higher-priority source wins.

### Engineering interpretation of source priority

Do not silently discard lower-priority evidence. Preserve each observation, source, timestamp and confidence. Apply the PRD's priority rule to the selected incident facts, while showing disagreement and provenance to the operator. A location conflict should be flagged for human review rather than hidden.

## 5. Functional requirements

Priority meanings:
- **P0:** Must work in the demo.
- **P1:** Should work.
- **P2:** Only if time allows.

| ID | Requirement | Priority | Acceptance outcome |
|---|---|---:|---|
| FR1 | Receive a walkie-talkie report, transcribe speech and extract location and incident type | P0 | Transcript and extracted fields are reviewable; missing/ambiguous fields are flagged |
| FR2 | Convert each supported input location to coordinates and plot it on the map | P0 | Coordinates, source and geocoding status are visible |
| FR3 | Estimate crowd density from CCTV video | P0 | A time-stamped estimate and evidence/source are shown |
| FR4 | Estimate density from cell-tower data (simulated in demo) | P1 | Simulated estimate is labelled and compared with CCTV |
| FR5 | Classify incident as crowd, protest or crime scene | P0 | Operator can review/correct the proposed classification |
| FR6 | Dispatch a drone to coordinates (simulated drone in demo) | P0 | Operator can initiate dispatch and see simulated status/path |
| FR7 | Analyse drone feed for density and the problem, then suggest a response | P0 | Scenario report shows findings, uncertainty and suggested actions |
| FR8 | Protest: extract protest information and return response and density | P1 | Protest-specific report is generated without face identification |
| FR9 | Crime scene: mark perimeter, extract scene details and send information to officers | P1 | Perimeter and scene report are reviewable and shareable with authorised officers |
| FR10 | Crime scene: match faces against an authorised watchlist after supervisor approval | P2 | No execution without approval; result is labelled as an unverified lead |
| FR11 | Live control-room map with layers, alerts and drone status | P0 | Map updates with incident, density and drone events |
| FR12 | Audit every dispatch, match and approval | P1 | Required event records are persisted and retrievable |

## 6. Non-functional requirements

The PRD does not specify numeric targets for these qualities except the demo success metrics below. Treat the following as implementation requirements; set measurable thresholds during development.

- **Reliability:** Failed or incomplete input processing must produce a visible failure state, not fabricated coordinates or density.
- **Traceability:** Every derived result must be linked to its source input and processing timestamp.
- **Usability:** The operator must be able to understand incident status, source priority, uncertainty and required action from the control-room screen.
- **Security:** Enforce authenticated roles and server-side authorisation for sensitive operations.
- **Privacy:** Do not identify faces in crowd/protest footage; minimise storage of source footage and personal data.
- **Real-time behaviour:** Use WebSockets for incident, alert and drone-status updates.
- **Degraded operation:** If speech, geocoding, video analysis or a data feed fails, show which stage failed and allow an authorised operator to continue only with verified information.

## 7. Demo success metrics

| Metric | PRD target |
|---|---|
| Time from input to drone dispatch | Under 60 seconds in the demo (proposed target) |
| Scenarios working end to end | 3 of 3 |
| Facial recognition outside crime scenes | 0 |
| Dispatches, matches and approvals logged | 100% |

Measure the dispatch-time metric from accepted input submission to successful simulated dispatch creation. Report failures separately; do not improve the metric by omitting failed attempts.

## 8. MVP scope and release priorities

### MVP: crowd scenario first

The PRD explicitly says the MVP is the crowd scenario end to end; protest and crime-scene branches follow after it works.

P0 demonstration path:
1. Receive a walkie-talkie report (live microphone or supplied audio fixture).
2. Transcribe and extract incident type and location.
3. Resolve coordinates and plot the incident.
4. Analyse a CCTV/webcam/recorded feed for crowd density.
5. Classify the incident, with operator review.
6. Operator initiates simulated drone dispatch.
7. Show simulated drone path/status and analyse the drone feed.
8. Generate a crowd report and update the live map.

### P1 extensions

- Simulated cell-tower density and comparison.
- Protest-specific information and report.
- Crime-scene perimeter and scene report.
- Field-officer report delivery.
- Complete audit log UI and search.

### P2 extension

- Crime-scene-only face matching against an authorised watchlist after supervisor approval. This must remain disabled unless the legal, governance, dataset and operational prerequisites have been confirmed.

## 9. Open questions from the PRD

These must be tracked as unresolved decisions:

1. Is a software prototype with simulated drone feeds acceptable? The PRD says to ask `cdtshyderabad@nic.in`.
2. What exactly do screening 1 and screening 2 require?
3. Will organisers provide datasets or APIs?
4. Is simulated cell-tower data acceptable for the demo?
5. What is the retention period for footage and match data?
6. Is a real drone available, and if so, what approved interface and operating permissions exist?

Do not invent answers. Record the decision, owner, date and evidence when resolved.

## 10. Assumptions and exclusions

- Drone hardware is outside the build scope; the demo uses a simulated drone unless an approved real integration is available.
- RTSP, webcam or recorded video may be used as input.
- Cell-tower data is simulated for the demo.
- The platform does not replace existing police command systems.
- The platform does not perform automatic enforcement.
- No public-facing application is required by this PRD.
