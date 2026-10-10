"""Serve the built web app (a single-page app) alongside the API."""

import mimetypes
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse

mimetypes.add_type("application/manifest+json", ".webmanifest")

NO_CACHE = {"Cache-Control": "no-cache"}
# Vite fingerprints everything under assets/, so those files never change.
IMMUTABLE = {"Cache-Control": "public, max-age=31536000, immutable"}


def mount_web_app(app: FastAPI, static_dir: Path) -> None:
    """Serve files from ``static_dir``; any other path gets index.html so the app can route it.

    Must be called after the API routers are included, so API routes take precedence.
    """
    root = static_dir.resolve()
    index = root / "index.html"

    @app.get("/{path:path}", include_in_schema=False)
    def web_app(path: str) -> FileResponse:
        if path == "api" or path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (root / path).resolve()
        if path and candidate.is_relative_to(root) and candidate.is_file():
            headers = IMMUTABLE if path.startswith("assets/") else NO_CACHE
            return FileResponse(candidate, headers=headers)
        if Path(path).suffix:  # a missing file, not an app route
            raise HTTPException(status_code=404, detail="Not found")
        return FileResponse(index, headers=NO_CACHE)
