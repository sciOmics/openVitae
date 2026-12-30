"""Requests to other servers (the coach's model, notifications, weather, food lookups).

Three rules for all of them. A reply is read only up to a limit, so a server that answers with
gigabytes can't fill the memory. And a request that carries credentials (an API key, a token)
doesn't follow redirects: a redirect would send them on to wherever it points. And a request
made for someone whose addresses may not be on the server's own network (anyone but the owner,
unless the owner allows it) only connects to public addresses: the address a name resolves to
is checked as the connection is made, so a name can't point somewhere else between a check and
the request, and a redirect is checked like the first address.
"""

import http.client
import ipaddress
import socket
import urllib.error
import urllib.request
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from http.client import HTTPResponse
from typing import IO, Any
from urllib.parse import urlsplit

# Enough for any answer these servers give; far less than would hurt.
DEFAULT_LIMIT = 4 * 1024 * 1024


class ReplyTooLarge(ValueError):
    """The reply was longer than the limit. A ValueError, like an unreadable reply."""


class _NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # the 3xx itself is raised as an HTTPError


class NotPublic(OSError):
    """The address is on the server's own network, and this request may only go to public
    ones. An OSError, like an address that can't be reached."""

    def __init__(self, host: str) -> None:
        super().__init__(
            f"{host} is on this server's own network, which your account can't reach:"
            " use a public address, or ask the owner to allow it"
        )


_public_only: ContextVar[bool] = ContextVar("public_only", default=False)


@contextmanager
def public_only(on: bool = True) -> Iterator[None]:
    """Within this, requests (in this thread) connect only to public addresses."""
    token = _public_only.set(on)
    try:
        yield
    finally:
        _public_only.reset(token)


def is_public(address: str) -> bool:
    """Whether an IP address is on the internet at large: not loopback, private, link-local,
    shared (carrier-grade NAT), reserved or multicast."""
    ip = ipaddress.ip_address(address.split("%")[0])
    if ip.version == 6 and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


def _public_addresses(host: str, port: int) -> list[Any]:
    infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    if not infos or not all(is_public(str(info[4][0])) for info in infos):
        raise NotPublic(host)
    return infos


def _connect_public(address: tuple[str, int], timeout: Any = None, source_address: Any = None):
    """socket.create_connection, to a public address only: the one connected to is one that
    was checked."""
    host, port = address
    error: OSError | None = None
    for *_, sockaddr in _public_addresses(host, port):
        try:
            return socket.create_connection((sockaddr[0], sockaddr[1]), timeout, source_address)
        except OSError as failed:
            error = failed
    raise error or OSError(f"couldn't connect to {host}")


class _PublicHTTP(http.client.HTTPConnection):
    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._create_connection = _connect_public


class _PublicHTTPS(http.client.HTTPSConnection):
    # The TLS check is still against the name: only where it connects is pinned.
    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._create_connection = _connect_public


class _PublicHTTPHandler(urllib.request.HTTPHandler):
    def http_open(self, req):
        return self.do_open(_PublicHTTP, req)


class _PublicHTTPSHandler(urllib.request.HTTPSHandler):
    def https_open(self, req):
        return self.do_open(_PublicHTTPS, req, context=self._context)


_following = urllib.request.build_opener()
_staying = urllib.request.build_opener(_NoRedirects)
_public_following = urllib.request.build_opener(_PublicHTTPHandler, _PublicHTTPSHandler)
_public_staying = urllib.request.build_opener(_NoRedirects, _PublicHTTPHandler, _PublicHTTPSHandler)


def check_public(url: str) -> None:
    """Raise NotPublic if ``url``'s server is on this server's own network. A name that can't
    be looked up now passes: the request itself is checked again when it's made."""
    parts = urlsplit(url)
    host = parts.hostname or ""
    try:
        port = parts.port or (443 if parts.scheme == "https" else 80)
        _public_addresses(host, port)
    except NotPublic:
        raise
    except (OSError, ValueError, UnicodeError):
        return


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
    and ReplyTooLarge; NotPublic (an OSError) for an address on the server's own network,
    within public_only(). Follow redirects only for requests without credentials."""
    if _public_only.get():
        opener = _public_following if follow_redirects else _public_staying
    else:
        opener = _following if follow_redirects else _staying
    response: HTTPResponse
    try:
        with opener.open(request, timeout=timeout) as response:
            return read_capped(response, limit)
    except urllib.error.URLError as error:
        if isinstance(error.reason, NotPublic):
            raise error.reason from None
        raise


def error_text(error: urllib.error.HTTPError, length: int = 300) -> str:
    """The start of an error answer's body, for a message."""
    try:
        return error.read(length).decode("utf-8", "replace")
    except OSError:
        return ""
