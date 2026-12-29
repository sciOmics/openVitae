"""Measurements or activities from another app's CSV file or spreadsheet. The person says which
column holds the date (and maybe the time) and which hold what, in which unit; a first guess
comes from the column names. The rows go in through the usual import, checked like any row, and
importing the same file again changes nothing."""

import csv
import datetime as dt
import hashlib
import io
import re
from dataclasses import dataclass, field
from typing import Any, Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from openvitae.api.common import local_to_utc
from openvitae.api.profile import get_profile
from openvitae.catalog import activity_types, metrics
from openvitae.models import Activity, User
from openvitae.services.matching import Recorded, find_same_session
from openvitae.services.portability import (
    TABLE_FILES,
    RowError,
    _cell,
    _check_unpacked,
    import_files,
)

DateOrder = Literal["ymd", "mdy", "dmy"]
MAX_ROWS = 50_000
SAMPLE_ROWS = 5
# Units a column may be in besides the metric's own: the metric's unit, and the factor to it.
CONVERSIONS = {"lb": ("kg", 0.45359237), "in": ("cm", 2.54), "min": ("h", 1 / 60)}

NUMBER = re.compile(r"-?\d[\d.,]*")
DATE = re.compile(
    r"^\s*(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})"
    r"(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([AaPp][Mm])?)?"
)
TIME = re.compile(r"^\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?\s*$")
NAMED_MONTH_FORMATS = ("%b %d, %Y", "%B %d, %Y", "%d %b %Y", "%d %B %Y", "%b %d %Y", "%d-%b-%Y")
# With a time too, as Strava writes them: "Oct 4, 2026, 7:12:05 AM".
NAMED_MONTH_TIME_FORMATS = (
    "%b %d, %Y, %I:%M:%S %p",
    "%b %d, %Y %I:%M:%S %p",
    "%b %d, %Y, %H:%M:%S",
)
# What some apps write in an empty cell.
EMPTY = frozenset({"-", "--", "\u2013", "\u2014", "n/a", "N/A"})


@dataclass
class Sheet:
    columns: list[str]
    rows: list[list[str]]  # as text, the header row left out


@dataclass
class Guess:
    date_column: int | None
    time_column: int | None
    date_order: DateOrder
    # (column, metric, unit)
    metrics: list[tuple[int, str, str | None]] = field(default_factory=list)


def _text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, dt.datetime):
        return value.isoformat(sep=" ", timespec="seconds")
    if isinstance(value, dt.date):
        return value.isoformat()
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def read_sheet(filename: str, content: bytes) -> Sheet:
    """The first sheet of a spreadsheet, or a CSV file (commas, semicolons or tabs)."""
    if filename.lower().endswith(".xlsx"):
        import openpyxl

        _check_unpacked(content)
        try:
            book = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
        except Exception as error:  # openpyxl raises many kinds for a broken file
            raise RowError("That spreadsheet couldn't be opened") from error
        rows = [[_text(v) for v in row] for row in book.worksheets[0].iter_rows(values_only=True)]
    else:
        text = content.decode("utf-8-sig", errors="replace")
        try:
            dialect: Any = csv.Sniffer().sniff(text[:4096], delimiters=",;\t")
        except csv.Error:
            dialect = csv.excel
        rows = [[cell.strip() for cell in row] for row in csv.reader(io.StringIO(text), dialect)]
    rows = [row for row in rows if any(row)]
    if len(rows) < 2:
        raise RowError("The file needs a row of column names and at least one row of readings")
    if len(rows) > MAX_ROWS + 1:
        raise RowError(f"At most {MAX_ROWS:,} rows at a time")
    header, *body = rows
    width = max(len(row) for row in rows)
    columns = [
        header[i] if i < len(header) and header[i] else f"Column {i + 1}" for i in range(width)
    ]
    return Sheet(columns, [row + [""] * (width - len(row)) for row in body])


