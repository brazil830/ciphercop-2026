def test_features_reports_face_match_disabled_by_default(api):
    r = api.call("GET", "/features")
    assert r.status_code == 200
    assert r.json() == {"face_match_enabled": False, "demo_mode": True, "drone_mode": "simulation"}


def test_features_reflects_flag(make_api):
    api = make_api(FACE_MATCH_ENABLED="true")
    assert api.call("GET", "/features").json()["face_match_enabled"] is True
