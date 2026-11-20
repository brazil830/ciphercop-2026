def test_root_is_not_404(api):
    assert api.client.get("/").status_code == 200


def test_favicon_returns_no_content(api):
    assert api.client.get("/favicon.ico").status_code == 204


def test_unknown_api_path_keeps_error_envelope(api):
    r = api.client.get("/api/v1/nope")
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "RESOURCE_NOT_FOUND"


def test_health_still_ok(api):
    assert api.client.get("/api/v1/health").status_code == 200