def parse_number(text: str) -> float | None:
    """ "82.5", "82,5", "82.5 kg", "12,345" or "1.234,5"; None when there's no number."""
    match = NUMBER.search(text)
    if match is None:
        return None
    number = match.group(0).rstrip(".,")
    if "," in number and "." in number:
        # The one that comes first separates thousands.
        thousands = "," if number.index(",") < number.index(".") else "."
        number = number.replace(thousands, "").replace(",", ".")
    elif "," in number:
        whole, _, last = number.rpartition(",")
        number = number.replace(",", "") if len(last) == 3 and whole else number.replace(",", ".")
    try:
        return float(number)
    except ValueError:
        return None


def _clock(hours: str, minutes: str, seconds: str | None, half: str | None) -> dt.time | None:
    hour = int(hours)
    if half:
        hour = hour % 12 + (12 if half.lower() == "pm" else 0)
    try:
        return dt.time(hour, int(minutes), int(seconds or 0))
    except ValueError:
        return None


def parse_when(text: str, order: DateOrder) -> tuple[dt.date, dt.time | None] | None:
    """A date, with its time when there is one, in the given order (ISO dates always work)."""
    match = DATE.match(text)
    if match:
        a, b, c = match.group(1, 2, 3)
        if len(a) == 4:
            year, month, day = a, b, c
        elif order == "mdy":
            month, day, year = a, b, c
        elif order == "dmy":
            day, month, year = a, b, c
        else:
            year, month, day = a, b, c
        full_year = int(year) + (2000 if len(year) == 2 else 0)
        try:
            date = dt.date(full_year, int(month), int(day))
        except ValueError:
            return None
        time = _clock(*match.group(4, 5, 6, 7)) if match.group(4) else None
        return date, time
    for pattern in NAMED_MONTH_TIME_FORMATS:
        try:
            moment = dt.datetime.strptime(text.strip(), pattern)
        except ValueError:
            continue
        return moment.date(), moment.time()
    for pattern in NAMED_MONTH_FORMATS:
        try:
            return dt.datetime.strptime(text.strip(), pattern).date(), None
        except ValueError:
            continue
    return None


def _has_time(text: str) -> bool:
    """Whether a date is written with its time."""
    if (match := DATE.match(text)) is not None:
        return match.group(4) is not None
    for pattern in NAMED_MONTH_TIME_FORMATS:
        try:
            dt.datetime.strptime(text.strip(), pattern)
        except ValueError:
            continue
        return True
    return False


def parse_time(text: str) -> dt.time | None:
    match = TIME.match(text)
    return _clock(*match.group(1, 2, 3, 4)) if match else None


def _guess_metric(name: str, mass_unit: str) -> tuple[str, str | None] | None:
    lower = name.lower()
    words = set(re.findall(r"[a-z%]+", lower))
    if "fat" in words and ({"%", "percent", "pct", "ratio"} & words or "%" in lower):
        return "body_fat", None
    if "weight" in words and "lean" not in words:
        return "body_weight", "lb" if {"lb", "lbs", "pounds"} & words else (
            "kg" if "kg" in words else mass_unit
        )
    if "waist" in words:
        return "waist", "in" if {"in", "inch", "inches"} & words else "cm"
    if "resting" in words and ({"heart", "hr", "pulse"} & words):
        return "resting_hr", None
    if "hrv" in words or "variability" in words:
        return "hrv", None
    if "steps" in words or "step" in words:
        return "steps", None
    if "sleep" in words:
        if "score" in words:
            return "sleep_score", None
        return "sleep_duration", "min" if {"min", "mins", "minutes"} & words else "h"
    return None


