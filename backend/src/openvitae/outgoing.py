"""Requests to other servers (the coach's model, notifications, weather, food lookups).

Two rules for all of them. A reply is read only up to a limit, so a server that answers with
gigabytes can't fill the memory. And a request that carries credentials (an API key, a token)
doesn't follow redirects: a redirect would send them on to wherever it points.
"""

import urllib.error
import urllib.request
from http.client import HTTPResponse
from typing import IO

# Enough for any answer these servers give; far less than would hurt.
DEFAULT_LIMIT = 4 * 1024 * 1024


class ReplyTooLarge(ValueError):
    """The reply was longer than the limit. A ValueError, like an unreadable reply."""


class _NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # the 3xx itself is raised as an HTTPError


_following = urllib.request.build_opener()
_staying = urllib.request.build_opener(_NoRedirects)


def read_capped(reply: IO[bytes], limit: int = DEFAULT_LIMIT) -> bytes:
    """The reply's body, or ReplyTooLarge past ``limit`` bytes."""
    data = reply.read(limit + 1)
    if len(data) > limit:
        raise ReplyTooLarge(f"the reply was longer than {limit} bytes")
    return data


def fetch(
    request: urllib.request.Request,
    *,
    timeout: float,
    limit: int = DEFAULT_LIMIT,
    follow_redirects: bool = False,
) -> bytes:
    """Send ``request`` and return the reply's body. Errors are urllib's: HTTPError for an
    answer of 3xx (without ``follow_redirects``), 4xx or 5xx, URLError or OSError for no answer,
    and ReplyTooLarge. Follow redirects only for requests without credentials."""
    opener = _following if follow_redirects else _staying
    response: HTTPResponse
    with opener.open(request, timeout=timeout) as response:
        return read_capped(response, limit)


def error_text(error: urllib.error.HTTPError, length: int = 300) -> str:
    """The start of an error answer's body, for a message."""
    try:
        return error.read(length).decode("utf-8", "replace")
    except OSError:
        return ""
