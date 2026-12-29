"""Made-up data for trying openVitae or taking screenshots: a few months of runs, rides,
strength workouts and martial arts, weigh-ins and the watch's daily numbers, supplements, a
month of meals, and goals. Everything is invented, drawn from a seeded random generator, and
written as the CSV files of an export, so it goes in through the usual (checked) import."""

import csv
import datetime as dt
import io
import random
import uuid
from collections.abc import Iterator
from typing import Any

from openvitae.exercise_library import STARTER_EXERCISES, STARTER_MUSCLES
from openvitae.services.portability import TABLE_FILES, _cell

STARTERS = {starter.name: starter for starter in STARTER_EXERCISES}

# The week, Monday first: what's done each day (and how likely it's skipped).
WEEK = ["upper", "easy", "lower", "tempo", "bjj", "long", "ride"]
SKIP = {"upper": 0.1, "easy": 0.15, "lower": 0.1, "tempo": 0.2, "bjj": 0.4, "long": 0.1}

# Runs: km (none: the long run grows), seconds per km, heart rate, effort and title.
RUNS = {
    "easy": ((6, 8), (350, 375), 143, 3, "Easy run"),
    "tempo": ((8, 10), (295, 315), 162, 7, "Tempo run"),
    "long": (None, (360, 380), 148, 5, "Long run"),
}

# Strength days: (exercise, sets, reps, starting kg (per dumbbell), kg added every two weeks).
UPPER = [
    ("Bench press", 3, 5, 60, 2.5),
    ("Barbell row", 3, 6, 55, 2.5),
    ("Overhead press", 3, 5, 35, 1.25),
    ("Pull-up", 3, 7, None, 0),
    ("Biceps curl", 2, 10, 10, 0.5),
]
LOWER = [
    ("Back squat", 3, 5, 80, 2.5),
    ("Romanian deadlift", 3, 8, 70, 2.5),
    ("Bulgarian split squat", 2, 8, 14, 0.5),
    ("Hip thrust", 3, 10, 80, 2.5),
    ("Plank", 2, None, None, 0),
]

# Foods per serving: name, serving, kcal, protein, carbs, fat, fiber.
FOODS = [
    ("Rolled oats", "1/2 cup", 150, 5, 27, 3, 4),
    ("Greek yogurt", "1 pot", 100, 17, 6, 0, 0),
    ("Banana", "1 medium", 105, 1, 27, 0, 3),
    ("Chicken breast", "150 g", 250, 46, 0, 6, 0),
    ("Cooked rice", "1 cup", 205, 4, 45, 0, 1),
    ("Green salad", "1 bowl", 180, 4, 12, 13, 4),
    ("Salmon fillet", "1 fillet", 360, 34, 0, 24, 0),
    ("Pasta with tomato sauce", "1 plate", 520, 18, 90, 9, 7),
    ("Peanut butter toast", "1 slice", 300, 11, 30, 16, 4),
    ("Apple", "1 medium", 95, 0, 25, 0, 4),
    ("Whole milk", "1 cup", 150, 8, 12, 8, 0),
    ("Mixed nuts", "30 g", 180, 5, 6, 16, 2),
]
MEALS = {
    "breakfast": [
        ["Rolled oats", "Banana", "Whole milk"],
        ["Greek yogurt", "Banana", "Peanut butter toast"],
    ],
    "lunch": [
        ["Chicken breast", "Cooked rice", "Green salad"],
        ["Pasta with tomato sauce", "Apple"],
    ],
    "dinner": [
        ["Salmon fillet", "Cooked rice", "Green salad"],
        ["Chicken breast", "Cooked rice", "Green salad"],
    ],
    "snack": [["Mixed nuts"], ["Peanut butter toast"], ["Greek yogurt", "Apple"]],
}


