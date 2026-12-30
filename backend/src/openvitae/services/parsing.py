"""Reading activity recordings: FIT files (with Garmin's SDK), GPX and TCX.

Each parser returns one ``ParsedActivity`` per session, in SI units (a multisport FIT file holds
several). Nothing here touches the database: services/recordings.py decides what to keep.
"""

import datetime as dt
import math
import statistics
from collections.abc import Iterator
from dataclasses import dataclass, field
from typing import Any
from xml.etree.ElementTree import Element

from defusedxml import DefusedXmlException
from defusedxml.ElementTree import ParseError, fromstring
from garmin_fit_sdk import FIT_EPOCH_S, Decoder, Profile, Stream

from openvitae.services.streams import Columns, tidy

SEMICIRCLE_DEGREES = 180 / 2**31
EARTH_RADIUS_M = 6_371_008.8
# Slower than this between two samples (m/s, 1.8 km/h) counts as stopped.
MOVING_SPEED = 0.5
# Altitude changes smaller than this (m) are treated as noise when adding up climbing.
CLIMB_THRESHOLD_M = 2.0
# In averages over time, a sample counts for at most this long (s): longer gaps are pauses.
MAX_SAMPLE_SPAN_S = 30
# Activities whose cadence counts both feet; devices often store one foot (strides per minute).
FOOT_TYPES = frozenset({"run", "trail_run", "treadmill_run", "walk", "hike"})

# FIT sport and sub-sport -> activity type; (sport, None) covers every other sub-sport.
FIT_TYPES: dict[tuple[str, str | None], str] = {
    ("running", "trail"): "trail_run",
    ("running", "treadmill"): "treadmill_run",
    ("running", "indoor_running"): "treadmill_run",
    ("running", "virtual_activity"): "treadmill_run",
    ("running", None): "run",
    ("walking", None): "walk",
    ("hiking", None): "hike",
    ("cycling", None): "bike",
    ("e_biking", None): "bike",
    ("swimming", None): "swim",
    ("floor_climbing", None): "stair_climber",
    ("fitness_equipment", "stair_climbing"): "stair_climber",
    ("training", "strength_training"): "strength",
    ("training", "yoga"): "yoga",
    ("training", "flexibility_training"): "mobility",
    ("training", "pilates"): "mobility",
    ("mobility", None): "mobility",
}
# Activity types named in GPX <type> and TCX Sport, lowercased with spaces as underscores.
WORD_TYPES = {
    "running": "run",
    "run": "run",
    "street_running": "run",
    "road_running": "run",
    "trail_running": "trail_run",
    "trail_run": "trail_run",
    "treadmill_running": "treadmill_run",
    "walking": "walk",
    "walk": "walk",
    "hiking": "hike",
    "hike": "hike",
    "cycling": "bike",
    "biking": "bike",
    "ride": "bike",
    "road_biking": "bike",
    "mountain_biking": "bike",
    "swimming": "swim",
    "open_water_swimming": "swim",
}
# Sub-sports that say what the ground was like.
TERRAINS = {
    "trail": "trail",
    "track": "track",
    "treadmill": "treadmill",
    "indoor_running": "treadmill",
    "road": "road",
    "street": "road",
    "mixed_surface": "mixed",
    "gravel_cycling": "gravel",
}
TYPE_TERRAINS = {"trail_run": "trail", "treadmill_run": "treadmill"}


class FileProblem(Exception):
    """A file that can't be imported; the message is shown to the user."""


class NotAnActivity(FileProblem):
    """A valid file that holds something else, such as sleep or daily step counts."""


@dataclass
class ParsedLap:
    start_at: dt.datetime | None = None
    duration_s: float | None = None
    moving_s: float | None = None
    distance_m: float | None = None
    elevation_gain_m: float | None = None
    elevation_loss_m: float | None = None
    avg_hr: int | None = None
    max_hr: int | None = None
    avg_cadence: int | None = None
    avg_power_w: int | None = None
    calories: int | None = None
    intensity: str | None = None
    trigger: str | None = None


