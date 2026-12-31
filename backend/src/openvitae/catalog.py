"""Reference data: activity types, terrains and metrics.

The built-in ones are defined here. Users can add their own types and metrics; while a request
is handled, the signed-in user's are bound (see ``bind_user_catalog``), so ``activity_types()``
and ``metrics()`` return both, and validation accepts both.
"""

import re
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Literal

Category = Literal["endurance", "strength", "martial_arts", "mobility", "other"]


@dataclass(frozen=True)
class ActivityType:
    key: str
    name: str
    category: Category
    has_distance: bool
    # A user's own type (the others are built in), and whether it's hidden from pickers.
    custom: bool = False
    archived: bool = False


ACTIVITY_TYPES: dict[str, ActivityType] = {
    t.key: t
    for t in [
        ActivityType("run", "Run", "endurance", True),
        ActivityType("trail_run", "Trail run", "endurance", True),
        ActivityType("treadmill_run", "Treadmill run", "endurance", True),
        ActivityType("walk", "Walk", "endurance", True),
        ActivityType("hike", "Hike", "endurance", True),
        ActivityType("bike", "Bike ride", "endurance", True),
        ActivityType("swim", "Swim", "endurance", True),
        ActivityType("stair_climber", "Stair climber", "endurance", False),
        ActivityType("strength", "Strength training", "strength", False),
        ActivityType("bjj", "Brazilian jiu-jitsu", "martial_arts", False),
        ActivityType("muay_thai", "Muay Thai", "martial_arts", False),
        ActivityType("yoga", "Yoga", "mobility", False),
        ActivityType("mobility", "Mobility and stretching", "mobility", False),
        ActivityType("rehab", "Rehab exercises", "mobility", False),
        ActivityType("other", "Other", "other", False),
    ]
}

Terrain = Literal["road", "gravel", "trail", "track", "treadmill", "mixed"]


@dataclass(frozen=True)
class Metric:
    """A measurable quantity. Values are stored in ``unit``; limits catch typos and unit mix-ups."""

    key: str
    name: str
    unit: str
    category: Literal["body", "heart", "sleep", "other"]
    # Which way is generally better, for colouring changes; "none" when it depends on goals.
    better: Literal["up", "down", "none"]
    decimals: int
    min_value: float
    max_value: float
    custom: bool = False
    archived: bool = False
    # Usually recorded by a watch, so only offered once there are readings.
    device: bool = False


METRICS: dict[str, Metric] = {
    m.key: m
    for m in [
        Metric("body_weight", "Body weight", "kg", "body", "none", 1, 20, 400),
        Metric("body_fat", "Body fat", "%", "body", "down", 1, 2, 70),
        Metric("waist", "Waist", "cm", "body", "none", 1, 30, 250),
        # Usually from a watch (see services/garmin_sync.py), though they can be typed in too.
        # Scores out of 100 have no unit.
        Metric("resting_hr", "Resting heart rate", "bpm", "heart", "down", 0, 20, 150, device=True),
        Metric("hrv", "Heart rate variability", "ms", "heart", "up", 0, 1, 300, device=True),
        Metric("sleep_duration", "Sleep", "h", "sleep", "up", 1, 0, 24, device=True),
        Metric("sleep_score", "Sleep score", "", "sleep", "up", 0, 0, 100, device=True),
        Metric("vo2max", "VO2 max", "ml/kg/min", "heart", "up", 1, 10, 100, device=True),
        Metric("training_readiness", "Readiness", "", "other", "up", 0, 0, 100, device=True),
        Metric("body_battery", "Body Battery (high)", "", "other", "up", 0, 0, 100, device=True),
        Metric("stress", "Stress (average)", "", "other", "down", 0, 0, 100, device=True),
        Metric("steps", "Steps", "steps", "other", "up", 0, 0, 200_000, device=True),
        # The watch's estimate of all the energy used that day, resting included.
        Metric("energy_out", "Energy burned", "kcal", "other", "none", 0, 500, 15_000, device=True),
    ]
}


# The signed-in user's own types and metrics, bound for the request being handled.
_user_types: ContextVar[dict[str, ActivityType] | None] = ContextVar("user_types", default=None)
_user_metrics: ContextVar[dict[str, Metric] | None] = ContextVar("user_metrics", default=None)

# Keys of users' own types and metrics start with this, so a built-in added later can't clash.
CUSTOM_PREFIX = "my_"


def bind_user_catalog(types: dict[str, ActivityType], metrics: dict[str, Metric]) -> None:
    """Make a user's own types and metrics count for the rest of this request."""
    _user_types.set(types)
    _user_metrics.set(metrics)


def activity_types() -> dict[str, ActivityType]:
    return {**ACTIVITY_TYPES, **(_user_types.get() or {})}


def metrics() -> dict[str, Metric]:
    return {**METRICS, **(_user_metrics.get() or {})}


def remember_user_type(activity_type: ActivityType) -> None:
    """Count a type added during this request (e.g. by an import) for the rest of it."""
    types = _user_types.get()
    if types is not None:
        types[activity_type.key] = activity_type


def remember_user_metric(metric: Metric) -> None:
    found = _user_metrics.get()
    if found is not None:
        found[metric.key] = metric


def custom_key(name: str) -> str:
    """The key for a user's own type or metric: "Rock climbing" -> "my_rock_climbing"."""
    slug = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_") or "custom"
    return (CUSTOM_PREFIX + slug)[:32].rstrip("_")
