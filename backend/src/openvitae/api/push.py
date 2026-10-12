"""The app's own notifications (Web Push): the key a browser subscribes with, and the phones and
computers where they're turned on."""

import datetime as dt
import re
import uuid
from typing import Annotated

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import AfterValidator, BaseModel, Field, model_validator
from sqlalchemy import func, select

from openvitae.api.deps import AppSettings, BrowserOnly, CurrentUser, DbSession
from openvitae.models import NotificationSettings, PushDevice
from openvitae.services import push

router = APIRouter(prefix="/push", tags=["push"], dependencies=[BrowserOnly])

MAX_DEVICES = 20
# Most specific first: Edge and Chrome say Safari too, and Android says Linux.
BROWSERS = (
    ("Edg/", "Edge"),
    ("OPR/", "Opera"),
    ("SamsungBrowser/", "Samsung Internet"),
    ("Firefox/", "Firefox"),
    ("FxiOS/", "Firefox"),
    ("CriOS/", "Chrome"),
    ("Chrome/", "Chrome"),
    ("Safari/", "Safari"),
)
SYSTEMS = (
    ("iPhone", "iPhone"),
    ("iPad", "iPad"),
    ("Android", "Android"),
    ("CrOS", "ChromeOS"),
    ("Macintosh", "Mac"),
    ("Windows", "Windows"),
    ("Linux", "Linux"),
)
ORIGIN = re.compile(r"https?://[^/\s]+")


def _check_endpoint(url: str) -> str:
    if not url.startswith("https://") or len(url) < 12:
        raise ValueError("Not the address of a push service")
    return url


class Keys(BaseModel):
    p256dh: Annotated[str, Field(max_length=200)]
    auth: Annotated[str, Field(max_length=100)]


class DeviceIn(BaseModel):
    """A browser's subscription, as it gives it (PushSubscription.toJSON())."""

    endpoint: Annotated[str, Field(max_length=1000), AfterValidator(_check_endpoint)]
    keys: Keys

    @model_validator(mode="after")
    def _keys_work(self) -> "DeviceIn":
        if not push.valid_keys(self.keys.p256dh, self.keys.auth):
            raise ValueError("The subscription's keys aren't a browser's")
        return self


class DeviceOut(BaseModel):
    id: uuid.UUID
    # Its address at the push service, which tells a browser which device is itself.
    endpoint: str
    # Which browser on what, e.g. "Firefox on Android".
    label: str
    created_at: dt.datetime


class KeyOut(BaseModel):
    # The server's public key, which a browser subscribes with (applicationServerKey).
    public_key: str


def device_label(user_agent: str | None) -> str:
    """Which browser on what, from its User-Agent."""
    agent = user_agent or ""
    browser = next((name for mark, name in BROWSERS if mark in agent), None)
    system = next((name for mark, name in SYSTEMS if mark in agent), None)
    if browser and system:
        return f"{browser} on {system}"
    return browser or system or "A browser"


def _out(device: PushDevice) -> DeviceOut:
    return DeviceOut(
        id=device.id,
        endpoint=device.endpoint,
        label=device_label(device.user_agent),
        created_at=device.created_at,
    )


def _origin(request: Request) -> str:
    """The app's address as the browser sees it, which messages give as their sender."""
    origin = request.headers.get("origin", "")
    if ORIGIN.fullmatch(origin) and len(origin) <= 300:
        return origin
    return str(request.base_url).rstrip("/")[:300]


@router.get("/key")
def read_key(_: CurrentUser, settings: AppSettings) -> KeyOut:
    return KeyOut(public_key=push.public_key(settings.secrets_dir))


@router.get("/devices")
def list_devices(user: CurrentUser, db: DbSession) -> list[DeviceOut]:
    devices = db.scalars(
        select(PushDevice).where(PushDevice.user_id == user.id).order_by(PushDevice.created_at)
    )
    return [_out(d) for d in devices]


@router.post("/devices", status_code=status.HTTP_201_CREATED)
def add_device(body: DeviceIn, request: Request, user: CurrentUser, db: DbSession) -> DeviceOut:
    """Turn the app's own notifications on for the browser that sends this; sending it again
    changes nothing. With no notifications set up yet, they're set up to come this way."""
    device = db.scalar(select(PushDevice).where(PushDevice.endpoint == body.endpoint))
    if device is None:
        count = db.scalar(
            select(func.count()).select_from(PushDevice).where(PushDevice.user_id == user.id)
        )
        if (count or 0) >= MAX_DEVICES:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail=f"Notifications are on for {MAX_DEVICES} devices; remove one first",
            )
        device = PushDevice(endpoint=body.endpoint)
        db.add(device)
    device.user_id = user.id
    device.p256dh = body.keys.p256dh
    device.auth = body.keys.auth
    device.origin = _origin(request)
    device.user_agent = (request.headers.get("user-agent") or "")[:256] or None
    if db.get(NotificationSettings, user.id) is None:
        db.add(NotificationSettings(user_id=user.id, channel="app", url="", gear_alerted=[]))
    db.commit()
    return _out(device)


@router.delete("/devices/{device_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_device(device_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    device = db.get(PushDevice, device_id)
    if device is None or device.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Not found")
    db.delete(device)
    db.commit()