def guess(sheet: Sheet, mass_unit: str) -> Guess:
    """Which column is the date (and time) and which hold which metric, from the column names
    and the first readings."""
    sample = sheet.rows[:50]

    def dates(column: int) -> bool:
        values = [row[column] for row in sample if row[column]]
        orders: tuple[DateOrder, ...] = ("ymd", "dmy", "mdy")
        return bool(values) and all(any(parse_when(v, o) for o in orders) for v in values)

    named = [i for i, n in enumerate(sheet.columns) if re.search(r"date|day|when", n.lower())]
    date_column = next((i for i in named if dates(i)), None)
    if date_column is None:
        date_column = next((i for i in range(len(sheet.columns)) if dates(i)), None)
    time_column = next(
        (
            i
            for i, name in enumerate(sheet.columns)
            if i != date_column
            and "time" in name.lower()
            and all(parse_time(row[i]) for row in sample if row[i])
        ),
        None,
    )
    order: DateOrder = "dmy" if mass_unit == "kg" else "mdy"
    if date_column is not None:
        for row in sample:
            match = DATE.match(row[date_column])
            if not match or len(match.group(1)) == 4:
                if match:
                    order = "ymd"
                continue
            if int(match.group(1)) > 12:
                order = "dmy"
                break
            if int(match.group(2)) > 12:
                order = "mdy"
                break
    found = []
    for i, name in enumerate(sheet.columns):
        if i in (date_column, time_column):
            continue
        if (metric := _guess_metric(name, mass_unit)) is not None:
            found.append((i, *metric))
    return Guess(date_column, time_column, order, found)


@dataclass
class SheetReport:
    applied: bool
    added: int = 0
    updated: int = 0
    unchanged: int = 0
    errors: list[str] = field(default_factory=list)
    error_count: int = 0
    # Activities that are here already from elsewhere (logged by hand, or recorded), left out.
    skipped: int = 0


def import_measurements(
    db: Session,
    user: User,
    sheet: Sheet,
    date_column: int,
    time_column: int | None,
    order: DateOrder,
    columns: list[tuple[int, str, str | None]],
    *,
    dry_run: bool,
) -> SheetReport:
    """Read the chosen columns as readings and import them. Each reading is known by its metric
    and time (and, when a day has several at the same time or none, by its place among them),
    so importing the file again (or an overlapping one) changes nothing."""
    known = metrics()
    width = len(sheet.columns)
    problems: list[str] = []
    for column, metric, unit in columns:
        if not 0 <= column < width or metric not in known:
            raise RowError(f"Unknown column {column} or metric {metric!r}")
        own = known[metric].unit
        if unit and unit != own and CONVERSIONS.get(unit, ("",))[0] != own:
            raise RowError(f"{known[metric].name} can't be in {unit}")
    if not 0 <= date_column < width or (time_column is not None and not 0 <= time_column < width):
        raise RowError("Unknown date or time column")

    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=TABLE_FILES["measurements.csv"].columns, restval="")
    writer.writeheader()
    origins: list[str] = []  # where each reading came from, for its problems
    seen: dict[str, int] = {}  # how many readings each metric and time has had so far
    for line, row in enumerate(sheet.rows, start=2):
        when = parse_when(row[date_column], order)
        if when is None:
            problems.append(f"Line {line}: couldn't read the date {row[date_column]!r}")
            continue
        day, time = when
        if time_column is not None and row[time_column]:
            time = parse_time(row[time_column]) or time
        for column, metric, unit in columns:
            text = row[column]
            if not text:
                continue
            value = parse_number(text)
            if value is None:
                problems.append(f"Line {line}, {sheet.columns[column]}: not a number ({text!r})")
                continue
            if unit in CONVERSIONS and unit != known[metric].unit:
                value *= CONVERSIONS[unit][1]
            stamp = f"{day.isoformat()}T{time.isoformat() if time else ''}"
            known_as = f"{metric}@{stamp}"
            seen[known_as] = seen.get(known_as, 0) + 1
            if seen[known_as] > 1:  # a second weigh-in that day, say
                known_as += f"#{seen[known_as]}"
            writer.writerow(
                {
                    "metric": metric,
                    "value": _cell(round(value, 3)),
                    "date": day.isoformat(),
                    "time": time.isoformat() if time else "",
                    "source": "import",
                    "external_id": known_as,
                }
            )
            origins.append(f"Line {line}, {sheet.columns[column]}")
    report = import_files(
        db, user, {"measurements.csv": out.getvalue().encode()}, dry_run=dry_run or bool(problems)
    )
    tally = report.tables.get("measurements.csv")
    result = SheetReport(applied=not dry_run and not problems and report.error_count == 0)
    if tally:
        result.added, result.updated, result.unchanged = tally.added, tally.updated, tally.unchanged
    result.error_count = len(problems) + report.error_count
    # The import counts lines of the readings it was given (2 is the first): back to the file's.
    problems += [f"{origins[e['line'] - 2]}: {e['message']}" for e in report.errors if e["line"]]
    result.errors = problems[:200]
    return result


