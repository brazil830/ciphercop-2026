"""End-to-end scenarios (docs/testing.md section 9) through the REST API with fixtures only, plus the demo
performance record (section 10)."""
import json
import sys
import time

import cv2
import pytest
from sqlalchemy import select

from app.infrastructure.database.models import AuditEvent, FaceMatchJob, Input
from app.infrastructure.database.session import new_session
from scenario_helpers import CENTRAL, confirm, dispatch, obs, register_feed, run_audio, table_count


def wait_dispatch(api, did, want="completed", timeout=20):
    end = time.time() + timeout
    while time.time() < end:
        d = api.call("GET", f"/dispatches/{did}", "operator").json()
        if d["status"] == want:
            return d
        time.sleep(0.05)
    raise AssertionError(f"dispatch never reached {want}: {d}")


def test_crowd_end_to_end(api, db):
    feed = register_feed(api, "crowd.avi", location={"latitude": 13.0827, "longitude": 80.2707}, location_verified=True)
    inc = run_audio(api, "crowd_report", video_feed_id=feed)
    # 2. transcript + extracted location
    inp = db.get(Input, inc["input_id"])
    assert "central bus stand" in inp.transcript.lower() and inc["reported_location"] == "near the central bus stand"
    # 3. coordinates resolved and displayed
    assert (inc["location"]["latitude"], inc["location"]["longitude"]) == CENTRAL and inc["geometry"]["coordinates"] == [CENTRAL[1], CENTRAL[0]]
    # 4. density estimate generated
    dens = api.call("GET", f"/incidents/{inc['id']}/density", "operator").json()
    assert dens["estimates"][0]["density_level"] == "high" and dens["estimates"][0]["source"] == "cctv"
    # 5. confirm classification
    assert confirm(api, inc["id"], "crowd")["scenario"] == "crowd"
    # 6. operator initiates simulated dispatch
    d = dispatch(api, inc["id"], key="crowd-e2e").json()
    # 7. drone status and feed appear
    done = wait_dispatch(api, d["dispatch_id"])
    assert done["is_simulated"] is True
    after = api.call("GET", f"/incidents/{inc['id']}/density", "operator").json()
    assert {e["source"] for e in after["estimates"]} == {"cctv", "drone_feed"}
    # 8. report
    rep = api.call("POST", f"/incidents/{inc['id']}/reports", "operator", json={}).json()
    assert rep["scenario"] == "crowd" and rep["limitations"] and rep["findings"]
    # 9. audit event for dispatch
    s = new_session()
    try:
        assert s.scalar(select(AuditEvent).where(AuditEvent.action == "dispatch.requested", AuditEvent.incident_id == inc["id"],
                                                 AuditEvent.result == "success", AuditEvent.target_id == d["dispatch_id"]))
    finally:
        s.close()


def test_protest_end_to_end_no_face_recognition(make_api, monkeypatch):
    api = make_api(FACE_MATCH_ENABLED="true", AUTHORISED_WATCHLISTS="wl-test")  # even with the P2 flag on, protest must never match
    spy = []
    for name in ("CascadeClassifier", "FaceDetectorYN_create", "FaceRecognizerSF_create"):  # any OpenCV face entry point
        monkeypatch.setattr(cv2, name, lambda *a, _n=name, **k: spy.append(_n), raising=False)
    created = []
    real_init = FaceMatchJob.__init__
    monkeypatch.setattr(FaceMatchJob, "__init__", lambda self, *a, **k: (created.append(1), real_init(self, *a, **k))[1])

    feed = register_feed(api, "protest.avi")
    inc = run_audio(api, "protest_report", video_feed_id=feed)
    assert inc["location"]["resolution_status"] == "resolved" and obs(inc, "classification")[0]["value"]["proposed_scenario"] == "protest"
    assert confirm(api, inc["id"], "protest")["scenario"] == "protest"
    assert api.call("GET", f"/incidents/{inc['id']}/density", "operator").json()["estimates"][0]["density_level"] == "medium"
    d = dispatch(api, inc["id"]).json()
    assert wait_dispatch(api, d["dispatch_id"])["status"] == "completed"
    rep = api.call("POST", f"/incidents/{inc['id']}/reports", "operator", json={}).json()
    assert rep["scenario"] == "protest" and rep["limitations"]
    # face-recognition job count is zero and nothing face-related ran
    assert table_count(FaceMatchJob) == 0 and created == [] and spy == []
    assert not {"face_recognition", "deepface", "insightface"} & set(sys.modules)
    assert api.call("POST", f"/incidents/{inc['id']}/face-match-jobs", "operator",
                    json={"approval_id": "x" * 8, "watchlist_reference": "wl-test"}).json()["error"]["code"] == "SCENARIO_NOT_ELIGIBLE"


