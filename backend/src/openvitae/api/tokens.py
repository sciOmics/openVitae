"""Personal access tokens, for scripts and phone shortcuts."""

import datetime as dt
import secrets
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from openvitae.api.deps import (
    TOKEN_PREFIX,
    BrowserOnly,
    CurrentSession,
    DbSession,
    require_password,
)
from openvitae.assistant import CATEGORIES, SHARED_AT_FIRST, DataKind
from openvitae.models import AccessToken
from openvitae.models.base import utcnow
from openvitae.security import hash_token

router = APIRouter(prefix="/tokens", tags=["tokens"], dependencies=[BrowserOnly])

MAX_TOKENS = 20
# An assistant token only works at /mcp, and only for the kinds of data chosen for it.
Scope = Literal["read", "write", "assistant"]


class TokenIn(BaseModel):
    name: Annotated[str, Field(min_length=1, max_length=100, description="What it's for")]
    scope: Scope = "read"
    # For an assistant token: what it may look at (by default as the coach: no symptoms or food).
    shared: list[DataKind] | None = None
    expires_in_days: Annotated[int, Field(ge=1, le=3650)] | None = Field(
        default=None, description="Empty for a token that doesn't expire"
    )
    # Making a token needs the password again, so a stolen session can't make itself a key.
    password: str


class TokenOut(BaseModel):
    id: uuid.UUID
    name: str
    scope: Scope
    # For an assistant token: the kinds of data it may look at.
    shared: list[DataKind] | None
    prefix: str
    created_at: dt.datetime
    expires_at: dt.datetime | None
    last_used_at: dt.datetime | None


class NewToken(TokenOut):
    # Shown this once; only its hash is kept.
    token: str


def _out(token: AccessToken) -> TokenOut:
    assistant = token.scope == "assistant"
    return TokenOut(
        id=token.id,
        name=token.name,
        scope=token.scope,  # type: ignore[arg-type]
        shared=[k for k in token.shared or [] if k in CATEGORIES] if assistant else None,
        prefix=token.prefix,
        created_at=token.created_at,
        expires_at=token.expires_at,
        last_used_at=token.last_used_at,
    )


@router.get("")
def list_tokens(auth: CurrentSession, db: DbSession) -> list[TokenOut]:
    tokens = db.scalars(
        select(AccessToken)
        .where(AccessToken.user_id == auth.user_id)
        .order_by(AccessToken.created_at.desc())
    )
    return [_out(t) for t in tokens]


class DataKindOut(BaseModel):
    key: DataKind
    label: str
    description: str
    # Chosen for a new assistant token unless changed.
    shared_at_first: bool


@router.get("/kinds")
def data_kinds() -> list[DataKindOut]:
    """The kinds of data an assistant token can be given (as the coach can)."""
    return [
        DataKindOut(
            key=key,  # type: ignore[arg-type]
            label=c.label,
            description=c.description,
            shared_at_first=key in SHARED_AT_FIRST,
        )
        for key, c in CATEGORIES.items()
    ]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_token(body: TokenIn, request: Request, auth: CurrentSession, db: DbSession) -> NewToken:
    # Counts toward the limit on wrong passwords, as signing in does.
    require_password(request, auth.user, body.password)
    count = db.scalar(select(func.count()).where(AccessToken.user_id == auth.user_id)) or 0
    if count >= MAX_TOKENS:
        raise HTTPException(
            status.HTTP_409_CONFLICT, detail=f"You have {MAX_TOKENS} tokens; revoke one first"
        )
    secret = TOKEN_PREFIX + secrets.token_urlsafe(32)
    now = utcnow()
    token = AccessToken(
        user_id=auth.user_id,
        name=body.name.strip(),
        token_hash=hash_token(secret),
        prefix=secret[: len(TOKEN_PREFIX) + 6],
        scope=body.scope,
        shared=(body.shared if body.shared is not None else list(SHARED_AT_FIRST))
        if body.scope == "assistant"
        else None,
        created_at=now,
        expires_at=now + dt.timedelta(days=body.expires_in_days) if body.expires_in_days else None,
    )
    db.add(token)
    db.commit()
    return NewToken(**_out(token).model_dump(), token=secret)


@router.delete("/{token_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_token(token_id: uuid.UUID, auth: CurrentSession, db: DbSession) -> None:
    token = db.get(AccessToken, token_id)
    if token is None or token.user_id != auth.user_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Not found")
    db.delete(token)
    db.commit()
