"""P0-05, P0-06, P1-01, P1-02 and video/model tests against the synthetic fixtures."""
import json
from datetime import timedelta

import cv2
import numpy as np
import pytest
from sqlalchemy import func, select

from app.core.config import get_settings
from app.infrastructure.database.models import DensityEstimate
from app.infrastructure.database.session import new_session
from app.infrastructure.model_adapters.density import FixtureDensityModel, density_level, smooth_counts
from app.services.video import FeedUnavailable, sample_frames
from scenario_helpers import FIX, register_feed, run_audio


def density(api, inc_id, role="operator"):
    return api.call("GET", f"/incidents/{inc_id}/density", role).json()


def analyse(api, inc_id, **body):
    r = api.call("POST", f"/incidents/{inc_id}/analysis/density", "operator", json=body)
    assert r.status_code == 202, r.text
    return r


def estimate_count(model=DensityEstimate) -> int:
    s = new_session()
    try:
        return s.scalar(select(func.count()).select_from(model))
    finally:
        s.close()


# ---- video/model units -----------------------------------------------------------------------------------------

def test_density_bands_match_labelled_frames(api):
    labelled = json.loads((FIX / "labelled_frames.json").read_text())["frames"]
    model = FixtureDensityModel(get_settings())
    assert labelled
    for item in labelled:
        cap = cv2.VideoCapture(str(FIX / item["file"]))
        cap.set(cv2.CAP_PROP_POS_FRAMES, item["frame_index"])
        ok, frame = cap.read()
        cap.release()
        assert ok
        counted = model.count_frame(frame)
        assert abs(counted - item["true_count"]) <= 1, item  # count error recorded, not assumed zero
        assert density_level(counted, get_settings()) == item["density_band"], item


def test_band_thresholds_and_smoothing():
    s = get_settings()
    assert density_level(0, s) == "low" and density_level(s.density_medium_min, s) == "medium" and density_level(s.density_high_min, s) == "high"
    assert smooth_counts([10, 50, 12, 11, 13], 5) == 12  # median damps the outlier frame


def test_empty_scene_is_zero_not_error(api):
    res = FixtureDensityModel(get_settings()).estimate(sample_frames("empty_scene.avi", get_settings()).frames)
    assert res.count == 0 and res.level == "low" and res.is_simulated and res.model_name


def test_sampling_and_quality(api):
    s = get_settings()
    out = sample_frames("crowd.avi", s)
    assert 0 < len(out.frames) <= s.video_max_frames and out.frames_read >= len(out.frames) and out.width >= 64


@pytest.mark.parametrize("ref,reason", [("nope.avi", "file_not_found"), ("../backend/pyproject.toml", "file_not_found"),
                                        ("rtsp://evil.example/x", "host_not_allowlisted"), ("secretref://unset-ref", "secret_reference_not_configured")])
def test_unavailable_sources(api, ref, reason):
    with pytest.raises(FeedUnavailable) as e:
        sample_frames(ref, get_settings())
    assert e.value.reason == reason


def test_camera_interruption_yields_no_estimate(api, monkeypatch):
    class Dead:
        def isOpened(self):
            return True

        def read(self):
            return False, None

        def release(self):
            pass

    monkeypatch.setattr("app.services.video._open", lambda ref, settings: Dead())
    inc = api.resolved_incident()
    feed = register_feed(api, "crowd.avi")
    analyse(api, inc["id"], input_id=feed)
    d = density(api, inc["id"])
    assert d["estimates"] == [] and d["source_status"][0]["state"] == "SOURCE_UNAVAILABLE" and d["source_status"][0]["reason"] == "no_frames_received"
    assert estimate_count() == 0


def test_partial_interruption_uses_available_frames(api, monkeypatch):
    real = cv2.VideoCapture(str(FIX / "crowd.avi"))

    class Flaky:
        n = 0

        def isOpened(self):
            return True

        def read(self):
            Flaky.n += 1
            return real.read() if Flaky.n <= 12 else (False, None)

        def release(self):
            real.release()

    monkeypatch.setattr("app.services.video._open", lambda ref, settings: Flaky())
    inc = api.resolved_incident()
    analyse(api, inc["id"], input_id=register_feed(api, "crowd.avi"))
    est = density(api, inc["id"])["estimates"]
    assert len(est) == 1 and est[0]["density_level"] == "high"


# ---- P0-05 / P0-06 ---------------------------------------------------------------------------------------------

def test_p0_05_cctv_clip_density_estimate_stored(api, db):
    inc = api.resolved_incident()
    feed = register_feed(api, "crowd.avi")
    analyse(api, inc["id"], input_id=feed)
    d = density(api, inc["id"])
    e = d["estimates"][0]
    assert e["source"] == "cctv" and e["density_level"] == "high" and 40 <= e["people_count_estimate"] <= 50
    assert e["observed_at"] and e["model_name"] == "fixture-blob-counter-v1" and e["is_simulated"] is True and 0 < e["confidence"] <= 1
    assert e["h3_cell"] == inc["h3_cell"] and d["comparison_status"] == "one_source_only" and d["limitations"]
    row = db.scalar(select(DensityEstimate).where(DensityEstimate.incident_id == inc["id"]))
    assert row.h3_resolution == get_settings().h3_resolution and row.source_type == "cctv"


