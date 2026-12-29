"""Turn a training workbook (.xlsx) into openVitae's import files.

The preset follows a common hand-kept layout, one sheet per kind of record, found by name:

- Runs: date, time in minutes, distance in km, heart rate, cadence, shoes, weather, altitude,
  climb, terrain, location and notes;
- Exercise: date and what was done ("Upper A Strength Training", "BJJ class", …);
- Body: weight in kg (often typed in pounds as ``=160.5/2.2``) and body fat %;
- Heart: resting heart rate and HRV;
- Plan: dated runs with a distance in km, whether they were done, and notes used as tags;
- Nutrition: fuel products with carbs, sodium, a rating and whether to buy them again;
- Notes: free text, from which height ("175cm height") and goals ("Goal: 19.6% fat, 64.5kg")
  are read;
- Journal: dated entries, kept in the journal.

Columns are found by their headers, so their order doesn't matter, and columns the app derives
(rolling averages, BMI, pace) are skipped. The output is the CSV files of an export, with ids
derived from what each row is about (see _Ids), so importing the same workbook again changes
nothing, and importing it after editing it updates what changed.
"""

import ast
import csv
import datetime as dt
import io
import json
import operator
import re
import uuid
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from openvitae.catalog import ACTIVITY_TYPES

# Ids are derived from this namespace and each row's sheet and contents.
NAMESPACE = uuid.UUID("6f8f5cf1-5a8e-4e0b-9a7b-3c1d2e4f5a60")
KG_PER_LB = 0.45359237
MISSING = {"", "na", "n/a", "not measured", "-", "—", "none"}


class WorkbookError(Exception):
    pass


@dataclass
class Conversion:
    """CSV rows per import file, and notes on what was guessed or skipped."""

    rows: dict[str, list[dict[str, Any]]] = field(default_factory=dict)
    notes: list[str] = field(default_factory=list)

    def add(self, file: str, row: dict[str, Any]) -> None:
        self.rows.setdefault(file, []).append(row)


def _id(*parts: object) -> str:
    return str(uuid.uuid5(NAMESPACE, "|".join(str(p) for p in parts)))


class _Ids:
    """Ids for one sheet's rows from what they're about and their place among the rows about
    the same thing (the first run on a day, the second…), not from their place in the sheet:
    adding, removing or sorting rows elsewhere leaves them be, and editing a row keeps its id."""

    def __init__(self, sheet: str) -> None:
        self.sheet = sheet
        self.seen: Counter[tuple[object, ...]] = Counter()

    def __call__(self, *about: object) -> str:
        self.seen[about] += 1
        return _id(self.sheet, *about, self.seen[about])


# --- Reading cells ---------------------------------------------------------------------------

_OPERATORS: dict[type, Callable[[float, float], float]] = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
}


def arithmetic(formula: str) -> float | None:
    """The value of a formula made only of numbers, + - * / and brackets ("=48+39/60");
    None for anything else (cell references, functions)."""
    if not formula.startswith("="):
        return None

    def evaluate(node: ast.AST) -> float:
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
            return float(node.value)
        if isinstance(node, ast.BinOp) and type(node.op) in _OPERATORS:
            return _OPERATORS[type(node.op)](evaluate(node.left), evaluate(node.right))
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
            return -evaluate(node.operand)
        raise ValueError

    try:
        return evaluate(ast.parse(formula[1:].replace("^", "**"), mode="eval").body)
    except (SyntaxError, ValueError, ZeroDivisionError, RecursionError):
        return None


POUNDS = re.compile(r"^=\s*\(?\s*(\d+(?:\.\d+)?)\s*\)?\s*/\s*2\.2(?:046\d*)?\s*$")


def pounds_in(formula: Any) -> float | None:
    """The pounds in a kilogram cell typed as pounds divided by 2.2, e.g. ``=160.5/2.2``."""
    match = POUNDS.match(formula) if isinstance(formula, str) else None
    return float(match.group(1)) if match else None


def number(value: Any, formula: Any = None) -> float | None:
    """A cell as a number: its own arithmetic when it has some (exact), else its value."""
    if isinstance(formula, str) and (exact := arithmetic(formula)) is not None:
        return exact
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        text = value.strip().lower()
        if text in MISSING:
            return None
        try:
            return float(text.replace(",", ""))
        except ValueError:
            return None
    return None