def test_crime_scene_end_to_end_with_officer_access(api):
    feed = register_feed(api, "crime_scene.avi")
    inc = run_audio(api, "crime_scene_report", video_feed_id=feed)
    assert inc["location"]["resolution_status"] == "resolved" and inc["location"]["latitude"] == 13.0674
    assert confirm(api, inc["id"], "crime_scene")["scenario"] == "crime_scene"
    d = dispatch(api, inc["id"]).json()
    assert wait_dispatch(api, d["dispatch_id"])["status"] == "completed"
    rep = api.call("POST", f"/incidents/{inc['id']}/reports", "operator", json={}).json()
    assert rep["annotations"] and rep["annotations"][0]["properties"]["for_officer_review"] is True
    # officer access only after sharing
    assert api.call("GET", f"/reports/{rep['report_id']}", "field_officer").status_code == 404
    assert api.call("POST", f"/reports/{rep['report_id']}/share", "supervisor", json={"shared_with": ["field_officer"]}).status_code == 200
    got = api.call("GET", f"/reports/{rep['report_id']}", "field_officer")
    assert got.status_code == 200 and got.json()["limitations"] and got.json()["annotations"]
    # P2 face matching remains unavailable (flag off => route not mounted)
    assert api.call("POST", f"/incidents/{inc['id']}/face-match-jobs", "operator", json={"approval_id": "x", "watchlist_reference": "w"}).status_code == 404


def test_release_gate_ambiguous_location_cannot_dispatch_until_corrected(api):
    inc = run_audio(api, "ambiguous_location")
    assert dispatch(api, inc["id"]).json()["error"]["code"] == "LOCATION_AMBIGUOUS"
    assert table_count(__import__("app.infrastructure.database.models", fromlist=["Dispatch"]).Dispatch) == 0


# ---- performance record (docs/testing.md section 10) -----------------------------------------------------------

def test_input_to_dispatch_duration_is_measured_and_recorded(api, tmp_path):
    runs = []
    for label, clip in (("healthy_feed", "crowd.avi"), ("failed_feed", "disconnected.avi")):  # failed runs are recorded, not omitted
        feed = register_feed(api, clip)
        t0 = time.perf_counter()
        inc = run_audio(api, "crowd_report", video_feed_id=feed)
        d = dispatch(api, inc["id"])
        wall = time.perf_counter() - t0
        assert d.status_code == 202
        m = api.call("GET", f"/incidents/{inc['id']}/metrics", "operator").json()
        runs.append({"run": label, "wall_s": round(wall, 3), "recorded_total_s": m["total_input_to_dispatch_s"], "failed_stages": m["failed_stages"],
                     "stages": m["inputs"][0]["stages"], "status": m["inputs"][0]["processing_status"],
                     "config": {"speech": "mock-sidecar-speech", "density": "fixture-blob-counter-v1", "geocoder": "fixture-gazetteer"}})
    healthy, failed = runs
    assert healthy["recorded_total_s"] is not None and 0 <= healthy["recorded_total_s"] < 60 and healthy["failed_stages"] == []
    assert failed["recorded_total_s"] is not None and failed["failed_stages"] == ["density"] and failed["status"] == "needs_review"
    for key in ("input_accepted", "extraction_done", "location_done", "dispatch_created"):
        assert key in healthy["stages"]
    (tmp_path / "performance.json").write_text(json.dumps(runs, indent=2))
    print("PERF", json.dumps([{k: r[k] for k in ("run", "wall_s", "recorded_total_s", "failed_stages")} for r in runs]))