@dataclass
class ParsedSet:
    """A strength set a watch recorded: what it took the exercise to be, and the numbers."""

    start_at: dt.datetime | None
    # The FIT exercise category ("bench_press") and name within it ("barbell_bench_press").
    category: str | None
    name: str | None
    reps: int | None
    weight_kg: float | None
    unit: str | None  # kg | lb, as the watch showed it
    duration_s: float | None


@dataclass
class ParsedActivity:
    kind: str  # fit | gpx | tcx
    # Identifies the recording, so another copy of the same file is recognised.
    external_id: str
    type: str
    start_at: dt.datetime
    # Local time minus UTC at the start, when the file says (FIT does; GPX and TCX don't).
    utc_offset: dt.timedelta | None = None
    title: str | None = None
    # The device's name for the activity profile, e.g. "Trail Run" or one you named yourself.
    profile_name: str | None = None
    terrain: str | None = None
    device: str | None = None
    duration_s: float | None = None
    moving_s: float | None = None
    distance_m: float | None = None
    elevation_gain_m: float | None = None
    elevation_loss_m: float | None = None
    start_altitude_m: float | None = None
    avg_hr: int | None = None
    max_hr: int | None = None
    avg_cadence: int | None = None
    calories: int | None = None
    rpe: int | None = None
    laps: list[ParsedLap] = field(default_factory=list)
    samples: Columns = field(default_factory=dict)
    # What the device worked out about the effort: aerobic_effect and anaerobic_effect
    # (Garmin's training effect, 0 to 5), training_load.
    training: dict[str, float] = field(default_factory=dict)
    # Strength sets, in order (FIT only).
    sets: list[ParsedSet] = field(default_factory=list)
    # Guesses and repairs, reported with the import.
    notes: list[str] = field(default_factory=list)


def sniff(content: bytes) -> str | None:
    """The kind of recording, judged from the content rather than the file name."""
    if len(content) >= 12 and content[8:12] == b".FIT":
        return "fit"
    head = content[:2048].lower()
    if b"<trainingcenterdatabase" in head:
        return "tcx"
    if b"<gpx" in head:
        return "gpx"
    return None


def parse(kind: str, content: bytes, fallback_id: str) -> list[ParsedActivity]:
    """Read a recording. ``fallback_id`` identifies it if the file has no id of its own."""
    if kind == "fit":
        return parse_fit(content, fallback_id)
    if kind == "gpx":
        return parse_gpx(content)
    if kind == "tcx":
        return parse_tcx(content)
    raise FileProblem("Not a FIT, GPX or TCX file")


# --- Numbers ---------------------------------------------------------------------------------


def _num(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    if math.isnan(value) or math.isinf(value):
        return None
    return float(value)


def _int(value: Any) -> int | None:
    number = _num(value)
    return None if number is None else round(number)


def _positive(value: Any) -> float | None:
    number = _num(value)
    return number if number is not None and number > 0 else None


def _haversine(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = phi2 - phi1
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(a)))


def _cumulative_distance(lat: list, lon: list) -> list[float | None]:
    """Distance from the start at each sample, along the positions (None before the first)."""
    total = 0.0
    previous: tuple[float, float] | None = None
    result: list[float | None] = []
    for la, lo in zip(lat, lon, strict=True):
        if la is not None and lo is not None:
            if previous is not None:
                total += _haversine(previous[0], previous[1], la, lo)
            previous = (la, lo)
        result.append(total if previous is not None else None)
    return result


def _climb(altitudes: list) -> tuple[float, float] | None:
    """Metres climbed and descended: lightly smoothed, ignoring wiggles under the threshold."""
    values = [a for a in altitudes if a is not None]
    if len(values) < 2:
        return None
    smoothed = [statistics.fmean(values[max(0, i - 2) : i + 3]) for i in range(len(values))]
    gain = loss = 0.0
    reference = smoothed[0]
    for altitude in smoothed[1:]:
        if altitude - reference >= CLIMB_THRESHOLD_M:
            gain += altitude - reference
            reference = altitude
        elif reference - altitude >= CLIMB_THRESHOLD_M:
            loss += reference - altitude
            reference = altitude
    return gain, loss


