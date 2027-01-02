import uuid
from datetime import date

from sqlalchemy import JSON, ForeignKey, String, false, true
from sqlalchemy.orm import Mapped, mapped_column

from openvitae.models.base import Base, Timestamps


class Profile(Timestamps, Base):
    """Per-user preferences, plus body facts that derived values need (e.g. height for BMI).

    Values are stored in SI units; the unit fields only control how the app displays them.
    """

    __tablename__ = "profiles"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    height_m: Mapped[float | None]
    birth_date: Mapped[date | None]
    # For heart-rate zones; when unknown, it's estimated from age.
    max_hr: Mapped[int | None]
    # Where "today" is, for day-based records and weekly totals. IANA name, e.g. America/New_York.
    timezone: Mapped[str] = mapped_column(String(64))
    distance_unit: Mapped[str] = mapped_column(String(2), default="km")  # km | mi
    weight_unit: Mapped[str] = mapped_column(String(2), default="kg")  # body weight: kg | lb
    lifting_unit: Mapped[str] = mapped_column(String(2), default="kg")  # new exercises: kg | lb
    temperature_unit: Mapped[str] = mapped_column(String(1), default="c")  # c | f
    week_start: Mapped[str] = mapped_column(String(6), default="monday")  # monday | sunday
    # Look up the weather for activities with a route (sends the rounded area to Open-Meteo).
    weather_lookup: Mapped[bool] = mapped_column(default=False, server_default=false())
    # Daily food targets (none when empty).
    calorie_target: Mapped[int | None]
    protein_target_g: Mapped[float | None]
    carbs_target_g: Mapped[float | None]
    fat_target_g: Mapped[float | None]
    # Whether the welcome steps after setup are done (or skipped). Accounts from before them
    # count as done.
    onboarded: Mapped[bool] = mapped_column(default=False, server_default=true())
    # The look that follows the person to every device (light or dark is kept per device):
    # vitae | ember | midnight | chalk, and whether each discipline gets its own colour.
    theme: Mapped[str] = mapped_column(String(16), default="vitae", server_default="vitae")
    discipline_colors: Mapped[bool] = mapped_column(default=True, server_default=true())
    # Parts of the app turned off (keys of openvitae.api.profile.Feature): their screens are
    # left out and their background work stops; their data is kept. Hidden ones are listed, so
    # a new part of the app shows by default.
    hidden_features: Mapped[list[str]] = mapped_column(JSON, default=list, server_default="[]")
    # Measurements turned off (metric keys): they aren't offered for logging, charts or goals,
    # and don't show on Body or Home; their readings are kept.
    hidden_metrics: Mapped[list[str]] = mapped_column(JSON, default=list, server_default="[]")
    # Workouts: how sets' effort is rated unless an exercise says otherwise (rir | rpe | feel |
    # none), and the rest after a set in seconds (0 for no rest timer).
    effort_scale: Mapped[str] = mapped_column(String(4), default="rir", server_default="rir")
    rest_s: Mapped[int] = mapped_column(default=90, server_default="90")
    # Whether templates in a rotation group take turns on their own: the one done least recently
    # is marked up next and Home offers to start it. Off unless turned on.
    suggest_next: Mapped[bool] = mapped_column(default=False, server_default=false())
