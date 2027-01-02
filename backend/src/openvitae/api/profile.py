"""The signed-in user's profile: name, body facts and display preferences."""

import datetime as dt
import uuid
from typing import Annotated, Literal, get_args

import tzlocal
from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from openvitae.api.common import TimeZoneName, changed_fields
from openvitae.api.deps import CurrentUser, DbSession
from openvitae.api.strength_fields import EffortScale, RestSeconds
from openvitae.models import Profile, User

router = APIRouter(prefix="/profile", tags=["profile"])

DistanceUnit = Literal["km", "mi"]
MassUnit = Literal["kg", "lb"]
TemperatureUnit = Literal["c", "f"]
WeekStart = Literal["monday", "sunday"]
Theme = Literal["vitae", "ember", "midnight", "chalk"]
# Parts of the app that can be hidden. Hiding one leaves its screens out and stops its
# background work (Garmin sync, the coach's weekly review, gear alerts, journal lines in the
# weekly summary, the assistant's view of it); its data is kept and still exported.
Feature = Literal[
    "plan",
    "running",
    "races",
    "martial_arts",
    "gear",
    "fuel",
    "food",
    "supplements",
    "journal",
    "goals",
    "coach",
    "garmin",
]
# A new account starts small: these parts of the app on, the rest off until turned on in
# Settings (accounts from before, and the demo, keep everything on).
STARTER_FEATURES = frozenset({"running", "food", "goals"})
# Likewise body weight, with the readings a watch brings in; these start hidden.
STARTER_HIDDEN_METRICS = ("body_fat", "waist")
MetricKey = Annotated[str, Field(pattern=r"^[a-z0-9_]{1,64}$")]
Height = Annotated[float, Field(gt=0.5, lt=2.8, description="Metres")]
MaxHeartRate = Annotated[int, Field(ge=100, le=250, description="Beats per minute")]
DisplayName = Annotated[str, Field(min_length=1, max_length=128)]
CalorieTarget = Annotated[int, Field(ge=500, le=10_000, description="kcal a day")]
GramsTarget = Annotated[float, Field(gt=0, le=1000, description="Grams a day")]
TARGETS = ("calorie_target", "protein_target_g", "carbs_target_g", "fat_target_g")
# Fields a PATCH may set to null; the rest can be changed but not cleared.
CLEARABLE = frozenset({"height_m", "birth_date", "max_hr", *TARGETS})


class ProfileOut(BaseModel):
    display_name: str
    height_m: float | None
    birth_date: dt.date | None
    max_hr: int | None
    timezone: str
    distance_unit: DistanceUnit
    weight_unit: MassUnit
    lifting_unit: MassUnit
    temperature_unit: TemperatureUnit
    week_start: WeekStart
    weather_lookup: bool
    # Daily food targets.
    calorie_target: int | None
    protein_target_g: float | None
    carbs_target_g: float | None
    fat_target_g: float | None
    # Whether the welcome steps after setup are done (or skipped).
    onboarded: bool
    # The app's look on every device: the theme, and a colour per discipline.
    theme: Theme
    discipline_colors: bool
    hidden_features: list[Feature]
    hidden_metrics: list[str]
    # Workouts: how sets' effort is rated unless an exercise says otherwise, and the rest after
    # a set in seconds (0 for no rest timer).
    effort_scale: EffortScale
    rest_s: int
    # Whether a rotation group's least recently done template is suggested (marked up next and
    # offered on Home).
    suggest_next: bool


class ProfileUpdate(BaseModel):
    display_name: DisplayName | None = None
    height_m: Height | None = None
    birth_date: dt.date | None = None
    max_hr: MaxHeartRate | None = None
    timezone: TimeZoneName | None = None
    distance_unit: DistanceUnit | None = None
    weight_unit: MassUnit | None = None
    lifting_unit: MassUnit | None = None
    temperature_unit: TemperatureUnit | None = None
    week_start: WeekStart | None = None
    weather_lookup: bool | None = None
    calorie_target: CalorieTarget | None = None
    protein_target_g: GramsTarget | None = None
    carbs_target_g: GramsTarget | None = None
    fat_target_g: GramsTarget | None = None
    onboarded: bool | None = None
    theme: Theme | None = None
    discipline_colors: bool | None = None
    hidden_features: list[Feature] | None = None
    hidden_metrics: Annotated[list[MetricKey], Field(max_length=200)] | None = None
    effort_scale: EffortScale | None = None
    rest_s: RestSeconds | None = None
    suggest_next: bool | None = None


def new_profile(user: User, timezone: str | None = None, *, starter: bool = False) -> Profile:
    """Defaults for a new account: metric units, and the given or the server's time zone.
    A ``starter`` one (someone signing up) begins with only a few parts of the app shown."""
    profile = Profile(user_id=user.id, timezone=timezone or tzlocal.get_localzone_name() or "UTC")
    if starter:
        profile.hidden_features = [f for f in get_args(Feature) if f not in STARTER_FEATURES]
        profile.hidden_metrics = list(STARTER_HIDDEN_METRICS)
    return profile


def get_profile(db: Session, user: User) -> Profile:
    """The user's profile. Accounts get one at setup; older ones get defaults on first use."""
    profile = db.get(Profile, user.id)
    if profile is not None:
        return profile
    db.add(new_profile(user))
    try:
        db.commit()
    except IntegrityError:
        # A concurrent request created it between our read and our write; use theirs.
        db.rollback()
    return db.get(Profile, user.id)


def hidden_of(profile: Profile | None) -> list[Feature]:
    """The parts of the app turned off, leaving out any key this version doesn't know."""
    known = get_args(Feature)
    return [key for key in (profile.hidden_features if profile else None) or [] if key in known]


def hidden_features(db: Session, user_id: uuid.UUID) -> frozenset[str]:
    """For background work: what this person turned off (nothing, without a profile yet)."""
    return frozenset(hidden_of(db.get(Profile, user_id)))


def _out(user: User, profile: Profile) -> ProfileOut:
    return ProfileOut(
        display_name=user.display_name,
        height_m=profile.height_m,
        birth_date=profile.birth_date,
        max_hr=profile.max_hr,
        timezone=profile.timezone,
        distance_unit=profile.distance_unit,
        weight_unit=profile.weight_unit,
        lifting_unit=profile.lifting_unit,
        temperature_unit=profile.temperature_unit,
        week_start=profile.week_start,
        weather_lookup=profile.weather_lookup,
        **{name: getattr(profile, name) for name in TARGETS},
        onboarded=profile.onboarded,
        theme=profile.theme,
        discipline_colors=profile.discipline_colors,
        hidden_features=hidden_of(profile),
        hidden_metrics=profile.hidden_metrics or [],
        effort_scale=profile.effort_scale,
        rest_s=profile.rest_s,
        suggest_next=profile.suggest_next,
    )


@router.get("")
def read_profile(user: CurrentUser, db: DbSession) -> ProfileOut:
    return _out(user, get_profile(db, user))


@router.patch("")
def update_profile(body: ProfileUpdate, user: CurrentUser, db: DbSession) -> ProfileOut:
    profile = get_profile(db, user)
    updates = changed_fields(body, required=frozenset(ProfileUpdate.model_fields) - CLEARABLE)
    if "display_name" in updates:
        user.display_name = updates.pop("display_name").strip()
    if "hidden_features" in updates:
        updates["hidden_features"] = sorted(set(updates["hidden_features"]))
    if "hidden_metrics" in updates:
        updates["hidden_metrics"] = sorted(set(updates["hidden_metrics"]))
    for name, value in updates.items():
        setattr(profile, name, value)
    db.commit()
    return _out(user, profile)
