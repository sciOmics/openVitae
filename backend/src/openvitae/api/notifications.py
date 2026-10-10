"""Where notifications go (an ntfy topic), which are sent, and a test message."""

from typing import Annotated

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import AfterValidator, BaseModel, Field

from openvitae.api.deps import AppSettings, BrowserOnly, CurrentUser, DbSession
from openvitae.crypto import encrypt
from openvitae.models import NotificationSettings
from openvitae.services.notify import NotifyFailed, token_of

router = APIRouter(prefix="/notifications", tags=["notifications"])


def _check_url(url: str) -> str:
    url = url.strip()
    if not url.startswith(("https://", "http://")) or len(url) < 12:
        raise ValueError("Use the full address of an ntfy topic, e.g. https://ntfy.sh/my-topic")
    return url


TopicUrl = Annotated[str, Field(max_length=500), AfterValidator(_check_url)]


WeighInDays = Annotated[int, Field(ge=1, le=60)]


class NotificationsOut(BaseModel):
    enabled: bool
    url: str | None
    has_token: bool
    weekly_summary: bool
    gear_alerts: bool
    # Days without a weigh-in before a reminder (none when null).
    weigh_in_days: int | None
    load_alerts: bool


class NotificationsIn(BaseModel):
    url: TopicUrl
    # An access token for a protected topic: leave out (or null) to keep the one saved, send
    # an empty string to remove it.
    token: Annotated[str, Field(max_length=200)] | None = None
    weekly_summary: bool = True
    gear_alerts: bool = True
    weigh_in_days: WeighInDays | None = None
    load_alerts: bool = False


def _out(entry: NotificationSettings | None) -> NotificationsOut:
    if entry is None:
        return NotificationsOut(
            enabled=False,
            url=None,
            has_token=False,
            weekly_summary=True,
            gear_alerts=True,
            weigh_in_days=None,
            load_alerts=False,
        )
    return NotificationsOut(
        enabled=True,
        url=entry.url,
        has_token=entry.token_encrypted is not None,
        weekly_summary=entry.weekly_summary,
        gear_alerts=entry.gear_alerts,
        weigh_in_days=entry.weigh_in_days,
        load_alerts=entry.load_alerts,
    )


@router.get("")
def read_notifications(user: CurrentUser, db: DbSession) -> NotificationsOut:
    return _out(db.get(NotificationSettings, user.id))


@router.put("", dependencies=[BrowserOnly])
def save_notifications(
    body: NotificationsIn, user: CurrentUser, db: DbSession, settings: AppSettings
) -> NotificationsOut:
    """Send notifications to an ntfy topic. The token is stored encrypted."""
    entry = db.get(NotificationSettings, user.id)
    if entry is None:
        entry = NotificationSettings(user_id=user.id, url=body.url, gear_alerted=[])
        db.add(entry)
    entry.url = body.url
    entry.weekly_summary = body.weekly_summary
    entry.gear_alerts = body.gear_alerts
    entry.weigh_in_days = body.weigh_in_days
    if not body.load_alerts:
        entry.load_alerted = False  # so turning it back on starts afresh
    entry.load_alerts = body.load_alerts
    if body.token is not None:
        token = body.token.strip()
        entry.token_encrypted = encrypt(settings.secrets_dir, token) if token else None
    db.commit()
    return _out(entry)


@router.delete("", status_code=status.HTTP_204_NO_CONTENT, dependencies=[BrowserOnly])
def stop_notifications(user: CurrentUser, db: DbSession) -> None:
    entry = db.get(NotificationSettings, user.id)
    if entry is not None:
        db.delete(entry)
        db.commit()


@router.post("/test", status_code=status.HTTP_204_NO_CONTENT)
def send_test(request: Request, user: CurrentUser, db: DbSession, settings: AppSettings) -> None:
    """Send a test message to the topic that's saved."""
    entry = db.get(NotificationSettings, user.id)
    if entry is None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Save a topic first")
    try:
        request.app.state.notify_sender(
            entry.url,
            "openVitae",
            "Notifications work: what you chose in Settings will arrive here.",
            token_of(settings, entry),
        )
    except NotifyFailed as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail=f"Not sent: {error}") from None
