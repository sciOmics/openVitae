"""The coach: its model and what it may look at, and the conversation with it."""

import datetime as dt
import uuid
from typing import Annotated, Any, Literal

import anyio
from fastapi import APIRouter, HTTPException, Request, status
from pydantic import AfterValidator, BaseModel, Field, model_validator
from sqlalchemy import delete, select

from openvitae.api.deps import AppSettings, BrowserOnly, CurrentUser, DbSession
from openvitae.api.planning import _today
from openvitae.api.profile import get_profile
from openvitae.coach import CATEGORIES, CoachFailed, Model, ask, shared_tools
from openvitae.config import Settings
from openvitae.crypto import decrypt, encrypt
from openvitae.models import CoachMessage, CoachSettings, User

router = APIRouter(prefix="/coach", tags=["coach"])

Provider = Literal["openai", "anthropic"]
CategoryKey = Literal["profile", "training", "body", "symptoms", "plans"]
# Earlier messages sent along with a question, so the coach can follow the conversation.
HISTORY = 12

SYSTEM = """\
You are the coach in openVitae, one person's training and health log. Look things up with the
tools before answering; never guess numbers. Today is {today}. Dates are local days
(YYYY-MM-DD). Tool values are SI (metres, seconds, kilograms) unless a field says otherwise;
answer in the person's units: distances in {distance}, body weight in {weight}. Load is effort
(RPE, 1 to 10) times minutes. You can only read the log, not change it. If the data you need
isn't shared with you, say so. Keep answers short and practical, in plain text: short
paragraphs or simple lists starting with "- ", no tables, headings or other formatting. You
are not a doctor: for pain, injury or anything worrying, suggest seeing a professional."""


def _check_url(url: str) -> str:
    url = url.strip().rstrip("/")
    if not url.startswith(("https://", "http://")) or len(url) < 10:
        raise ValueError("The full address, e.g. http://192.168.1.20:11434/v1")
    return url


BaseUrl = Annotated[str, Field(max_length=300), AfterValidator(_check_url)]


class CategoryOut(BaseModel):
    key: CategoryKey
    label: str
    description: str


class CoachSettingsOut(BaseModel):
    configured: bool
    provider: Provider | None
    base_url: str | None
    model: str | None
    has_key: bool
    shared: list[CategoryKey]
    # Every kind of data the coach could be given, to choose from.
    categories: list[CategoryOut]


class CoachSettingsIn(BaseModel):
    provider: Provider
    # Needed for an OpenAI-compatible endpoint; Anthropic's own when left out.
    base_url: BaseUrl | None = None
    model: Annotated[str, Field(min_length=1, max_length=100)]
    # Leave out (or null) to keep the saved key; an empty string removes it.
    api_key: Annotated[str, Field(max_length=500)] | None = None
    shared: list[CategoryKey] = ["profile", "training", "body", "plans"]

    @model_validator(mode="after")
    def _openai_needs_an_address(self) -> "CoachSettingsIn":
        if self.provider == "openai" and not self.base_url:
            raise ValueError("Give the address of the OpenAI-compatible endpoint")
        return self


class ToolUseOut(BaseModel):
    name: str
    arguments: dict[str, Any]
    result: str


class CoachMessageOut(BaseModel):
    id: uuid.UUID
    role: Literal["user", "assistant"]
    text: str
    # For answers: what the coach looked up, and exactly what it was sent.
    tools: list[ToolUseOut]
    created_at: dt.datetime


class AskIn(BaseModel):
    text: Annotated[str, Field(min_length=1, max_length=4000)]


class AskOut(BaseModel):
    question: CoachMessageOut
    answer: CoachMessageOut


def _categories() -> list[CategoryOut]:
    return [
        CategoryOut(key=key, label=c.label, description=c.description)
        for key, c in CATEGORIES.items()
    ]


def _settings_out(entry: CoachSettings | None) -> CoachSettingsOut:
    if entry is None:
        return CoachSettingsOut(
            configured=False,
            provider=None,
            base_url=None,
            model=None,
            has_key=False,
            shared=[],
            categories=_categories(),
        )
    return CoachSettingsOut(
        configured=True,
        provider=entry.provider,
        base_url=entry.base_url,
        model=entry.model,
        has_key=entry.api_key_encrypted is not None,
        shared=[key for key in entry.shared if key in CATEGORIES],
        categories=_categories(),
    )


def _message_out(message: CoachMessage) -> CoachMessageOut:
    return CoachMessageOut(
        id=message.id,
        role=message.role,
        text=message.text,
        tools=[ToolUseOut(**tool) for tool in message.tools],
        created_at=message.created_at,
    )


def _model(entry: CoachSettings, settings: Settings) -> Model:
    key = (
        decrypt(settings.secrets_dir, entry.api_key_encrypted) if entry.api_key_encrypted else None
    )
    return Model(provider=entry.provider, base_url=entry.base_url, model=entry.model, api_key=key)


@router.get("/settings")
def read_coach_settings(user: CurrentUser, db: DbSession) -> CoachSettingsOut:
    return _settings_out(db.get(CoachSettings, user.id))