def text(value: Any) -> str | None:
    if value is None:
        return None
    result = str(value).strip()
    return None if result.lower() in MISSING else result


def date_of(value: Any) -> dt.date | None:
    if isinstance(value, dt.datetime):
        return value.date()
    if isinstance(value, dt.date):
        return value
    if isinstance(value, str):
        try:
            return dt.date.fromisoformat(value.strip())
        except ValueError:
            return None
    return None


def _normal(header: Any) -> str:
    return re.sub(r"[^a-z0-9%]+", " ", str(header or "").lower()).strip()


@dataclass
class Sheet:
    """A sheet's rows as {normalised header: (value, formula)}."""

    title: str
    headers: list[str]
    rows: list[dict[str, tuple[Any, Any]]]

    def column(self, *candidates: str) -> str | None:
        """The first header that starts with any of the candidates (normalised)."""
        for candidate in candidates:
            for header in self.headers:
                if header.startswith(candidate):
                    return header
        return None


def _read_sheets(content: bytes) -> dict[str, Sheet]:
    # openpyxl uses defusedxml when it's installed, which guards against hostile XML.
    import openpyxl

    try:
        formulas = openpyxl.load_workbook(io.BytesIO(content), data_only=False, read_only=True)
        values = openpyxl.load_workbook(io.BytesIO(content), data_only=True, read_only=True)
    except Exception as error:  # openpyxl raises many kinds for files it can't read
        raise WorkbookError("That spreadsheet couldn't be opened; save it as .xlsx") from error
    sheets: dict[str, Sheet] = {}
    for name in values.sheetnames:
        value_rows = list(values[name].iter_rows(values_only=True))
        formula_rows = list(formulas[name].iter_rows(values_only=True))
        if not value_rows:
            continue
        headers = [_normal(h) for h in value_rows[0]]
        # The table ends at the first column without a header: anything to its right is a side
        # table (shoe mileage beside the runs, say), whose "Notes" must not stand in for the runs'.
        start = next((i for i, header in enumerate(headers) if header), 0)
        width = headers.index("", start) if "" in headers[start:] else len(headers)
        headers = headers[:width]
        first = {header: i for i, header in reversed(list(enumerate(headers)))}
        rows = []
        for value_row, formula_row in zip(value_rows[1:], formula_rows[1:], strict=False):
            if all(v is None for v in value_row[:width]):
                continue
            rows.append(
                {
                    header: (value_row[i], formula_row[i] if i < len(formula_row) else None)
                    for header, i in first.items()
                    if header and i < len(value_row)
                }
            )
        sheets[_normal(name)] = Sheet(name, headers, rows)
    # A notes sheet has no header: keep its first row as a row too.
    if "notes" in sheets:
        first = list(values[sheets["notes"].title].iter_rows(values_only=True, max_row=1))
        lines = [str(c) for row in first for c in row if c is not None]
        sheets["notes"].rows.insert(0, {"": (" ".join(lines), None)})
    return sheets


def _get(row: dict[str, tuple[Any, Any]], header: str | None) -> tuple[Any, Any]:
    return row.get(header, (None, None)) if header else (None, None)


def _num(row: dict[str, tuple[Any, Any]], header: str | None) -> float | None:
    return number(*_get(row, header))


def _whole(value: float | None) -> int | None:
    return round(value) if value is not None else None


# --- Sheets ----------------------------------------------------------------------------------

TERRAIN = {"road": "road", "trail": "trail", "track": "track", "treadmill": "treadmill"}


def _terrain(value: str | None) -> str | None:
    if not value:
        return None
    lowered = value.lower()
    if lowered in TERRAIN:
        return TERRAIN[lowered]
    if "mixed" in lowered or "&" in lowered or " and " in lowered:
        return "mixed"
    if "gravel" in lowered or "dirt" in lowered:
        return "gravel"
    if "trail" in lowered:
        return "trail"
    return None


