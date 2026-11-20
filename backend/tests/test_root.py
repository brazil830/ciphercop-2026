import pytest
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.main import SpaFiles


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


def test_spa_deep_route_serves_index_html(api):
    for route in ("/dashboard", "/missions", "/admin/audit-logs"):
        res = api.client.get(route)
        assert res.status_code == 200
        assert "text/html" in res.headers.get("content-type", "")


def test_spa_files_fallback_rules():
    assert SpaFiles.should_fallback("GET", "dashboard") is True
    assert SpaFiles.should_fallback("HEAD", "/admin/audit-logs") is True
    assert SpaFiles.should_fallback("GET", "") is True
    assert SpaFiles.should_fallback("GET", "api/v1/nope") is False
    assert SpaFiles.should_fallback("GET", "api\\v1\\nope") is False
    assert SpaFiles.should_fallback("GET", "api\\v1\\approvals\\abc") is False
    assert SpaFiles.should_fallback("GET", "/api") is False
    assert SpaFiles.should_fallback("GET", "assets/missing.js") is False
    assert SpaFiles.should_fallback("POST", "dashboard") is False

    # Verify get_response raises 404 for both POSIX and Windows-normalized api paths
    spa = SpaFiles.__new__(SpaFiles)
    for api_path in ("api/v1/nope", "api\\v1\\nope", "api\\v1\\approvals\\abc"):
        coro = spa.get_response(api_path, {"method": "GET"})
        with pytest.raises(StarletteHTTPException) as exc_info:
            coro.send(None)
        assert exc_info.value.status_code == 404