# --- Activities -------------------------------------------------------------------------------

# What a column can hold for activities, and the units it may be in (none for a count or text).
# A duration in "time" is written like 1:02:03 or 45:10.
ACTIVITY_FIELDS: dict[str, tuple[str, ...]] = {
    "type": (),
    "title": (),
    "duration_s": ("time", "s", "min", "h"),
    "moving_s": ("time", "s", "min", "h"),
    "distance_m": ("km", "mi", "m"),
    "elevation_gain_m": ("m", "ft"),
    "avg_hr": (),
    "max_hr": (),
    "calories": (),
    "avg_cadence": (),
    "rpe": (),
    "notes": (),
}
TO_SI = {"s": 1, "min": 60, "h": 3600, "km": 1000, "mi": 1609.344, "m": 1, "ft": 0.3048}
SOURCE = "import"
# Other apps' names for kinds of activity, as built-in types.
TYPE_NAMES = {
    "run": "run",
    "running": "run",
    "street running": "run",
    "road running": "run",
    "track running": "run",
    "trail run": "trail_run",
    "trail running": "trail_run",
    "treadmill": "treadmill_run",
    "treadmill running": "treadmill_run",
    "indoor running": "treadmill_run",
    "virtual run": "treadmill_run",
    "walk": "walk",
    "walking": "walk",
    "hike": "hike",
    "hiking": "hike",
    "ride": "bike",
    "bike": "bike",
    "biking": "bike",
    "cycling": "bike",
    "road cycling": "bike",
    "indoor cycling": "bike",
    "virtual ride": "bike",
    "mountain biking": "bike",
    "gravel ride": "bike",
    "swim": "swim",
    "swimming": "swim",
    "pool swim": "swim",
    "lap swimming": "swim",
    "open water swimming": "swim",
    "weight training": "strength",
    "strength training": "strength",
    "strength": "strength",
    "weights": "strength",
    "yoga": "yoga",
    "pilates": "mobility",
    "stretching": "mobility",
    "stair stepper": "stair_climber",
    "stair climbing": "stair_climber",
    "bjj": "bjj",
    "jiu-jitsu": "bjj",
    "jiu jitsu": "bjj",
    "muay thai": "muay_thai",
}


def guess_type(value: str) -> str:
    """The activity type for another app's name of one: one of your types by its name, a
    common name for a built-in one, or "other"."""
    lower = " ".join(value.lower().replace("_", " ").split())
    if not lower:
        return "other"
    types = activity_types()
    for key, kind in types.items():
        if not kind.archived and lower in {kind.name.lower(), key, key.replace("_", " ")}:
            return key
    if TYPE_NAMES.get(lower) in types:
        return TYPE_NAMES[lower]
    # A name with a known one in it: "Morning Run", "Indoor Cycling Class".
    for name, key in sorted(TYPE_NAMES.items(), key=lambda item: -len(item[0])):
        if key in types and re.search(rf"\b{re.escape(name)}\b", lower):
            return key
    return "other"


def parse_duration(text: str, unit: str) -> float | None:
    """Seconds, from "1:02:03" or "45:10" (minutes and seconds) in "time", else a number."""
    if unit == "time":
        parts = text.strip().split(":")
        try:
            numbers = [float(part) for part in parts]
        except ValueError:
            return None
        if not 2 <= len(numbers) <= 3 or any(n < 0 for n in numbers):
            return None
        hours, minutes, seconds = [0.0, *numbers] if len(numbers) == 2 else numbers
        return hours * 3600 + minutes * 60 + seconds
    value = parse_number(text)
    return None if value is None else value * TO_SI[unit]


def _duration_unit(words: set[str], values: list[str]) -> str:
    if words & {"min", "mins", "minutes"}:
        return "min"
    if words & {"h", "hrs", "hours"}:
        return "h"
    if words & {"s", "sec", "secs", "seconds"}:
        return "s"
    # Written like a clock, or a plain number of seconds (as Strava's export does).
    return "s" if values and not any(":" in v for v in values) else "time"


