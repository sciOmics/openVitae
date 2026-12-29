"""The journal: dated notes on how things are going."""

import datetime as dt
import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from openvitae.api.common import changed_fields, get_owned
from openvitae.api.deps import CurrentUser, DbSession
from openvitae.models import JournalEntry

router = APIRouter(prefix="/journal", tags=["journal"])

EntryText = Annotated[str, Field(min_length=1, max_length=10_000)]


class JournalEntryIn(BaseModel):
    date: dt.date
    text: EntryText


class JournalEntryUpdate(BaseModel):
    date: dt.date | None = None
    text: EntryText | None = None


class JournalEntryOut(JournalEntryIn):
    model_config = ConfigDict(
        from_attributes=True, json_schema_serialization_defaults_required=True
    )

    id: uuid.UUID


@router.get("")
def list_entries(
    user: CurrentUser,
    db: DbSession,
    start: Annotated[dt.date | None, Query(description="From this day")] = None,
    end: Annotated[dt.date | None, Query(description="Up to this day")] = None,
) -> list[JournalEntryOut]:
    """The newest first; a day's entries in the order they were written."""
    query = select(JournalEntry).where(JournalEntry.user_id == user.id)
    if start:
        query = query.where(JournalEntry.date >= start)
    if end:
        query = query.where(JournalEntry.date <= end)
    entries = db.scalars(query.order_by(JournalEntry.date.desc(), JournalEntry.created_at))
    return [JournalEntryOut.model_validate(e) for e in entries]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_entry(body: JournalEntryIn, user: CurrentUser, db: DbSession) -> JournalEntryOut:
    entry = JournalEntry(user_id=user.id, **body.model_dump())
    db.add(entry)
    db.commit()
    return JournalEntryOut.model_validate(entry)


@router.patch("/{entry_id}")
def update_entry(
    entry_id: uuid.UUID, body: JournalEntryUpdate, user: CurrentUser, db: DbSession
) -> JournalEntryOut:
    entry = get_owned(db, JournalEntry, entry_id, user)
    for name, value in changed_fields(body, required=frozenset({"date", "text"})).items():
        setattr(entry, name, value)
    db.commit()
    return JournalEntryOut.model_validate(entry)


@router.delete("/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_entry(entry_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    db.delete(get_owned(db, JournalEntry, entry_id, user))
    db.commit()