@pytest.mark.parametrize("clip,level", [("crowd.avi", "high"), ("protest.avi", "medium"), ("crime_scene.avi", "low"), ("empty_scene.avi", "low")])
def test_density_levels_per_clip(api, clip, level):
    inc = api.resolved_incident()
    analyse(api, inc["id"], input_id=register_feed(api, clip))
    assert density(api, inc["id"])["estimates"][0]["density_level"] == level


def test_p0_06_disconnected_cctv_no_fabricated_estimate(api):
    inc = api.resolved_incident()
    feed = register_feed(api, "disconnected.avi")
    analyse(api, inc["id"], input_id=feed)
    d = density(api, inc["id"])
    assert d["estimates"] == [] and d["comparison_status"] is None
    st = d["source_status"][0]
    assert st["state"] == "SOURCE_UNAVAILABLE" and st["input_id"] == feed
    assert estimate_count() == 0


def test_no_feed_associated_is_source_unavailable(api):
    inc = api.resolved_incident()
    r = api.call("POST", f"/incidents/{inc['id']}/analysis/density", "operator", json={})
    assert r.status_code == 409 and r.json()["error"]["code"] == "SOURCE_UNAVAILABLE"
    assert estimate_count() == 0


def test_feed_associated_by_verified_proximity(api):
    inc = api.resolved_incident()  # 13.0827, 80.2707
    register_feed(api, "crowd.avi", location={"latitude": 13.0830, "longitude": 80.2710}, location_verified=True)
    analyse(api, inc["id"])
    assert density(api, inc["id"])["estimates"][0]["source"] == "cctv"
    far = api.incident(latitude=12.0, longitude=79.0, location_source="walkie_talkie")
    assert api.call("POST", f"/incidents/{far['id']}/analysis/density", "operator", json={}).status_code == 409


def test_density_permissions_and_validation(api):
    inc = api.resolved_incident()
    assert api.call("POST", f"/incidents/{inc['id']}/analysis/density", "field_officer", json={}).status_code == 403
    assert api.call("POST", f"/incidents/{inc['id']}/analysis/density", "operator", json={"sources": ["facial"]}).status_code == 422
    assert api.call("GET", f"/incidents/{inc['id']}/density").status_code == 401


def test_density_event_published(api, monkeypatch):
    from app.core import events

    seen = []
    monkeypatch.setattr(events.bus, "publish", lambda e: seen.append(e))
    inc = api.resolved_incident()
    analyse(api, inc["id"], input_id=register_feed(api, "crowd.avi"))
    ev = [e for e in seen if e["event_type"] == "density.updated"]
    assert ev and ev[0]["incident_id"] == inc["id"] and ev[0]["payload"]["is_simulated"] is True


# ---- P1-01 / P1-02 cell tower ----------------------------------------------------------------------------------

def test_p1_01_cell_tower_labelled_simulated(api):
    inc = api.resolved_incident()
    analyse(api, inc["id"], sources=["cell_tower"])
    e = density(api, inc["id"])["estimates"][0]
    assert e["source"] == "cell_tower" and e["is_simulated"] is True and e["model_name"] == "demo-simulator"


def test_cell_tower_is_seeded_and_deterministic(api):
    inc = api.resolved_incident()
    feed = register_feed(api, "crowd.avi")
    analyse(api, inc["id"], input_id=feed, sources=["cctv", "cell_tower"])
    analyse(api, inc["id"], sources=["cell_tower"])
    counts = [e["people_count_estimate"] for e in density(api, inc["id"])["estimates"] if e["source"] == "cell_tower"]
    assert len(counts) == 2 and counts[0] == counts[1]


def test_p1_02_comparison_close_and_both_retained(api):
    inc = api.resolved_incident()
    analyse(api, inc["id"], input_id=register_feed(api, "crowd.avi"), sources=["cctv", "cell_tower"])
    d = density(api, inc["id"])
    assert {e["source"] for e in d["estimates"]} == {"cctv", "cell_tower"} and d["comparison_status"] == "close"
    assert d["selected_source"] == "cctv" and [e["source"] for e in d["estimates"] if e["preferred"]] == ["cctv"]


def test_comparison_material_difference_keeps_lower_priority(api):
    inc = api.resolved_incident()
    analyse(api, inc["id"], input_id=register_feed(api, "crowd.avi"), sources=["cctv", "cell_tower"], cell_tower_scale=3.0)
    d = density(api, inc["id"])
    assert d["comparison_status"] == "material_difference" and d["selected_source"] == "cctv" and len(d["estimates"]) == 2


def test_comparison_not_comparable_when_window_misaligned(api, db):
    inc = api.resolved_incident()
    analyse(api, inc["id"], input_id=register_feed(api, "crowd.avi"), sources=["cctv", "cell_tower"])
    tower = db.scalar(select(DensityEstimate).where(DensityEstimate.source_type == "cell_tower"))
    tower.observed_at = tower.observed_at - timedelta(hours=2)
    db.commit()
    assert density(api, inc["id"])["comparison_status"] == "not_comparable"


def test_comparison_not_comparable_without_location(api):
    inc = api.incident(location_status="unresolved")
    analyse(api, inc["id"], input_id=register_feed(api, "crowd.avi"), sources=["cctv", "cell_tower"])
    assert density(api, inc["id"])["comparison_status"] == "not_comparable"


def test_cell_tower_must_be_simulated_at_db_level(api, db):
    from sqlalchemy.exc import IntegrityError

    inc = api.resolved_incident()
    db.add(DensityEstimate(incident_id=inc["id"], source_type="cell_tower", people_count_estimate=1, is_simulated=False))
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()