def _runs(sheet: Sheet, out: Conversion) -> dict[dt.date, list[str]]:
    """Runs and their shoes; returns the run ids on each date, for linking the plan."""
    col = {
        "date": sheet.column("date"),
        "minutes": sheet.column("time"),
        "km": sheet.column("distance"),
        "cadence": sheet.column("average cadence", "cadence"),
        "avg_hr": sheet.column("average hr", "avg hr"),
        "max_hr": sheet.column("max hr"),
        "recovery_hr": sheet.column("recovery hr"),
        "shoes": sheet.column("shoes"),
        "temp": sheet.column("temp"),
        "humidity": sheet.column("humidity"),
        "altitude": sheet.column("base alti", "altitude", "start alti"),
        "climb": sheet.column("elevation gain", "climb", "ascent"),
        "terrain": sheet.column("terrain"),
        "location": sheet.column("location"),
        "notes": sheet.column("notes"),
    }
    if col["date"] is None:
        out.notes.append(f"{sheet.title}: no Date column, so it was skipped.")
        return {}
    shoes: dict[str, str] = {}
    by_date: dict[dt.date, list[str]] = {}
    ids = _Ids("runs")
    for row in sheet.rows:
        date = date_of(_get(row, col["date"])[0])
        if date is None:
            continue
        minutes, km = _num(row, col["minutes"]), _num(row, col["km"])
        terrain = _terrain(text(_get(row, col["terrain"])[0]))
        shoe = text(_get(row, col["shoes"])[0])
        if shoe and shoe.lower() not in shoes:
            shoes[shoe.lower()] = shoe
        run_id = ids(date)
        by_date.setdefault(date, []).append(run_id)
        out.add(
            "activities.csv",
            {
                "id": run_id,
                "date": date.isoformat(),
                "type": "trail_run" if terrain == "trail" else "run",
                "duration_s": round(minutes * 60) if minutes else None,
                "distance_m": round(km * 1000, 1) if km else None,
                "avg_cadence": _whole(_num(row, col["cadence"])),
                "avg_hr": _whole(_num(row, col["avg_hr"])),
                "max_hr": _whole(_num(row, col["max_hr"])),
                "recovery_hr": _whole(_num(row, col["recovery_hr"])),
                "temperature_c": _num(row, col["temp"]),
                "humidity_pct": _num(row, col["humidity"]),
                "start_altitude_m": _num(row, col["altitude"]),
                "elevation_gain_m": _num(row, col["climb"]),
                "terrain": terrain,
                "location": text(_get(row, col["location"])[0]),
                "notes": text(_get(row, col["notes"])[0]),
                "gear_id": _id("gear", shoe.lower()) if shoe else None,
                "source": "workbook",
            },
        )
    for key, name in shoes.items():
        out.add(
            "gear.csv",
            {
                "id": _id("gear", key),
                "kind": "shoes",
                "name": name,
                "initial_distance_m": 0,
                "default_for": [],
                "aliases": [],
            },
        )
    count = sum(len(ids) for ids in by_date.values())
    out.notes.append(
        f"{sheet.title}: {count} runs in {len(shoes)} pairs of shoes. Duplicate shoe names "
        "(e.g. a brand on its own) can be merged under Gear afterwards."
    )
    return by_date


# What a free-text activity name means, checked in order.
ACTIVITY_WORDS: list[tuple[tuple[str, ...], str]] = [
    (("bjj", "jiu", "randori", "grappling"), "bjj"),
    (("muay", "kickbox"), "muay_thai"),
    (("stair",), "stair_climber"),
    (("ankle", "rehab", "physio", "pt "), "rehab"),
    (("yoga",), "yoga"),
    (("stretch", "mobility", "foam roll"), "mobility"),
    (("hike", "hiking"), "hike"),
    (("bicycle", "bike", "cycling", "ride"), "bike"),
    (("swim",), "swim"),
    (("walk",), "walk"),
    (("treadmill",), "treadmill_run"),
    (("trail run",), "trail_run"),
    (("run", "jog"), "run"),
    (
        ("strength", "lift", "weights", "push", "pull", "legs", "core", "band", "gym", "squat"),
        "strength",
    ),
]


def activity_type_for(name: str) -> str:
    lowered = f"{name.lower()} "
    for words, key in ACTIVITY_WORDS:
        if any(word in lowered for word in words):
            return key
    return "other"


