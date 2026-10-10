"""An activity's samples, stored as compressed columns.

A stream is a dict of equally long lists, one per channel: ``t`` (seconds from the start) and
any of ``lat``/``lon`` (degrees), ``alt`` (m), ``dist`` (m from the start), ``speed`` (m/s),
``hr`` (bpm), ``cad`` (steps or pedal revolutions per minute), ``power`` (W) and ``temp``
(°C, the device's own sensor). A missing sample is None.
"""

import json
import zlib
from typing import Any

Columns = dict[str, list[Any]]

CHANNELS = ("t", "lat", "lon", "alt", "dist", "speed", "hr", "cad", "power", "temp")
# Decimal places kept: 6 for coordinates is about 10 cm.
DECIMALS = {
    "t": 1,
    "lat": 6,
    "lon": 6,
    "alt": 1,
    "dist": 1,
    "speed": 2,
    "hr": 0,
    "cad": 0,
    "power": 0,
    "temp": 0,
}


def _rounded(value: float | None, decimals: int) -> float | int | None:
    if value is None or isinstance(value, bool) or not isinstance(value, int | float):
        return None
    if value != value:  # NaN
        return None
    if decimals == 0:
        return round(value)
    value = round(value, decimals)
    return int(value) if value.is_integer() else value


def tidy(columns: Columns) -> Columns:
    """Rounded values in channel order, without channels that hold no values at all."""
    length = len(columns.get("t", []))
    tidied: Columns = {}
    for channel in CHANNELS:
        values = columns.get(channel)
        if values is None or len(values) != length:
            continue
        rounded = [_rounded(v, DECIMALS[channel]) for v in values]
        if channel == "t" or any(v is not None for v in rounded):
            tidied[channel] = rounded
    return tidied


def has_route(columns: Columns) -> bool:
    return any(v is not None for v in columns.get("lat", []))


def encode(columns: Columns) -> bytes:
    return zlib.compress(json.dumps(columns, separators=(",", ":")).encode(), 6)


def decode(data: bytes) -> Columns:
    return json.loads(zlib.decompress(data))


def downsample(columns: Columns, max_points: int) -> Columns:
    """Every n-th sample (always keeping the last) so at most ``max_points`` remain."""
    length = len(columns.get("t", []))
    if length <= max_points or max_points < 2:
        return columns
    step = (length - 1) / (max_points - 1)
    keep = sorted({round(i * step) for i in range(max_points)})
    return {channel: [values[i] for i in keep] for channel, values in columns.items()}
