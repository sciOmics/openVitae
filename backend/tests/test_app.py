import asyncio
import logging
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from openvitae import __version__
from openvitae.main import create_app

from .conftest import CSRF_HEADER, make_settings, migrated


def test_health(client: TestClient):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "version": __version__}


def test_security_headers(client: TestClient):
    headers = client.get("/api/health").headers
    assert headers["x-content-type-options"] == "nosniff"
    assert headers["x-frame-options"] == "DENY"
    assert headers["cache-control"] == "no-store"  # API replies aren't kept by the browser
    policy = headers["content-security-policy"]
    assert "default-src 'self'" in policy
    # Scripts only from the app; WebAssembly (the barcode reader) may be compiled, never eval.
    assert "script-src 'self' 'wasm-unsafe-eval'" in policy and "'unsafe-eval'" not in policy


@pytest.fixture
def web_client(tmp_path: Path):
    static = tmp_path / "web"
    (static / "assets").mkdir(parents=True)
    (static / "index.html").write_text("<!doctype html><title>openVitae</title>")
    (static / "assets" / "app-abc123.js").write_text("console.log('app')")
    (static / "assets" / "reader-abc123.wasm").write_bytes(b"\0asm\1\0\0\0")
    (static / "sw.js").write_text("// service worker")
    (static / "manifest.webmanifest").write_text("{}")
    (tmp_path / "secret.txt").write_text("outside the web root")
    settings = migrated(make_settings(tmp_path / "data", static_dir=static))
    with TestClient(create_app(settings), base_url="https://testserver", headers=CSRF_HEADER) as c:
        yield c


def test_webassembly_is_served_as_such(web_client: TestClient):
    response = web_client.get("/assets/reader-abc123.wasm")
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/wasm"


def test_app_routes_get_index_html(web_client: TestClient):
    for path in ("/", "/log/workout", "/settings"):
        response = web_client.get(path)
        assert response.status_code == 200
        assert "<title>openVitae</title>" in response.text
        assert response.headers["cache-control"] == "no-cache"


def test_static_files_are_served_with_cache_headers(web_client: TestClient):
    asset = web_client.get("/assets/app-abc123.js")
    assert asset.headers["cache-control"].endswith("immutable")
    assert web_client.get("/sw.js").headers["cache-control"] == "no-cache"
    manifest = web_client.get("/manifest.webmanifest")
    assert manifest.headers["content-type"].startswith("application/manifest+json")


def test_missing_files_and_api_paths_are_404(web_client: TestClient):
    assert web_client.get("/missing.png").status_code == 404
    assert web_client.get("/api/v1/nothing-here").status_code == 404


def test_cannot_escape_the_web_root(web_client: TestClient):
    response = web_client.get("/..%2fsecret.txt")
    assert "outside the web root" not in response.text


def test_request_bodies_over_the_limit_are_refused(client: TestClient, monkeypatch):
    from openvitae import middleware

    monkeypatch.setattr(middleware, "MAX_BODY_BYTES", 100)
    big = client.post("/api/v1/auth/login", content=b"x" * 101)
    assert big.status_code == 413
    assert big.headers["x-content-type-options"] == "nosniff"
    # Without a declared length, it's counted, and reading stops there.
    streamed = client.post("/api/v1/auth/login", content=iter([b"x" * 60, b"x" * 60]))
    assert streamed.status_code == 400
    # Recordings may be larger.
    monkeypatch.setattr(middleware, "MAX_RECORDINGS_BYTES", 1000)
    files = {"files": ("ride.fit", b"x" * 500, "application/octet-stream")}
    assert client.post("/api/v1/activity-files", files=files).status_code != 413


# Behind nginx, X-Forwarded-For holds what the client claimed, then the address nginx saw.
CLAIMED, SEEN = "2001:db8::bad", "2001:db8::5"


@pytest.mark.parametrize(("trusted", "client"), [("172.16.0.0/12", SEEN), ("*", CLAIMED)])
def test_whose_address_counts_behind_a_proxy(trusted: str, client: str):
    """Trusting Docker's networks, as the compose file does, takes the address nginx saw;
    trusting anything would take the client's own claim."""
    from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

    found = {}

    async def app(scope, receive, send):
        found["client"] = scope["client"][0]

    scope = {
        "type": "http",
        "scheme": "http",
        "client": ("172.20.0.1", 40000),  # the proxy, connecting from a Docker network
        "headers": [(b"x-forwarded-for", f"{CLAIMED}, {SEEN}".encode())],
    }
    asyncio.run(ProxyHeadersMiddleware(app, trusted_hosts=trusted)(scope, None, None))
    assert found["client"] == client


def test_a_proxy_that_isnt_trusted_is_reported_once(client: TestClient, caplog):
    with caplog.at_level(logging.WARNING, logger="openvitae.middleware"):
        for _ in range(2):
            client.get("/api/health", headers={"X-Forwarded-For": SEEN})
    [warning] = [r.getMessage() for r in caplog.records]
    assert "proxy at testclient" in warning and "OPENVITAE_FORWARDED_ALLOW_IPS" in warning
    caplog.clear()
    client.get("/api/health")  # no proxy, nothing to say
    assert caplog.records == []


def test_the_interactive_api_docs_are_off_unless_wanted(client: TestClient, settings):
    """They load their scripts from a CDN, on the app's own origin."""
    assert client.get("/api/docs").status_code == 404
    assert client.get("/api/openapi.json").status_code == 200
    settings.api_docs_enabled = True
    with TestClient(create_app(settings)) as wanted:
        docs = wanted.get("/api/docs")
        assert docs.status_code == 200 and "swagger" in docs.text.lower()


def test_responses_are_compressed_when_worth_it(web_client: TestClient):
    static = web_client.app.state.settings.static_dir
    (static / "assets" / "big-abc123.js").write_text("const value = 'openVitae';\n" * 200)
    script = web_client.get("/assets/big-abc123.js")
    assert script.headers["content-encoding"] == "gzip"
    assert script.text.count("openVitae") == 200  # unpacked as it arrives
    assert web_client.get("/api/openapi.json").headers["content-encoding"] == "gzip"
    assert "content-encoding" not in web_client.get("/api/health").headers  # too small to bother
    plain = web_client.get("/assets/big-abc123.js", headers={"Accept-Encoding": "identity"})
    assert "content-encoding" not in plain.headers
