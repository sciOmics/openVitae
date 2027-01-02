"""Bag workouts: rounds on a bag or pads, timed, with techniques or combinations called out during
each round (jab; cross, hook; teep). The timer runs in the browser; a finished workout is logged
as an ordinary martial-arts session with its rounds."""

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select

from openvitae.api.activities import ActivityTypeKey, Notes
from openvitae.api.common import get_owned
from openvitae.api.deps import CurrentUser, DbSession
from openvitae.models import BagWorkout

router = APIRouter(prefix="/bag-workouts", tags=["techniques"])

WorkoutName = Annotated[str, Field(min_length=1, max_length=100)]
Callout = Annotated[str, Field(min_length=1, max_length=80)]
RoundCallouts = Annotated[list[Callout], Field(max_length=40)]
Pace = Literal["slow", "medium", "fast"]
CalloutOrder = Literal["random", "in_order"]


class BagWorkoutIn(BaseModel):
    name: WorkoutName
    discipline: ActivityTypeKey = "muay_thai"
    round_s: int = Field(default=180, ge=10, le=1800, description="Length of a round")
    rest_s: int = Field(default=60, ge=0, le=600, description="Rest between rounds")
    warning_s: int = Field(
        default=10, ge=0, le=60, description="A warning this long before a round ends; 0 for none"
    )
    pace: Pace = "medium"
    callout_order: CalloutOrder = "random"
    rounds: Annotated[list[RoundCallouts], Field(min_length=1, max_length=30)] = Field(
        description="The callouts for each round; a round with none is timed only"
    )
    notes: Notes | None = None
    archived: bool = False

    @field_validator("rounds")
    @classmethod
    def _tidy(cls, rounds: list[list[str]]) -> list[list[str]]:
        return [[c.strip() for c in callouts if c.strip()] for callouts in rounds]


class BagWorkoutOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    discipline: str
    round_s: int
    rest_s: int
    warning_s: int
    pace: str
    callout_order: str
    rounds: list[list[str]]
    notes: str | None
    archived: bool


def _apply(workout: BagWorkout, body: BagWorkoutIn) -> None:
    workout.name = body.name.strip()
    workout.discipline = body.discipline
    workout.round_s = body.round_s
    workout.rest_s = body.rest_s
    workout.warning_s = body.warning_s
    workout.pace = body.pace
    workout.callout_order = body.callout_order
    workout.rounds = body.rounds
    workout.notes = body.notes
    workout.archived = body.archived


@router.get("")
def list_bag_workouts(user: CurrentUser, db: DbSession) -> list[BagWorkoutOut]:
    workouts = db.scalars(
        select(BagWorkout)
        .where(BagWorkout.user_id == user.id)
        .order_by(func.lower(BagWorkout.name))
    )
    return [BagWorkoutOut.model_validate(w) for w in workouts]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_bag_workout(body: BagWorkoutIn, user: CurrentUser, db: DbSession) -> BagWorkoutOut:
    workout = BagWorkout(user_id=user.id)
    _apply(workout, body)
    db.add(workout)
    db.commit()
    return BagWorkoutOut.model_validate(workout)


@router.get("/{workout_id}")
def read_bag_workout(workout_id: uuid.UUID, user: CurrentUser, db: DbSession) -> BagWorkoutOut:
    return BagWorkoutOut.model_validate(get_owned(db, BagWorkout, workout_id, user))


@router.put("/{workout_id}")
def replace_bag_workout(
    workout_id: uuid.UUID, body: BagWorkoutIn, user: CurrentUser, db: DbSession
) -> BagWorkoutOut:
    workout = get_owned(db, BagWorkout, workout_id, user)
    _apply(workout, body)
    db.commit()
    return BagWorkoutOut.model_validate(workout)


@router.delete("/{workout_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_bag_workout(workout_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    """Sessions logged from it are kept."""
    db.delete(get_owned(db, BagWorkout, workout_id, user))
    db.commit()
