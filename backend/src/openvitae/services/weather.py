"""The weather at the start of outdoor activities, from Open-Meteo (free for non-commercial
use, no account or key).

Off unless switched on in the profile. Only the start area, rounded to 0.1° (about 10 km), and
the day are sent. The result is kept with the activity (``extra["weather"]``), and fills its
temperature and humidity when you didn't enter them.
"""

import datetime as dt
import json
import logging
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from openvitae import __version__
from openvitae.config import Settings
from openvitae.models import Activity, ActivityStream, Profile
from openvitae.services import streams

log = logging.getLogger(__name__)

ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
# The archive lags a few days behind; more recent days come from the forecast service.
ARCHIVE_DELAY = dt.timedelta(days=6)
HOURLY = (
    "temperature_2m",
    "relative_humidity_2m",
    "apparent_temperature",
    "precipitation",
    "wind_speed_10m",
    "weather_code",
)
PER_RUN = 20

Getter = Callable[[str, dict[str, str]], dict[str, Any]]


class WeatherUnavailable(Exception):
    """Open-Meteo couldn't be reached or answered with an error: try again later."""


def http_get(url: str, params: dict[str, str]) -> dict[str, Any]:
    """The JSON answer. A request Open-Meteo refuses (4xx, e.g. a day it has no data for) comes
    back as its error; an outage or a network problem raises WeatherUnavailable."""
    request = urllib.request.Request(
        f"{url}?{urllib.parse.urlencode(params)}",
        headers={"User-Agent": f"openVitae/{__version__}"},
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return json.loads(response.read())
    except urllib.error.HTTPError as error:
        if 400 <= error.code < 500:
            return {"error": True, "reason": f"HTTP {error.code}"}
        raise WeatherUnavailable(str(error)) from error
    except (OSError, ValueError) as error:
        raise WeatherUnavailable(str(error)) from error


def _number(value: Any) -> float | None:
    return float(value) if isinstance(value, int | float) and not isinstance(value, bool) else None


def weather_at(
    lat: float,
    lon: float,
    start_at: dt.datetime,
    get: Getter = http_get,
    now: dt.datetime | None = None,
) -> dict[str, Any] | None:
    """The weather in the hour nearest ``start_at`` around (lat, lon); None when there's none."""
    now = now or dt.datetime.now(dt.UTC)
    nearest = (start_at + dt.timedelta(minutes=30)).replace(minute=0, second=0, microsecond=0)
    day = nearest.astimezone(dt.UTC).date()
    url = ARCHIVE_URL if nearest < now - ARCHIVE_DELAY else FORECAST_URL
    data = get(
        url,
        {
            "latitude": f"{round(lat, 1):.1f}",
            "longitude": f"{round(lon, 1):.1f}",
            "start_date": day.isoformat(),
            "end_date": day.isoformat(),
            "hourly": ",".join(HOURLY),
            "timezone": "UTC",
            "wind_speed_unit": "ms",
        },
    )
    if data.get("error"):
        return None
    hourly = data.get("hourly") or {}
    wanted = nearest.astimezone(dt.UTC).strftime("%Y-%m-%dT%H:00")
    try:
        index = (hourly.get("time") or []).index(wanted)
    except ValueError:
        return None

    def value(name: str) -> float | None:
        column = hourly.get(name) or []
        return _number(column[index]) if index < len(column) else None

    weather = {
        "temperature_c": value("temperature_2m"),
        "feels_like_c": value("apparent_temperature"),
        "humidity_pct": value("relative_humidity_2m"),
        "precipitation_mm": value("precipitation"),
        "wind_speed_ms": value("wind_speed_10m"),
        "code": value("weather_code"),
    }
    if weather["temperature_c"] is None:
        return None
    if weather["code"] is not None:
        weather["code"] = int(weather["code"])
    return {**weather, "source": "open-meteo"}


def apply_weather(activity: Activity, weather: dict[str, Any] | None) -> None:
    """Keep the weather with the activity; fill temperature and humidity if they're empty."""
    if weather is None:
        activity.extra = {**activity.extra, "weather": {"unavailable": True}}
        return
    activity.extra = {**activity.extra, "weather": weather}
    temperature = weather.get("temperature_c")
    if activity.temperature_c is None and temperature is not None and -60 <= temperature <= 60:
        activity.temperature_c = temperature
    humidity = weather.get("humidity_pct")
    if activity.humidity_pct is None and humidity is not None and 0 <= humidity <= 100:
        activity.humidity_pct = humidity


def _start_position(stream: ActivityStream) -> tuple[float, float] | None:
    columns = streams.decode(stream.data)
    for lat, lon in zip(columns.get("lat", []), columns.get("lon", []), strict=False):
        if lat is not None and lon is not None:
            return lat, lon
    return None


def waiting(db: Session, limit: int) -> list[tuple[Activity, ActivityStream]]:
    """Activities with a route and a start time, of people who switched lookups on, that
    don't have their weather yet; newest first."""
    query = (
        select(Activity, ActivityStream)
        .join(ActivityStream, ActivityStream.activity_id == Activity.id)
        .join(Profile, Profile.user_id == Activity.user_id)
        .where(
            Profile.weather_lookup.is_(True),
            ActivityStream.has_route.is_(True),
            # Not until samples a lean backup left out are rebuilt from the original file.
            func.length(ActivityStream.data) > 0,
            Activity.start_at.is_not(None),
            func.json_extract(Activity.extra, "$.weather").is_(None),
        )
        .order_by(Activity.start_at.desc())
        .limit(limit)
    )
    return [(activity, stream) for activity, stream in db.execute(query).all()]


def look_up_weather(
    settings: Settings,
    session_factory: sessionmaker,
    get: Getter = http_get,
    delay_s: float = 1.0,
) -> int:
    """Fill in the weather for a batch of activities. Returns how many were looked up."""
    done = 0
    with session_factory() as db:
        for activity, stream in waiting(db, PER_RUN):
            position = _start_position(stream)
            try:
                weather = weather_at(*position, activity.start_at, get) if position else None
            except WeatherUnavailable as error:
                log.info("Weather lookup stopped for now: %s", error)
                break
            apply_weather(activity, weather)
            db.commit()
            done += 1
            time.sleep(delay_s)
    return done