def _weighted_mean(times: list, values: list, *, skip_zero: bool = False) -> float | None:
    """Average over time: each sample counts for the time until the next one."""
    total = weight = 0.0
    for i, value in enumerate(values):
        if value is None or (skip_zero and value == 0):
            continue
        span = min(times[i + 1] - times[i], MAX_SAMPLE_SPAN_S) if i + 1 < len(times) else 1
        if span <= 0:
            continue
        total += value * span
        weight += span
    return total / weight if weight else None


def _moving_time(times: list, distances: list) -> float | None:
    if not any(d is not None for d in distances):
        return None
    moving = 0.0
    for i in range(1, len(times)):
        span = times[i] - times[i - 1]
        if span <= 0 or distances[i] is None or distances[i - 1] is None:
            continue
        if (distances[i] - distances[i - 1]) / span >= MOVING_SPEED:
            moving += span
    return moving


def _fill_from_samples(activity: ParsedActivity) -> None:
    """Work out whatever totals the file didn't state from its samples."""
    samples = activity.samples
    times = samples.get("t") or []
    if len(times) < 2:
        return
    distances = samples.get("dist") or [None] * len(times)
    if activity.duration_s is None:
        activity.duration_s = times[-1] - times[0]
    if activity.distance_m is None:
        known = [d for d in distances if d is not None]
        if known and known[-1] > 0:
            activity.distance_m = known[-1]
    if activity.moving_s is None:
        activity.moving_s = _moving_time(times, distances)
    altitudes = samples.get("alt") or []
    if activity.elevation_gain_m is None and (climb := _climb(altitudes)):
        activity.elevation_gain_m, activity.elevation_loss_m = climb
    if activity.start_altitude_m is None:
        activity.start_altitude_m = next((a for a in altitudes if a is not None), None)
    heart = samples.get("hr") or []
    if activity.avg_hr is None:
        activity.avg_hr = _int(_weighted_mean(times, heart))
    if activity.max_hr is None:
        activity.max_hr = max((h for h in heart if h is not None), default=None)
    if activity.avg_cadence is None:
        activity.avg_cadence = _int(_weighted_mean(times, samples.get("cad") or [], skip_zero=True))


def _per_minute_both_feet(cadence: list) -> list:
    """Cadence as steps per minute: doubled when the file counts one foot (strides)."""
    known = [c for c in cadence if c]
    if not known or statistics.median(known) >= 120:
        return cadence
    return [None if c is None else c * 2 for c in cadence]


def _terrain(activity_type: str, sub_sport: str | None) -> str | None:
    if activity_type in TYPE_TERRAINS:
        return TYPE_TERRAINS[activity_type]
    if activity_type in {"run", "walk", "hike", "bike"} and sub_sport:
        return TERRAINS.get(sub_sport)
    return None


def _guess_type(activity: ParsedActivity) -> str:
    """For files that don't say: walking, running or cycling speed."""
    moving = activity.moving_s or activity.duration_s
    if not activity.distance_m or not moving:
        return "other"
    speed = activity.distance_m / moving
    activity.notes.append("The file doesn't say what kind of activity it was; guessed from speed")
    if speed < 1.9:
        return "walk"
    return "run" if speed < 6.0 else "bike"


# --- FIT -------------------------------------------------------------------------------------


def fit_type(sport: str | None, sub_sport: str | None) -> str:
    sport = sport or "generic"
    return FIT_TYPES.get((sport, sub_sport)) or FIT_TYPES.get((sport, None)) or "other"


def _degrees(semicircles: Any, limit: float) -> float | None:
    value = _num(semicircles)
    if value is None:
        return None
    degrees = value * SEMICIRCLE_DEGREES
    return degrees if -limit <= degrees <= limit else None


def _fit_cadence(whole: Any, fraction: Any, both_feet: bool) -> float | None:
    value = _num(whole)
    if value is None:
        return None
    value += _num(fraction) or 0
    return value * 2 if both_feet else value


def _fit_id(file_id: dict[str, Any]) -> str | None:
    created = file_id.get("time_created")
    if not isinstance(created, dt.datetime):
        return None
    maker = str(file_id.get("manufacturer") or "unknown")[:30]
    serial = file_id.get("serial_number")
    device = f"{maker}-{serial}" if serial is not None else maker
    return f"fit:{device}-{int(created.timestamp())}"


