"""Field types shared by exercises, template items and logged sets."""

from typing import Annotated, Literal

from pydantic import AfterValidator, Field

Reps = Annotated[int, Field(ge=0, le=1000)]
SetSeconds = Annotated[float, Field(ge=0, le=36_000)]
SetMetres = Annotated[float, Field(ge=0, le=100_000)]
LoadKg = Annotated[float, Field(ge=0, le=1000, description="Per implement, in kg")]
MassUnit = Literal["kg", "lb"]
Implements = Annotated[int, Field(ge=1, le=4)]
Level = Annotated[str, Field(min_length=1, max_length=20, description="e.g. #7 or red band")]
SetNote = Annotated[str, Field(max_length=200)]
RepsInReserve = Annotated[
    int, Field(ge=0, le=4, description="Reps left in the tank: 0 is to failure, 4 is four or more")
]
# How a set's effort is rated, chosen for each exercise (or the profile's, when it has none):
# reps left in the tank, RPE out of 10, easy/moderate/hard, or not at all.
EffortScale = Literal["rir", "rpe", "feel", "none"]
SetRpe = Annotated[
    float, Field(ge=1, le=10, multiple_of=0.5, description="Rate of perceived exertion, 1 to 10")
]
Feel = Literal["easy", "moderate", "hard"]
# Rest after a set, in seconds; 0 is no rest timer.
RestSeconds = Annotated[int, Field(ge=0, le=900)]


def reps_left(rir: int | None, rpe: float | None, feel: str | None) -> float | None:
    """A set's effort on one scale, as about how many reps were left, whichever way it was rated:
    RPE 10 is none left and 6 or less is four or more; easy is 4, moderate 2, hard 0.5."""
    if rir is not None:
        return float(rir)
    if rpe is not None:
        return min(4.0, 10 - rpe)
    if feel is not None:
        return {"easy": 4.0, "moderate": 2.0, "hard": 0.5}[feel]
    return None


ExerciseCategory = Literal["push", "pull", "legs", "core", "mobility", "rehab", "cardio", "other"]
Equipment = Literal[
    "barbell", "dumbbell", "kettlebell", "cable", "machine", "band", "bodyweight", "other"
]
LoadKind = Literal["weight", "level", "none"]
Counts = Literal["reps", "time", "distance"]

# What an exercise trains, coarse enough to pick from a list.
Muscle = Literal[
    "chest",
    "front_delts",
    "side_delts",
    "rear_delts",
    "triceps",
    "biceps",
    "forearms",
    "lats",
    "upper_back",
    "traps",
    "lower_back",
    "abs",
    "obliques",
    "glutes",
    "hip_abductors",
    "adductors",
    "quads",
    "hamstrings",
    "calves",
    "shins",
    "ankles_feet",
]
Muscles = Annotated[
    list[Muscle], Field(max_length=10), AfterValidator(lambda ms: list(dict.fromkeys(ms)))
]
