"""Starter exercises, copied into each new account's library (and editable there).

Fields: name, category, equipment, load (weight | level | none), counts (reps | time | distance),
per_side, implements (2 for a pair of dumbbells or kettlebells).
"""

from typing import NamedTuple


class Starter(NamedTuple):
    name: str
    category: str
    equipment: str
    load: str = "weight"
    counts: str = "reps"
    per_side: bool = False
    implements: int = 1


STARTER_EXERCISES: list[Starter] = [
    # Push
    Starter("Bench press", "push", "barbell"),
    Starter("Dumbbell bench press", "push", "dumbbell", implements=2),
    Starter("Incline dumbbell press", "push", "dumbbell", implements=2),
    Starter("Overhead press", "push", "barbell"),
    Starter("Dumbbell shoulder press", "push", "dumbbell", implements=2),
    Starter("Arnold press", "push", "dumbbell", implements=2),
    Starter("Lateral raise", "push", "dumbbell", implements=2),
    Starter("Front raise", "push", "dumbbell", implements=2),
    Starter("Chest fly", "push", "dumbbell", implements=2),
    Starter("Skull crusher", "push", "dumbbell", implements=2),
    Starter("Triceps pushdown", "push", "cable", load="level"),
    Starter("Push-up", "push", "bodyweight", load="none"),
    Starter("Dip", "push", "bodyweight", load="none"),
    # Pull
    Starter("Pull-up", "pull", "bodyweight", load="none"),
    Starter("Chin-up", "pull", "bodyweight", load="none"),
    Starter("Barbell row", "pull", "barbell"),
    Starter("One-arm dumbbell row", "pull", "dumbbell", per_side=True),
    Starter("Seated cable row", "pull", "cable", load="level"),
    Starter("Lat pulldown", "pull", "cable", load="level"),
    Starter("Face pull", "pull", "cable", load="level"),
    Starter("Cable upright row", "pull", "cable", load="level"),
    Starter("Reverse fly", "pull", "dumbbell", implements=2),
    Starter("Shrug", "pull", "dumbbell", implements=2),
    Starter("Biceps curl", "pull", "dumbbell", implements=2),
    Starter("Hammer curl", "pull", "dumbbell", implements=2),
    Starter("Incline dumbbell curl", "pull", "dumbbell", implements=2),
    Starter("Dead hang", "pull", "bodyweight", load="none", counts="time"),
    Starter("Wrist curl", "pull", "dumbbell", implements=2),
    # Legs
    Starter("Back squat", "legs", "barbell"),
    Starter("Goblet squat", "legs", "dumbbell"),
    Starter("Deadlift", "legs", "barbell"),
    Starter("Romanian deadlift", "legs", "barbell"),
    Starter("Bulgarian split squat", "legs", "dumbbell", per_side=True, implements=2),
    Starter("Lunge", "legs", "dumbbell", per_side=True, implements=2),
    Starter("Step-up", "legs", "dumbbell", per_side=True, implements=2),
    Starter("Hip thrust", "legs", "barbell"),
    Starter("Single-leg glute bridge", "legs", "bodyweight", per_side=True),
    Starter("Leg press", "legs", "machine"),
    Starter("Hamstring curl", "legs", "machine", load="level"),
    Starter("Calf raise", "legs", "dumbbell", implements=2),
    Starter("Tibialis raise", "legs", "other"),
    Starter("Farmer's carry", "legs", "kettlebell", counts="distance", implements=2),
    # Core
    Starter("Plank", "core", "bodyweight", load="none", counts="time"),
    Starter("Side plank", "core", "bodyweight", load="none", counts="time", per_side=True),
    Starter("Sit-up", "core", "bodyweight", load="none"),
    Starter("Russian twist", "core", "bodyweight", load="none"),
    Starter("Hanging leg raise", "core", "bodyweight", load="none"),
    Starter("Windshield wiper", "core", "bodyweight", load="none"),
    Starter("Dead bug", "core", "bodyweight", load="none", per_side=True),
    Starter("Superman", "core", "bodyweight", load="none"),
    Starter("Cable woodchop", "core", "cable", load="level", per_side=True),
    Starter("Pallof press", "core", "cable", load="level", per_side=True),
    Starter("Landmine rotation", "core", "barbell"),
    # Mobility and rehab
    Starter("Banded clamshell", "rehab", "band", load="level", per_side=True),
    Starter("Banded lateral walk", "rehab", "band", load="level"),
    Starter("Banded ankle eversion", "rehab", "band", load="level", per_side=True),
    Starter("Banded ankle inversion", "rehab", "band", load="level", per_side=True),
    Starter("Banded ankle dorsiflexion", "rehab", "band", load="level", per_side=True),
    Starter("Banded ankle plantar flexion", "rehab", "band", load="level", per_side=True),
    Starter("Towel scrunch", "rehab", "other", load="none"),
    Starter("Single-leg balance", "rehab", "bodyweight", load="none", counts="time", per_side=True),
    Starter("Downward dog", "mobility", "bodyweight", load="none", counts="time"),
    Starter("Child's pose", "mobility", "bodyweight", load="none", counts="time"),
    Starter("Cat-cow", "mobility", "bodyweight", load="none", counts="time"),
    Starter("Couch stretch", "mobility", "bodyweight", load="none", counts="time", per_side=True),
    Starter("Pigeon pose", "mobility", "bodyweight", load="none", counts="time", per_side=True),
    Starter("Lizard stretch", "mobility", "bodyweight", load="none", counts="time", per_side=True),
]