@router.put("/settings", dependencies=[BrowserOnly])
def save_coach_settings(
    body: CoachSettingsIn, user: CurrentUser, db: DbSession, settings: AppSettings
) -> CoachSettingsOut:
    """Which model the coach talks to and what it may look at. The key is stored encrypted."""
    entry = db.get(CoachSettings, user.id)
    if entry is None:
        entry = CoachSettings(user_id=user.id, provider=body.provider, model=body.model, shared=[])
        db.add(entry)
    if entry.provider != body.provider and body.api_key is None:
        entry.api_key_encrypted = None  # a key is for one provider
    entry.provider = body.provider
    entry.base_url = body.base_url
    entry.model = body.model.strip()
    entry.shared = list(dict.fromkeys(body.shared))
    if body.api_key is not None:
        key = body.api_key.strip()
        entry.api_key_encrypted = encrypt(settings.secrets_dir, key) if key else None
    db.commit()
    return _settings_out(entry)


@router.delete("/settings", status_code=status.HTTP_204_NO_CONTENT, dependencies=[BrowserOnly])
def remove_coach_settings(user: CurrentUser, db: DbSession) -> None:
    entry = db.get(CoachSettings, user.id)
    if entry is not None:
        db.delete(entry)
        db.commit()


class TestOut(BaseModel):
    reply: str


@router.post("/test", dependencies=[BrowserOnly])
async def test_coach(request: Request, user: CurrentUser, settings: AppSettings) -> TestOut:
    """Ask the model to say it's ready: nothing from the log is sent."""
    entry = await anyio.to_thread.run_sync(_load_settings, request, user.id)
    if entry is None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Set up the coach first")
    state = request.app.state
    try:
        reply = await ask(
            _model(entry, settings),
            state.coach_post,
            state.assistant,
            user.id,
            "Reply with one short sentence.",
            [{"role": "user", "content": "Say that you're ready."}],
            set(),
        )
    except CoachFailed as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail=f"No answer: {error}") from None
    return TestOut(reply=reply.text.strip() or "(an empty answer)")


def _load_settings(request: Request, user_id: uuid.UUID) -> CoachSettings | None:
    with request.app.state.session_factory() as db:
        entry = db.get(CoachSettings, user_id)
        if entry is not None:
            db.expunge(entry)
        return entry


@router.get("/messages")
def list_messages(user: CurrentUser, db: DbSession) -> list[CoachMessageOut]:
    """The conversation, oldest first."""
    messages = db.scalars(
        select(CoachMessage)
        .where(CoachMessage.user_id == user.id)
        .order_by(CoachMessage.created_at, CoachMessage.id)
    )
    return [_message_out(m) for m in messages]


@router.delete("/messages", status_code=status.HTTP_204_NO_CONTENT)
def clear_messages(user: CurrentUser, db: DbSession) -> None:
    db.execute(delete(CoachMessage).where(CoachMessage.user_id == user.id))
    db.commit()


def _context(request: Request, user_id: uuid.UUID) -> tuple[CoachSettings | None, str, list[dict]]:
    """The coach's settings, its instructions with today's date and units, and the latest
    messages, oldest first."""
    with request.app.state.session_factory() as db:
        user = db.get(User, user_id)
        entry = db.get(CoachSettings, user_id)
        if entry is not None:
            db.expunge(entry)
        profile = get_profile(db, user)
        system = SYSTEM.format(
            today=_today(db, user).isoformat(),
            distance="miles" if profile.distance_unit == "mi" else "kilometres",
            weight="pounds" if profile.weight_unit == "lb" else "kilograms",
        )
        latest = db.scalars(
            select(CoachMessage)
            .where(CoachMessage.user_id == user_id)
            .order_by(CoachMessage.created_at.desc(), CoachMessage.id.desc())
            .limit(HISTORY)
        ).all()
    history = [{"role": m.role, "content": m.text} for m in reversed(latest)]
    while history and history[0]["role"] != "user":
        history.pop(0)
    return entry, system, history


def _save(request: Request, user_id: uuid.UUID, question: str, reply: Any) -> AskOut:
    with request.app.state.session_factory() as db:
        asked = CoachMessage(user_id=user_id, role="user", text=question, tools=[])
        db.add(asked)
        db.flush()  # the question's created_at comes first
        answer = CoachMessage(
            user_id=user_id,
            role="assistant",
            text=reply.text.strip() or "(no answer)",
            tools=[
                {"name": t.name, "arguments": t.arguments, "result": t.result} for t in reply.tools
            ],
        )
        db.add(answer)
        db.commit()
        return AskOut(question=_message_out(asked), answer=_message_out(answer))


@router.post("/messages")
async def ask_coach(
    body: AskIn, request: Request, user: CurrentUser, settings: AppSettings
) -> AskOut:
    """Ask the coach. It looks things up with the tools for the kinds of data shared with it;
    the question and answer are kept only once it has answered."""
    entry, system, history = await anyio.to_thread.run_sync(_context, request, user.id)
    if entry is None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Set up the coach in Settings first")
    question = body.text.strip()
    state = request.app.state
    try:
        reply = await ask(
            _model(entry, settings),
            state.coach_post,
            state.assistant,
            user.id,
            system,
            [*history, {"role": "user", "content": question}],
            shared_tools(entry.shared),
        )
    except CoachFailed as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail=f"No answer: {error}") from None
    return await anyio.to_thread.run_sync(_save, request, user.id, question, reply)