def _exercise(sheet: Sheet, out: Conversion) -> None:
    date_col, what_col = sheet.column("date"), sheet.column("activity", "exercise", "workout")
    if date_col is None or what_col is None:
        out.notes.append(f"{sheet.title}: needs Date and Activity columns, so it was skipped.")
        return
    seen: dict[str, str] = {}
    ids = _Ids("exercise")
    for row in sheet.rows:
        date, name = date_of(_get(row, date_col)[0]), text(_get(row, what_col)[0])
        if date is None or name is None:
            continue
        kind = activity_type_for(name)
        seen[name] = kind
        minutes = re.search(r"(\d+)\s*min", name, re.IGNORECASE)
        out.add(
            "activities.csv",
            {
                "id": ids(date),
                "date": date.isoformat(),
                "type": kind,
                "title": name[:200],
                "duration_s": int(minutes.group(1)) * 60 if minutes else None,
                "source": "workbook",
            },
        )
    if seen:
        mapped = ", ".join(
            f"{name} → {ACTIVITY_TYPES[kind].name}" for name, kind in sorted(seen.items())
        )
        out.notes.append(f"{sheet.title}: activity types were guessed from names: {mapped}.")


def _body(sheet: Sheet, out: Conversion) -> list[tuple[dt.date, float, float | None]]:
    """Weight and body fat; returns (date, kg, body fat) for reading goals."""
    date_col = sheet.column("date")
    mass_col = sheet.column("mass", "weight")
    fat_col = sheet.column("body fat", "fat")
    readings: list[tuple[dt.date, float, float | None]] = []
    in_pounds = 0
    ids = _Ids("body")
    for row in sheet.rows:
        date = date_of(_get(row, date_col)[0])
        if date is None:
            continue
        value, formula = _get(row, mass_col)
        pounds = pounds_in(formula)
        if pounds is not None:
            in_pounds += 1
            kg = pounds * KG_PER_LB  # exact, where the sheet used 2.2
        else:
            kg = number(value, formula)
        fat = number(*_get(row, fat_col))
        if kg:
            out.add(
                "measurements.csv",
                {
                    "id": ids("weight", date),
                    "metric": "body_weight",
                    "value": round(kg, 3),
                    "date": date.isoformat(),
                    "source": "workbook",
                },
            )
        if fat:
            out.add(
                "measurements.csv",
                {
                    "id": ids("fat", date),
                    "metric": "body_fat",
                    "value": fat,
                    "date": date.isoformat(),
                    "source": "workbook",
                },
            )
        if kg:
            readings.append((date, kg, fat))
    if in_pounds:
        out.rows.setdefault("profile.csv", [{}])[0]["weight_unit"] = "lb"
        out.notes.append(
            f"{sheet.title}: {in_pounds} weights were typed in pounds; they're converted exactly "
            "(the sheet's /2.2 is slightly off), and pounds become your weight unit."
        )
    return readings


def _heart(sheet: Sheet, out: Conversion) -> None:
    date_col = sheet.column("date")
    columns = {"resting_hr": sheet.column("resting"), "hrv": sheet.column("hrv")}
    ids = _Ids("heart")
    for row in sheet.rows:
        date = date_of(_get(row, date_col)[0])
        if date is None:
            continue
        for metric, column in columns.items():
            value = number(*_get(row, column))
            if value:
                out.add(
                    "measurements.csv",
                    {
                        "id": ids(metric, date),
                        "metric": metric,
                        "value": value,
                        "date": date.isoformat(),
                        "source": "workbook",
                    },
                )