def _fit_device(file_id: dict[str, Any]) -> str | None:
    maker = file_id.get("manufacturer")
    if not isinstance(maker, str) or maker == "development":
        return None
    product = file_id.get("garmin_product") or file_id.get("product_name")
    name = maker.replace("_", " ").title()
    return f"{name} {product}" if isinstance(product, str) else name


def _fit_offset(activity: dict[str, Any]) -> dt.timedelta | None:
    """The device's UTC offset, from the activity's local and UTC timestamps."""
    local, utc = activity.get("local_timestamp"), activity.get("timestamp")
    if not isinstance(local, int) or not isinstance(utc, dt.datetime):
        return None
    local_as_utc = dt.datetime.fromtimestamp(local + FIT_EPOCH_S, dt.UTC)
    # Offsets are whole quarter hours; the two timestamps can be a second apart.
    seconds = round((local_as_utc - utc).total_seconds() / 900) * 900
    return dt.timedelta(seconds=seconds) if abs(seconds) <= 14 * 3600 else None


def _fit_rpe(value: Any) -> int | None:
    """Garmin stores perceived effort as 10 to 100; other devices may use 1 to 10."""
    number = _num(value)
    if not number:
        return None
    rpe = round(number / 10) if number > 10 else round(number)
    return min(10, max(1, rpe))


def _fit_training(session: dict[str, Any]) -> dict[str, float]:
    """Garmin's training effect for the session (0 to 5), when the device recorded it."""
    found = {}
    for key, name in (
        ("aerobic_effect", "total_training_effect"),
        ("anaerobic_effect", "total_anaerobic_training_effect"),
    ):
        value = _num(session.get(name))
        if value is not None and 0 <= value <= 5:
            found[key] = round(value, 1)
    return found


def _fit_samples(records: list[dict], start: dt.datetime, both_feet: bool) -> Columns:
    columns: Columns = {
        "t": [],
        "lat": [],
        "lon": [],
        "alt": [],
        "dist": [],
        "speed": [],
        "hr": [],
        "cad": [],
        "power": [],
        "temp": [],
    }
    for record in records:
        t = (record["timestamp"] - start).total_seconds()
        altitude = record.get("enhanced_altitude", record.get("altitude"))
        speed = record.get("enhanced_speed", record.get("speed"))
        row = {
            "lat": _degrees(record.get("position_lat"), 90),
            "lon": _degrees(record.get("position_long"), 180),
            "alt": _num(altitude),
            "dist": _num(record.get("distance")),
            "speed": _num(speed),
            "hr": _num(record.get("heart_rate")),
            "cad": _fit_cadence(record.get("cadence"), record.get("fractional_cadence"), both_feet),
            "power": _num(record.get("power")),
            "temp": _num(record.get("temperature")),
        }
        if columns["t"] and columns["t"][-1] == t:
            # Devices sometimes write two records for one second: fill in the gaps.
            for channel, value in row.items():
                if columns[channel][-1] is None:
                    columns[channel][-1] = value
            continue
        columns["t"].append(t)
        for channel, value in row.items():
            columns[channel].append(value)
    return tidy(columns)


def _fit_lap(lap: dict[str, Any], both_feet: bool) -> ParsedLap:
    start = lap.get("start_time")
    cadence = _fit_cadence(lap.get("avg_cadence"), lap.get("avg_fractional_cadence"), both_feet)
    trigger = lap.get("lap_trigger")
    return ParsedLap(
        start_at=start if isinstance(start, dt.datetime) else None,
        duration_s=_num(lap.get("total_elapsed_time")),
        moving_s=_num(lap.get("total_timer_time")),
        distance_m=_num(lap.get("total_distance")),
        elevation_gain_m=_num(lap.get("total_ascent")),
        elevation_loss_m=_num(lap.get("total_descent")),
        avg_hr=_int(lap.get("avg_heart_rate")),
        max_hr=_int(lap.get("max_heart_rate")),
        avg_cadence=_int(cadence),
        avg_power_w=_int(lap.get("avg_power")),
        calories=_int(lap.get("total_calories")),
        intensity=str(lap["intensity"])[:20] if lap.get("intensity") is not None else None,
        trigger=str(trigger)[:20] if trigger is not None else None,
    )


