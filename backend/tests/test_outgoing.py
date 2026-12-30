import threading
import urllib.error
import urllib.request
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from openvitae.outgoing import NotPublic, ReplyTooLarge, fetch, public_only

seen: list[tuple[str, str | None]] = []


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        seen.append((self.path, self.headers.get("Authorization")))
        if self.path == "/redirect":
            self.send_response(302)
            self.send_header("Location", "/elsewhere")
            self.end_headers()
            return
        body = b"x" * (5000 if self.path == "/big" else 10)
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


@pytest.fixture
def server() -> Iterator[str]:
    seen.clear()
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{httpd.server_address[1]}"
    httpd.shutdown()


def test_a_request_with_credentials_doesnt_follow_a_redirect(server: str):
    request = urllib.request.Request(f"{server}/redirect", headers={"Authorization": "Bearer k"})
    with pytest.raises(urllib.error.HTTPError) as caught:
        fetch(request, timeout=5)
    assert caught.value.code == 302
    assert [path for path, _ in seen] == ["/redirect"]  # the key went nowhere else


def test_one_without_follows_it(server: str):
    assert fetch(urllib.request.Request(f"{server}/redirect"), timeout=5, follow_redirects=True)
    assert [path for path, _ in seen] == ["/redirect", "/elsewhere"]


def test_a_reply_past_the_limit_isnt_read(server: str):
    assert fetch(urllib.request.Request(f"{server}/small"), timeout=5, limit=100) == b"x" * 10
    with pytest.raises(ReplyTooLarge):
        fetch(urllib.request.Request(f"{server}/big"), timeout=5, limit=100)


def test_a_request_for_someone_limited_to_public_addresses_isnt_made(server: str):
    assert fetch(urllib.request.Request(f"{server}/ok"), timeout=5) == b"x" * 10
    with public_only(), pytest.raises(NotPublic):
        fetch(urllib.request.Request(f"{server}/ok"), timeout=5)
    with public_only(), pytest.raises(NotPublic):
        fetch(urllib.request.Request("http://localhost:9/"), timeout=5)
