"""P0-01..P0-04, P0-07, extraction/geocoding units, location priority rule, orchestration metrics."""
import io

import pytest
from sqlalchemy import select

from app.core.config import get_settings
from app.infrastructure.database.models import AuditEvent, Incident, Input, Observation
from app.services.extraction import extract
from app.services.geospatial import circle_polygon, h3_cell, haversine_m, valid_wgs84
from app.services.geospatial.geocoder import FixtureGeocoder
from scenario_helpers import CENTRAL, confirm, obs, register_feed, run_audio, submit_audio


# ---- extraction + geocoder units -------------------------------------------------------------------------------

def test_extraction_contract_and_scenarios():
    c = extract("Large crowd gathering near the central bus stand, heavy congestion on the road.")
    assert set(c) == {"incident_type_candidate", "location_text", "locality_hint", "reported_time", "extraction_confidence", "needs_operator_review"}
    assert c["incident_type_candidate"] == "crowd" and c["location_text"] == "near the central bus stand" and not c["needs_operator_review"]
    assert extract("Protest march in progress near Town Hall, large group.")["incident_type_candidate"] == "protest"
    assert extract("Robbery reported outside the Riverside Park Gate, suspect left.")["incident_type_candidate"] == "crime_scene"
    vague = extract("Something is happening somewhere")
    assert vague["incident_type_candidate"] is None and vague["location_text"] is None and vague["needs_operator_review"]
    assert extract("")["needs_operator_review"] and extract(None)["extraction_confidence"] == 0.0


def test_extraction_has_no_identity_or_political_fields():
    out = extract("Protest by supporters of a party near Town Hall")
    assert not {"identity", "affiliation", "political_view", "intent"} & set(out)


def test_geocoder_unique_ambiguous_unknown(api):
    g = FixtureGeocoder(get_settings())
    ok = g.geocode("near the Central Bus Stand")
    assert ok.status == "resolved" and (ok.latitude, ok.longitude) == CENTRAL and ok.provider and ok.resolved_at
    amb = g.geocode("near Market Road")
    assert amb.status == "ambiguous" and len(amb.candidates) == 2 and amb.latitude is None
    assert g.geocode("Market Road", "north side").status == "resolved"  # hint narrows to exactly one candidate
    assert g.geocode("near Zephyr Quay").status == "unresolved" and g.geocode("").status == "unresolved"


# ---- P0-01 .. P0-04 ---------------------------------------------------------------------------------------------

def test_p0_01_valid_audio_transcript_and_extraction(api, db):
    inc = run_audio(api, "crowd_report")
    inp = db.get(Input, inc["input_id"])
    assert inp.transcript.startswith("Large crowd") and inp.processing_status == "succeeded"
    t = inp.provenance["transcription"]
    assert t["model_name"] == "mock-sidecar-speech" and t["is_simulated"] is True and t["status"] == "succeeded"
    cls = obs(inc, "classification")[0]
    assert cls["value"]["incident_type_candidate"] == "crowd" and cls["model_name"] == "rule-based-extractor-v1"
    assert cls["review_status"] == "unreviewed" and cls["confidence"] > 0.6
    assert inc["reported_location"] == "near the central bus stand"
    assert inc["status"] == "awaiting_review" and inc["scenario"] is None  # a proposal never sets the scenario


def test_p0_02_unclear_audio_needs_review_and_invents_nothing(api, db):
    inc = run_audio(api, "unclear")
    inp = db.get(Input, inc["input_id"])
    assert inp.processing_status == "needs_review" and inp.transcript is None
    assert inp.provenance["transcription"]["failure_reason"] == "no_speech_detected"
    assert inc["location"]["resolution_status"] == "unresolved" and inc["location"]["latitude"] is None
    assert inc["reported_location"] is None and not obs(inc, "location") and not obs(inc, "classification")
    m = api.call("GET", f"/incidents/{inc['id']}/metrics", "operator").json()
    assert m["failed_stages"] == ["transcription"] and m["inputs"][0]["processing_status"] == "needs_review"


