"""Loading a user's own activity types and metrics into the catalog."""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from openvitae.catalog import ActivityType, Metric
from openvitae.models import CustomActivityType, CustomMetric


def as_activity_type(row: CustomActivityType) -> ActivityType:
    return ActivityType(
        row.key, row.name, row.category, row.has_distance, custom=True, archived=row.archived
    )


def as_metric(row: CustomMetric) -> Metric:
    return Metric(
        row.key,
        row.name,
        row.unit,
        row.category,
        row.better,
        row.decimals,
        row.min_value,
        row.max_value,
        custom=True,
        archived=row.archived,
    )


def load_user_catalog(
    db: Session, user_id: uuid.UUID
) -> tuple[dict[str, ActivityType], dict[str, Metric]]:
    types = db.scalars(select(CustomActivityType).where(CustomActivityType.user_id == user_id))
    metrics = db.scalars(select(CustomMetric).where(CustomMetric.user_id == user_id))
    return (
        {t.key: as_activity_type(t) for t in types},
        {m.key: as_metric(m) for m in metrics},
    )