def _plan(sheet: Sheet, out: Conversion, runs: dict[dt.date, list[str]]) -> None:
    date_col = sheet.column("date")
    km_col = sheet.column("distance")
    done_col = sheet.column("completed", "done")
    notes_col = sheet.column("notes")
    linked = 0
    ids = _Ids("plan")
    for row in sheet.rows:
        date = date_of(_get(row, date_col)[0])
        if date is None:
            continue
        km = number(*_get(row, km_col))
        done = _get(row, done_col)[0]
        notes = text(_get(row, notes_col)[0])
        tags = [
            part.strip()[:40]
            for part in (notes or "").split(";")
            if part.strip() and part.strip().lower() != "missed"
        ]
        values: dict[str, Any] = {
            "id": ids(date),
            "date": date.isoformat(),
            "time_of_day": "any",
            "type": "run",
            "target_distance_m": round(km * 1000, 1) if km else None,
            "notes": notes,
            "tags": tags[:20],
        }
        if done is True or (
            isinstance(done, str) and done.strip().lower() in {"yes", "true", "done"}
        ):
            # Done: linked to the run logged that day, or marked done when there isn't one.
            available = runs.get(date) or []
            if available:
                values["activity_id"] = available.pop(0)
                linked += 1
            else:
                values["manual_status"] = "done"
        out.add("planned_workouts.csv", values)
    if out.rows.get("planned_workouts.csv"):
        out.notes.append(
            f"{sheet.title}: planned runs; {linked} done ones were linked to the run logged "
            "that day."
        )


def _journal(sheet: Sheet, out: Conversion) -> None:
    date_col = sheet.column("date")
    text_col = sheet.column("entry", "text", "note", "journal")
    if date_col is None or text_col is None:
        out.notes.append(f"{sheet.title}: no Date or Entry column, so it was skipped.")
        return
    ids = _Ids("journal")
    for row in sheet.rows:
        date = date_of(_get(row, date_col)[0])
        entry = text(_get(row, text_col)[0])
        if date is None or not entry:
            continue
        out.add(
            "journal.csv",
            {"id": ids(date), "date": date.isoformat(), "text": entry},
        )


FUEL_CATEGORIES = {
    "gel": "gel",
    "gels": "gel",
    "chew": "chew",
    "chews": "chew",
    "gummies": "chew",
    "gummy": "chew",
    "bar": "bar",
    "bars": "bar",
    "drink": "drink_mix",
    "drink mix": "drink_mix",
    "solid food": "real_food",
    "food": "real_food",
    "real food": "real_food",
}
RATINGS = {"great": 5, "good": 4, "okay": 3, "ok": 3, "meh": 2, "bad": 1, "awful": 1}


def _nutrition(sheet: Sheet, out: Conversion) -> None:
    col = {
        "category": sheet.column("category", "type"),
        "name": sheet.column("product", "name"),
        "flavor": sheet.column("flavor", "flavour"),
        "rating": sheet.column("rating"),
        "carbs": sheet.column("carbs"),
        "sodium": sheet.column("sodium"),
        "caffeine": sheet.column("caffeine"),
        "buy": sheet.column("buy again"),
        "notes": sheet.column("notes"),
    }
    ids = _Ids("fuel")
    for row in sheet.rows:
        name = text(_get(row, col["name"])[0])
        if name is None:
            continue
        category = (text(_get(row, col["category"])[0]) or "").lower()
        rating = _get(row, col["rating"])[0]
        buy = (text(_get(row, col["buy"])[0]) or "").lower()
        notes = text(_get(row, col["notes"])[0])
        caffeine = number(*_get(row, col["caffeine"]))
        if caffeine is None and notes:
            mentioned = re.search(r"(\d+(?:\.\d+)?)\s*mg\s*(?:of\s+)?caffeine", notes, re.I)
            caffeine = float(mentioned.group(1)) if mentioned else None
        out.add(
            "fuel.csv",
            {
                "id": ids(name.lower()),
                "category": FUEL_CATEGORIES.get(category, "other"),
                "name": name[:200],
                "flavor": text(_get(row, col["flavor"])[0]),
                "carbs_g": number(*_get(row, col["carbs"])),
                "sodium_mg": number(*_get(row, col["sodium"])),
                "caffeine_mg": caffeine,
                "rating": (
                    RATINGS.get(str(rating).strip().lower())
                    if isinstance(rating, str)
                    else int(rating)
                    if isinstance(rating, (int, float)) and 1 <= rating <= 5
                    else None
                ),
                "buy_again": True if buy in {"yes", "y"} else False if buy in {"no", "n"} else None,
                "notes": notes,
                "archived": False,
            },
        )


