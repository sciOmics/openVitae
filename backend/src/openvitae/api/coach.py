"""The coach: its model and what it may look at, and the conversation with it."""

import datetime as dt
import uuid
from typing import Annotated, Any, Literal

import anyio
from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile, status
from pydantic import AfterValidator, BaseModel, Field, ValidationError, model_validator
from sqlalchemy import delete, select

from openvitae.api.common import same_host
from openvitae.api.deps import AppSettings, BrowserOnly, CurrentUser, DbSession
from openvitae.api.food import Calories, FoodIn, Grams, Name
from openvitae.api.planning import _today
from openvitae.api.profile import hidden_features
from openvitae.api.supplements import SupplementIn
from openvitae.assistant import CATEGORIES, SHARED_AT_FIRST, DataKind, visible_kinds
from openvitae.catalog import bind_user_catalog
from openvitae.coach import (
    CoachFailed,
    Image,
    ask,
    fill_in,
    instructions,
    model_of,
)
from openvitae.config import Settings
from openvitae.crypto import encrypt
from openvitae.models import CoachMessage, CoachSettings, User
from openvitae.services import plan_draft
from openvitae.services.catalog import load_user_catalog
from openvitae.services.note_log import (
    TOOL,
    TOOL_DESCRIPTION,
    LogProposal,
    reader_instructions,
    to_proposal,
)
from openvitae.services.photo_read import (
    FOOD_LABEL,
    MEAL,
    SUPPLEMENT_LABEL,
    PhotoReader,
    as_food,
    as_meal,
    as_supplement,
)
from openvitae.services.plan_draft import PlanDraft, drafter_instructions, to_draft

router = APIRouter(prefix="/coach", tags=["coach"])

Provider = Literal["openai", "anthropic"]
CategoryKey = DataKind
# Earlier messages sent along with a question, so the coach can follow the conversation.
HISTORY = 12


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
    # A review of each week, on the first morning of the next.
    weekly_review: bool
    # Every kind of data the coach could be given, to choose from.
    categories: list[CategoryOut]


class CoachSettingsIn(BaseModel):
    provider: Provider
    # Needed for an OpenAI-compatible endpoint; Anthropic's own when left out.
    base_url: BaseUrl | None = None
    model: Annotated[str, Field(min_length=1, max_length=100)]
    # Leave out (or null) to keep the saved key; an empty string removes it.
    api_key: Annotated[str, Field(max_length=500)] | None = None
    shared: list[CategoryKey] = list(SHARED_AT_FIRST)
    weekly_review: bool = False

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
            weekly_review=False,
            categories=_categories(),
        )
    return CoachSettingsOut(
        configured=True,
        provider=entry.provider,
        base_url=entry.base_url,
        model=entry.model,
        has_key=entry.api_key_encrypted is not None,
        shared=[key for key in entry.shared if key in CATEGORIES],
        weekly_review=entry.weekly_review,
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
    # A key is for one provider and one server: changing either without giving a key forgets
    # it, so a stolen session can't point the coach somewhere else and have the key sent there.
    moved = entry.provider != body.provider or same_host(entry.base_url, body.base_url) is False
    if moved and body.api_key is None:
        entry.api_key_encrypted = None
    entry.provider = body.provider
    entry.base_url = body.base_url
    entry.model = body.model.strip()
    entry.shared = list(dict.fromkeys(body.shared))
    entry.weekly_review = body.weekly_review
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
            model_of(entry, settings),
            state.coach_post,
            state.assistant,
            user.id,
            "Reply with one short sentence.",
            [{"role": "user", "content": "Say that you're ready."}],
            (),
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
            # Not what the coach may see of the parts of the app turned off (kept as chosen,
            # since this copy isn't saved).
            entry.shared = visible_kinds(entry.shared, hidden_features(db, user_id))
        system = instructions(db, user)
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
            model_of(entry, settings),
            state.coach_post,
            state.assistant,
            user.id,
            system,
            [*history, {"role": "user", "content": question}],
            entry.shared,
        )
    except CoachFailed as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail=f"No answer: {error}") from None
    return await anyio.to_thread.run_sync(_save, request, user.id, question, reply)


