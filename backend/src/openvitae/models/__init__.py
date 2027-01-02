"""SQLAlchemy models. Importing this package registers every table on ``Base.metadata``."""

from openvitae.models.activity import Activity, Gear
from openvitae.models.base import Base
from openvitae.models.catalog import CustomActivityType, CustomMetric
from openvitae.models.chart import SavedChart
from openvitae.models.coach import CoachMessage, CoachSettings
from openvitae.models.connection import Connection, ConnectorItem
from openvitae.models.food import (
    Food,
    FoodEntry,
    MealPhoto,
    RecipeIngredient,
    SavedMeal,
    SavedMealItem,
)
from openvitae.models.fuel import FuelProduct, FuelTaken
from openvitae.models.goals import Goal, Milestone
from openvitae.models.journal import JournalEntry
from openvitae.models.measurement import Measurement
from openvitae.models.notification import NotificationSettings, PushDevice
from openvitae.models.planning import PlannedWorkout, Race, ScheduleSlot, TrainingPlan
from openvitae.models.profile import Profile
from openvitae.models.recording import ActivityFile, ActivityLap, ActivityStream, BestEffort
from openvitae.models.strength import Exercise, StrengthSet, TemplateItem, WorkoutTemplate
from openvitae.models.supplement import Supplement, SupplementIntake
from openvitae.models.symptom import Symptom
from openvitae.models.technique import (
    ActivityTechnique,
    BagWorkout,
    SessionPlan,
    SessionPlanItem,
    Technique,
    TechniqueSystem,
    TechniqueSystemStep,
)
from openvitae.models.user import AccessToken, AccountLink, AuthSession, RecoveryCode, User

__all__ = [
    "AccessToken",
    "AccountLink",
    "Activity",
    "ActivityFile",
    "ActivityLap",
    "ActivityStream",
    "ActivityTechnique",
    "AuthSession",
    "BagWorkout",
    "Base",
    "BestEffort",
    "CoachMessage",
    "CoachSettings",
    "Connection",
    "ConnectorItem",
    "CustomActivityType",
    "CustomMetric",
    "Exercise",
    "Food",
    "FoodEntry",
    "FuelProduct",
    "FuelTaken",
    "Gear",
    "Goal",
    "JournalEntry",
    "MealPhoto",
    "Measurement",
    "Milestone",
    "NotificationSettings",
    "PlannedWorkout",
    "Profile",
    "PushDevice",
    "Race",
    "RecipeIngredient",
    "RecoveryCode",
    "SavedChart",
    "SavedMeal",
    "SavedMealItem",
    "ScheduleSlot",
    "SessionPlan",
    "SessionPlanItem",
    "StrengthSet",
    "Supplement",
    "SupplementIntake",
    "Symptom",
    "Technique",
    "TechniqueSystem",
    "TechniqueSystemStep",
    "TemplateItem",
    "TrainingPlan",
    "User",
    "WorkoutTemplate",
]