def test_corrupt_or_unknown_audio_fails_closed(api, db):
    # 64 zero bytes behind a RIFF header: not a readable WAV
    data = b"RIFF" + (64).to_bytes(4, "little") + b"WAVE" + b"\0" * 64
    r = api.call("POST", "/inputs/audio", "operator", files={"file": ("x.wav", io.BytesIO(data), "audio/wav")})
    inp = db.get(Input, r.json()["input_id"])
    assert inp.processing_status == "needs_review" and inp.transcript is None
    assert inp.provenance["transcription"]["failure_reason"] == "corrupted_audio"


def test_audio_duration_limit(make_api, db):
    api = make_api(MAX_AUDIO_SECONDS="0")
    r = submit_audio(api, "crowd_report")
    from app.infrastructure.database.session import new_session

    s = new_session()
    try:
        assert s.get(Input, r.json()["input_id"]).provenance["transcription"]["failure_reason"] == "audio_duration_invalid"
    finally:
        s.close()


def test_whisper_backend_reports_model_unavailable(make_api):
    api = make_api(SPEECH_BACKEND="whisper")
    r = submit_audio(api, "crowd_report")
    from app.infrastructure.database.session import new_session

    s = new_session()
    try:
        inp = s.get(Input, r.json()["input_id"])
        assert inp.transcript is None and inp.processing_status in ("failed", "needs_review")
        assert inp.provenance["transcription"]["failure_reason"] in ("model_unavailable", "transcription_error", "no_speech_detected")
    finally:
        s.close()


def test_p0_03_unique_landmark_resolved_with_source(api):
    inc = run_audio(api, "crowd_report")
    loc = inc["location"]
    assert (loc["latitude"], loc["longitude"]) == CENTRAL and loc["resolution_status"] == "resolved" and loc["source"] == "walkie_talkie"
    assert inc["geometry"] == {"type": "Point", "coordinates": [CENTRAL[1], CENTRAL[0]]} and inc["h3_cell"] == h3_cell(*CENTRAL)
    value = obs(inc, "location")[0]["value"]
    assert value["provider"] == "fixture-gazetteer" and value["resolved_at"] and value["candidate_count"] == 1


def test_p0_04_ambiguous_location_not_dispatch_ready(api):
    inc = run_audio(api, "ambiguous_location")
    assert inc["location"]["resolution_status"] == "ambiguous" and inc["location"]["latitude"] is None and inc["geometry"] is None
    assert obs(inc, "location")[0]["value"]["candidate_count"] == 2
    r = api.call("POST", f"/incidents/{inc['id']}/dispatches", "operator", json={"mode": "simulation", "operator_confirmed": True,
                                                                              "target": {"latitude": 13.09, "longitude": 80.26}})
    assert r.status_code == 409 and r.json()["error"]["code"] == "LOCATION_AMBIGUOUS"
    # operator picks a coordinate -> operator_confirmed, reviewed, audited, dispatchable
    fix = api.call("POST", f"/incidents/{inc['id']}/resolve-location", "operator",
                   json={"latitude": 13.09, "longitude": 80.26, "operator_confirmed": True, "reason": "north end"})
    assert fix.json()["location"]["resolution_status"] == "operator_confirmed"
    assert api.call("POST", f"/incidents/{inc['id']}/dispatches", "operator", json={"mode": "simulation", "operator_confirmed": True}).status_code == 202


def test_unknown_place_is_unresolved_never_guessed(api):
    inc = run_audio(api, "unknown_place")
    assert inc["location"]["resolution_status"] == "unresolved" and inc["location"]["latitude"] is None
    assert obs(inc, "location")[0]["value"]["candidates"] == []


@pytest.mark.parametrize("name,expected", [("crowd_report", "crowd"), ("protest_report", "protest"), ("crime_scene_report", "crime_scene")])
def test_p0_07_classification_proposed_and_reviewable(api, db, name, expected):
    inc = run_audio(api, name)
    cls = obs(inc, "classification")[0]
    assert cls["value"]["proposed_scenario"] == expected and inc["scenario"] is None
    confirm(api, inc["id"], expected)
    after = api.call("GET", f"/incidents/{inc['id']}", "operator").json()
    assert after["scenario"] == expected and obs(after, "classification")[0]["review_status"] == "accepted"


def test_classification_correction_marks_proposal_corrected(api):
    inc = run_audio(api, "crowd_report")
    confirm(api, inc["id"], "protest")
    after = api.call("GET", f"/incidents/{inc['id']}", "operator").json()
    assert obs(after, "classification")[0]["review_status"] == "corrected"


