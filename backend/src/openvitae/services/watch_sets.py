"""Strength sets a watch recorded, as logged sets: each matched to an exercise in the library
by the watch's name for it, else its category, and a new exercise when nothing matches.

Sets logged in the app win: a session that already has sets keeps them, and the watch only
adds its heart rate and time (as any recording does)."""

import uuid
from collections.abc import Sequence

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from openvitae.ids import uuid7
from openvitae.models import Activity, Exercise, StrengthSet
from openvitae.services.parsing import ParsedSet

# The library exercise each FIT exercise category stands for, when the exercise's own name
# isn't in the library: (name, category) of the exercise, made if it isn't there.
CATEGORIES: dict[str, tuple[str, str]] = {
    "bench_press": ("Bench press", "push"),
    "calf_raise": ("Calf raise", "legs"),
    "carry": ("Farmer's carry", "legs"),
    "chop": ("Cable woodchop", "core"),
    "core": ("Core exercise", "core"),
    "crunch": ("Crunch", "core"),
    "curl": ("Biceps curl", "pull"),
    "deadlift": ("Deadlift", "legs"),
    "flye": ("Chest fly", "push"),
    "hip_raise": ("Hip thrust", "legs"),
    "hip_stability": ("Hip stability", "rehab"),
    "hip_swing": ("Kettlebell swing", "legs"),
    "hyperextension": ("Back extension", "core"),
    "lateral_raise": ("Lateral raise", "push"),
    "leg_curl": ("Hamstring curl", "legs"),
    "leg_raise": ("Hanging leg raise", "core"),
    "lunge": ("Lunge", "legs"),
    "olympic_lift": ("Olympic lift", "legs"),
    "plank": ("Plank", "core"),
    "plyo": ("Plyometrics", "legs"),
    "pull_up": ("Pull-up", "pull"),
    "push_up": ("Push-up", "push"),
    "row": ("Barbell row", "pull"),
    "shoulder_press": ("Overhead press", "push"),
    "shoulder_stability": ("Shoulder stability", "rehab"),
    "shrug": ("Shrug", "pull"),
    "sit_up": ("Sit-up", "core"),
    "squat": ("Back squat", "legs"),
    "total_body": ("Total body", "other"),
    "triceps_extension": ("Triceps extension", "push"),
    "warm_up": ("Warm-up", "mobility"),
}
UNKNOWN = ("Exercise from your watch", "other")


POUND_KG = 0.45359237


def _weight(parsed: ParsedSet) -> float | None:
    """FIT keeps weight to a sixteenth of a kilogram, so 135 lb arrives as 61.25 kg: in pounds,
    back to the nearest half pound."""
    if parsed.weight_kg is None or parsed.unit != "lb":
        return parsed.weight_kg
    return round(parsed.weight_kg / POUND_KG * 2) / 2 * POUND_KG


def _readable(name: str) -> str:
    """ "barbell_bench_press" as "Barbell bench press"."""
    return name.replace("_", " ").strip().capitalize()


class _Library:
    """The account's exercises by name (case aside), growing as new ones are made."""

    def __init__(self, db: Session, user_id: uuid.UUID):
        self.db = db
        self.user_id = user_id
        self.by_name = {
            e.name.casefold(): e
            for e in db.scalars(select(Exercise).where(Exercise.user_id == user_id))
        }

    def find(self, name: str) -> Exercise | None:
        return self.by_name.get(name.casefold())

    def make(self, name: str, category: str, parsed: ParsedSet) -> Exercise:
        timed = parsed.reps is None and parsed.duration_s is not None
        exercise = Exercise(
            id=uuid7(),
            user_id=self.user_id,
            name=name,
            category=category,
            equipment="other",
            load="weight" if parsed.weight_kg else "none",
            counts="time" if timed else "reps",
            notes="Added from a watch's recording.",
        )
        self.db.add(exercise)
        self.by_name[name.casefold()] = exercise
        return exercise

    def exercise_for(self, parsed: ParsedSet) -> Exercise:
        if parsed.name and (found := self.find(_readable(parsed.name))):
            return found
        name, category = CATEGORIES.get(parsed.category or "", UNKNOWN)
        if parsed.category and parsed.category not in CATEGORIES:
            name = _readable(parsed.category)
        return self.find(name) or self.make(name, category, parsed)


def add_watch_sets(db: Session, activity: Activity, sets: Sequence[ParsedSet]) -> int:
    """Log the watch's sets with the activity, unless it has sets already. Returns how many
    were added."""
    if not sets:
        return 0
    has_sets = db.scalar(
        select(func.count()).select_from(StrengthSet).where(StrengthSet.activity_id == activity.id)
    )
    if has_sets:
        return 0
    library = _Library(db, activity.user_id)
    for position, parsed in enumerate(sets):
        exercise = library.exercise_for(parsed)
        timed = exercise.counts == "time"
        db.add(
            StrengthSet(
                id=uuid7(),
                activity_id=activity.id,
                position=position,
                exercise_id=exercise.id,
                reps=None if timed else parsed.reps,
                duration_s=parsed.duration_s if timed else None,
                load_kg=_weight(parsed) if exercise.load == "weight" else None,
                load_unit=(parsed.unit or "kg")
                if parsed.weight_kg and exercise.load == "weight"
                else None,
                per_side=exercise.per_side,
            )
        )
    db.flush()
    return len(sets)
