"""Pure calculations on time series, kept separate from the API so they are easy to test."""

from collections.abc import Sequence

# Treat readings closer together than this as a day apart, so a second weigh-in on the same
# day still nudges the trend instead of being ignored.
MIN_GAP_DAYS = 1.0


def exponential_trend(
    times_in_days: Sequence[float], values: Sequence[float], half_life_days: float = 7.0
) -> list[float]:
    """Smooth irregularly spaced readings with a time-aware exponential moving average.

    Each reading pulls the trend towards itself by ``1 - 0.5 ** (gap / half_life)``: after a
    long gap a new reading counts for a lot, after a short one for little. Noise such as daily
    water-weight swings or bioimpedance body-fat jumps averages out. ``times_in_days`` must be
    in ascending order.
    """
    if len(times_in_days) != len(values):
        raise ValueError("times and values must have the same length")
    trend: list[float] = []
    for i, value in enumerate(values):
        if i == 0:
            trend.append(value)
            continue
        gap = max(times_in_days[i] - times_in_days[i - 1], MIN_GAP_DAYS)
        weight = 1 - 0.5 ** (gap / half_life_days)
        trend.append(trend[-1] + weight * (value - trend[-1]))
    return trend


# Epley's formula is only a fair guess for sets of up to about a dozen reps.
MAX_REPS_FOR_1RM = 12


def estimated_1rm(load: float, reps: int) -> float | None:
    """Epley's estimate of the most that could be lifted once, from a set of ``reps`` at
    ``load``. A single is its own one-rep max; sets of more than 12 reps give no estimate."""
    if load <= 0 or reps < 1 or reps > MAX_REPS_FOR_1RM:
        return None
    return load if reps == 1 else load * (1 + reps / 30)


def ewma(values: Sequence[float], span_days: float) -> list[float]:
    """Exponentially weighted average of one value per day, with alpha = 2 / (span + 1): the
    usual way to turn daily training load into fitness (28 days) and fatigue (7 days)."""
    alpha = 2 / (span_days + 1)
    averages: list[float] = []
    for value in values:
        averages.append(value if not averages else averages[-1] + alpha * (value - averages[-1]))
    return averages


def normal_range(values: Sequence[float], min_count: int = 14) -> tuple[float, float] | None:
    """Mean ± one standard deviation, the usual "normal range" for HRV or resting heart rate;
    None with fewer than ``min_count`` readings to judge by."""
    if len(values) < min_count:
        return None
    mean = sum(values) / len(values)
    spread = (sum((v - mean) ** 2 for v in values) / (len(values) - 1)) ** 0.5
    return mean - spread, mean + spread


def best_efforts(
    times: Sequence[float | None], distances: Sequence[float | None], targets: Sequence[float]
) -> dict[float, tuple[float, float]]:
    """The fastest time to cover each target distance (m) anywhere within one activity, as
    (seconds, start in seconds from the beginning). Starts between samples are interpolated,
    so an effort isn't rounded to whole samples; time stopped within an effort counts."""
    points: list[tuple[float, float]] = []
    furthest = float("-inf")
    for t, d in zip(times, distances, strict=True):
        if t is None or d is None:
            continue
        furthest = max(furthest, d)  # GPS distance can wobble back; it never really does
        points.append((t, furthest))
    found: dict[float, tuple[float, float]] = {}
    for target in targets:
        if len(points) < 2 or points[-1][1] - points[0][1] < target:
            continue
        best: tuple[float, float] | None = None
        start = 0
        for end in range(1, len(points)):
            end_time, end_distance = points[end]
            # The latest start from which the target is still covered.
            while start + 1 < end and end_distance - points[start + 1][1] >= target:
                start += 1
            if end_distance - points[start][1] < target:
                continue
            (t0, d0), (t1, d1) = points[start], points[start + 1]
            fraction = (end_distance - target - d0) / (d1 - d0) if d1 > d0 else 0.0
            begin = t0 + min(max(fraction, 0.0), 1.0) * (t1 - t0)
            if best is None or end_time - begin < best[0]:
                best = (end_time - begin, begin)
        if best is not None:
            found[target] = (round(best[0], 1), round(best[1], 1))
    return found