def _timestamp(message: dict[str, Any], key: str = "timestamp") -> dt.datetime | None:
    value = message.get(key)
    return value if isinstance(value, dt.datetime) else None


def _first(value: Any) -> Any:
    """A FIT field that may hold one value or a list of them."""
    if isinstance(value, list | tuple):
        return value[0] if value else None
    return value


def _set_time(raw: dict[str, Any]) -> dt.datetime | None:
    return _timestamp(raw, "start_time") or _timestamp(raw)


def _fit_set(raw: dict[str, Any]) -> ParsedSet:
    category = _first(raw.get("category"))
    if isinstance(category, int):
        category = Profile["types"]["exercise_category"].get(category)
    subtype = _first(raw.get("category_subtype"))
    name = None
    if isinstance(category, str) and isinstance(subtype, int):
        name = Profile["types"].get(f"{category}_exercise_name", {}).get(subtype)
    unit = raw.get("weight_display_unit")
    reps = _int(raw.get("repetitions"))
    return ParsedSet(
        start_at=_set_time(raw),
        category=category if isinstance(category, str) and category != "unknown" else None,
        name=name if isinstance(name, str) else None,
        reps=reps if reps else None,
        weight_kg=_positive(raw.get("weight")),
        unit="lb" if unit == "pound" else "kg" if unit == "kilogram" else None,
        duration_s=_positive(raw.get("duration")),
    )


def parse_fit(content: bytes, fallback_id: str) -> list[ParsedActivity]:
    if not Decoder(Stream.from_byte_array(content)).is_fit():
        raise FileProblem("This isn't a FIT file")
    messages, errors = Decoder(Stream.from_byte_array(content)).read()
    file_id = (messages.get("file_id_mesgs") or [{}])[0]
    file_type = file_id.get("type")
    if file_type is not None and file_type != "activity":
        what = str(file_type).replace("_", " ")
        raise NotAnActivity(f"Not an activity: this FIT file holds {what} data")

    records = sorted(
        (r for r in messages.get("record_mesgs", []) if _timestamp(r)),
        key=lambda r: r["timestamp"],
    )
    sessions = [
        s
        for s in messages.get("session_mesgs", [])
        if _timestamp(s, "start_time") and s.get("sport") != "transition"
    ]
    notes: list[str] = []
    if errors:
        if not sessions and not records:
            raise FileProblem("The file is damaged and couldn't be read")
        notes.append("The file is damaged or cut short; imported what could be read")
    if not sessions:
        if not records:
            raise FileProblem("The file holds no activity data")
        sport = (messages.get("sport_mesgs") or [{}])[0]
        sessions = [
            {
                "start_time": records[0]["timestamp"],
                "sport": sport.get("sport"),
                "sub_sport": sport.get("sub_sport"),
            }
        ]
        notes.append("The file has no summary, so totals were worked out from its samples")

    laps = [lap for lap in messages.get("lap_mesgs", []) if _timestamp(lap, "start_time")]
    # Strength sets, without the rests between them.
    sets = [
        s for s in messages.get("set_mesgs", []) if s.get("set_type") == "active" and _set_time(s)
    ]
    sets.sort(key=lambda s: _set_time(s))
    profiles = [s.get("name") for s in messages.get("sport_mesgs", [])]
    offset = _fit_offset((messages.get("activity_mesgs") or [{}])[0])
    device = _fit_device(file_id)
    base_id = _fit_id(file_id) or fallback_id

    parsed: list[ParsedActivity] = []
    sessions.sort(key=lambda s: s["start_time"])
    for index, session in enumerate(sessions):
        start: dt.datetime = session["start_time"]
        elapsed = _positive(session.get("total_elapsed_time"))
        if elapsed is not None:
            end = start + dt.timedelta(seconds=elapsed)
        elif index + 1 < len(sessions):
            end = sessions[index + 1]["start_time"]
        else:
            end = records[-1]["timestamp"] if records else start
        sport = session.get("sport")
        sub_sport = session.get("sub_sport")
        activity_type = fit_type(
            str(sport) if sport is not None else None,
            str(sub_sport) if sub_sport is not None else None,
        )
        both_feet = activity_type in FOOT_TYPES
        profile = session.get("sport_profile_name") or (
            profiles[index] if index < len(profiles) else None
        )
        activity = ParsedActivity(
            kind="fit",
            external_id=base_id if index == 0 else f"{base_id}#{index + 1}",
            type=activity_type,
            start_at=start,
            utc_offset=offset,
            profile_name=profile if isinstance(profile, str) and profile.strip() else None,
            terrain=_terrain(activity_type, str(sub_sport) if sub_sport else None),
            device=device,
            duration_s=elapsed,
            moving_s=_positive(session.get("total_timer_time")),
            distance_m=_positive(session.get("total_distance")),
            elevation_gain_m=_num(session.get("total_ascent")),
            elevation_loss_m=_num(session.get("total_descent")),
            avg_hr=_int(session.get("avg_heart_rate")),
            max_hr=_int(session.get("max_heart_rate")),
            avg_cadence=_int(
                _fit_cadence(
                    session.get("avg_cadence"), session.get("avg_fractional_cadence"), both_feet
                )
            ),
            calories=_int(session.get("total_calories")),
            rpe=_fit_rpe(session.get("workout_rpe")),
            training=_fit_training(session),
            notes=list(notes),
        )
        in_session = [r for r in records if start <= r["timestamp"] <= end]
        activity.samples = _fit_samples(in_session, start, both_feet)
        activity.laps = [
            _fit_lap(lap, both_feet) for lap in laps if start <= lap["start_time"] <= end
        ]
        activity.sets = [_fit_set(raw) for raw in sets if start <= _set_time(raw) <= end]
        _fill_from_samples(activity)
        parsed.append(activity)
    return parsed