def _notes(
    sheet: Sheet, out: Conversion, readings: list[tuple[dt.date, float, float | None]]
) -> None:
    """Height and goals, from lines like "175cm height" and "Goal: 19.6% fat, 64.5kg"."""
    lines = [str(value) for row in sheet.rows for value, _ in row.values() if value]
    for line in lines:
        height = re.search(r"(\d{3}(?:\.\d+)?)\s*cm\b", line, re.I)
        if height and "height" in line.lower():
            out.rows.setdefault("profile.csv", [{}])[0]["height_m"] = float(height.group(1)) / 100
            out.notes.append(f"{sheet.title}: height {height.group(1)} cm.")
        if not line.lower().startswith("goal"):
            continue
        start = readings[0][0].isoformat() if readings else None
        latest = readings[-1] if readings else None
        fat = re.search(r"(\d+(?:\.\d+)?)\s*%\s*(?:body\s*)?fat", line, re.I)
        if fat:
            target = float(fat.group(1))
            current = next((f for _, _, f in reversed(readings) if f), None)
            direction = "at_least" if current is not None and current < target else "at_most"
            out.add(
                "goals.csv", _goal("Body fat", "body_fat", direction, target, f"{target:g}%", start)
            )
        weight = re.search(r"(\d+(?:\.\d+)?)\s*(kg|lb)s?\b", line, re.I)
        if weight:
            amount, unit = float(weight.group(1)), weight.group(2).lower()
            target = amount * KG_PER_LB if unit == "lb" else amount
            direction = "at_least" if latest is not None and latest[1] < target else "at_most"
            title_target = f"{amount:g} {unit}"
            out.add(
                "goals.csv",
                _goal("Body weight", "body_weight", direction, target, title_target, start),
            )
        out.notes.append(f"{sheet.title}: goals read from “{line.strip()}”.")


def _goal(subject: str, metric: str, direction: str, target: float, shown: str, start: str | None):
    words = "at most" if direction == "at_most" else "at least"
    return {
        "id": _id("goal", metric),
        "title": f"{subject}: {words} {shown}",
        "kind": "metric",
        "metric": metric,
        "direction": direction,
        "target_value": round(target, 3),
        "start_date": start,
        "archived": False,
    }


# --- Output ----------------------------------------------------------------------------------


KNOWN_SHEETS = ("runs", "exercise", "body", "heart", "plan", "nutrition", "notes", "journal")


def convert(content: bytes) -> Conversion:
    """The import rows a workbook holds, by import file name."""
    sheets = _read_sheets(content)
    out = Conversion()
    runs = _runs(sheets["runs"], out) if "runs" in sheets else {}
    if "exercise" in sheets:
        _exercise(sheets["exercise"], out)
    readings = _body(sheets["body"], out) if "body" in sheets else []
    if "heart" in sheets:
        _heart(sheets["heart"], out)
    if "plan" in sheets:
        _plan(sheets["plan"], out, runs)
    if "nutrition" in sheets:
        _nutrition(sheets["nutrition"], out)
    if "notes" in sheets:
        _notes(sheets["notes"], out, readings)
    if "journal" in sheets:
        _journal(sheets["journal"], out)
    for key, sheet in sheets.items():
        if key not in KNOWN_SHEETS:
            out.notes.append(f"{sheet.title}: not a sheet this importer reads, so it was skipped.")
    if not out.rows:
        raise WorkbookError(
            "No sheets this importer knows were found (Runs, Exercise, Body, Heart, Plan, "
            "Nutrition, Notes, Journal)"
        )
    return out


def to_csv_files(conversion: Conversion, columns: dict[str, list[str]]) -> dict[str, bytes]:
    """The rows as CSV files with the columns the importer expects."""
    files = {}
    for name, rows in conversion.rows.items():
        buffer = io.StringIO()
        writer = csv.DictWriter(buffer, fieldnames=columns[name], extrasaction="ignore")
        writer.writeheader()
        for row in rows:
            writer.writerow({key: _cell(value) for key, value in row.items()})
        files[name] = buffer.getvalue().encode()
    return files


def _cell(value: Any) -> Any:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (list, dict)):
        return json.dumps(value)
    return "" if value is None else value
