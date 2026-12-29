"""Progress toward goals and training during milestones, derived from the data on every read."""

import datetime as dt
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

# Runs this much shorter than a goal's distance still count: GPS distances wander.
DISTANCE_SLACK = 0.97


@dataclass(frozen=True)
class Progress:
    current: float | None = None
    start_value: float | None = None
    as_of: dt.date | None = None
    # How far from the start value toward the target, from 0 to 1.
    fraction: float | None = None
    achieved_on: dt.date | None = None
    # When the target would be reached at the rate of the last few weeks (not yet reached, and
    # heading there).
    projected_on: dt.date | None = None


def toward(start: float, current: float, target: float, lower_is_better: bool) -> float:
    """How far ``current`` has come from ``start`` toward ``target``, from 0 to 1."""
    if (current <= target) if lower_is_better else (current >= target):
        return 1.0
    span = (start - target) if lower_is_better else (target - start)
    if span <= 0:
        return 0.0
    gained = (start - current) if lower_is_better else (current - start)
    return max(0.0, min(1.0, gained / span))


def series_progress(
    points: Sequence[tuple[dt.date, float]],
    target: float,
    lower_is_better: bool,
    start_date: dt.date,
) -> Progress:
    """Progress over date-ordered values from ``start_date`` on: the first is where it
    started, the last is where it stands, and the target was reached on the first that met it."""
    after = [(day, value) for day, value in points if day >= start_date]
    if not after:
        return Progress()
    start_value = after[0][1]
    as_of, current = after[-1]
    meets = (lambda v: v <= target) if lower_is_better else (lambda v: v >= target)
    return Progress(
        current=current,
        start_value=start_value,
        as_of=as_of,
        fraction=toward(start_value, current, target, lower_is_better),
        achieved_on=next((day for day, value in after if meets(value)), None),
    )


# The rate toward a target is measured over this many days (at least half of it).
PROJECTION_WINDOW_DAYS = 28
# Further away than this, a projection says more about noise than about progress.
PROJECTION_LIMIT_DAYS = 730


def projected_date(
    points: Sequence[tuple[dt.date, float]], target: float, lower_is_better: bool
) -> dt.date | None:
    """When a smoothed series would reach ``target`` at its rate over the last four weeks;
    None when it's already there, isn't heading there, or there's too little to tell."""
    if len(points) < 2:
        return None
    last_day, last = points[-1]
    if (last <= target) if lower_is_better else (last >= target):
        return None
    window_start = last_day - dt.timedelta(days=PROJECTION_WINDOW_DAYS)
    earlier = [(day, value) for day, value in points if day <= window_start]
    first_day, first = earlier[-1] if earlier else points[0]
    days = (last_day - first_day).days
    if days < PROJECTION_WINDOW_DAYS // 2:
        return None
    rate = (last - first) / days
    if rate == 0:
        return None
    needed = (target - last) / rate
    if needed <= 0 or needed > PROJECTION_LIMIT_DAYS:
        return None
    return last_day + dt.timedelta(days=round(needed + 0.4999))


def running_best(
    points: Iterable[tuple[dt.date, float]], lower_is_better: bool
) -> list[tuple[dt.date, float]]:
    """Each date with the best value up to and including it, for goals about a best effort."""
    best: float | None = None
    out: list[tuple[dt.date, float]] = []
    for day, value in points:
        if best is None or (value < best if lower_is_better else value > best):
            best = value
        out.append((day, best))
    return out


def best_effort_progress(
    efforts: Iterable[tuple[dt.date, float]],
    target: float,
    lower_is_better: bool,
    start_date: dt.date,
) -> Progress:
    """Progress of a goal about a best effort (a time, a lift) from date-ordered efforts. Only
    efforts from ``start_date`` on count: an old best doesn't reach a goal set since."""
    since = [(day, value) for day, value in efforts if day >= start_date]
    return series_progress(
        running_best(since, lower_is_better), target, lower_is_better, start_date
    )


def projected_time(distance_m: float, seconds: float, target_distance_m: float) -> float | None:
    """A run's time over ``target_distance_m`` at the same pace, if it covered that far."""
    if distance_m <= 0 or seconds <= 0 or distance_m < target_distance_m * DISTANCE_SLACK:
        return None
    return seconds * target_distance_m / distance_m


@dataclass(frozen=True)
class MilestoneSpan:
    id: object
    kind: str
    activity_type: str | None
    start: dt.date
    end_date: dt.date | None


def milestone_windows(
    milestones: Sequence[MilestoneSpan], today: dt.date
) -> dict[object, tuple[dt.date, dt.date]]:
    """Each milestone's span, both ends included: to its end date if it has one, else until the
    next milestone of the same kind and activity type (a promotion lasts until the next one),
    else until today."""
    windows: dict[object, tuple[dt.date, dt.date]] = {}
    ordered = sorted(milestones, key=lambda m: m.start)
    for i, milestone in enumerate(ordered):
        if milestone.end_date is not None:
            end = milestone.end_date
        else:
            following = next(
                (
                    m
                    for m in ordered[i + 1 :]
                    if m.kind == milestone.kind
                    and m.activity_type == milestone.activity_type
                    and m.start > milestone.start
                ),
                None,
            )
            end = (
                following.start - dt.timedelta(days=1) if following else max(today, milestone.start)
            )
        windows[milestone.id] = (milestone.start, end)
    return windows
