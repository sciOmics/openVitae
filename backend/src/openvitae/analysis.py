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


# Riegel's exponent: how much slower each doubling of distance is (1.06 suits most runners).
RIEGEL_EXPONENT = 1.06


def riegel(seconds: float, distance_m: float, target_m: float) -> float:
    """A time over ``target_m``, predicted from one over ``distance_m`` (Riegel's formula)."""
    return seconds * (target_m / distance_m) ** RIEGEL_EXPONENT


def efficiency(distance_m: float, seconds: float, avg_hr: float) -> float | None:
    """Aerobic efficiency: metres a minute for each heartbeat a minute. Higher is fitter at
    the same effort."""
    if distance_m <= 0 or seconds <= 0 or avg_hr <= 0:
        return None
    return (distance_m / (seconds / 60)) / avg_hr


def decoupling(
    times: Sequence[float | None],
    distances: Sequence[float | None],
    heart_rates: Sequence[float | None],
) -> float | None:
    """How much efficiency (speed per heartbeat) dropped from the first half of a run to the
    second, in percent; under 5% is usually taken as aerobically fit for that run."""
    points = [
        (t, d, h)
        for t, d, h in zip(times, distances, heart_rates, strict=True)
        if t is not None and d is not None and h is not None and h > 0
    ]
    if len(points) < 20:
        return None
    middle = points[0][0] + (points[-1][0] - points[0][0]) / 2
    halves = ([p for p in points if p[0] <= middle], [p for p in points if p[0] >= middle])
    ratios = []
    for half in halves:
        span = half[-1][0] - half[0][0]
        if span <= 0:
            return None
        speed = (half[-1][1] - half[0][1]) / span
        heart = sum(p[2] for p in half) / len(half)
        ratios.append(speed / heart)
    if ratios[0] <= 0:
        return None
    return (ratios[0] - ratios[1]) / ratios[0] * 100


# Heart-rate zones as shares of the maximum, the five most watches use by default; the first
# two are easy, the third moderate, the last two hard.
ZONE_FLOORS = (0.5, 0.6, 0.7, 0.8, 0.9)
# A sample counts for at most this long (s) in time-based totals: longer gaps are pauses.
MAX_SAMPLE_SPAN_S = 30


def zone_seconds(
    times: Sequence[float | None], heart_rates: Sequence[float | None], max_hr: float
) -> list[float]:
    """Seconds in each of the five zones (time below zone 1 isn't counted)."""
    floors = [round(f * max_hr) for f in ZONE_FLOORS]
    totals = [0.0] * len(floors)
    for i in range(len(times) - 1):
        t, hr, following = times[i], heart_rates[i], times[i + 1]
        if t is None or hr is None or following is None:
            continue
        span = min(following - t, MAX_SAMPLE_SPAN_S)
        if span <= 0:
            continue
        for zone in range(len(floors) - 1, -1, -1):
            if hr >= floors[zone]:
                totals[zone] += span
                break
    return totals


def hr_histogram(
    times: Sequence[float | None], heart_rates: Sequence[float | None]
) -> dict[int, float]:
    """Seconds spent at each heart rate (bpm), counted as ``zone_seconds`` counts them: zones
    and load for any maximum heart rate come from it without the samples."""
    seconds: dict[int, float] = {}
    for i in range(len(times) - 1):
        t, hr, following = times[i], heart_rates[i], times[i + 1]
        if t is None or hr is None or following is None:
            continue
        span = min(following - t, MAX_SAMPLE_SPAN_S)
        if span > 0:
            seconds[round(hr)] = seconds.get(round(hr), 0.0) + span
    return {bpm: round(total, 1) for bpm, total in sorted(seconds.items())}


def _zone(bpm: float, floors: Sequence[int]) -> int:
    """0 below zone 1, else the zone (1 to 5)."""
    return sum(1 for floor in floors if bpm >= floor)


def histogram_zone_seconds(histogram: dict[int, float], max_hr: float) -> list[float]:
    """Seconds in each of the five zones, from ``hr_histogram`` (below zone 1 isn't counted)."""
    floors = [round(f * max_hr) for f in ZONE_FLOORS]
    totals = [0.0] * len(floors)
    for bpm, seconds in histogram.items():
        zone = _zone(bpm, floors)
        if zone:
            totals[zone - 1] += seconds
    return totals


# The effort, on the 1 to 10 scale, that time in each zone stands for (below zone 1, then zones
# 1 to 5): an hour easy in zone 2 counts like an hour at effort 3, as most people rate one.
ZONE_EFFORT = (1, 2, 3, 5, 7, 9)


def heart_rate_load(histogram: dict[int, float], max_hr: float) -> float:
    """Load (effort times minutes) estimated from the time at each heart rate, for a session
    without an effort of its own."""
    floors = [round(f * max_hr) for f in ZONE_FLOORS]
    return sum(ZONE_EFFORT[_zone(bpm, floors)] * s / 60 for bpm, s in histogram.items())


def average_hr_load(avg_hr: float, minutes: float, max_hr: float) -> float:
    """Load estimated from a session's average heart rate, when its samples aren't known."""
    floors = [round(f * max_hr) for f in ZONE_FLOORS]
    return ZONE_EFFORT[_zone(avg_hr, floors)] * minutes


def estimated_max_hr(age: int) -> int:
    """Tanaka's estimate of maximum heart rate from age: 208 - 0.7 x age."""
    return round(208 - 0.7 * age)


# Energy in a kilogram of body mass gained or lost: the usual rough figure, mostly fat.
KCAL_PER_KG = 7700


def slope_per_day(days: Sequence[float], values: Sequence[float]) -> float | None:
    """The least-squares slope of values over days (change a day), or None without at least
    two different days."""
    if len(days) != len(values) or len(set(days)) < 2:
        return None
    mean_day, mean_value = sum(days) / len(days), sum(values) / len(values)
    spread = sum((d - mean_day) ** 2 for d in days)
    return (
        sum((d - mean_day) * (v - mean_value) for d, v in zip(days, values, strict=True)) / spread
    )


def adaptive_expenditure(intake_per_day: float, weight_change_per_day_kg: float) -> float:
    """What must have been burned a day for that intake to explain the weight trend."""
    return intake_per_day - weight_change_per_day_kg * KCAL_PER_KG
