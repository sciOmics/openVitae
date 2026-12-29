"""The coach: which model it talks to, what it may look at, and the conversation."""

import uuid
from datetime import date
from typing import Any

from sqlalchemy import JSON, ForeignKey, String, Text, false
from sqlalchemy.orm import Mapped, mapped_column

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey


class CoachSettings(Timestamps, Base):
    __tablename__ = "coach_settings"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    # openai (any OpenAI-compatible endpoint: Ollama, LM Studio, vLLM, a hosted service) or
    # anthropic.
    provider: Mapped[str] = mapped_column(String(20))
    # The endpoint, e.g. http://192.168.1.20:11434/v1 (Anthropic's own when empty).
    base_url: Mapped[str | None] = mapped_column(String(300))
    model: Mapped[str] = mapped_column(String(100))
    # Encrypted with the server key (see openvitae.crypto).
    api_key_encrypted: Mapped[str | None] = mapped_column(Text)
    # The kinds of data the coach may look at (keys of openvitae.coach.CATEGORIES).
    shared: Mapped[list[str]] = mapped_column(JSON, default=list)
    # Kinds it may look at only once the person says so, each time it wants to.
    ask: Mapped[list[str]] = mapped_column(JSON, default=list, server_default="[]")
    # A review of each week, written on the first morning of the next, and the week (its first
    # day) last reviewed.
    weekly_review: Mapped[bool] = mapped_column(default=False, server_default=false())
    last_review_week: Mapped[date | None]


class CoachMessage(UUIDPrimaryKey, Timestamps, Base):
    """One message of the conversation: the person's question, or the coach's answer with the
    tools it used and exactly what they returned (which is what the model was sent)."""

    __tablename__ = "coach_messages"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    role: Mapped[str] = mapped_column(String(10))  # user | assistant
    text: Mapped[str] = mapped_column(Text)
    # [{"name": ..., "arguments": {...}, "result": "..."}]
    tools: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
