"""What devices record: the original files, laps, and second-by-second samples."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import JSON, ForeignKey, Index, LargeBinary, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey, utcnow


class ActivityFile(UUIDPrimaryKey, Base):
    """An original recording (FIT, GPX or TCX), kept byte for byte under the data folder."""

    __tablename__ = "activity_files"
    __table_args__ = (
        UniqueConstraint("user_id", "sha256"),
        Index("ix_activity_files_user_id_recording_id", "user_id", "recording_id"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    activity_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("activities.id", ondelete="CASCADE"), index=True
    )
    kind: Mapped[str] = mapped_column(String(10))  # fit | gpx | tcx
    original_name: Mapped[str] = mapped_column(String(255))
    size_bytes: Mapped[int]
    sha256: Mapped[str] = mapped_column(String(64))
    # Identifies the recording itself, so another copy of it (re-exported, renamed) is
    # recognised: e.g. "fit:garmin-3412345678-1158251399".
    recording_id: Mapped[str | None] = mapped_column(String(100))
    # Where it's stored, relative to the files folder.
    path: Mapped[str] = mapped_column(String(300))
    # How it arrived: upload | folder | a connector's name.
    origin: Mapped[str] = mapped_column(String(20), default="upload")
    # When it completed an activity that already existed: the values it replaced there
    # ({"distance_m": 5300, ...}), so the two can be separated again. None when the
    # recording made its activity.
    replaced: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class ActivityLap(UUIDPrimaryKey, Base):
    """One lap or interval of an activity, as the device split it. Values are SI."""

    __tablename__ = "activity_laps"

    activity_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("activities.id", ondelete="CASCADE"), index=True
    )
    file_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("activity_files.id", ondelete="SET NULL")
    )
    position: Mapped[int]
    start_at: Mapped[datetime | None]
    duration_s: Mapped[float | None]  # elapsed
    moving_s: Mapped[float | None]  # timer time: elapsed minus pauses
    distance_m: Mapped[float | None]
    elevation_gain_m: Mapped[float | None]
    elevation_loss_m: Mapped[float | None]
    avg_hr: Mapped[int | None]
    max_hr: Mapped[int | None]
    avg_cadence: Mapped[int | None]
    avg_power_w: Mapped[int | None]
    calories: Mapped[int | None]
    # active | rest | warmup | cooldown | recovery | interval, when the device says.
    intensity: Mapped[str | None] = mapped_column(String(20))
    # What ended the lap: manual | time | distance | position | session_end, when known.
    trigger: Mapped[str | None] = mapped_column(String(20))


class BestEffort(UUIDPrimaryKey, Base):
    """The fastest time over a standard distance (1 km, 5 km…) within one activity, worked out
    from its samples."""

    __tablename__ = "best_efforts"
    __table_args__ = (Index("ix_best_efforts_user_id_distance_m", "user_id", "distance_m"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    activity_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("activities.id", ondelete="CASCADE"), index=True
    )
    distance_m: Mapped[float]
    seconds: Mapped[float]
    # When it started, in seconds from the start of the activity.
    start_s: Mapped[float]


class ActivityStream(Timestamps, Base):
    """An activity's samples (time, position, altitude, heart rate…) as compressed columns."""

    __tablename__ = "activity_streams"

    activity_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("activities.id", ondelete="CASCADE"), primary_key=True
    )
    file_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("activity_files.id", ondelete="SET NULL")
    )
    point_count: Mapped[int]
    has_route: Mapped[bool] = mapped_column(default=False)
    # The columns present, e.g. ["t", "lat", "lon", "alt", "dist", "hr"].
    channels: Mapped[list[str]] = mapped_column(JSON, default=list)
    # zlib-compressed JSON: {"t": [0, 1, …], "hr": [121, 122, …], …}; see services/streams.py.
    data: Mapped[bytes] = mapped_column(LargeBinary)
    # Seconds at each heart rate, e.g. {"142": 4.0} (see streams.hr_seconds), so heart-rate
    # zones and load don't need the samples; None without heart rate.
    hr_seconds: Mapped[dict[str, float] | None] = mapped_column(JSON)