def _activity_field(
    name: str, distance_unit: str, values: list[str]
) -> tuple[str, str | None] | None:
    words = set(re.findall(r"[a-z]+", name.lower()))
    if "id" in words:
        return None
    if words & {"type", "sport"}:
        return "type", None
    if words & {"title", "name"}:
        return "title", None
    if "distance" in words:
        if words & {"mi", "mile", "miles"}:
            return "distance_m", "mi"
        if words & {"m", "meters", "metres"}:
            return "distance_m", "m"
        return "distance_m", "km" if "km" in words or distance_unit != "mi" else "mi"
    if words & {"ascent", "climb"} or ({"elevation", "elev"} & words and "gain" in words):
        return "elevation_gain_m", "ft" if words & {"ft", "feet"} else "m"
    if "moving" in words:
        return "moving_s", _duration_unit(words, values)
    if words & {"duration", "elapsed"} or words in ({"time"}, {"total", "time"}):
        return "duration_s", _duration_unit(words, values)
    if words & {"hr", "heart", "pulse"} and words & {"max", "maximum"}:
        return "max_hr", None
    if words & {"hr", "heart", "pulse"} and words & {"avg", "average", "mean"}:
        return "avg_hr", None
    if words & {"calories", "kcal", "energy"}:
        return "calories", None
    if "cadence" in words and not words & {"max", "maximum"}:
        return "avg_cadence", None
    if "rpe" in words or "perceived" in words or ("effort" in words and "relative" not in words):
        return "rpe", None
    if words & {"notes", "note", "description", "comment", "comments"}:
        return "notes", None
    return None


@dataclass
class ActivityGuess:
    time_column: int | None
    # (column, field, unit)
    fields: list[tuple[int, str, str | None]] = field(default_factory=list)


def guess_activities(sheet: Sheet, date_column: int | None, distance_unit: str) -> ActivityGuess:
    """Which column holds the start time, if the date doesn't, and which hold what."""
    sample = sheet.rows[:50]
    dated = date_column is not None and any(_has_time(row[date_column]) for row in sample)
    time_column = None
    if not dated:
        time_column = next(
            (
                i
                for i, name in enumerate(sheet.columns)
                if i != date_column
                and "start" in name.lower()
                and all(parse_time(row[i]) for row in sample if row[i])
            ),
            None,
        )
    found = []
    for i, name in enumerate(sheet.columns):
        if i in (date_column, time_column):
            continue
        values = [row[i] for row in sample if row[i]]
        if (guessed := _activity_field(name, distance_unit, values)) is not None:
            found.append((i, *guessed))
    # Each field from one column: the first named for it.
    fields: list[tuple[int, str, str | None]] = []
    for column, name, unit in found:
        if all(name != chosen for _, chosen, _ in fields):
            fields.append((column, name, unit))
    return ActivityGuess(time_column, fields)


def column_values(sheet: Sheet, column: int, limit: int = 50) -> list[tuple[str, int]] | None:
    """A column's different values and how often each comes, most often first; None when it
    has more than ``limit`` (it isn't a list of kinds)."""
    counts: dict[str, int] = {}
    for row in sheet.rows:
        if value := row[column].strip():
            counts[value] = counts.get(value, 0) + 1
            if len(counts) > limit:
                return None
    return sorted(counts.items(), key=lambda item: (-item[1], item[0]))


