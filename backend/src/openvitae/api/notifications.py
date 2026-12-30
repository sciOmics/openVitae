"""Where notifications go (an ntfy topic, a service through Apprise, or the app's own on your
devices), which are sent, and a test message."""

from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import AfterValidator, BaseModel, Field, model_validator

from openvitae.api.common import check_reachable, same_host
from openvitae.api.deps import AppSettings, BrowserOnly, CurrentUser, DbSession
from openvitae.config import Settings
from openvitae.crypto import decrypt, encrypt
from openvitae.models import NotificationSettings
from openvitae.services.notify import (
    APPRISE_FOR_LOCAL,
    NotifyFailed,
    apprise_services,
    destination_of,
    valid_apprise_address,
)

router = APIRouter(prefix="/notifications", tags=["notifications"])

NEEDS_A_TOPIC = "Use the full address of an ntfy topic, e.g. https://ntfy.sh/my-topic"


def _check_url(url: str) -> str:
    url = url.strip()
    if not url.startswith(("https://", "http://")) or len(url) < 12:
        raise ValueError(NEEDS_A_TOPIC)
    return url


TopicUrl = Annotated[str, Field(max_length=500), AfterValidator(_check_url)]
# app: the app's own notifications, on the devices where they're on (see api/push.py).
Channel = Literal["ntfy", "apprise", "app"]
WeighInDays = Annotated[int, Field(ge=1, le=60)]


class NotificationsOut(BaseModel):
    enabled: bool
    channel: Channel
    # The ntfy topic.
    url: str | None
    has_token: bool
    # The services the saved Apprise address sends to, by name: the address itself isn't
    # shown, as it carries their credentials.
    apprise_services: list[str]
    weekly_summary: bool
    gear_alerts: bool
    # Days without a weigh-in before a reminder (none when null).
    weigh_in_days: int | None
    load_alerts: bool


class NotificationsIn(BaseModel):
    channel: Channel = "ntfy"
    url: TopicUrl | None = None
    # An access token for a protected topic: leave out (or null) to keep the one saved, send
    # an empty string to remove it.
    token: Annotated[str, Field(max_length=200)] | None = None
    # With Apprise, e.g. tgram://bot-token/chat-id (several, separated by spaces): leave out
    # (or null) to keep the one saved.
    apprise_url: Annotated[str, Field(max_length=2000)] | None = None
    weekly_summary: bool = True
    gear_alerts: bool = True
    weigh_in_days: WeighInDays | None = None
    load_alerts: bool = False

    @model_validator(mode="after")
    def _ntfy_needs_a_topic(self) -> "NotificationsIn":
        if self.channel == "ntfy" and not self.url:
            raise ValueError(NEEDS_A_TOPIC)
        return self


def _out(entry: NotificationSettings | None, settings: Settings) -> NotificationsOut:
    if entry is None:
        return NotificationsOut(
            enabled=False,
            channel="ntfy",
            url=None,
            has_token=False,
            apprise_services=[],
            weekly_summary=True,
            gear_alerts=True,
            weigh_in_days=None,
            load_alerts=False,
        )
    apprise = entry.channel == "apprise" and entry.apprise_encrypted
    return NotificationsOut(
        enabled=True,
        channel=entry.channel if entry.channel in ("apprise", "app") else "ntfy",  # type: ignore[arg-type]
        url=entry.url or None,
        has_token=entry.token_encrypted is not None,
        apprise_services=(
            apprise_services(decrypt(settings.secrets_dir, entry.apprise_encrypted))
            if apprise
            else []
        ),
        weekly_summary=entry.weekly_summary,
        gear_alerts=entry.gear_alerts,
        weigh_in_days=entry.weigh_in_days,
        load_alerts=entry.load_alerts,
    )


@router.get("")
def read_notifications(user: CurrentUser, db: DbSession, settings: AppSettings) -> NotificationsOut:
    return _out(db.get(NotificationSettings, user.id), settings)


@router.put("", dependencies=[BrowserOnly])
def save_notifications(
    body: NotificationsIn, user: CurrentUser, db: DbSession, settings: AppSettings
) -> NotificationsOut:
    """Send notifications to an ntfy topic, through Apprise, or to the devices where the app's
    own are on. Tokens and Apprise addresses are stored encrypted; switching channel forgets the
    other one's."""
    entry = db.get(NotificationSettings, user.id)
    address = (body.apprise_url or "").strip()
    if body.channel == "ntfy":
        check_reachable(user, body.url)
    if body.channel == "apprise":
        if not user.reaches_local_network:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=APPRISE_FOR_LOCAL)
        if address and not valid_apprise_address(address):
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Apprise doesn't recognise that address: check it against its services",
            )
        if not address and (entry is None or not entry.apprise_encrypted):
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Give the Apprise address to use"
            )
    if entry is None:
        entry = NotificationSettings(user_id=user.id, url="", gear_alerted=[])
        db.add(entry)
    entry.channel = body.channel
    if body.channel == "ntfy":
        # The token is for one server: another one gets it only when it's given again.
        if same_host(entry.url or None, body.url) is False and body.token is None:
            entry.token_encrypted = None
        entry.url = body.url or ""
        entry.apprise_encrypted = None
        if body.token is not None:
            token = body.token.strip()
            entry.token_encrypted = encrypt(settings.secrets_dir, token) if token else None
    else:
        entry.url = ""
        entry.token_encrypted = None
        if body.channel == "app":
            entry.apprise_encrypted = None
        elif address:
            entry.apprise_encrypted = encrypt(settings.secrets_dir, address)
    entry.weekly_summary = body.weekly_summary
    entry.gear_alerts = body.gear_alerts
    entry.weigh_in_days = body.weigh_in_days
    if not body.load_alerts:
        entry.load_alerted = False  # so turning it back on starts afresh
    entry.load_alerts = body.load_alerts
    db.commit()
    return _out(entry, settings)


@router.delete("", status_code=status.HTTP_204_NO_CONTENT, dependencies=[BrowserOnly])
def stop_notifications(user: CurrentUser, db: DbSession) -> None:
    entry = db.get(NotificationSettings, user.id)
    if entry is not None:
        db.delete(entry)
        db.commit()


@router.post("/test", status_code=status.HTTP_204_NO_CONTENT)
def send_test(request: Request, user: CurrentUser, db: DbSession, settings: AppSettings) -> None:
    """Send a test message to where notifications go."""
    entry = db.get(NotificationSettings, user.id)
    if entry is None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Save where to send them first")
    try:
        request.app.state.notify_sender(
            destination_of(settings, entry),
            "openVitae",
            "Notifications work: what you chose in Settings will arrive here.",
        )
    except NotifyFailed as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail=f"Not sent: {error}") from None
    finally:
        db.commit()  # forgets the devices whose subscriptions have ended