class NoteIn(BaseModel):
    text: Annotated[str, Field(min_length=1, max_length=4000)]
    # The day the note is about, unless it says otherwise (default: today).
    date: dt.date | None = None


def _note_context(
    request: Request, user_id: uuid.UUID, day: dt.date | None
) -> tuple[CoachSettings | None, str, dict[str, Any], dt.date]:
    with request.app.state.session_factory() as db:
        user = db.get(User, user_id)
        bind_user_catalog(*load_user_catalog(db, user_id))
        entry = db.get(CoachSettings, user_id)
        if entry is not None:
            db.expunge(entry)
        today = _today(db, user)
        day = day or today
        shared = entry is not None and bool({"profile", "training"} & set(entry.shared))
        system, schema = reader_instructions(db, user, day, today, shared)
        return entry, system, schema, day


def _proposal(request: Request, user_id: uuid.UUID, form: dict[str, Any], day: dt.date):
    with request.app.state.session_factory() as db:
        bind_user_catalog(*load_user_catalog(db, user_id))
        return to_proposal(db, db.get(User, user_id), form, day)


@router.post("/read-note")
async def read_note(
    body: NoteIn, request: Request, user: CurrentUser, settings: AppSettings
) -> LogProposal:
    """Read a note ("bench 3x8 @ 135 lb, 20 min easy bike, weighed 162.4") into a workout,
    activities and measurements to log, for the person to confirm: nothing is saved. The note
    goes to the coach's model, with the exercise names when training or the profile is shared."""
    entry, system, schema, day = await anyio.to_thread.run_sync(
        _note_context, request, user.id, body.date
    )
    if entry is None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Set up the coach in Settings first")
    try:
        form = await fill_in(
            model_of(entry, settings),
            request.app.state.coach_post,
            system,
            body.text.strip(),
            TOOL,
            TOOL_DESCRIPTION,
            schema,
        )
    except CoachFailed as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail=f"Not read: {error}") from None
    return await anyio.to_thread.run_sync(_proposal, request, user.id, form, day)


class DraftIn(BaseModel):
    # What to plan, e.g. "two weeks: four runs a week, a long run on Sundays, two strength".
    request: Annotated[str, Field(min_length=1, max_length=2000)]
    # The first day to plan (default: tomorrow), and for how many weeks.
    start: dt.date | None = None
    weeks: Annotated[int, Field(ge=1, le=6)] = 2


def _draft_context(
    request: Request, user_id: uuid.UUID, start: dt.date | None, weeks: int
) -> tuple[CoachSettings | None, str, dict[str, Any], dt.date, dt.date]:
    with request.app.state.session_factory() as db:
        user = db.get(User, user_id)
        bind_user_catalog(*load_user_catalog(db, user_id))
        entry = db.get(CoachSettings, user_id)
        if entry is not None:
            db.expunge(entry)
        first = start or _today(db, user) + dt.timedelta(days=1)
        last = first + dt.timedelta(days=7 * weeks - 1)
        system, schema = drafter_instructions(db, user, first, last)
        return entry, system, schema, first, last


def _draft(request: Request, user_id: uuid.UUID, form: dict[str, Any], first, last) -> PlanDraft:
    with request.app.state.session_factory() as db:
        bind_user_catalog(*load_user_catalog(db, user_id))
        return to_draft(db, db.get(User, user_id), form, first, last)


@router.post("/draft-plan")
async def draft_plan(
    body: DraftIn, request: Request, user: CurrentUser, settings: AppSettings
) -> PlanDraft:
    """Draft planned workouts with the coach, for the person to pick from: nothing is planned.
    Needs training and plans shared with the coach, as the recent weeks of training, what's
    already planned and races ahead go to its model."""
    entry, system, schema, first, last = await anyio.to_thread.run_sync(
        _draft_context, request, user.id, body.start, body.weeks
    )
    if entry is None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Set up the coach in Settings first")
    if not {"training", "plans"} <= set(entry.shared):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="Share training and plans with the coach (Settings) for it to draft a plan",
        )
    try:
        form = await fill_in(
            model_of(entry, settings),
            request.app.state.coach_post,
            system,
            body.request.strip(),
            plan_draft.TOOL,
            plan_draft.TOOL_DESCRIPTION,
            schema,
        )
    except CoachFailed as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail=f"Not drafted: {error}") from None
    return await anyio.to_thread.run_sync(_draft, request, user.id, form, first, last)


