"""People on this server, for the owner: invites, password resets, turning accounts off and
deleting them. Everyone else's data stays theirs: the owner sees names, not records."""

import datetime as dt
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from openvitae.api.deps import AppSettings, BrowserOnly, CurrentUser, DbSession, require_password
from openvitae.models import AccountLink, AuthSession, User
from openvitae.models.base import utcnow
from openvitae.services.accounts import (
    INVITE,
    RESET,
    delete_account,
    new_link,
    turn_off,
)


def require_owner(user: CurrentUser) -> User:
    if not user.is_owner:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Only the owner can do this")
    return user


Owner = Annotated[User, Depends(require_owner)]

router = APIRouter(
    prefix="/people", tags=["people"], dependencies=[BrowserOnly, Depends(require_owner)]
)

LinkDays = Annotated[int, Field(ge=1, le=30)]


class PersonOut(BaseModel):
    id: uuid.UUID
    username: str
    display_name: str
    is_owner: bool
    two_factor_enabled: bool
    disabled: bool
    # May set addresses on this server's own network (the owner always may).
    local_network: bool
    created_at: dt.datetime
    # The last time any of their browsers was seen, to the nearest few minutes.
    last_seen_at: dt.datetime | None


class PersonUpdate(BaseModel):
    """Only the fields sent are changed."""

    disabled: bool | None = None
    local_network: bool | None = None


class AccountLinkOut(BaseModel):
    id: uuid.UUID
    kind: Literal["invite", "reset"]
    # An invite: who it's for. A reset: whose password it sets.
    name: str | None
    username: str | None
    clear_two_factor: bool
    created_at: dt.datetime
    expires_at: dt.datetime


class NewAccountLinkOut(AccountLinkOut):
    # Shown once: the link is the app's address with this after a #.
    token: str


class InviteIn(BaseModel):
    name: Annotated[str | None, Field(max_length=100)] = None
    days: LinkDays = 7


class ResetLinkIn(BaseModel):
    clear_two_factor: bool = False
    days: LinkDays = 2


class DeleteIn(BaseModel):
    # The owner's own password, as for any change that can't be undone.
    password: Annotated[str, Field(max_length=1024)]


def _person(user: User, last_seen: dt.datetime | None) -> PersonOut:
    return PersonOut(
        id=user.id,
        username=user.username,
        display_name=user.display_name,
        is_owner=user.is_owner,
        two_factor_enabled=user.two_factor_enabled,
        disabled=user.disabled_at is not None,
        local_network=user.reaches_local_network,
        created_at=user.created_at,
        last_seen_at=last_seen,
    )


def _link(link: AccountLink, username: str | None, token: str | None = None):
    values = {
        "id": link.id,
        "kind": link.kind,
        "name": link.name,
        "username": username,
        "clear_two_factor": link.clear_two_factor,
        "created_at": link.created_at,
        "expires_at": link.expires_at,
    }
    return NewAccountLinkOut(**values, token=token) if token else AccountLinkOut(**values)


def _other(db: DbSession, owner: User, person_id: uuid.UUID) -> User:
    """Someone else's account: the owner's own is changed in its own settings."""
    person = db.get(User, person_id)
    if person is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Not found")
    if person.id == owner.id:
        raise HTTPException(
            status.HTTP_409_CONFLICT, detail="That's your own account: change it in Settings"
        )
    return person


@router.get("")
def list_people(db: DbSession) -> list[PersonOut]:
    last_seen = dict(
        db.execute(
            select(AuthSession.user_id, func.max(AuthSession.last_seen_at)).group_by(
                AuthSession.user_id
            )
        ).all()
    )
    users = db.scalars(select(User).order_by(User.is_owner.desc(), User.created_at))
    return [_person(user, last_seen.get(user.id)) for user in users]


@router.patch("/{person_id}")
def update_person(
    person_id: uuid.UUID, body: PersonUpdate, owner: Owner, db: DbSession
) -> PersonOut:
    person = _other(db, owner, person_id)
    if body.disabled is True and person.disabled_at is None:
        turn_off(db, person)
    elif body.disabled is False:
        person.disabled_at = None
    if body.local_network is not None:
        person.local_network = body.local_network
    db.commit()
    return _person(person, None)


@router.delete("/{person_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_person(
    person_id: uuid.UUID,
    body: DeleteIn,
    request: Request,
    owner: Owner,
    db: DbSession,
    settings: AppSettings,
) -> None:
    """Delete the account and everything in it. It can't be undone."""
    person = _other(db, owner, person_id)
    require_password(request, owner, body.password)
    delete_account(db, person, settings)


@router.get("/links")
def list_links(db: DbSession) -> list[AccountLinkOut]:
    """Invites and resets not yet used, newest first."""
    rows = db.execute(
        select(AccountLink, User.username)
        .outerjoin(User, User.id == AccountLink.user_id)
        .where(AccountLink.used_at.is_(None), AccountLink.expires_at > utcnow())
        .order_by(AccountLink.created_at.desc())
    ).all()
    return [_link(link, username) for link, username in rows]


@router.post("/invites", status_code=status.HTTP_201_CREATED)
def invite(body: InviteIn, owner: Owner, db: DbSession) -> NewAccountLinkOut:
    """An invite for one person to make an account. Its link is shown only now."""
    name = (body.name or "").strip() or None
    link, token = new_link(db, owner, INVITE, body.days, name=name)
    return _link(link, None, token)


@router.post("/{person_id}/reset", status_code=status.HTTP_201_CREATED)
def reset_link(
    person_id: uuid.UUID, body: ResetLinkIn, owner: Owner, db: DbSession
) -> NewAccountLinkOut:
    """A link for someone who forgot their password, to set a new one. It replaces any
    earlier one; their current password works until it's used."""
    person = _other(db, owner, person_id)
    link, token = new_link(
        db, owner, RESET, body.days, user=person, clear_two_factor=body.clear_two_factor
    )
    return _link(link, person.username, token)


@router.delete("/links/{link_id}", status_code=status.HTTP_204_NO_CONTENT)
def cancel_link(link_id: uuid.UUID, db: DbSession) -> None:
    link = db.get(AccountLink, link_id)
    if link is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Not found")
    db.delete(link)
    db.commit()
