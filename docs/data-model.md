# Data Model and Database Schema

## 1. Database choice

Use PostgreSQL with PostGIS for incident coordinates, spatial queries and geospatial layers. Store H3 cell identifiers as indexed attributes for aggregation. The schema below is a proposed minimum viable relational model.

Use UUID primary keys, UTC timestamps and migrations. Add indexes based on actual query patterns.

## 2. Entity relationships

```mermaid
erDiagram
    USERS ||--o{ INCIDENTS : creates_or_reviews
    INCIDENTS ||--o{ INPUTS : has
    INCIDENTS ||--o{ OBSERVATIONS : has
    INCIDENTS ||--o{ DENSITY_ESTIMATES : has
    INCIDENTS ||--o{ DISPATCHES : has
    DISPATCHES ||--o{ TELEMETRY_POINTS : emits
    INCIDENTS ||--o{ REPORTS : produces
    INCIDENTS ||--o{ APPROVALS : requests
    APPROVALS ||--o{ FACE_MATCH_JOBS : authorises
    INCIDENTS ||--o{ AUDIT_EVENTS : records
    USERS ||--o{ AUDIT_EVENTS : performs
```

## 3. Core tables

### `users`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | User ID |
| `external_subject` | TEXT UNIQUE | Identity-provider subject |
| `display_name` | TEXT | Display name |
| `role` | TEXT | `operator`, `field_officer`, `supervisor`, `admin` |
| `is_active` | BOOLEAN | Account enabled |
| `created_at` | TIMESTAMPTZ | Creation time |

Role is assigned by trusted administration, never by client input.

### `incidents`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | Incident ID |
| `scenario` | TEXT | `crowd`, `protest`, `crime_scene`, nullable until classified |
| `status` | TEXT | Workflow state |
| `reported_location_text` | TEXT | Original reported place |
| `location` | GEOGRAPHY(POINT, 4326) | Resolved coordinate |
| `location_status` | TEXT | `unresolved`, `ambiguous`, `resolved`, `operator_confirmed` |
| `location_source_input_id` | UUID FK | Input used for selected location |
| `created_by` | UUID FK users | Creator |
| `created_at` | TIMESTAMPTZ | Created |
| `updated_at` | TIMESTAMPTZ | Updated |

### `inputs`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | Input ID |
| `incident_id` | UUID FK | Nullable before incident association |
| `source_type` | TEXT | `walkie_talkie`, `cctv`, `public_info`, `cell_tower`, `drone_feed` |
| `source_priority` | SMALLINT | PRD priority where applicable |
| `storage_ref` | TEXT | Protected media/object reference |
| `transcript` | TEXT | Transcript if applicable |
| `reported_text` | TEXT | Submitted text |
| `reported_at` | TIMESTAMPTZ | Source-reported time |
| `received_at` | TIMESTAMPTZ | Platform receipt time |
| `processing_status` | TEXT | Processing state |
| `provenance` | JSONB | Source metadata; exclude secrets |

### `observations`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | Observation ID |
| `incident_id` | UUID FK | Incident |
| `input_id` | UUID FK | Source input |
| `observation_type` | TEXT | `location`, `classification`, `crowd_context`, `scene_detail`, etc. |
| `value` | JSONB | Structured observation |
| `confidence` | REAL | Nullable, bounded 0..1 |
| `observed_at` | TIMESTAMPTZ | Observation time |
| `model_name` | TEXT | Model/rule source, if applicable |
| `is_simulated` | BOOLEAN | Explicit simulation marker |
| `review_status` | TEXT | `unreviewed`, `accepted`, `rejected`, `corrected` |
| `reviewed_by` | UUID FK users | Reviewer |
| `reviewed_at` | TIMESTAMPTZ | Review time |

### `density_estimates`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | Estimate ID |
| `incident_id` | UUID FK | Incident |
| `input_id` | UUID FK | CCTV, drone or cell-tower input |
| `source_type` | TEXT | `cctv`, `drone_feed`, `cell_tower` |
| `people_count_estimate` | INTEGER | Nullable estimate |
| `density_level` | TEXT | Configured band, e.g. `low`, `medium`, `high` |
| `confidence` | REAL | Nullable, bounded 0..1 |
| `h3_cell` | TEXT | H3 cell identifier, nullable |
| `observed_at` | TIMESTAMPTZ | Observation time |
| `model_name` | TEXT | Model/version |
| `is_simulated` | BOOLEAN | Must be true for demo cell-tower data |

### `dispatches`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | Dispatch ID |
| `incident_id` | UUID FK | Incident |
| `requested_by` | UUID FK users | Operator |
| `mode` | TEXT | `simulation` or approved real adapter |
| `status` | TEXT | Dispatch state |
| `target` | GEOGRAPHY(POINT, 4326) | Destination |
| `operator_confirmed_at` | TIMESTAMPTZ | Confirmation time |
| `started_at` | TIMESTAMPTZ | Start |
| `completed_at` | TIMESTAMPTZ | Completion |
| `failure_reason` | TEXT | Nullable |

