# System Architecture

## 1. Architecture objective

Provide one control-room workflow that ingests incident signals, extracts geospatial context, estimates crowd density, supports operator-controlled drone dispatch and produces a scenario-specific report.

The architecture follows the PRD's proposed stack: React, FastAPI, WebSockets, OpenCV, YOLO/crowd counting, Whisper, PostgreSQL/PostGIS, H3 and MapLibre.

## 2. Logical architecture

```mermaid
flowchart TD
    A[Walkie-talkie audio] --> I[Input and ingestion API]
    B[CCTV / webcam / RTSP] --> I
    C[Public information] --> I
    I --> Q[Incident orchestration]
    Q --> S[Speech transcription and extraction]
    Q --> G[Geocoding and geospatial service]
    Q --> V[Video analysis and density service]
    Q --> P[Scenario classification]
    S --> G
    G --> D[(PostgreSQL + PostGIS)]
    V --> D
    P --> D
    P --> O[Operator review]
    O -->|Authorised dispatch request| R[Drone simulation adapter]
    R --> F[Drone feed / recorded aerial media]
    F --> V
    V --> REP[Scenario report service]
    REP --> D
    D --> WS[WebSocket event publisher]
    WS --> UI[React control-room dashboard]
    UI --> MAP[MapLibre map]
    UI --> AUD[Audit and approval views]
```

## 3. Component responsibilities

| Component | Responsibility | Suggested implementation |
|---|---|---|
| React dashboard | Incident queue, map, source evidence, operator review, drone status and reports | React |
| API gateway | Authentication, validation, REST endpoints and request correlation | FastAPI |
| Ingestion service | Accept audio, video references and public tips | FastAPI upload/ingest endpoints |
| Speech service | Transcribe walkie-talkie audio | Whisper |
| Extraction service | Extract incident type, place references and structured facts from transcript | Python parsing/model-assisted extraction; validate output |
| Geospatial service | Resolve place references, store coordinates, query spatial data and generate H3 cells | PostGIS, H3 |
| Video analysis service | Decode frames, detect people and estimate density | OpenCV, YOLO and a crowd-counting model |
| Scenario service | Manage crowd, protest and crime-scene workflow rules | Python domain service |
| Drone adapter | Simulate dispatch, flight path, telemetry and feed association | Simulated adapter; real adapter only if approved |
| Report service | Create scenario-specific findings and suggested response | Python service |
| Approval service | Enforce supervisor approval for sensitive P2 action | Backend policy checks |
| Audit service | Append event records for dispatches, approvals and matches | PostgreSQL append-only event records |
| Event publisher | Broadcast status changes to connected dashboard clients | FastAPI WebSockets |

## 4. Service boundaries

Use a modular monolith for the hackathon implementation. Keep components as separate Python modules with clear interfaces; do not introduce microservices unless scale or deployment needs justify them.

Suggested backend package:

```text
backend/
  app/
    main.py
    api/
      routes/
      websocket.py
      dependencies.py
    core/
      config.py
      auth.py
      permissions.py
      logging.py
    domain/
      incidents/
      observations/
      scenarios/
      dispatches/
      approvals/
      reports/
      audit/
    services/
      ingestion/
      speech/
      extraction/
      geospatial/
      video/
      density/
      drone/
      reporting/
    infrastructure/
      database/
      storage/
      model_adapters/
    schemas/
    workers/
  migrations/
  tests/
```

Suggested frontend package:

```text
frontend/
  src/
    app/
    api/
    components/
    features/
      incidents/
      map/
      density/
      drone/
      reports/
      approvals/
      audit/
    hooks/
    types/
    utils/
```

This is a proposed organisation, not a requirement to create every folder immediately. Add a module when its implementation begins.

## 5. Main workflow

