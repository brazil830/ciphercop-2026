# Speech, Geospatial and Video Intelligence Pipeline

## 1. Purpose

Specify the processing stages behind FR1–FR7 and the density portion of FR8/FR9. Every output is an estimate or extracted observation that must retain source provenance and uncertainty.

## 2. Walkie-talkie audio pipeline

```mermaid
flowchart TD
    A[Audio received] --> B[Validate format and size]
    B --> C[Speech-to-text: Whisper]
    C --> D[Transcript]
    D --> E[Extract incident type and location]
    E --> F{Location sufficiently clear?}
    F -->|Yes| G[Geocode candidate]
    F -->|No| H[Operator review]
    G --> I{Unique and plausible result?}
    I -->|Yes| J[Save coordinate and provenance]
    I -->|No| H
    H --> J
```

### Processing steps

1. Validate file type, duration and size.
2. Store the source file in protected media storage and record its reference.
3. Transcribe with Whisper.
4. Preserve the transcript and transcription metadata.
5. Extract:
   - incident type candidate;
   - reported place/landmark;
   - optional locality or direction;
   - reported time;
   - relevant factual context.
6. Geocode the place reference.
7. If multiple candidates or low confidence exist, request operator selection.
8. Store original text, extracted value, candidate coordinate, source and reviewer decision.

### Extraction contract

```json
{
  "incident_type_candidate": "crowd",
  "location_text": "near the central bus stand",
  "locality_hint": null,
  "reported_time": null,
  "extraction_confidence": 0.84,
  "needs_operator_review": false
}
```

Illustrative only. Extraction confidence must not be confused with geocoding accuracy.

### Failure cases

- No speech detected.
- Multiple speakers or overlapping radio traffic.
- Place name is misspelled or locally ambiguous.
- Transcript contains an uncertain incident type.
- Audio is corrupted or unsupported.

Do not guess a coordinate to keep the workflow moving. Mark the field unresolved and request review.

## 3. Geospatial resolution

Inputs may provide a landmark, address, coordinates or a known camera location.

Resolution rules:
- Coordinates must be valid WGS84 values.
- Named places must resolve to a candidate with provenance.
- Camera location may be used only when its configured location is verified.
- Public tips must not overwrite a higher-priority police-reported location without review.
- Keep the original reported text and selected coordinate.
- Record geocoder/provider and resolution timestamp.

MapLibre renders the map. PostGIS stores/query coordinates. H3 groups density observations into cells.

## 4. CCTV and drone video pipeline

```mermaid
flowchart TD
    A[Video source] --> B[OpenCV capture]
    B --> C[Frame sampling and quality checks]
    C --> D[Person detection]
    D --> E[Counting / crowd density model]
    E --> F[Temporal smoothing and plausibility checks]
    F --> G[Density estimate with timestamp and confidence]
    G --> H[Store observation and publish map update]
```

### Processing stages

1. Open a configured RTSP stream, webcam or approved recorded file.
2. Verify that frames are arriving and timestamps are available.
3. Sample frames at a configured rate; do not process every frame by default.
4. Apply person detection with the configured YOLO model.
5. Use a crowd-counting model where required for dense scenes.
6. Apply temporal smoothing to reduce frame-to-frame fluctuation.
7. Store the estimate, source, model/version, frame time and confidence.
8. Publish a density update to the dashboard.

### Important limitations

- A detection count is not necessarily a reliable count of people in a dense or occluded scene.
- Camera angle, lighting, resolution, compression and occlusion affect estimates.
- Avoid converting raw detection count directly into a claim of exact crowd size.
- Display an estimate/range or density band where model validation supports it.
- Include `is_simulated` for generated demo data.
- A model must not infer identity, political affiliation, intent or criminality from crowd/protest footage.

## 5. Density estimation and comparison

Sources:
- CCTV estimate: P0.
- Drone-feed estimate: P0 as part of FR7.
- Cell-tower estimate: P1 and simulated for the demo.

Store independent source estimates. Compare values only when their time windows and geographic coverage are sufficiently aligned.

Example comparison states:
- `close`
- `material_difference`
- `not_comparable`
- `one_source_only`

The PRD states that the higher-priority source wins when sources disagree. Preserve the lower-priority estimate and show the disagreement; do not silently delete it.

## 6. Incident classification

Propose one of:
- `crowd`
- `protest`
- `crime_scene`

Classification can use the walkie-talkie report and supporting context, but the result must be reviewable by the control-room operator. Do not classify people or groups based on protected traits or political viewpoint. A protest classification must not enable face recognition.

## 7. Drone simulation pipeline

The simulation adapter should:
1. accept an authorised dispatch request;
2. validate destination coordinates;
3. create a mission ID;
4. generate a deterministic or seeded route for reproducible demos;
5. emit telemetry/status events;
6. associate an available recorded/simulated aerial feed;
7. transition to completed or failed;
8. write audit events.

The UI must label simulated status, telemetry and footage clearly. A simulated route does not establish that an actual aircraft has flown.

## 8. Scenario report generation

### Crowd report

Include:
- incident location and resolution status;
- source timeline;
- crowd-density estimate and time;
- drone mission status;
- observed conditions;
- limitations and suggested response for operator consideration.

### Protest report

Include:
- incident location;
- protest-related information supported by the input sources;
- density estimate;
- drone mission status;
- limitations and suggested response.

Do not identify individuals or infer political beliefs, affiliations or intent.

### Crime-scene report

Include:
- incident location;
- proposed perimeter geometry and its source;
- scene observations supported by video/input;
- drone mission status;
- concise information for authorised field officers;
- limitations and unresolved details.

Any perimeter is a suggested map annotation for officer review, not an autonomous cordon or instruction to restrict movement.

## 9. Model operations

For every model-backed result, record:
- model name and version;
- inference timestamp;
- input reference;
- confidence/quality information where available;
- simulated/real flag;
- processing status;
- operator review state.

Before demo use, test representative video conditions. Do not claim a model is accurate merely because it runs successfully.