# --- XML (GPX and TCX) -----------------------------------------------------------------------


def _xml(content: bytes, what: str) -> Element:
    content = content.removeprefix(b"\xef\xbb\xbf").lstrip()
    try:
        return fromstring(content, forbid_dtd=True)
    except (ParseError, DefusedXmlException, ValueError) as error:
        raise FileProblem(f"This {what} file isn't valid XML") from error


def _name(element: Element) -> str:
    """A tag without its namespace."""
    return element.tag.rsplit("}", 1)[-1]


def _children(element: Element | None, name: str) -> Iterator[Element]:
    if element is None:
        return iter(())
    return (child for child in element if _name(child) == name)


def _child(element: Element | None, *path: str) -> Element | None:
    for name in path:
        element = next(_children(element, name), None)
    return element


def _text(element: Element | None, *path: str) -> str | None:
    found = _child(element, *path)
    if found is None or found.text is None:
        return None
    return found.text.strip() or None


def _float(text: str | None) -> float | None:
    if text is None:
        return None
    try:
        return _num(float(text))
    except ValueError:
        return None


def _time(text: str | None) -> dt.datetime | None:
    if not text:
        return None
    try:
        value = dt.datetime.fromisoformat(text)
    except ValueError:
        return None
    # Times without a zone are UTC in both formats.
    return value.replace(tzinfo=dt.UTC) if value.tzinfo is None else value.astimezone(dt.UTC)


# Extension values by lowercased tag: Garmin's TrackPointExtension, Strava's power and others.
EXTENSION_FIELDS = {
    "hr": "hr",
    "heartrate": "hr",
    "cad": "cad",
    "cadence": "cad",
    "runcadence": "cad",
    "avgruncadence": "cad",
    "power": "power",
    "watts": "power",
    "avgwatts": "power",
    "atemp": "temp",
    "temp": "temp",
    "speed": "speed",
}


def _extensions(element: Element | None) -> dict[str, float]:
    values: dict[str, float] = {}
    extensions = _child(element, "Extensions")
    if extensions is None:
        extensions = _child(element, "extensions")
    if extensions is None:
        return values
    for node in extensions.iter():
        key = EXTENSION_FIELDS.get(_name(node).lower())
        if key and key not in values and (value := _float(node.text)) is not None:
            values[key] = value
    return values