def import_activities(
    db: Session,
    user: User,
    sheet: Sheet,
    date_column: int,
    time_column: int | None,
    order: DateOrder,
    columns: list[tuple[int, str, str | None]],
    types: dict[str, str],
    *,
    dry_run: bool,
) -> SheetReport:
    """Read the chosen columns as activities and import them. Each is known by its row's own
    cells, so importing the file again changes nothing, and a row that changed since (a new
    title, say) updates the activity an earlier import made of it. One that's here already from
    elsewhere (logged by hand, recorded or synced) is left out."""
    known_types = activity_types()
    width = len(sheet.columns)
    for column, name, unit in columns:
        if not 0 <= column < width or name not in ACTIVITY_FIELDS:
            raise RowError(f"Unknown column {column} or field {name!r}")
        if unit is not None and unit not in ACTIVITY_FIELDS[name]:
            raise RowError(f"{name} can't be in {unit}")
    if sum(1 for _, name, _ in columns if name == "type") > 1:
        raise RowError("Only one column can hold the type")
    if not 0 <= date_column < width or (time_column is not None and not 0 <= time_column < width):
        raise RowError("Unknown date or time column")
    for value, key in types.items():
        if key not in known_types:
            raise RowError(f"Unknown activity type {key!r} for {value!r}")

    profile_zone = get_profile(db, user).timezone
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=TABLE_FILES["activities.csv"].columns, restval="")
    writer.writeheader()
    problems: list[str] = []
    origins: list[str] = []
    skipped = 0
    # The row's own cells, so the same row always gets the same id, whatever was chosen.
    own_ids = [
        f"sheet-{hashlib.sha256(chr(31).join(row).encode()).hexdigest()[:32]}" for row in sheet.rows
    ]
    imported = dict(
        db.execute(
            select(Activity.external_id, Activity.id).where(
                Activity.user_id == user.id, Activity.source == SOURCE
            )
        ).all()
    )
    # Activities an earlier import made of rows still in the file: each stays with its row.
    taken = {imported[known] for known in own_ids if known in imported}
    for line, row in enumerate(sheet.rows, start=2):
        when = parse_when(row[date_column], order)
        if when is None:
            problems.append(f"Line {line}: couldn't read the date {row[date_column]!r}")
            continue
        day, time = when
        if time_column is not None and row[time_column]:
            time = parse_time(row[time_column]) or time
        values: dict[str, Any] = {}
        raw_type = ""
        for column, name, unit in columns:
            text = row[column].strip()
            if not text or text in EMPTY:
                continue
            where = f"Line {line}, {sheet.columns[column]}"
            if name == "type":
                raw_type = text
            elif name in ("title", "notes"):
                values[name] = text[:200] if name == "title" else text
            elif name in ("duration_s", "moving_s"):
                seconds = parse_duration(text, unit or "time")
                if seconds is None:
                    problems.append(f"{where}: not a duration ({text!r})")
                else:
                    values[name] = round(seconds)
            elif (number := parse_number(text)) is None:
                problems.append(f"{where}: not a number ({text!r})")
            else:
                number *= TO_SI[unit] if unit else 1
                values[name] = round(number, 1) if name.endswith("_m") else round(number)
        kind = types.get(raw_type) or guess_type(raw_type)
        recorded = Recorded(
            type=kind,
            local_date=day,
            start_at=local_to_utc(day, time, profile_zone) if time else None,
            duration_s=values.get("duration_s"),
            moving_s=values.get("moving_s"),
            distance_m=values.get("distance_m"),
        )
        known_as = own_ids[line - 2]
        if known_as not in imported:
            same = find_same_session(db, user.id, recorded, exclude=taken)
            if same is not None and same.source != SOURCE:
                skipped += 1
                continue
            if same is not None and same.external_id:
                # Imported before, and the row changed since (a new title, say): update it.
                known_as = same.external_id
                taken.add(same.id)
        writer.writerow(
            {
                "date": day.isoformat(),
                "start_time": time.isoformat() if time else "",
                "type": kind,
                **{name: _cell(value) for name, value in values.items()},
                "source": SOURCE,
                "external_id": known_as,
            }
        )
        origins.append(f"Line {line}")
    report = import_files(
        db, user, {"activities.csv": out.getvalue().encode()}, dry_run=dry_run or bool(problems)
    )
    tally = report.tables.get("activities.csv")
    result = SheetReport(applied=not dry_run and not problems and report.error_count == 0)
    if tally:
        result.added, result.updated, result.unchanged = tally.added, tally.updated, tally.unchanged
    result.skipped = skipped
    result.error_count = len(problems) + report.error_count
    problems += [f"{origins[e['line'] - 2]}: {e['message']}" for e in report.errors if e["line"]]
    result.errors = problems[:200]
    return result
