# API Contracts

## 1. API conventions

- Base path: `/api/v1`
- Content type: `application/json`, except media upload endpoints.
- Timestamps: ISO 8601 UTC.
- IDs: UUID strings.
- Coordinates: WGS84 decimal degrees (`latitude`, `longitude`).
- All authenticated requests require a valid session/token.
- Mutating requests should accept an `Idempotency-Key` where retries could duplicate an action.
- Every response should include or be traceable to a `request_id` / `correlation_id`.

The examples below define the proposed application contract. They are not claims that endpoints already exist.

## 2. Common response shapes

### Error

```json
{
  "error": {
    "code": "LOCATION_AMBIGUOUS",
    "message": "The reported location needs operator confirmation.",
    "details": {
      "candidate_count": 2
    },
    "request_id": "uuid"
  }
}
```

### Incident

```json
{
  "id": "uuid",
  "status": "awaiting_review",
  "scenario": "crowd",
  "reported_location": "Near Central Bus Stand",
  "location": {
    "latitude": 13.0827,
    "longitude": 80.2707,
    "resolution_status": "resolved",
    "source": "walkie_talkie"
  },
  "created_at": "2026-11-19T10:00:00Z"
}
```

## 3. Authentication and users

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/auth/session` | Create authenticated session |
| DELETE | `/auth/session` | End session |
| GET | `/users/me` | Current user and role |

Authentication mechanism is a deployment decision. Never trust a role supplied by the client; derive it from the authenticated server-side identity.

## 4. Ingestion endpoints

### Submit walkie-talkie audio

`POST /inputs/audio`

Multipart fields:
- `file`: audio file
- `source_id`: optional registered source identifier
- `reported_at`: optional source timestamp
- `incident_hint`: optional operator-provided context

Response: `202 Accepted`

```json
{
  "input_id": "uuid",
  "processing_status": "queued",
  "correlation_id": "uuid"
}
```

### Submit transcript/manual radio report

`POST /inputs/reports`

```json
{
  "source": "walkie_talkie",
  "transcript": "Large crowd near the central bus stand.",
  "reported_at": "2026-11-19T10:00:00Z",
  "reported_by": "user-uuid"
}
```

### Register CCTV feed

`POST /inputs/video-feeds`

```json
{
  "source_type": "cctv",
  "label": "Camera 04",
  "stream_uri": "rtsp://configured-secret-reference",
  "location": {
    "latitude": 13.0827,
    "longitude": 80.2707
  }
}
```

Do not return stream credentials in API responses or frontend logs. Prefer a server-side secret reference over a raw URI in production.

### Submit public information

`POST /inputs/public-tips`

```json
{
  "text": "Possible congestion reported near the junction.",
  "reported_at": "2026-11-19T10:02:00Z",
  "location_text": "Near the central junction"
}
```

Treat public tips as unverified context, not confirmed facts.

## 5. Incident endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/incidents` | List incidents with filters |
| POST | `/incidents` | Create an incident from validated input |
| GET | `/incidents/{incident_id}` | Incident detail and source observations |
| PATCH | `/incidents/{incident_id}` | Update reviewable fields |
| POST | `/incidents/{incident_id}/classify` | Submit/confirm scenario classification |
| POST | `/incidents/{incident_id}/resolve-location` | Confirm or correct coordinates |

### Classification request

```json
{
  "scenario": "crowd",
  "operator_confirmed": true,
  "reason": "Radio report and CCTV context reviewed."
}
```

Allowed scenarios: `crowd`, `protest`, `crime_scene`.

The backend must validate scenario-specific policy. A client must not be able to enable face matching by sending a scenario string alone.

### Location correction request

```json
{
  "latitude": 13.0827,
  "longitude": 80.2707,
  "operator_confirmed": true,
  "reason": "Confirmed from the named landmark."
}
```

## 6. Observations and density

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/incidents/{incident_id}/observations` | List source observations |
| POST | `/incidents/{incident_id}/analysis/density` | Start or request density analysis |
| GET | `/incidents/{incident_id}/density` | Retrieve density estimates |

### Density estimate response

```json
{
  "incident_id": "uuid",
  "estimates": [
    {
      "source": "cctv",
      "people_count_estimate": 120,
      "density_level": "high",
      "confidence": 0.82,
      "observed_at": "2026-11-19T10:03:00Z",
      "model_name": "configured-crowd-model",
      "is_simulated": false
    },
    {
      "source": "cell_tower",
      "people_count_estimate": 110,
      "density_level": "high",
      "confidence": 0.6,
      "observed_at": "2026-11-19T10:03:00Z",
      "model_name": "demo-simulator",
      "is_simulated": true
    }
  ],
  "comparison_status": "close"
}
```

Counts and confidence values above are illustrative only. Do not hardcode them as actual model output.

## 7. Drone dispatch

### Create dispatch

`POST /incidents/{incident_id}/dispatches`

```json
{
  "mode": "simulation",
  "target": {
    "latitude": 13.0827,
    "longitude": 80.2707
  },
  "operator_confirmed": true
}
```

Response: `202 Accepted`

```json
{
  "dispatch_id": "uuid",
  "status": "queued",
  "mode": "simulation",
  "incident_id": "uuid"
}
```

The server must:
1. authenticate the operator;
2. verify dispatch permission;
3. verify that the incident location is resolved;
4. verify required operator confirmation;
5. create the dispatch record;
6. append an audit event;
7. start the simulation adapter.

A real-drone mode must remain unavailable unless a separately approved integration and operational authorisation are configured.

### Dispatch endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/dispatches/{dispatch_id}` | Dispatch status and mission details |
| POST | `/dispatches/{dispatch_id}/cancel` | Cancel a simulated mission |
| GET | `/incidents/{incident_id}/dispatches` | List incident dispatches |