# --- Photos -----------------------------------------------------------------------------------

PHOTO_TYPES = frozenset({"image/jpeg", "image/png", "image/webp", "image/gif"})
MAX_PHOTO_BYTES = 8 * 1024 * 1024

Photo = Annotated[UploadFile, File(description="A JPEG, PNG or WebP photo of at most 8 MB")]
PhotoNote = Annotated[
    str | None, Form(max_length=200, description='Anything to add, e.g. "a large bowl"')
]


class MealEstimate(BaseModel):
    """A meal estimated from a photo of it, to log once."""

    name: Name
    calories: Calories
    protein_g: Grams | None = None
    carbs_g: Grams | None = None
    fat_g: Grams | None = None
    fiber_g: Grams | None = None


async def _photo(file: UploadFile) -> Image:
    media = (file.content_type or "").split(";")[0].strip().lower()
    if media not in PHOTO_TYPES:
        raise HTTPException(
            status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, detail="Send a JPEG, PNG or WebP photo"
        )
    data = await file.read(MAX_PHOTO_BYTES + 1)
    if len(data) > MAX_PHOTO_BYTES:
        raise HTTPException(
            status.HTTP_413_CONTENT_TOO_LARGE, detail="Send a photo of at most 8 MB"
        )
    if not data:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="The photo is empty")
    return media, data


async def _read_photo(
    request: Request,
    user_id: uuid.UUID,
    settings: Settings,
    reader: PhotoReader,
    photo: UploadFile,
    note: str | None,
) -> dict[str, Any]:
    image = await _photo(photo)
    entry = await anyio.to_thread.run_sync(_load_settings, request, user_id)
    if entry is None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Set up the coach in Settings first")
    try:
        return await fill_in(
            model_of(entry, settings),
            request.app.state.coach_post,
            reader.system,
            reader.prompt(note),
            reader.tool,
            reader.description,
            reader.schema,
            image,
        )
    except CoachFailed as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail=f"Not read: {error}") from None


def _usable[M: BaseModel](model: type[M], values: dict[str, Any]) -> M:
    try:
        return model.model_validate(values)
    except ValidationError:
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY, detail="Not read: the model's answer couldn't be used"
        ) from None


@router.post("/read-label")
async def read_food_label(
    photo: Photo,
    request: Request,
    user: CurrentUser,
    settings: AppSettings,
    note: PhotoNote = None,
) -> FoodIn:
    """Read a photo of a nutrition label into a new food, for the person to check: nothing is
    saved. The photo goes to the coach's model, and isn't kept."""
    form = await _read_photo(request, user.id, settings, FOOD_LABEL, photo, note)
    return _usable(FoodIn, as_food(form))


@router.post("/read-supplement-label")
async def read_supplement_label(
    photo: Photo,
    request: Request,
    user: CurrentUser,
    settings: AppSettings,
    note: PhotoNote = None,
) -> SupplementIn:
    """Read a photo of a supplement label into a new supplement (a dose of one serving), for
    the person to check: nothing is saved. The photo goes to the coach's model, and isn't
    kept."""
    form = await _read_photo(request, user.id, settings, SUPPLEMENT_LABEL, photo, note)
    return _usable(SupplementIn, as_supplement(form))


@router.post("/estimate-meal")
async def estimate_meal(
    photo: Photo,
    request: Request,
    user: CurrentUser,
    settings: AppSettings,
    note: PhotoNote = None,
) -> MealEstimate:
    """Estimate a meal from a photo of it, for the person to check before logging it: nothing
    is saved. The photo goes to the coach's model, and isn't kept."""
    form = await _read_photo(request, user.id, settings, MEAL, photo, note)
    return _usable(MealEstimate, as_meal(form))
