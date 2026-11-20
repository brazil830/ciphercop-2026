"""Real-model tests: Whisper on real speech audio, YOLO on real photos/video, and the 3D flight engine with rendered
camera frames. No mock adapters are used on these paths. They need the [ml] extra and the weights in models/
(scripts/fetch_models.py); the media is in media/samples (see its README for provenance)."""
import io
import math
import subprocess
import wave
from pathlib import Path

import cv2
import numpy as np
import pytest
from sqlalchemy import select

from app.core.config import Settings
from app.infrastructure.database.models import DensityEstimate, Input
from app.infrastructure.model_adapters.density import ModelUnavailable, YoloAdapter, density_level
from app.infrastructure.model_adapters.speech import WhisperAdapter, load_audio
from app.services.drone.camera import SceneRenderer, ground_homography, project
from app.services.drone.flight import Limits, MissionRefused, fly
from app.services.video import sample_frames
from scenario_helpers import confirm, dispatch, register_feed

SAMPLES = Path(__file__).resolve().parents[2] / "media" / "samples"
MODELS = Path(__file__).resolve().parents[2] / "models"
REAL = {"SPEECH_BACKEND": "whisper", "DENSITY_BACKEND": "yolo", "SAMPLES_DIR": str(SAMPLES), "MODELS_DIR": str(MODELS)}


@pytest.fixture(scope="module")
def settings():
    return Settings(speech_backend="whisper", density_backend="yolo", samples_dir=str(SAMPLES), models_dir=str(MODELS))


def _img(name: str) -> np.ndarray:
    img = cv2.imread(str(SAMPLES / name))
    assert img is not None
    return img


# ---- Whisper on real speech --------------------------------------------------------------------------------------
@pytest.mark.parametrize("name, words", [
    ("crowd_report", ["crowd", "central bus stand"]),
    ("crime_scene_report", ["robbery", "riverside park"]),
    ("protest_report", ["protest", "town hall"]),
])
def test_whisper_transcribes_real_speech(settings, name, words):
    res = WhisperAdapter(settings).transcribe(SAMPLES / f"{name}.wav")
    assert res.status == "succeeded" and res.is_simulated is False and res.model_name == "whisper-base"
    assert res.language == "en" and res.duration_s and 4 < res.duration_s < 10
    text = res.transcript.lower()
    assert all(w in text for w in words), res.transcript


def test_whisper_decodes_a_compressed_container(settings, tmp_path):
    import imageio_ffmpeg
    flac = tmp_path / "crowd.flac"
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-i", str(SAMPLES / "crowd_report.wav"), str(flac)], check=True, capture_output=True)
    res = WhisperAdapter(settings).transcribe(flac)
    assert res.status == "succeeded" and "crowd" in res.transcript.lower()


