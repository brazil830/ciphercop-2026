from app.core.config import get_settings
from app.infrastructure.database.seed import seed_demo_dataset
from app.infrastructure.database.session import new_session


def test_seed_demo_dataset_populates_all_domains(make_api):
    api = make_api(SEED_DEMO_DATA="true")
    db = new_session()
    try:
        summary = seed_demo_dataset(db, get_settings())
    finally:
        db.close()

    assert summary["incidents"] == 4
    assert summary["dispatches"] == 4

    inc_res = api.call("GET", "/incidents", "operator")
    assert inc_res.status_code == 200
    incidents = inc_res.json()["items"]
    assert len(incidents) == 4

    # Field officer sees shared reports/incidents immediately
    fo_inc = api.call("GET", "/incidents", "field_officer")
    assert fo_inc.status_code == 200
    assert fo_inc.json()["total"] == 3

    # Verify dispatches and telemetry on the active crowd incident
    crowd_inc = next(i for i in incidents if i["status"] == "dispatched")
    disp_res = api.call("GET", f"/incidents/{crowd_inc['id']}/dispatches", "operator")
    assert disp_res.status_code == 200
    dispatches = disp_res.json()["dispatches"]
    assert any(d["status"] == "on_station" for d in dispatches)
    assert any(d["status"] == "completed" for d in dispatches)

    active_d = next(d for d in dispatches if d["status"] == "on_station")
    tel_res = api.call("GET", f"/dispatches/{active_d['dispatch_id']}/telemetry", "operator")
    assert tel_res.status_code == 200
    assert len(tel_res.json()["telemetry"]) > 5

    # Verify density & metrics on the active incident
    dens_res = api.call("GET", f"/incidents/{crowd_inc['id']}/density", "operator")
    assert dens_res.status_code == 200
    assert len(dens_res.json()["estimates"]) == 3

    metrics_res = api.call("GET", f"/incidents/{crowd_inc['id']}/metrics", "operator")
    assert metrics_res.status_code == 200
    assert metrics_res.json()["total_input_to_dispatch_s"] is not None

    # Verify evidence integrity SHA-256 chain
    ev_res = api.call("GET", f"/incidents/{crowd_inc['id']}/evidence-integrity", "operator")
    assert ev_res.status_code == 200
    ev_body = ev_res.json()
    assert ev_body["chain_status"] == "verified"
    assert ev_body["total_artifacts"] >= 5


def test_dedicated_operational_endpoints(make_api):
    api = make_api(SEED_DEMO_DATA="true")
    db = new_session()
    try:
        seed_demo_dataset(db, get_settings())
    finally:
        db.close()

    # 1. Mission templates (/missions)
    m_list = api.call("GET", "/missions", "operator")
    assert m_list.status_code == 200
    assert m_list.json()["total"] >= 3

    m_create = api.call(
        "POST",
        "/missions",
        "operator",
        json={
            "name": "Harbor Night Patrol",
            "scenario": "crime_scene",
            "waypoints": [{"label": "Gate A", "latitude": 13.09, "longitude": 80.29, "altitude_m": 55.0}],
            "cruise_speed_mps": 11.5,
            "altitude_m": 55.0,
            "orbit_radius_m": 25.0,
        },
    )
    assert m_create.status_code == 201
    assert m_create.json()["name"] == "Harbor Night Patrol"

    # 2. Fleet drones (/fleet/drones)
    f_list = api.call("GET", "/fleet/drones", "operator")
    assert f_list.status_code == 200
    assert f_list.json()["summary"]["registered_hardware_units"] >= 2
    assert f_list.json()["summary"]["simulated_units"] >= 1

    # 3. Emergency responders (/emergency/responders)
    r_list = api.call("GET", "/emergency/responders", "operator")
    assert r_list.status_code == 200
    responders = r_list.json()["items"]
    assert len(responders) >= 4

    r_assign = api.call(
        "POST",
        f"/emergency/responders/{responders[1]['responder_id']}/assign",
        "operator",
        json={"incident_id": None, "status": "available"},
    )
    assert r_assign.status_code == 200
    assert r_assign.json()["status"] == "available"

    # 4. Multi-class AI detections (/ai-detections)
    d_list = api.call("GET", "/ai-detections", "operator")
    assert d_list.status_code == 200
    detections = d_list.json()["items"]
    assert len(detections) >= 4

    d_patch = api.call(
        "PATCH",
        f"/ai-detections/{detections[0]['detection_id']}",
        "operator",
        json={"review_status": "verified"},
    )
    assert d_patch.status_code == 200
    assert d_patch.json()["review_status"] == "verified"

    # 5. Geofences & video feeds (/geofences, /video-feeds)
    g_list = api.call("GET", "/geofences", "operator")
    assert g_list.status_code == 200
    assert g_list.json()["total"] >= 3

    vf_list = api.call("GET", "/video-feeds", "operator")
    assert vf_list.status_code == 200
    assert vf_list.json()["total"] >= 3

    # 6. Admin users, organizations, settings, notifications
    u_list = api.call("GET", "/admin/users", "admin")
    assert u_list.status_code == 200
    assert u_list.json()["total"] >= 4

    org_get = api.call("GET", "/admin/organizations", "admin")
    assert org_get.status_code == 200
    assert org_get.json()["primary"]["verification_status"] == "verified"

    set_patch = api.call("PATCH", "/admin/settings", "admin", json={"evidence_retention_days": 120})
    assert set_patch.status_code == 200
    assert set_patch.json()["settings"]["evidence_retention_days"] == 120

    notif_get = api.call("GET", "/notifications", "operator")
    assert notif_get.status_code == 200
    assert notif_get.json()["total"] >= 1