@dataclass
class _Point:
    time: dt.datetime
    lat: float | None = None
    lon: float | None = None
    alt: float | None = None
    dist: float | None = None
    speed: float | None = None
    hr: float | None = None
    cad: float | None = None
    power: float | None = None
    temp: float | None = None


def _columns(points: list[_Point], start: dt.datetime) -> Columns:
    columns: Columns = {"t": [(p.time - start).total_seconds() for p in points]}
    for channel in ("lat", "lon", "alt", "dist", "speed", "hr", "cad", "power", "temp"):
        columns[channel] = [getattr(p, channel) for p in points]
    if not any(d is not None for d in columns["dist"]):
        columns["dist"] = _cumulative_distance(columns["lat"], columns["lon"])
    return columns


def _finish(activity: ParsedActivity, columns: Columns, *, known_type: bool) -> None:
    """Totals from the samples, then the type (guessed from speed if unknown), then cadence."""
    activity.samples = tidy(columns)
    _fill_from_samples(activity)
    if not known_type:
        activity.type = _guess_type(activity)
    if activity.type in FOOT_TYPES and "cad" in activity.samples:
        doubled = _per_minute_both_feet(activity.samples["cad"])
        if doubled is not activity.samples["cad"]:
            activity.samples["cad"] = doubled
            activity.avg_cadence = None
            for lap in activity.laps:
                lap.avg_cadence = lap.avg_cadence * 2 if lap.avg_cadence else lap.avg_cadence
            _fill_from_samples(activity)
    activity.terrain = activity.terrain or TYPE_TERRAINS.get(activity.type)


def _word_type(word: str | None) -> str | None:
    if not word:
        return None
    return WORD_TYPES.get(word.strip().lower().replace(" ", "_").replace("-", "_"))


# --- GPX -------------------------------------------------------------------------------------


def parse_gpx(content: bytes) -> list[ParsedActivity]:
    root = _xml(content, "GPX")
    if _name(root) != "gpx":
        raise FileProblem("This isn't a GPX file")
    points: list[_Point] = []
    name = kind = None
    untimed = 0
    for track in _children(root, "trk"):
        name = name or _text(track, "name")
        kind = kind or _text(track, "type")
        for segment in _children(track, "trkseg"):
            for node in _children(segment, "trkpt"):
                time = _time(_text(node, "time"))
                if time is None:
                    untimed += 1
                    continue
                extra = _extensions(node)
                points.append(
                    _Point(
                        time=time,
                        lat=_float(node.get("lat")),
                        lon=_float(node.get("lon")),
                        alt=_float(_text(node, "ele")),
                        hr=extra.get("hr"),
                        cad=extra.get("cad"),
                        power=extra.get("power"),
                        temp=extra.get("temp"),
                    )
                )
    if len(points) < 2:
        if untimed or any(True for _ in _children(root, "rte")):
            raise FileProblem("This GPX file has no times: it's a route, not a recording")
        raise FileProblem("This GPX file holds no track")
    points.sort(key=lambda p: p.time)
    start = points[0].time
    activity_type = _word_type(kind)
    activity = ParsedActivity(
        kind="gpx",
        external_id=f"gpx:{start:%Y%m%dT%H%M%SZ}",
        type=activity_type or "other",
        start_at=start,
        title=name[:200] if name else None,
    )
    _finish(activity, _columns(points, start), known_type=activity_type is not None)
    return [activity]


# --- TCX -------------------------------------------------------------------------------------


def _tcx_lap(node: Element) -> ParsedLap:
    extra = _extensions(node)
    intensity = (_text(node, "Intensity") or "").lower()
    trigger = (_text(node, "TriggerMethod") or "").lower()
    return ParsedLap(
        start_at=_time(node.get("StartTime")),
        moving_s=_float(_text(node, "TotalTimeSeconds")),
        distance_m=_float(_text(node, "DistanceMeters")),
        avg_hr=_int(_float(_text(node, "AverageHeartRateBpm", "Value"))),
        max_hr=_int(_float(_text(node, "MaximumHeartRateBpm", "Value"))),
        avg_cadence=_int(_float(_text(node, "Cadence")) or extra.get("cad")),
        avg_power_w=_int(extra.get("power")),
        calories=_int(_float(_text(node, "Calories"))),
        intensity={"active": "active", "resting": "rest"}.get(intensity),
        trigger={"location": "position", "heartrate": "heart_rate"}.get(trigger, trigger or None),
    )