def test_whisper_unclear_audio_needs_review_without_invented_text(settings, tmp_path):
    silence = tmp_path / "silence.wav"
    with wave.open(str(silence), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(b"\x00\x00" * 16000 * 3)
    for clip in (SAMPLES / "noise.wav", silence):
        res = WhisperAdapter(settings).transcribe(clip)
        assert res.status == "failed" and res.failure_reason == "no_speech_detected" and res.transcript is None


def test_whisper_corrupt_audio_and_missing_model_are_visible_failures(settings, tmp_path):
    bad = tmp_path / "bad.wav"
    bad.write_bytes(b"RIFF0000WAVEnot really audio")
    assert WhisperAdapter(settings).transcribe(bad).failure_reason == "corrupted_audio"
    no_weights = Settings(speech_backend="whisper", models_dir=str(tmp_path))
    res = WhisperAdapter(no_weights).transcribe(SAMPLES / "crowd_report.wav")
    assert res.status == "unavailable" and res.failure_reason == "whisper_weights_missing" and res.transcript is None


def test_load_audio_resamples_to_16k_mono():
    audio = load_audio(SAMPLES / "crowd_report.wav")
    assert audio.dtype == np.float32 and 5.5 < len(audio) / 16000 < 6.5 and np.abs(audio).max() > 0.05


def test_audio_input_runs_through_whisper_into_an_incident(make_api):
    api = make_api(**REAL)
    r = api.call("POST", "/inputs/audio", "operator", files={"file": ("crowd_report.wav", io.BytesIO((SAMPLES / "crowd_report.wav").read_bytes()), "audio/wav")})
    assert r.status_code == 202, r.text
    inc = api.call("GET", f"/incidents/{r.json()['incident_id']}", "operator").json()
    loc = inc["location"]
    assert (loc["latitude"], loc["longitude"]) == (13.0827, 80.2707) and loc["resolution_status"] == "resolved"
    t = api.call("GET", f"/inputs/{r.json()['input_id']}", "operator").json()
    assert "crowd" in t["transcript"].lower()


def test_unclear_audio_input_is_flagged_for_review(make_api):
    api = make_api(**REAL)
    r = api.call("POST", "/inputs/audio", "operator", files={"file": ("noise.wav", io.BytesIO((SAMPLES / "noise.wav").read_bytes()), "audio/wav")})
    assert r.status_code == 202, r.text
    t = api.call("GET", f"/inputs/{r.json()['input_id']}", "operator").json()
    assert t["processing_status"] == "needs_review" and not t["transcript"]


# ---- YOLO on real images and video -------------------------------------------------------------------------------
@pytest.mark.parametrize("name, people", [("bus.jpg", 4), ("zidane.jpg", 2)])
def test_yolo_counts_people_in_real_photos(settings, name, people):
    res = YoloAdapter(settings).estimate([_img(name)])
    assert res.count == people and res.is_simulated is False and res.model_name == "yolo-yolov8n"
    assert res.level == density_level(people, settings) == "low" and 0.3 < res.confidence <= 0.95


def test_yolo_counts_nobody_in_an_empty_scene(settings):
    res = YoloAdapter(settings).estimate([np.full((480, 640, 3), 90, np.uint8)])
    assert res.count == 0 and res.level == "low"


@pytest.mark.parametrize("label, transform", [
    ("low_light", lambda f: (f * 0.3).astype(np.uint8)),
    ("low_resolution", lambda f: cv2.resize(cv2.resize(f, None, fx=0.4, fy=0.4), (f.shape[1], f.shape[0]))),
    ("jpeg_compression", lambda f: cv2.imdecode(cv2.imencode(".jpg", f, [cv2.IMWRITE_JPEG_QUALITY, 8])[1], 1)),
    ("right_half_occluded", lambda f: np.concatenate([f[:, : f.shape[1] // 2], np.zeros_like(f[:, f.shape[1] // 2:])], axis=1)),
])
def test_yolo_degraded_conditions_never_invent_people(settings, label, transform):
    res = YoloAdapter(settings).estimate([transform(_img("bus.jpg"))])
    assert res.count <= 4 and res.level == "low"


def test_yolo_counts_people_in_real_surveillance_video(settings):
    sampled = sample_frames("vtest.avi", settings)
    res = YoloAdapter(settings).estimate(sampled.frames)
    assert res.frames_used == len(sampled.frames) >= 5
    assert 4 <= res.count <= 12 and res.level == density_level(res.count, settings) and not res.is_simulated
    assert max(res.per_frame_counts) <= 20


def test_yolo_missing_weights_is_model_unavailable(tmp_path):
    with pytest.raises(ModelUnavailable, match="yolo_weights_missing"):
        YoloAdapter(Settings(density_backend="yolo", models_dir=str(tmp_path))).estimate([_img("bus.jpg")])


def test_cctv_feed_density_analysis_uses_yolo(make_api):
    api = make_api(**REAL)
    inc = api.resolved_incident()
    feed = register_feed(api, "vtest.avi")
    assert api.call("POST", f"/incidents/{inc['id']}/analysis/density", "operator", json={"input_id": feed, "sources": ["cctv"]}).status_code == 202
    est = [e for e in api.call("GET", f"/incidents/{inc['id']}/density", "operator").json()["estimates"] if e["source"] == "cctv"]
    assert len(est) == 1 and est[0]["model_name"] == "yolo-yolov8n" and est[0]["is_simulated"] is False and 4 <= est[0]["people_count_estimate"] <= 12


def test_cctv_analysis_without_weights_reports_failure_not_a_number(make_api, tmp_path):
    api = make_api(**{**REAL, "MODELS_DIR": str(tmp_path)})
    inc = api.resolved_incident()
    feed = register_feed(api, "vtest.avi")
    api.call("POST", f"/incidents/{inc['id']}/analysis/density", "operator", json={"input_id": feed, "sources": ["cctv"]})
    view = api.call("GET", f"/incidents/{inc['id']}/density", "operator").json()
    assert view["estimates"] == [] and view["source_status"][0]["state"] == "ANALYSIS_FAILED"
    assert view["source_status"][0]["reason"] == "yolo_weights_missing"


# ---- 3D flight engine --------------------------------------------------------------------------------------------
KW = dict(limits=Limits(), cruise_alt=60.0, station_alt=35.0, orbit_r=25.0, telemetry_period_s=5.0, max_range_m=25000.0)
TARGET = (300.0, 1500.0)


def _dense(target=TARGET, **over):
    return fly(target, **{**KW, **over})


def test_flight_follows_the_phases_and_ends_landed_at_home():
    log = _dense()
    assert [p for p, v in log.telemetry.items() if v] == ["takeoff", "en_route", "on_station", "returning", "completed"]
    last = log.telemetry["completed"][-1]
    assert math.hypot(last.x, last.y) < 2.0 and last.z == 0.0 and last.ground_speed < 0.5
    assert log.telemetry["takeoff"][0].z < 1.0 and 59 < log.max_altitude_m < 62
    assert log.distance_m > 2 * math.hypot(*TARGET)


def test_flight_respects_the_dynamic_limits():
    lim = Limits()
    log = _dense()
    pts = [s for v in log.telemetry.values() for s in v]
    assert max(s.ground_speed for s in pts) <= lim.max_speed + 0.5
    assert max(s.climb_rate for s in pts) <= lim.max_climb + 0.1 and min(s.climb_rate for s in pts) >= -lim.max_descent - 0.1
    assert all(0.0 <= s.z for s in pts)
    # between consecutive stored points the vehicle cannot have moved farther than speed * time
    seq = sorted(pts, key=lambda s: s.t)
    for a, b in zip(seq, seq[1:]):
        assert math.dist((a.x, a.y, a.z), (b.x, b.y, b.z)) <= (b.t - a.t) * 16.0 + 0.5  # +0.5 m: touchdown snap


def test_flight_climbs_before_travelling_and_heads_towards_the_target():
    log = _dense()
    assert all(s.x == 0 and s.y == 0 for s in log.telemetry["takeoff"])  # vertical climb only
    transit = [s for s in log.telemetry["en_route"] if s.ground_speed > 10]
    bearing = math.degrees(math.atan2(*TARGET)) % 360
    assert transit and all(abs((s.heading - bearing + 180) % 360 - 180) < 8 for s in transit)


def test_flight_orbits_the_target_at_station_altitude_with_camera_on_target():
    log = _dense()
    assert log.camera
    for s in log.camera:
        assert abs(math.hypot(s.x - TARGET[0], s.y - TARGET[1]) - 25.0) < 3.0 and abs(s.z - 35.0) < 1.5
        assert 45 < s.camera_pitch < 65
    bearings = {round(math.degrees(math.atan2(s.x - TARGET[0], s.y - TARGET[1])) % 360 // 90) for s in log.camera}
    assert len(bearings) >= 4  # a full lap


def test_flight_is_deterministic_and_depends_on_the_target():
    assert _dense() == _dense() and _dense() != _dense((-800.0, 2000.0))


def test_flight_refuses_out_of_range_and_invalid_parameters():
    with pytest.raises(MissionRefused, match="target_out_of_range"):
        _dense(max_range_m=1000.0)
    with pytest.raises(MissionRefused, match="invalid_flight_parameters"):
        _dense(station_alt=80.0)


def test_camera_projection_puts_the_target_at_the_image_centre():
    pose = _dense().camera[3]
    u, v = project(pose, (TARGET[0], TARGET[1], 0.0))
    assert abs(u - 640) < 1.0 and abs(v - 360) < 1.0
    # the homography and the pinhole projection agree for a ground point
    pt = ground_homography(pose) @ np.array([TARGET[0] + 5.0, TARGET[1] - 4.0, 1.0])
    ref = project(pose, (TARGET[0] + 5.0, TARGET[1] - 4.0, 0.0))
    assert abs(pt[0] / pt[2] - ref[0]) < 1e-6 and abs(pt[1] / pt[2] - ref[1]) < 1e-6


def test_rendered_frames_show_the_real_footage_from_the_computed_pose():
    log = _dense()
    r = SceneRenderer(SAMPLES / "vtest.avi", TARGET)
    try:
        a, b = r.render(log.camera[2]), r.render(log.camera[9])
    finally:
        r.close()
    assert a.shape == (720, 1280, 3) and a.dtype == np.uint8
    assert float(np.abs(a.astype(int) - b.astype(int)).mean()) > 5  # a different pose gives a different view
    centre = a[300:420, 560:720]
    assert centre.std() > 25  # the footage, not the flat ground texture, is at the image centre


# ---- drone mission end to end (flight engine -> rendered frames -> YOLO -> report) -------------------------------
def test_dispatch_flies_the_engine_and_yolo_analyses_the_rendered_feed(make_api):
    from app.infrastructure.database.session import new_session
    api = make_api(**REAL)
    db = new_session()
    inc = api.resolved_incident()
    confirm(api, inc["id"], "crowd")
    r = dispatch(api, inc["id"])
    assert r.status_code == 202
    did = r.json()["dispatch_id"]
    d = api.call("GET", f"/dispatches/{did}", "operator").json()
    assert d["status"] == "completed" and d["model_name"] == "drone-flight-engine-v1" and d["is_simulated"] is True
    tel = api.call("GET", f"/dispatches/{did}/telemetry", "operator").json()["telemetry"]
    assert len(tel) > 30
    assert max(t["position_m"]["up"] for t in tel) > 55 and tel[-1]["altitude_m"] == 0.0
    assert all(t["position_m"]["east"] is not None and t["flight_time_s"] is not None for t in tel)
    assert tel[-1]["status"] == "completed" and math.hypot(tel[-1]["position_m"]["east"], tel[-1]["position_m"]["north"]) < 2.0
    est = [e for e in api.call("GET", f"/incidents/{inc['id']}/density", "operator").json()["estimates"] if e["source"] == "drone_feed"]
    assert len(est) == 1 and est[0]["model_name"] == "yolo-yolov8n" and est[0]["is_simulated"] is False and est[0]["people_count_estimate"] >= 2
    feed = db.scalars(select(Input).where(Input.incident_id == inc["id"], Input.source_type == "drone_feed")).one()
    assert feed.provenance["frames_rendered"] >= 10 and feed.provenance["scene_footage"] == "vtest.avi" and feed.storage_ref == f"{did}.avi"
    assert (Path(api_media(api)) / "drone" / feed.storage_ref).is_file()
    rep = api.call("POST", f"/incidents/{inc['id']}/reports", "operator").json()
    assert any(f["type"] == "drone_mission" for f in rep["findings"]) and "storage_ref" not in str(rep)


def api_media(api) -> str:
    from app.core.config import get_settings
    return get_settings().media_dir


def test_dispatch_beyond_range_fails_visibly(make_api):
    api = make_api(**REAL, DRONE_MAX_RANGE_M="1000")
    inc = api.resolved_incident()
    did = dispatch(api, inc["id"]).json()["dispatch_id"]
    d = api.call("GET", f"/dispatches/{did}", "operator").json()
    assert d["status"] == "failed" and d["failure_reason"] == "target_out_of_range"
    assert api.call("GET", f"/dispatches/{did}/telemetry", "operator").json()["telemetry"] == []


def test_dispatch_without_yolo_weights_still_flies_and_shows_analysis_failed(make_api, tmp_path):
    api = make_api(**{**REAL, "MODELS_DIR": str(tmp_path)})
    inc = api.resolved_incident()
    did = dispatch(api, inc["id"]).json()["dispatch_id"]
    assert api.call("GET", f"/dispatches/{did}", "operator").json()["status"] == "completed"
    view = api.call("GET", f"/incidents/{inc['id']}/density", "operator").json()
    assert view["estimates"] == [] and view["source_status"][0]["state"] == "ANALYSIS_FAILED"
    assert view["source_status"][0]["reason"] == "yolo_weights_missing"
