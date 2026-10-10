"""Charts kept from the chart builder."""

import uuid
from typing import Any

from sqlalchemy import JSON, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey


class SavedChart(UUIDPrimaryKey, Timestamps, Base):
    """A chart-builder view kept by name: its series, date range, grouping and smoothing (see
    ``openvitae.api.charts.ChartSpec``)."""

    __tablename__ = "saved_charts"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(100))
    spec: Mapped[dict[str, Any]] = mapped_column(JSON)
