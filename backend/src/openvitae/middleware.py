"""HTTP middleware: request size limits, CSRF guard, security headers and compression."""

import logging

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.middleware.gzip import DEFAULT_EXCLUDED_CONTENT_TYPES, GZipMiddleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

UNSAFE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})

CONTENT_SECURITY_POLICY = "; ".join(
    [
        "default-src 'self'",
        # WebAssembly may be compiled (the barcode reader for browsers without their own), but
        # never JavaScript from strings.
        "script-src 'self' 'wasm-unsafe-eval'",
        # Mantine injects its theme variables in a <style> element.
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "connect-src 'self'",
        "worker-src 'self'",
        "manifest-src 'self'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
    ]
)
# The interactive API docs load their scripts from a CDN, so they skip the strict policy.
CSP_EXEMPT_PREFIXES = ("/api/docs",)

# The largest request bodies: recordings (a .zip of many) and imports (an export with its meal
# photos) up to 2 GB, anything else 64 MB, which is far more than any form or photo needs.
MAX_BODY_BYTES = 64 * 1024 * 1024
MAX_RECORDINGS_BYTES = 2 * 1024**3
LARGE_PATHS = frozenset({"/api/v1/activity-files", "/api/v1/import"})


class BodyTooLarge(Exception):
    """A request without a declared length went on past the limit."""


class BodySizeLimit:
    """Refuses request bodies over the limit before they're read (and spooled to disk): by the
    declared length, or by counting when there isn't one."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        limit = MAX_RECORDINGS_BYTES if scope["path"] in LARGE_PATHS else MAX_BODY_BYTES
        declared = dict(scope["headers"]).get(b"content-length", b"")
        if declared.isdigit() and int(declared) > limit:
            detail = f"Larger than {limit // 2**20} MB"
            await JSONResponse({"detail": detail}, status_code=413)(scope, receive, send)
            return
        seen = 0

        async def counted() -> Message:
            nonlocal seen
            message = await receive()
            seen += len(message.get("body", b""))
            if seen > limit:
                raise BodyTooLarge
            return message

        await self.app(scope, counted, send)


log = logging.getLogger(__name__)


class UntrustedProxyCheck:
    """Says once, in the log, when requests come through a proxy whose forwarded client
    addresses aren't trusted: sign-in limits per address then count everyone behind it as one."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app
        self.warned = False

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and not self.warned:
            forwarded = dict(scope["headers"]).get(b"x-forwarded-for")
            client = scope.get("client")
            # A trusted proxy's forwarded address replaces the client (uvicorn does that), so a
            # client that isn't among them is the proxy itself.
            if forwarded and client:
                addresses = {part.strip() for part in forwarded.decode("latin-1").split(",")}
                if client[0] not in addresses:
                    self.warned = True
                    log.warning(
                        "Requests come through a proxy at %s whose forwarded client addresses "
                        "aren't trusted, so sign-in limits count everyone behind it as one. Set "
                        "OPENVITAE_FORWARDED_ALLOW_IPS to its address (see docs/DEPLOYMENT.md).",
                        client[0],
                    )
        await self.app(scope, receive, send)


def install_middleware(app: FastAPI) -> None:
    # Innermost of all, where each answer is still whole, so small ones are left as they are:
    # scripts, styles and JSON shrink to about a third, which matters on a phone. Level 6 is nearly
    # as small as 9 for much less work; files compressed already (archives, images, fonts,
    # recordings) are left as they are.
    app.add_middleware(
        GZipMiddleware,
        minimum_size=1000,
        compresslevel=6,
        exclude_content_types=(*DEFAULT_EXCLUDED_CONTENT_TYPES, "application/octet-stream"),
    )
    # Innermost, so refusals still get the security headers below.
    app.add_middleware(BodySizeLimit)
    app.add_middleware(UntrustedProxyCheck)

    # Registered first, so it runs inside the security-headers middleware below.
    @app.middleware("http")
    async def require_csrf_header(request: Request, call_next):
        # Browsers can't attach a custom header to a cross-site request without a CORS preflight,
        # which this API never approves, so requiring one blocks cross-site request forgery.
        # An Authorization header is such a header too: scripts using an access token send one
        # instead.
        if (
            request.method in UNSAFE_METHODS
            and request.url.path.startswith("/api/")
            and "x-requested-with" not in request.headers
            and not request.headers.get("authorization", "").lower().startswith("bearer ")
        ):
            return JSONResponse({"detail": "Missing X-Requested-With header"}, status_code=403)
        return await call_next(request)

    @app.middleware("http")
    async def add_security_headers(request: Request, call_next):
        response = await call_next(request)
        headers = response.headers
        headers.setdefault("X-Content-Type-Options", "nosniff")
        headers.setdefault("X-Frame-Options", "DENY")
        headers.setdefault("Referrer-Policy", "no-referrer")
        # The camera is for scanning barcodes in the app itself.
        headers.setdefault("Permissions-Policy", "camera=(self), microphone=(), geolocation=()")
        if not request.url.path.startswith(CSP_EXEMPT_PREFIXES):
            headers.setdefault("Content-Security-Policy", CONTENT_SECURITY_POLICY)
        # Health data: never kept by the browser or anything in between. (The app keeps its own
        # copy for offline use, on purpose and in its own storage.)
        if request.url.path.startswith("/api/"):
            headers.setdefault("Cache-Control", "no-store")
        return response
