"""Synthetic recordings for tests: FIT files written with Garmin's SDK, GPX and TCX as text.
Every place, time and value here is made up."""

import datetime as dt
import math
from collections.abc import Iterator
from dataclasses import dataclass

from garmin_fit_sdk import FIT_EPOCH_S, Encoder, Profile

MESG = Profile["mesg_num"]
START = dt.datetime(2026, 5, 2, 7, 0, tzinfo=dt.UTC)
ORIGIN = (45.81, 6.93)
METRES_PER_DEGREE = 111_195.0


@dataclass
class Point:
    time: dt.datetime
    lat: float
    lon: float
    alt: float
    distance: float
    hr: int
    cadence: int  # one foot, as devices store it


def track(
    seconds: int,
    *,
    speed: float = 3.0,
    start: dt.datetime = START,
    origin: tuple[float, float] = ORIGIN,
) -> Iterator[Point]:
    """One point a second, heading north at a steady speed over a gentle hill."""
    for i in range(seconds + 1):
        distance = i * speed
        yield Point(
            time=start + dt.timedelta(seconds=i),
            lat=origin[0] + distance / METRES_PER_DEGREE,
            lon=origin[1],
            alt=400 + 15 * math.sin(i / 120),
            distance=distance,
            hr=130 + (i * 20) // max(seconds, 1),
            cadence=84,
        )


def semicircles(degrees: float) -> int:
    return round(degrees / (180 / 2**31))


def fit_activity(
    *,
    seconds: int = 1800,
    speed: float = 3.0,
    start: dt.datetime = START,
    sport: str = "running",
    sub_sport: str = "generic",
    utc_offset_hours: float = 2,
    laps: int = 2,
    serial: int = 3_900_000_001,
    file_type: str = "activity",
    profile_name: str | None = None,
    rpe: int | None = None,
    max_hr: int | None = None,
    summary: bool = True,
    training_effect: tuple[float, float] | None = None,
    outdoors: bool = True,
    sets: list[dict] | None = None,
) -> bytes:
    """A FIT activity file like a watch writes: records, laps, a session and the activity.
    Indoors, the records have no positions."""
    points = list(track(seconds, speed=speed, start=start))
    end = points[-1].time
    encoder = Encoder()
    encoder.write_mesg(
        {
            "mesg_num": MESG["FILE_ID"],
            "type": file_type,
            "manufacturer": "garmin",
            "product": 1,
            "serial_number": serial,
            "time_created": start,
        }
    )
    encoder.write_mesg({"mesg_num": MESG["SPORT"], "sport": sport, "sub_sport": sub_sport})
    for p in points:
        encoder.write_mesg(
            {
                "mesg_num": MESG["RECORD"],
                "timestamp": p.time,
                **(
                    {"position_lat": semicircles(p.lat), "position_long": semicircles(p.lon)}
                    if outdoors
                    else {}
                ),
                "enhanced_altitude": p.alt,
                "distance": p.distance,
                "enhanced_speed": speed,
                "heart_rate": p.hr,
                "cadence": p.cadence,
                "temperature": 24,
            }
        )
    # Strength sets, each followed by a rest: {"category", "reps", "weight", "duration"} and
    # optionally "subtype" and "unit" (kilogram or pound).
    at = start
    for n, item in enumerate(sets or []):
        duration = item.get("duration", 40.0)
        message = {
            "mesg_num": MESG["SET"],
            "timestamp": at + dt.timedelta(seconds=duration),
            "start_time": at,
            "duration": duration,
            "set_type": "active",
            "category": [item["category"]],
            "message_index": 2 * n,
        }
        if "subtype" in item:
            message["category_subtype"] = [item["subtype"]]
        if item.get("reps"):
            message["repetitions"] = item["reps"]
        if item.get("weight"):
            message["weight"] = item["weight"]
            message["weight_display_unit"] = item.get("unit", "kilogram")
        encoder.write_mesg(message)
        at += dt.timedelta(seconds=duration)
        encoder.write_mesg(
            {
                "mesg_num": MESG["SET"],
                "timestamp": at + dt.timedelta(seconds=90),
                "start_time": at,
                "duration": 90.0,
                "set_type": "rest",
                "message_index": 2 * n + 1,
            }
        )
        at += dt.timedelta(seconds=90)
    if summary:
        per_lap = seconds // laps
        for n in range(laps):
            first = points[n * per_lap]
            last = points[seconds if n == laps - 1 else (n + 1) * per_lap]
            lap_points = points[n * per_lap : (n + 1) * per_lap + 1]
            elapsed = (last.time - first.time).total_seconds()
            encoder.write_mesg(
                {
                    "mesg_num": MESG["LAP"],
                    "message_index": n,
                    "timestamp": last.time,
                    "start_time": first.time,
                    "total_elapsed_time": elapsed,
                    "total_timer_time": elapsed,
                    "total_distance": last.distance - first.distance,
                    "avg_heart_rate": round(sum(p.hr for p in lap_points) / len(lap_points)),
                    "max_heart_rate": max(p.hr for p in lap_points),
                    "avg_cadence": 84,
                    "total_ascent": 20,
                    "total_descent": 18,
                    "intensity": "active",
                    "lap_trigger": "distance" if n < laps - 1 else "session_end",
                    "sport": sport,
                }
            )
        session = {
            "mesg_num": MESG["SESSION"],
            "timestamp": end,
            "start_time": start,
            "total_elapsed_time": float(seconds),
            "total_timer_time": float(seconds),
            "total_distance": points[-1].distance,
            "sport": sport,
            "sub_sport": sub_sport,
            "avg_heart_rate": round(sum(p.hr for p in points) / len(points)),
            "max_heart_rate": max_hr or max(p.hr for p in points),
            "avg_cadence": 84,
            "total_calories": 380,
            "total_ascent": 41,
            "total_descent": 39,
            "first_lap_index": 0,
            "num_laps": laps,
        }
        if profile_name:
            session["sport_profile_name"] = profile_name
        if rpe is not None:
            session["workout_rpe"] = rpe
        if training_effect is not None:
            aerobic, anaerobic = training_effect
            session["total_training_effect"] = aerobic
            session["total_anaerobic_training_effect"] = anaerobic
        encoder.write_mesg(session)
        local = int(end.timestamp() + utc_offset_hours * 3600) - FIT_EPOCH_S
        encoder.write_mesg(
            {
                "mesg_num": MESG["ACTIVITY"],
                "timestamp": end,
                "local_timestamp": local,
                "num_sessions": 1,
                "type": "manual",
                "event": "activity",
                "event_type": "stop",
            }
        )
    return encoder.close()