### `telemetry_points`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | Telemetry ID |
| `dispatch_id` | UUID FK | Mission |
| `location` | GEOGRAPHY(POINT, 4326) | Position |
| `altitude_m` | REAL | Simulated or sourced altitude |
| `speed_mps` | REAL | Nullable |
| `heading_deg` | REAL | Nullable |
| `status` | TEXT | Mission state |
| `recorded_at` | TIMESTAMPTZ | Timestamp |
| `is_simulated` | BOOLEAN | Distinguish simulated telemetry |

### `reports`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | Report ID |
| `incident_id` | UUID FK | Incident |
| `scenario` | TEXT | Scenario at report generation |
| `summary` | TEXT | Human-readable summary |
| `findings` | JSONB | Evidence-linked findings |
| `suggested_response` | JSONB | Suggestions, not commands |
| `limitations` | JSONB | Uncertainty and missing evidence |
| `created_by` | UUID FK users | System/service actor or user |
| `created_at` | TIMESTAMPTZ | Created |

### `approvals`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | Approval ID |
| `incident_id` | UUID FK | Incident |
| `action_type` | TEXT | Exact sensitive action requested |
| `requested_by` | UUID FK users | Requester |
| `decided_by` | UUID FK users | Supervisor |
| `status` | TEXT | `pending`, `approved`, `rejected`, `expired`, `revoked` |
| `reason` | TEXT | Decision reason |
| `created_at` | TIMESTAMPTZ | Request time |
| `decided_at` | TIMESTAMPTZ | Decision time |
| `expires_at` | TIMESTAMPTZ | Approval expiry |

### `face_match_jobs` (P2 only)

Create this table only if the feature is authorised and enabled.

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | Job ID |
| `incident_id` | UUID FK | Must be `crime_scene` |
| `approval_id` | UUID FK approvals | Required approved action |
| `watchlist_reference` | TEXT | Protected authorised-list reference |
| `status` | TEXT | Job state |
| `result_reference` | TEXT | Protected result reference; avoid storing raw biometric templates here |
| `created_at` | TIMESTAMPTZ | Created |
| `completed_at` | TIMESTAMPTZ | Completed |

Do not store face embeddings or watchlist images in general-purpose incident JSON. Define separate access controls, encryption and retention before enabling this feature.

### `audit_events`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | Event ID |
| `actor_user_id` | UUID FK users | Nullable for system actor |
| `incident_id` | UUID FK | Nullable for global event |
| `action` | TEXT | Action name |
| `target_type` | TEXT | Entity type |
| `target_id` | UUID | Entity ID |
| `result` | TEXT | `success`, `denied`, `failure` |
| `reason` | TEXT | Nullable reason |
| `correlation_id` | UUID | Request/workflow correlation |
| `metadata` | JSONB | Minimal non-sensitive metadata |
| `created_at` | TIMESTAMPTZ | Event time |

Application permissions should prevent ordinary users from updating or deleting audit rows. For stronger tamper evidence, add hash chaining or export to a separately controlled append-only store.

## 4. Suggested SQL extensions and indexes

```sql
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE INDEX incidents_location_gix
  ON incidents USING GIST (location);

CREATE INDEX incidents_status_created_idx
  ON incidents (status, created_at DESC);

CREATE INDEX inputs_incident_received_idx
  ON inputs (incident_id, received_at DESC);

CREATE INDEX density_incident_observed_idx
  ON density_estimates (incident_id, observed_at DESC);

CREATE INDEX telemetry_dispatch_recorded_idx
  ON telemetry_points (dispatch_id, recorded_at);

CREATE INDEX audit_incident_created_idx
  ON audit_events (incident_id, created_at DESC);
```

Apply migrations through a migration tool. Validate enum values and confidence ranges in the database as well as the API.

## 5. Geospatial conventions

- Store longitude/latitude in WGS84.
- GeoJSON coordinate order is `[longitude, latitude]`.
- Use PostGIS for spatial storage and queries.
- Use H3 for aggregation and heatmap grouping; record the H3 resolution used.
- Do not display an unresolved place as a precise pin.
- Keep reported place text separate from resolved coordinates and record who confirmed a correction.

## 6. Retention and deletion

The PRD leaves retention periods undecided. Do not invent a duration. Before real deployment, define retention for:
- original audio;
- CCTV and drone footage;
- transcripts;
- density observations;
- incident reports;
- approvals and audit records;
- any P2 biometric/watchlist data.

Implement configurable retention only after an authorised policy is approved. Preserve legally required audit records according to that policy.
