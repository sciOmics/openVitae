"""The journal: free notes, dated, about how things are going."""

import uuid
from datetime import date

from sqlalchemy import ForeignKey, Text
from sqlalchemy.orm import Mapped, mapped_column

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey


class JournalEntry(UUIDPrimaryKey, Timestamps, Base):
    """A note for a day: how a recovery is going, how sleep was, anything worth keeping. A day
    can have more than one."""

    __tablename__ = "journal_entries"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    date: Mapped[date]
    text: Mapped[str] = mapped_column(Text)