def test_classification_proposed_event_and_location_event(api, monkeypatch):
    from app.core import events

    seen = []
    monkeypatch.setattr(events.bus, "publish", lambda e: seen.append(e["event_type"]))
    run_audio(api, "crowd_report")
    assert {"incident.created", "incident.location_resolved", "incident.classification_proposed", "incident.updated"} <= set(seen)


# ---- manual transcript / report input --------------------------------------------------------------------------

def test_manual_transcript_after_unclear_audio(api):
    inc = run_audio(api, "unclear")
    r = api.call("POST", f"/incidents/{inc['id']}/transcript", "operator", json={"transcript": "Crowd near the central bus stand."})
    assert r.status_code == 202
    after = api.call("GET", f"/incidents/{inc['id']}", "operator").json()
    assert after["location"]["resolution_status"] == "resolved" and obs(after, "classification")[0]["value"]["proposed_scenario"] == "crowd"
    assert api.call("POST", f"/incidents/{inc['id']}/transcript", "field_officer", json={"transcript": "x"}).status_code == 403


def test_report_input_creates_incident(api):
    r = api.call("POST", "/inputs/reports", "operator", json={"source": "walkie_talkie", "transcript": "Protest march near Town Hall, crowd building."})
    assert r.status_code == 202 and r.json()["incident_id"]
    inc = api.call("GET", f"/incidents/{r.json()['incident_id']}", "operator").json()
    assert inc["location"]["resolution_status"] == "resolved" and obs(inc, "classification")[0]["value"]["proposed_scenario"] == "protest"
    status = api.call("GET", f"/inputs/{r.json()['input_id']}", "operator").json()
    assert status["processing_status"] == "succeeded" and "storage_ref" not in status


# ---- geospatial ranges / priority rule / camera ----------------------------------------------------------------

def test_geo_validation_helpers():
    assert valid_wgs84(90, 180) and valid_wgs84(-90, -180)
    assert not valid_wgs84(90.1, 0) and not valid_wgs84(0, 180.1) and not valid_wgs84(float("nan"), 0) and not valid_wgs84(None, 0)


def test_geojson_order_and_h3_resolution(make_api):
    ring = circle_polygon(13.0, 80.0, 100)
    assert ring[0] == ring[-1] and all(78 < p[0] < 82 and 12 < p[1] < 14 for p in ring)  # [lon, lat]
    assert abs(haversine_m(13.0, 80.0, ring[0][1], ring[0][0]) - 100) < 2
    api = make_api(H3_RESOLUTION="7")
    inc = api.resolved_incident()
    import h3

    assert h3.get_resolution(inc["h3_cell"]) == 7 and inc["h3_cell"] == h3_cell(13.0827, 80.2707, 7)


def test_unresolved_location_not_plotted(api):
    inc = api.incident(location_status="unresolved")
    assert inc["geometry"] is None and inc["location"]["latitude"] is None and inc["h3_cell"] is None


def test_public_tip_never_overwrites_higher_priority_location(api, db):
    inc = run_audio(api, "crowd_report")
    tip = api.call("POST", "/inputs/public-tips", "operator", json={"text": "Crowd near the town hall", "location_text": "near Town Hall",
                                                                      "incident_id": inc["id"]})
    assert tip.status_code == 202
    after = api.call("GET", f"/incidents/{inc['id']}", "operator").json()
    assert (after["location"]["latitude"], after["location"]["longitude"]) == CENTRAL and after["location"]["source"] == "walkie_talkie"
    conflicts = obs(after, "location_conflict")
    assert conflicts and conflicts[0]["value"]["needs_review"] is True and conflicts[0]["source"] == "public_info"
    assert len(obs(after, "location")) == 2  # every observation is kept
    assert after["reported_location"] == "near the central bus stand"


def test_public_tip_alone_does_not_create_dispatch_location(api):
    inc = api.incident(location_status="unresolved")
    api.call("POST", "/inputs/public-tips", "operator", json={"text": "Crowd", "location_text": "near Town Hall", "incident_id": inc["id"]})
    after = api.call("GET", f"/incidents/{inc['id']}", "operator").json()
    assert after["location"]["resolution_status"] == "unresolved" and after["location"]["latitude"] is None
    assert obs(after, "location")[0]["value"]["apply_reason"] == "public_info_requires_review"