def gpx_activity(
    *,
    seconds: int = 1200,
    speed: float = 3.0,
    start: dt.datetime = START,
    name: str | None = "Lunch loop",
    kind: str | None = None,
    times: bool = True,
    origin: tuple[float, float] = ORIGIN,
) -> bytes:
    """A GPX track with Garmin's heart-rate and cadence extension."""
    rows = []
    for p in track(seconds, speed=speed, start=start, origin=origin):
        time = f"<time>{p.time:%Y-%m-%dT%H:%M:%SZ}</time>" if times else ""
        rows.append(
            f'<trkpt lat="{p.lat:.7f}" lon="{p.lon:.7f}"><ele>{p.alt:.1f}</ele>{time}'
            "<extensions><gpxtpx:TrackPointExtension>"
            f"<gpxtpx:hr>{p.hr}</gpxtpx:hr><gpxtpx:cad>{p.cadence}</gpxtpx:cad>"
            "</gpxtpx:TrackPointExtension></extensions></trkpt>"
        )
    name_tag = f"<name>{name}</name>" if name else ""
    type_tag = f"<type>{kind}</type>" if kind else ""
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1" '
        'xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">'
        f"<trk>{name_tag}{type_tag}<trkseg>{''.join(rows)}</trkseg></trk></gpx>"
    ).encode()


def tcx_activity(
    *, seconds: int = 1200, speed: float = 3.0, start: dt.datetime = START, laps: int = 2
) -> bytes:
    """A TCX running activity with laps and Garmin's run-cadence extension."""
    points = list(track(seconds, speed=speed, start=start))
    per_lap = seconds // laps
    lap_xml = []
    for n in range(laps):
        chunk = points[n * per_lap : (n + 1) * per_lap if n < laps - 1 else None]
        trackpoints = "".join(
            f"<Trackpoint><Time>{p.time:%Y-%m-%dT%H:%M:%SZ}</Time>"
            f"<Position><LatitudeDegrees>{p.lat:.7f}</LatitudeDegrees>"
            f"<LongitudeDegrees>{p.lon:.7f}</LongitudeDegrees></Position>"
            f"<AltitudeMeters>{p.alt:.1f}</AltitudeMeters>"
            f"<DistanceMeters>{p.distance:.1f}</DistanceMeters>"
            f"<HeartRateBpm><Value>{p.hr}</Value></HeartRateBpm>"
            f"<Extensions><TPX><Speed>{speed}</Speed><RunCadence>{p.cadence}</RunCadence>"
            "</TPX></Extensions></Trackpoint>"
            for p in chunk
        )
        duration = (chunk[-1].time - chunk[0].time).total_seconds()
        lap_xml.append(
            f'<Lap StartTime="{chunk[0].time:%Y-%m-%dT%H:%M:%SZ}">'
            f"<TotalTimeSeconds>{duration}</TotalTimeSeconds>"
            f"<DistanceMeters>{chunk[-1].distance - chunk[0].distance:.1f}</DistanceMeters>"
            "<Calories>150</Calories>"
            f"<AverageHeartRateBpm><Value>{chunk[0].hr + 5}</Value></AverageHeartRateBpm>"
            f"<MaximumHeartRateBpm><Value>{chunk[-1].hr}</Value></MaximumHeartRateBpm>"
            "<Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod>"
            f"<Track>{trackpoints}</Track></Lap>"
        )
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">'
        f'<Activities><Activity Sport="Running"><Id>{start:%Y-%m-%dT%H:%M:%SZ}</Id>'
        f"{''.join(lap_xml)}<Creator><Name>Test Watch</Name></Creator></Activity></Activities>"
        "</TrainingCenterDatabase>"
    ).encode()