class Demo:
    def __init__(self, today: dt.date, weeks: int, seed: int) -> None:
        self.rng = random.Random(seed)
        self.last = today - dt.timedelta(days=1)  # today isn't over
        self.first = self.last - dt.timedelta(days=weeks * 7 - 1)
        self.weeks = weeks
        self.rows: dict[str, list[dict[str, Any]]] = {name: [] for name in TABLE_FILES}
        self.exercises: dict[str, uuid.UUID] = {}

    def id(self) -> uuid.UUID:
        return uuid.UUID(int=self.rng.getrandbits(128), version=4)

    def add(self, file: str, **row: Any) -> uuid.UUID:
        columns = TABLE_FILES[file].columns
        if "id" in columns:
            row.setdefault("id", self.id())
        if "archived" in columns:
            row.setdefault("archived", False)  # a blank isn't a yes or a no
        self.rows[file].append(row)
        return row.get("id")

    def days(self) -> Iterator[dt.date]:
        day = self.first
        while day <= self.last:
            yield day
            day += dt.timedelta(days=1)

    def time(self, hour: int, spread_minutes: int = 40) -> str:
        minute = hour * 60 + self.rng.randint(-spread_minutes // 2, spread_minutes // 2)
        return f"{minute // 60:02d}:{minute % 60:02d}:00"

    def exercise(self, name: str) -> uuid.UUID:
        """One of the starter exercises, as the server has it, so the import matches it by
        name and leaves it be."""
        if name not in self.exercises:
            main, helping = STARTER_MUSCLES.get(name, ((), ()))
            self.exercises[name] = self.add(
                "exercises.csv",
                **STARTERS[name]._asdict(),
                muscles=list(main),
                secondary_muscles=list(helping),
            )
        return self.exercises[name]

    # --- What's generated ------------------------------------------------------------------

    def build(self) -> None:
        self.add(
            "profile.csv",
            display_name="Demo",
            height_m=1.76,
            birth_date=dt.date(1990, 5, 14),
            distance_unit="km",
            weight_unit="kg",
            lifting_unit="kg",
            calorie_target=2500,
            protein_target_g=140,
            onboarded=True,
        )
        shoes = self.add(
            "gear.csv",
            kind="shoes",
            name="Road shoes",
            started_on=self.first,
            initial_distance_m=120_000,
            retire_at_m=700_000,
            default_for=["run"],
        )
        for day in self.days():
            week = (day - self.first).days // 7
            plan = WEEK[day.weekday()]
            if plan == "ride" and week % 2:
                plan = "rest"
            if self.rng.random() < SKIP.get(plan, 0):
                plan = "rest"
            if plan in ("easy", "tempo", "long"):
                self.run(day, plan, week, shoes)
            elif plan in ("upper", "lower"):
                self.strength(day, plan, week)
            elif plan == "bjj":
                self.add(
                    "activities.csv",
                    date=day,
                    start_time=self.time(19, 10),
                    type="bjj",
                    title="BJJ class",
                    duration_s=5400,
                    rpe=self.rng.choice([6, 7, 8]),
                    avg_hr=self.rng.randint(132, 146),
                )
            elif plan == "ride":
                km = self.rng.uniform(30, 50)
                self.add(
                    "activities.csv",
                    date=day,
                    start_time=self.time(9),
                    type="bike",
                    title="Ride",
                    distance_m=round(km * 1000),
                    duration_s=round(km / self.rng.uniform(24, 28) * 3600),
                    elevation_gain_m=self.rng.randint(150, 450),
                    avg_hr=self.rng.randint(126, 138),
                    rpe=4,
                )
            self.body(day, week, plan != "rest")
        self.supplements()
        self.food()
        self.goals()

    def run(self, day: dt.date, kind: str, week: int, shoes: uuid.UUID) -> None:
        distance, paces, hr, rpe, title = RUNS[kind]
        if distance:
            km = self.rng.uniform(*distance)
        else:  # the long run grows over the weeks
            km = 14 + 6 * week / max(1, self.weeks - 1) + self.rng.uniform(-0.5, 0.5)
        pace = self.rng.uniform(*paces)
        duration = round(km * pace)
        avg_hr = hr + self.rng.randint(-4, 4)
        self.add(
            "activities.csv",
            date=day,
            start_time=self.time(7),
            type="run",
            title=title,
            distance_m=round(km * 1000),
            duration_s=duration,
            moving_s=duration - self.rng.randint(0, 40),
            elevation_gain_m=self.rng.randint(20, 40) * round(km) // 5,
            avg_hr=avg_hr,
            max_hr=avg_hr + self.rng.randint(10, 18),
            avg_cadence=self.rng.randint(166, 176),
            calories=round(km * 66),
            rpe=rpe,
            gear_id=shoes,
        )

    def strength(self, day: dt.date, kind: str, week: int) -> None:
        activity = self.add(
            "activities.csv",
            date=day,
            start_time=self.time(18),
            type="strength",
            title="Upper" if kind == "upper" else "Lower",
            duration_s=self.rng.randint(50, 62) * 60,
            rpe=self.rng.choice([6, 7, 7, 8]),
        )
        position = 0
        for name, sets, reps, start, step in UPPER if kind == "upper" else LOWER:
            exercise = self.exercise(name)
            for index in range(sets):
                load = None if start is None else start + step * (week // 2)
                # A new weight feels hard; the second week at it, easy enough to go up.
                rir = ([4, 3, 3] if week % 2 else [2, 1, 1])[min(index, 2)] if reps else None
                self.add(
                    "strength_sets.csv",
                    activity_id=activity,
                    position=position,
                    exercise_id=exercise,
                    reps=reps,
                    duration_s=None if reps else 45 + 15 * (week // 4),
                    load_kg=load,
                    load_unit="kg" if load is not None else None,
                    per_side=STARTERS[name].per_side,
                    rir=rir,
                )
                position += 1

    def body(self, day: dt.date, week: int, trained: bool) -> None:
        gone = (day - self.first).days / max(1, (self.last - self.first).days)
        if self.rng.random() < 0.85:
            weight = 82 - 2.6 * gone + self.rng.gauss(0, 0.35)
            self.add(
                "measurements.csv",
                metric="body_weight",
                value=round(weight, 1),
                date=day,
                time=self.time(7, 20),
            )
        daily = {
            "resting_hr": self.rng.randint(49, 55) - round(2 * gone),
            "hrv": self.rng.randint(56, 72),
            "sleep_duration": round(self.rng.uniform(6.4, 8.3), 1),
            "sleep_score": self.rng.randint(66, 91),
            "steps": self.rng.randint(5500, 9000) + (4000 if trained else 0),
            "energy_out": self.rng.randint(2300, 2500) + (500 if trained else 0),
        }
        for metric, value in daily.items():
            self.add("measurements.csv", metric=metric, value=value, date=day, source="garmin")

    def supplements(self) -> None:
        creatine = self.add("supplements.csv", name="Creatine", dose=5, unit="g", schedule="daily")
        shake = self.add(
            "supplements.csv",
            name="Protein shake",
            dose=1,
            unit="scoop",
            schedule="training_days",
            protein_g=24,
            calories=120,
        )
        strength_days = {
            row["date"] for row in self.rows["activities.csv"] if row["type"] == "strength"
        }
        for day in self.days():
            if self.rng.random() < 0.9:
                self.add(
                    "supplement_intakes.csv",
                    supplement_id=creatine,
                    date=day,
                    time=self.time(8, 30),
                    amount=5,
                )
            if day in strength_days:
                self.add(
                    "supplement_intakes.csv",
                    supplement_id=shake,
                    date=day,
                    time=self.time(19, 20),
                    amount=1,
                )

    def food(self) -> None:
        foods = {}
        for name, serving, kcal, protein, carbs, fat, fiber in FOODS:
            numbers = {
                "calories": kcal,
                "protein_g": protein,
                "carbs_g": carbs,
                "fat_g": fat,
                "fiber_g": fiber,
            }
            food = self.add("foods.csv", name=name, serving=serving, source="manual", **numbers)
            foods[name] = (food, numbers)
        # The last four weeks, most days logged: enough for the energy balance's estimate.
        for day in self.days():
            if (self.last - day).days >= 28 or self.rng.random() < 0.08:
                continue
            for meal, choices in MEALS.items():
                if meal == "snack" and self.rng.random() < 0.15:
                    continue
                for name in self.rng.choice(choices):
                    food_id, numbers = foods[name]
                    servings = self.rng.choice([1, 1, 1, 1.5])
                    self.add(
                        "food_entries.csv",
                        date=day,
                        meal=meal,
                        food_id=food_id,
                        name=name,
                        servings=servings,
                        **{key: round(value * servings, 1) for key, value in numbers.items()},
                    )

    def goals(self) -> None:
        self.add(
            "goals.csv",
            title="Body weight down to 78 kg",
            kind="metric",
            metric="body_weight",
            direction="at_most",
            target_value=78,
            start_date=self.first,
            target_date=self.last + dt.timedelta(weeks=8),
        )
        self.add(
            "goals.csv",
            title="Bench press 80 kg",
            kind="lift",
            exercise_id=self.exercise("Bench press"),
            target_value=80,
            start_date=self.first,
        )

    # --- As files ----------------------------------------------------------------------------

    def files(self) -> dict[str, bytes]:
        files = {}
        for name, rows in self.rows.items():
            if not rows:
                continue
            out = io.StringIO()
            writer = csv.DictWriter(out, fieldnames=TABLE_FILES[name].columns, restval="")
            writer.writeheader()
            for row in rows:
                writer.writerow({key: _cell(value) for key, value in row.items()})
            files[name] = out.getvalue().encode()
        return files


def demo_files(today: dt.date, weeks: int = 12, seed: int = 7) -> dict[str, bytes]:
    """The made-up data as the CSV files of an export, for the weeks up to yesterday."""
    demo = Demo(today, weeks, seed)
    demo.build()
    return demo.files()