def test_operator_confirmed_location_survives_later_reports(api):
    inc = run_audio(api, "ambiguous_location")
    api.call("POST", f"/incidents/{inc['id']}/resolve-location", "operator", json={"latitude": 13.03, "longitude": 80.22, "operator_confirmed": True})
    api.call("POST", f"/incidents/{inc['id']}/transcript", "operator", json={"transcript": "Crowd near Town Hall."})
    after = api.call("GET", f"/incidents/{inc['id']}", "operator").json()
    assert after["location"]["resolution_status"] == "operator_confirmed" and after["location"]["latitude"] == 13.03
    assert obs(after, "location_conflict")


def test_camera_location_only_used_when_verified(api, db):
    unverified = register_feed(api, "crowd.avi", location={"latitude": 13.5, "longitude": 80.5})
    verified = register_feed(api, "crowd.avi", location={"latitude": 13.5, "longitude": 80.5}, location_verified=True)
    inc = api.incident(location_status="unresolved")
    for feed_id, expect_cell in ((unverified, False), (verified, True)):
        r = api.call("POST", f"/incidents/{inc['id']}/analysis/density", "operator", json={"input_id": feed_id})
        assert r.status_code == 202
    est = {e["input_id"]: e for e in api.call("GET", f"/incidents/{inc['id']}/density", "operator").json()["estimates"]}
    assert est[unverified]["h3_cell"] is None and est[verified]["h3_cell"] == h3_cell(13.5, 80.5)
    after = api.call("GET", f"/incidents/{inc['id']}", "operator").json()
    assert after["location"]["latitude"] is None  # a camera position never becomes the incident location


# ---- metrics / orchestration -----------------------------------------------------------------------------------

def test_metrics_stage_timestamps_and_durations(api):
    feed = register_feed(api, "crowd.avi")
    inc = run_audio(api, "crowd_report", video_feed_id=feed)
    m = api.call("GET", f"/incidents/{inc['id']}/metrics", "operator").json()
    stages = m["inputs"][0]["stages"]
    for key in ("input_accepted", "transcription_done", "extraction_done", "location_done", "density_done"):
        assert key in stages, key
    assert m["failed_stages"] == [] and m["inputs"][0]["durations_s"]["transcript_extraction"] is not None
    assert m["total_input_to_dispatch_s"] is None  # nothing dispatched yet
    d = api.call("POST", f"/incidents/{inc['id']}/dispatches", "operator", json={"mode": "simulation", "operator_confirmed": True})
    assert d.status_code == 202
    m2 = api.call("GET", f"/incidents/{inc['id']}/metrics", "operator").json()
    assert m2["total_input_to_dispatch_s"] is not None and m2["total_input_to_dispatch_s"] >= 0


def test_failed_density_stage_is_visible_not_omitted(api):
    feed = register_feed(api, "missing_clip.avi")  # accepted path, file does not exist
    inc = run_audio(api, "crowd_report", video_feed_id=feed)
    m = api.call("GET", f"/incidents/{inc['id']}/metrics", "operator").json()
    assert m["failed_stages"] == ["density"] and m["inputs"][0]["processing_status"] == "needs_review"
    assert "density_done" not in m["inputs"][0]["stages"]


def test_pipeline_crash_marks_input_failed(api, db, monkeypatch):
    import app.services.ingestion.pipeline as pl

    monkeypatch.setattr(pl, "extract", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("boom")))
    inc = run_audio(api, "crowd_report")
    inp = db.get(Input, inc["input_id"])
    db.refresh(inp)
    assert inp.processing_status == "failed" and inp.provenance["stage_status"]["pipeline"]["status"] == "failed"
    assert "boom" not in str(inp.provenance)
    assert db.scalar(select(AuditEvent).where(AuditEvent.action == "input.pipeline", AuditEvent.result == "failure", AuditEvent.incident_id == inc["id"]))


def test_threaded_worker_processes_input_off_request_thread(make_api):
    from app.infrastructure.database.session import new_session
    from app.workers import runner

    api = make_api(WORKERS_INLINE="false")
    r = submit_audio(api, "crowd_report")
    assert r.status_code == 202 and r.json()["processing_status"] == "queued"
    assert runner.drain(30)
    s = new_session()
    try:
        assert s.get(Input, r.json()["input_id"]).processing_status == "succeeded"
    finally:
        s.close()
