"""Symptoms: pain, illness and injuries, with how long they lasted."""

import uuid
from datetime import date

from sqlalchemy import ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey


class Symptom(UUIDPrimaryKey, Timestamps, Base):
    """Something that hurt or was wrong, from the day it started until it was over (ongoing
    while ``resolved_on`` is empty), optionally tied to the activity it came from."""

    __tablename__ = "symptoms"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    kind: Mapped[str] = mapped_column(String(20))  # pain | injury | illness | fatigue | other
    body_area: Mapped[str | None] = mapped_column(String(100))
    severity: Mapped[int | None]  # 1 (barely) to 10 (worst)
    started_on: Mapped[date]
    resolved_on: Mapped[date | None]
    activity_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("activities.id", ondelete="SET NULL")
    )
    notes: Mapped[str | None] = mapped_column(Text)