def parse_tcx(content: bytes) -> list[ParsedActivity]:
    root = _xml(content, "TCX")
    if _name(root) != "TrainingCenterDatabase":
        raise FileProblem("This isn't a TCX file")
    nodes = [a for group in _children(root, "Activities") for a in _children(group, "Activity")]
    if not nodes:
        raise FileProblem("This TCX file holds no activity (it may be a course)")
    parsed: list[ParsedActivity] = []
    for index, node in enumerate(nodes):
        laps: list[ParsedLap] = []
        points: list[_Point] = []
        lap_nodes = list(_children(node, "Lap"))
        for lap_node in lap_nodes:
            laps.append(_tcx_lap(lap_node))
            for track in _children(lap_node, "Track"):
                for point in _children(track, "Trackpoint"):
                    time = _time(_text(point, "Time"))
                    if time is None:
                        continue
                    extra = _extensions(point)
                    points.append(
                        _Point(
                            time=time,
                            lat=_float(_text(point, "Position", "LatitudeDegrees")),
                            lon=_float(_text(point, "Position", "LongitudeDegrees")),
                            alt=_float(_text(point, "AltitudeMeters")),
                            dist=_float(_text(point, "DistanceMeters")),
                            speed=extra.get("speed"),
                            hr=_float(_text(point, "HeartRateBpm", "Value")),
                            cad=_float(_text(point, "Cadence")) or extra.get("cad"),
                            power=extra.get("power"),
                        )
                    )
        points.sort(key=lambda p: p.time)
        start = (
            _time(_text(node, "Id"))
            or next((lap.start_at for lap in laps if lap.start_at), None)
            or (points[0].time if points else None)
        )
        if start is None:
            continue
        sport = (node.get("Sport") or "").lower()
        activity_type = {"running": "run", "biking": "bike"}.get(sport) or _word_type(sport)
        stamp = f"tcx:{start:%Y%m%dT%H%M%SZ}"
        activity = ParsedActivity(
            kind="tcx",
            external_id=stamp if index == 0 else f"{stamp}#{index + 1}",
            type=activity_type or "other",
            start_at=start,
            device=_text(node, "Creator", "Name"),
            moving_s=sum(lap.moving_s or 0 for lap in laps) or None,
            distance_m=sum(lap.distance_m or 0 for lap in laps) or None,
            calories=sum(lap.calories or 0 for lap in laps) or None,
            max_hr=max((lap.max_hr for lap in laps if lap.max_hr), default=None),
            laps=laps,
        )
        if points:
            if points[0].time < start:
                start = activity.start_at = points[0].time
            columns = _columns(points, start)
            _tcx_lap_details(laps, columns, start)
            _finish(activity, columns, known_type=activity_type is not None)
        elif activity_type is None:
            activity.type = _guess_type(activity)
        parsed.append(activity)
    if not parsed:
        raise FileProblem("This TCX file holds no timed activity")
    return parsed


def _tcx_lap_details(laps: list[ParsedLap], columns: Columns, start: dt.datetime) -> None:
    """Elapsed time and climbing per lap, from the samples between lap starts."""
    times = columns["t"]
    altitudes = columns["alt"]
    for i, lap in enumerate(laps):
        if lap.start_at is None:
            continue
        begin = (lap.start_at - start).total_seconds()
        following = laps[i + 1].start_at if i + 1 < len(laps) else None
        finish = (following - start).total_seconds() if following else times[-1]
        lap.duration_s = max(0.0, finish - begin)
        inside = [a for t, a in zip(times, altitudes, strict=True) if begin <= t <= finish]
        if climb := _climb(inside):
            lap.elevation_gain_m, lap.elevation_loss_m = climb
