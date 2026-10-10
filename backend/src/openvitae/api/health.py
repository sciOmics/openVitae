from fastapi import APIRouter
from pydantic import BaseModel

from openvitae import __version__

router = APIRouter(tags=["health"])


class Health(BaseModel):
    status: str
    version: str


@router.get("/health")
def health() -> Health:
    """Liveness check for the container health check and reverse proxies. No auth required."""
    return Health(status="ok", version=__version__)