## 8. Reports

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/incidents/{incident_id}/reports` | Generate scenario report |
| GET | `/incidents/{incident_id}/reports` | List reports |
| GET | `/reports/{report_id}` | Retrieve report |
| POST | `/reports/{report_id}/share` | Share with authorised field officers |

### Report response

```json
{
  "report_id": "uuid",
  "incident_id": "uuid",
  "scenario": "crowd",
  "summary": "Crowd density estimate is high near the reported location.",
  "findings": [],
  "density": {},
  "suggested_response": [],
  "limitations": [
    "Density is an estimate and requires field verification."
  ],
  "created_at": "2026-11-19T10:05:00Z"
}
```

## 9. Supervisor approval and P2 face matching

These endpoints are P2 and should not be enabled in the MVP.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/incidents/{incident_id}/approvals` | Request supervisor approval for a defined sensitive action |
| GET | `/approvals/{approval_id}` | Read approval status |
| POST | `/approvals/{approval_id}/decision` | Supervisor approves or rejects |
| POST | `/incidents/{incident_id}/face-match-jobs` | Start crime-scene-only authorised watchlist comparison |

Approval decision:

```json
{
  "decision": "approved",
  "reason": "Reviewed the stated purpose and authorised scope."
}
```

Face-match request must reference an approved request and authorised watchlist. The server must independently verify:
- incident scenario is `crime_scene`;
- approval is valid, current and for this exact action;
- requesting user is authorised;
- watchlist is authorised for the stated purpose;
- the job is within approved scope.

A match response, if this feature is lawfully enabled, must be presented as an unverified lead for human verification. Do not return a definitive identity assertion or trigger an enforcement action.

## 10. Audit endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/audit-events` | Search audit events, subject to role |
| GET | `/incidents/{incident_id}/audit-events` | Incident audit trail |

Audit records should include actor, action, target, timestamp, result, reason where applicable and correlation ID. Do not expose secrets or unnecessary biometric data in audit payloads.

## 11. WebSocket contract

Endpoint: `/api/v1/ws`

Client subscribes only to incidents and resources it is authorised to view.

Example event:

```json
{
  "event_id": "uuid",
  "event_type": "dispatch.status_changed",
  "occurred_at": "2026-11-19T10:04:00Z",
  "correlation_id": "uuid",
  "incident_id": "uuid",
  "payload": {
    "dispatch_id": "uuid",
    "status": "en_route"
  }
}
```

Recommended event types:
- `incident.created`
- `incident.updated`
- `incident.location_resolved`
- `density.updated`
- `dispatch.requested`
- `dispatch.status_changed`
- `drone.telemetry_updated`
- `report.created`
- `approval.requested`
- `approval.decided`

## 12. Status enums

- Incident: `received`, `processing`, `awaiting_review`, `ready_for_dispatch`, `dispatched`, `completed`, `failed`, `cancelled`.
- Processing: `queued`, `running`, `succeeded`, `failed`, `needs_review`.
- Dispatch: `queued`, `takeoff`, `en_route`, `on_station`, `returning`, `completed`, `failed`, `cancelled`.
- Approval: `pending`, `approved`, `rejected`, `expired`, `revoked`.

## 13. Validation and error codes

Use stable machine-readable codes, including:
- `UNAUTHENTICATED`
- `FORBIDDEN`
- `VALIDATION_ERROR`
- `LOCATION_UNRESOLVED`
- `LOCATION_AMBIGUOUS`
- `SOURCE_UNAVAILABLE`
- `ANALYSIS_FAILED`
- `DISPATCH_NOT_ALLOWED`
- `APPROVAL_REQUIRED`
- `APPROVAL_INVALID`
- `SCENARIO_NOT_ELIGIBLE`
- `IDEMPOTENCY_CONFLICT`
- `RESOURCE_NOT_FOUND`

Never return HTTP success for a dispatch, approval or audit operation that was not durably recorded.
