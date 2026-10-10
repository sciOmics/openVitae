"""The per-user exercise library."""

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from openvitae.exercise_library import STARTER_EXERCISES, STARTER_MUSCLES
from openvitae.models import Exercise, User


def add_starter_exercises(db: Session, user: User) -> None:
    """Queue the starter library for a new account (the caller commits)."""
    for starter in STARTER_EXERCISES:
        main, helping = STARTER_MUSCLES.get(starter.name, ((), ()))
        db.add(
            Exercise(
                user_id=user.id,
                **starter._asdict(),
                muscles=list(main),
                secondary_muscles=list(helping),
            )
        )


def ensure_library(db: Session, user: User) -> None:
    """Give an account without any exercises the starter library."""
    if db.scalar(select(Exercise.id).where(Exercise.user_id == user.id).limit(1)) is not None:
        return
    add_starter_exercises(db, user)
    try:
        db.commit()
    except IntegrityError:
        # A concurrent request seeded the library first (names are unique per user).
        db.rollback()
