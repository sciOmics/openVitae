"""Field types shared by exercises, template items and logged sets."""

from typing import Annotated, Literal

from pydantic import Field

Reps = Annotated[int, Field(ge=0, le=1000)]
SetSeconds = Annotated[float, Field(ge=0, le=36_000)]
SetMetres = Annotated[float, Field(ge=0, le=100_000)]
LoadKg = Annotated[float, Field(ge=0, le=1000, description="Per implement, in kg")]
MassUnit = Literal["kg", "lb"]
Implements = Annotated[int, Field(ge=1, le=4)]
Level = Annotated[str, Field(min_length=1, max_length=20, description="e.g. #7 or red band")]
SetNote = Annotated[str, Field(max_length=200)]

ExerciseCategory = Literal["push", "pull", "legs", "core", "mobility", "rehab", "cardio", "other"]
Equipment = Literal[
    "barbell", "dumbbell", "kettlebell", "cable", "machine", "band", "bodyweight", "other"
]
LoadKind = Literal["weight", "level", "none"]
Counts = Literal["reps", "time", "distance"]
