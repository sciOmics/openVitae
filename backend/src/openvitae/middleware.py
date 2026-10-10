"""HTTP middleware: CSRF guard and security headers."""

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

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


def install_middleware(app: FastAPI) -> None:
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
        return response