1. An input is received and assigned an immutable input ID.
2. The ingestion service records source type, received time and provenance.
3. Audio is transcribed; transcript extraction proposes incident type and location.
4. Location is geocoded. Unresolved or ambiguous locations are sent for operator correction.
5. CCTV is associated with the incident location and analysed.
6. Density observations are stored with model, timestamp, confidence and source.
7. Scenario classification is proposed and reviewed by the operator.
8. The operator initiates dispatch. The server verifies permissions and records the dispatch request.
9. The drone adapter creates a simulated mission and emits status events.
10. The drone feed is associated with the mission and analysed.
11. The report service creates a scenario-specific report.
12. The report is displayed and made available to authorised field officers.
13. Dispatch and approval events are auditable.

## 6. Scenario routing

```mermaid
flowchart TD
    I[Validated incident] --> C{Scenario}
    C -->|Crowd| CR[Density and crowd analysis]
    C -->|Protest| PR[Protest context and density]
    C -->|Crime scene| CS[Perimeter and scene analysis]
    CR --> D[Operator-authorised simulated dispatch]
    PR --> D
    CS --> D
    D --> R[Drone feed analysis]
    R --> REP[Scenario report]
    CS -. P2 only, separately gated .-> A[Supervisor approval]
    A --> FR[Authorised watchlist comparison]
    FR --> H[Human officer verification]
    H --> REP
```

The face-matching branch must not be reachable from crowd or protest routes. Enforce this in backend policy and tests, not only in frontend visibility.

## 7. Data flow and source precedence

The PRD ranks police walkie-talkie as priority 1, CCTV as priority 2 and public information as priority 3. Cell-tower density is compared with CCTV density.

Store all observations independently. When a conflict exists:
- retain all source values;
- mark the conflict and selected value;
- apply the PRD's priority rule to the relevant fact;
- show the operator the source and timestamp;
- require operator correction where the location cannot be resolved reliably.

Do not interpret source priority as a reason to suppress contradictory evidence.

## 8. Real-time event model

The backend publishes events such as:
- `incident.created`
- `incident.location_resolved`
- `incident.classification_proposed`
- `density.updated`
- `dispatch.requested`
- `dispatch.status_changed`
- `drone.telemetry_updated`
- `report.created`
- `approval.requested`
- `approval.decided`

Each event should include `event_id`, `event_type`, `occurred_at`, `incident_id`, `correlation_id` and a minimal payload. Never broadcast raw face images, watchlist records or unnecessary personal data over the dashboard event channel.

## 9. Deployment topology

For the hackathon, use a single backend process, a PostgreSQL/PostGIS database, local or controlled media storage and a React frontend. Run video inference in a worker thread/process or background worker so it does not block API requests.

```mermaid
flowchart LR
    U[Control-room browser] --> FE[React frontend]
    FE --> API[FastAPI]
    API --> DB[(PostgreSQL / PostGIS)]
    API --> MED[Media storage]
    API --> WK[Analysis worker]
    WK --> DB
    API --> WS[WebSocket]
    WS --> FE
```

Do not expose the database or media storage directly to the browser.

## 10. Failure handling

| Failure | Required behaviour |
|---|---|
| Speech transcription fails | Preserve original input reference; mark transcript failed; allow authorised manual entry |
| Location is ambiguous | Do not dispatch to a guessed coordinate; request operator correction |
| CCTV feed unavailable | Show feed unavailable; do not fabricate density |
| Model unavailable | Show analysis unavailable and model status |
| Database unavailable | Fail closed for dispatch and approvals; do not claim an action was recorded |
| WebSocket disconnects | Reconnect and fetch current state through REST |
| Drone simulation fails | Mark mission failed; retain incident and error details |
| Report generation fails | Preserve analysis records and allow report retry |

## 11. Architecture decisions to confirm

- Authentication provider and user provisioning.
- Media storage location and encryption.
- Geocoding provider and offline fallback.
- Exact model versions and hardware requirements.
- Whether RTSP/RTMP and real drone telemetry are available.
- Whether the organisers accept a simulated drone demonstration.
- Footage and derived-data retention period.
