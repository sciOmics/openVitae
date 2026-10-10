"""Measurements from another app's CSV file or spreadsheet. The person says which column holds
the date (and maybe the time) and which hold which metric, in which unit; a first guess comes
from the column names. The readings go in through the usual import, checked like any row, and
importing the same file again changes nothing."""

import csv
import datetime as dt
import io
import re
from dataclasses import dataclass, field
from typing import Any, Literal

from sqlalchemy.orm import Session

from openvitae.catalog import metrics
from openvitae.models import User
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
    for pattern in NAMED_MONTH_FORMATS:
        try:
            return dt.datetime.strptime(text.strip(), pattern).date(), None
        except ValueError:
            continue
    return None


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
    and time, so importing the file again (or an overlapping one) changes nothing."""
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
            writer.writerow(
                {
                    "metric": metric,
                    "value": _cell(round(value, 3)),
                    "date": day.isoformat(),
                    "time": time.isoformat() if time else "",
                    "source": "import",
                    "external_id": f"{metric}@{stamp}",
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
