"""The tool layer for assistants: read-only questions about your data, served over the Model
Context Protocol (MCP) at ``/mcp``, so an assistant such as Claude can look things up.

Tools return compact summaries rather than raw tables, so small local models can use them too,
and they reuse the API's own functions, so the answers match what the app shows. Each request
needs a personal access token (Settings → Security) as ``Authorization: Bearer ovt_…``; tools
only read, so a read-only token is enough.
"""

import datetime as dt
import functools
import re
import uuid
from collections.abc import Awaitable, Callable, Collection, Iterable
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Any, Literal

import anyio
from fastapi import HTTPException
from mcp.server.mcpserver import Context, MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.transport_security import TransportSecuritySettings
from mcp.types import ToolAnnotations
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker
from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from openvitae import __version__
from openvitae.api import (
    activities,
    catalog,
    charts,
    exercises,
    food,
    fuel_taken,
    goals,
    insights,
    journal,
    measurements,
    planning,
    profile,
    recordings,
    records,
    symptoms,
    techniques,
    workouts,
)
from openvitae.catalog import bind_user_catalog, metrics
from openvitae.models import AccessToken, Exercise, User
from openvitae.models.base import utcnow
from openvitae.security import hash_token
from openvitae.services.catalog import load_user_catalog

INSTRUCTIONS = """\
openVitae is one person's training and health log. Dates are local calendar days (YYYY-MM-DD).
Values are SI: metres, seconds, kilograms, °C, unless a field says otherwise; get_profile says
which units the person prefers to see. Load is effort (RPE, 1 to 10) times minutes, estimated
from heart rate for sessions without an effort. Pace is seconds per kilometre. Start with
weekly_report or list_activities for recent training. Your answers are not medical advice:
suggest seeing a professional for anything worrying."""


@dataclass(frozen=True)
class Category:
    label: str
    description: str
    tools: tuple[str, ...]


# The kinds of data the tools show, for choosing what the coach or an assistant may look
# at; each tool belongs to exactly one.
CATEGORIES: dict[str, Category] = {
    "profile": Category(
        "Profile",
        "Units, time zone, height, birth date and maximum heart rate, and your kinds of "
        "training and metrics",
        ("get_profile", "list_types_and_metrics"),
    ),
    "training": Category(
        "Training",
        "Activities and workouts, load, running, strength and martial arts, and the weekly "
        "report (with body numbers and symptoms only when those are shared too)",
        (
            "list_activities",
            "get_activity",
            "weekly_report",
            "training_load",
            "running",
            "running_records",
            "strength_trends",
            "strength_progress",
            "martial_arts",
            "list_techniques",
        ),
    ),
    "body": Category(
        "Body and recovery",
        "Weight, body fat, HRV, resting heart rate, sleep and other measurements, and charts "
        "of them or of training",
        ("measurement_series", "latest_measurements", "recovery", "series"),
    ),
    "symptoms": Category(
        "Journal and symptoms",
        "Your journal, and pain, injuries and illness with what came before them",
        ("list_journal", "list_symptoms", "symptom_context"),
    ),
    "plans": Category(
        "Plans and goals",
        "Planned workouts, races, goals and milestones (goals for a measurement only when body "
        "and recovery are shared too)",
        ("plan", "goals_and_milestones"),
    ),
    "food": Category(
        "Food",
        "What you ate, its calories and macros, and your daily targets",
        ("nutrition",),
    ),
}

# The kinds, and those shared at first: symptoms and food only when chosen.
DataKind = Literal["profile", "training", "body", "symptoms", "plans", "food"]
SHARED_AT_FIRST: tuple[DataKind, ...] = ("profile", "training", "body", "plans")
# Kinds of data that belong to a part of the app the person can turn off (api.profile.Feature):
# turned off, the assistant and the coach don't see them either.
FEATURE_KINDS = {"food": "food", "journal": "symptoms"}


def visible_kinds(shared: Iterable[str], hidden: Collection[str]) -> list[str]:
    """``shared`` without the kinds of data of the parts of the app turned off."""
    off = {FEATURE_KINDS[feature] for feature in hidden if feature in FEATURE_KINDS}
    return [kind for kind in shared if kind not in off]


# Each tool's kind of data.
TOOL_KINDS = {tool: key for key, category in CATEGORIES.items() for tool in category.tools}


def shared_tools(shared: Collection[str]) -> set[str]:
    return {tool for key in shared if key in CATEGORIES for tool in CATEGORIES[key].tools}


READ_ONLY = ToolAnnotations(readOnlyHint=True, idempotentHint=True, openWorldHint=False)
USER_KEY = "openvitae_user_id"
# How often a token's last use is noted, at most.
LAST_USED_RESOLUTION = dt.timedelta(minutes=5)
SHARED_KEY = "openvitae_shared"
# Whom the tools answer for when the app calls them itself (the coach) rather than over /mcp,
# where the access token says.
ACTING_USER: ContextVar[uuid.UUID | None] = ContextVar("acting_user", default=None)
# The kinds of data (see openvitae.coach.CATEGORIES) the caller may see; None for all. Tools
# that mix kinds leave out the parts that aren't shared.
ACTING_SHARED: ContextVar[frozenset[str] | None] = ContextVar("acting_shared", default=None)


def _compact(value: Any) -> Any:
    """Drop empty fields, so summaries stay small."""
    if isinstance(value, dict):
        return {k: _compact(v) for k, v in value.items() if v not in (None, [], {}, "")}
    if isinstance(value, list):
        return [_compact(v) for v in value]
    return value


def _dump(model: Any) -> Any:
    if isinstance(model, list):
        return [_dump(m) for m in model]
    return _compact(model.model_dump(mode="json"))


def _shared(ctx: Context) -> frozenset[str] | None:
    """The kinds of data this caller may see: the coach's choice, or the access token's."""
    try:
        return ctx.request_context.request.scope["state"].get(SHARED_KEY)
    except ValueError:  # called from inside the app (the coach), not over /mcp
        return ACTING_SHARED.get()


def _week_shown(report: dict[str, Any], shared: frozenset[str] | None) -> dict[str, Any]:
    """The weekly report without what isn't shared: symptoms, and the body numbers (the
    weight trend, sleep, HRV, resting heart rate and steps)."""
    if shared is not None and "symptoms" not in shared:
        report.pop("symptoms", None)
    if shared is not None and "body" not in shared:
        report.pop("numbers", None)
        report.pop("body_weight_change_kg", None)
    return report


class TokenGate:
    """Lets a request through to the MCP app only with a valid personal access token, and
    tells the tools whose data to read."""

    def __init__(self, app: ASGIApp, session_factory: sessionmaker):
        self.app = app
        self.session_factory = session_factory

    def _caller(self, token: str) -> tuple[uuid.UUID, frozenset[str] | None] | None:
        """Whose data the token reads, and the kinds of it an assistant token may see (None
        for a read or read-and-write token, which see everything)."""
        with self.session_factory() as db:
            found = db.scalar(
                select(AccessToken).where(AccessToken.token_hash == hash_token(token))
            )
            now = utcnow()
            if (
                found is None
                or (found.expires_at is not None and found.expires_at <= now)
                or found.user.disabled_at is not None
            ):
                return None
            # Noted at most every few minutes: an assistant can ask many questions a minute.
            if found.last_used_at is None or now - found.last_used_at > LAST_USED_RESOLUTION:
                found.last_used_at = now
                db.commit()
            if found.scope != "assistant":
                return found.user_id, None
            hidden = profile.hidden_features(db, found.user_id)
            return found.user_id, frozenset(visible_kinds(found.shared or (), hidden))

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        authorization = Headers(scope=scope).get("authorization", "")
        scheme, _, token = authorization.partition(" ")
        caller = None
        if scheme.lower() == "bearer" and token.strip():
            caller = await anyio.to_thread.run_sync(self._caller, token.strip())
        if caller is None:
            response = JSONResponse(
                {
                    "error": "invalid_token",
                    "error_description": "Send a personal access token from Settings → "
                    "Security as: Authorization: Bearer ovt_…",
                },
                status_code=401,
                headers={"WWW-Authenticate": 'Bearer realm="openVitae"'},
            )
            await response(scope, receive, send)
            return
        state = scope.setdefault("state", {})
        state[USER_KEY], state[SHARED_KEY] = caller
        await self.app(scope, receive, send)


def build_assistant(session_factory: sessionmaker) -> MCPServer:
    server = MCPServer(name="openVitae", instructions=INSTRUCTIONS, version=__version__)

    def shared_tool(tool: Callable[..., Awaitable[Any]]) -> Callable[..., Awaitable[Any]]:
        """A read-only tool, refused to a caller its kind of data isn't shared with."""
        kind = TOOL_KINDS[tool.__name__]

        @functools.wraps(tool)
        async def guarded(ctx: Context, *args: Any, **kwargs: Any) -> Any:
            shared = _shared(ctx)
            if shared is not None and kind not in shared:
                what = CATEGORIES[kind].label.lower()
                raise ToolError(f"{tool.__name__} shows {what} data, which isn't shared")
            return await tool(ctx, *args, **kwargs)

        return server.tool(annotations=READ_ONLY)(guarded)

    async def run(ctx: Context, work: Callable[[Session, User], Any]) -> Any:
        """Run ``work`` in a worker thread with a database session and the person's own
        activity types and metrics."""
        try:
            user_id = ctx.request_context.request.scope["state"][USER_KEY]
        except ValueError:  # called from inside the app, not over /mcp
            user_id = ACTING_USER.get()
            if user_id is None:
                raise

        def job() -> Any:
            with session_factory() as db:
                user = db.get(User, user_id)
                bind_user_catalog(*load_user_catalog(db, user.id))
                return work(db, user)

        return await anyio.to_thread.run_sync(job)

    @shared_tool
    async def get_profile(ctx: Context) -> dict[str, Any]:
        """The person's profile: time zone, preferred units, height, max heart rate."""
        return await run(ctx, lambda db, user: _dump(profile.read_profile(user, db)))

    @shared_tool
    async def list_types_and_metrics(ctx: Context) -> dict[str, Any]:
        """The activity types (key, name, kind, whether distance applies) and the measurements
        (key, name, unit, which way is better) this person uses."""

        def work(db: Session, user: User) -> dict[str, Any]:
            return {
                "activity_types": _dump(catalog.list_activity_types()),
                "metrics": _dump(catalog.list_metrics()),
            }

        return await run(ctx, work)

    @shared_tool
    async def list_activities(
        ctx: Context,
        start: dt.date | None = None,
        end: dt.date | None = None,
        type: str | None = None,
        limit: int = 100,
    ) -> list[dict[str, Any]]:
        """Activities between two days (newest first, at most ``limit``, up to 500): type,
        title, time, distance, climb, heart rate, effort (RPE), pace, notes. ``type`` is an
        activity type key such as run, trail_run, strength or bjj."""
        keep = (
            "id", "date", "start_time", "type", "title", "duration_s", "moving_s",
            "distance_m", "elevation_gain_m", "avg_hr", "max_hr", "avg_cadence", "calories",
            "rpe", "pace_s_per_km", "temperature_c", "terrain", "location", "notes", "set_count",
        )  # fmt: skip

        def work(db: Session, user: User) -> list[dict[str, Any]]:
            found = activities.list_activities(user, db, start, end, type, limit=min(limit, 500))
            return [
                _compact({k: v for k, v in a.model_dump(mode="json").items() if k in keep})
                for a in found
            ]

        return await run(ctx, work)

    @shared_tool
    async def get_activity(ctx: Context, activity_id: uuid.UUID) -> dict[str, Any]:
        """One activity in full: its numbers, the laps the device recorded, its best efforts
        (fastest 1 km, 5 km… within it, with rank among all runs), its strength sets, and the
        fuel taken during it (with carbs and sodium an hour)."""

        def work(db: Session, user: User) -> dict[str, Any]:
            activity = activities.read_activity(activity_id, user, db)
            result = _dump(activity)
            result["laps"] = _dump(recordings.list_laps(activity_id, user, db))
            result["best_efforts"] = _dump(records.activity_best_efforts(activity_id, user, db))
            result["analysis"] = _dump(insights.activity_analysis(activity_id, user, db))
            if activity.set_count:
                result["sets"] = _dump(workouts.read_workout(activity_id, user, db).sets)
            fuel = fuel_taken.list_fuel_taken(activity_id, user, db)
            if fuel.items:
                result["fuel"] = _dump(fuel)
            return _compact(result)

        return await run(ctx, work)

    @shared_tool
    async def weekly_report(ctx: Context, week_of: dt.date | None = None) -> dict[str, Any]:
        """One week (the one containing ``week_of``; this week by default) against the four
        before: sessions, time, running distance, load, the plan and new running records; the
        weight trend, sleep, HRV, resting heart rate and steps when body and recovery data is
        shared; and symptoms when they are."""
        shared = _shared(ctx)
        return await run(
            ctx,
            lambda db, user: _week_shown(_dump(insights.week_report(user, db, week_of)), shared),
        )

    @shared_tool
    async def training_load(
        ctx: Context, start: dt.date | None = None, end: dt.date | None = None
    ) -> dict[str, Any]:
        """Training load per week (effort times minutes, by kind of training) and, per day for
        the last four weeks of the range, the 7-day and 28-day averages and their ratio
        (0.8 to 1.3 is the usual range; above 1.5 is a sharp rise). Default: the last 26 weeks."""

        def work(db: Session, user: User) -> dict[str, Any]:
            series = insights.training_load(user, db, start, end)
            return {"weeks": _dump(series.weeks), "recent_days": _dump(series.days[-28:])}

        return await run(ctx, work)

    @shared_tool
    async def recovery(
        ctx: Context, start: dt.date | None = None, end: dt.date | None = None
    ) -> list[dict[str, Any]]:
        """Overnight HRV and resting heart rate: daily readings, 7-day averages and the normal
        range (mean ± one standard deviation of the 60 days before). Default: the last 26
        weeks; ask for a shorter range for less data."""
        return await run(ctx, lambda db, user: _dump(insights.recovery(user, db, start, end)))

    @shared_tool
    async def measurement_series(
        ctx: Context, metric: str, start: dt.date | None = None, end: dt.date | None = None
    ) -> dict[str, Any]:
        """Readings of one measurement (a metric key such as body_weight, body_fat, sleep_duration,
        steps or vo2max; see list_types_and_metrics) with its smoothed trend."""

        def work(db: Session, user: User) -> dict[str, Any]:
            if metric not in metrics():
                return {"error": f"No measurement {metric!r}", "metrics": list(metrics())}
            return _dump(measurements.measurement_series(user, db, metric, start, end))

        return await run(ctx, work)

    @shared_tool
    async def latest_measurements(ctx: Context) -> list[dict[str, Any]]:
        """Every measurement with readings: the latest value, its trend and the change over 30
        days."""
        return await run(ctx, lambda db, user: _dump(measurements.measurement_summary(user, db)))

    @shared_tool
    async def running_records(ctx: Context) -> list[dict[str, Any]]:
        """The five fastest runs over each standard distance (400 m to the marathon), from
        recordings."""
        return await run(ctx, lambda db, user: _dump(records.running_records(user, db)))

    @shared_tool
    async def goals_and_milestones(ctx: Context) -> dict[str, Any]:
        """Goals with their progress, deadlines and projections, and milestones (ranks,
        memberships) with the training since each. Measurement goals only when body and
        recovery data is shared."""
        shared = _shared(ctx)

        def work(db: Session, user: User) -> dict[str, Any]:
            found = _dump(goals.list_goals(user, db))
            if shared is not None and "body" not in shared:
                found = [goal for goal in found if goal.get("kind") != "metric"]
            return {"goals": found, "milestones": _dump(goals.list_milestones(user, db))}

        return await run(ctx, work)

    @shared_tool
    async def plan(
        ctx: Context, start: dt.date | None = None, end: dt.date | None = None
    ) -> dict[str, Any]:
        """Planned workouts between two days, with whether each was done, skipped or missed,
        and the races."""

        def work(db: Session, user: User) -> dict[str, Any]:
            return {
                "planned_workouts": _dump(planning.list_planned_workouts(user, db, start, end)),
                "races": _dump(planning.list_races(user, db)),
            }

        return await run(ctx, work)

    @shared_tool
    async def list_techniques(ctx: Context, discipline: str | None = None) -> list[dict[str, Any]]:
        """The person's martial-arts library: positions, techniques and drills, each under its
        parent (parent_id), with a level, notes and links, and how many sessions covered it and
        when last. discipline is an activity type such as bjj."""
        return await run(
            ctx, lambda db, user: _dump(techniques.list_techniques(user, db, discipline))
        )

    @shared_tool
    async def list_journal(
        ctx: Context, start: dt.date | None = None, end: dt.date | None = None
    ) -> list[dict[str, Any]]:
        """The person's journal: dated notes in their own words on how things are going, such as
        a recovery, sleep or mood. The newest first."""
        return await run(ctx, lambda db, user: _dump(journal.list_entries(user, db, start, end)))

    @shared_tool
    async def list_symptoms(ctx: Context) -> list[dict[str, Any]]:
        """Pain, injuries and illness: where, how bad (1 to 10), since when and until when,
        and the activity they came from. Ongoing ones first."""
        return await run(ctx, lambda db, user: _dump(symptoms.list_symptoms(user, db)))

    @shared_tool
    async def symptom_context(ctx: Context, symptom_id: uuid.UUID) -> dict[str, Any]:
        """What came before a symptom (ids from list_symptoms): training per week in the two
        weeks before it started against the eight weeks before those, the load ratio that day,
        the shoes used and how far they'd gone, terrain, and weekly running around it."""
        return await run(
            ctx, lambda db, user: _dump(insights.symptom_context(symptom_id, user, db))
        )

    @shared_tool
    async def running(
        ctx: Context, start: dt.date | None = None, end: dt.date | None = None
    ) -> dict[str, Any]:
        """Running: race predictions (5 km to the marathon, from the fastest efforts of the last
        12 weeks), distance and runs per week, time per week in easy (heart-rate zones 1-2),
        moderate (3) and hard (4-5) zones from recorded runs, and aerobic efficiency (metres a
        minute per heartbeat a minute) of each run with its trend. Default: the last 26 weeks."""
        return await run(
            ctx, lambda db, user: _dump(insights.running_insights(user, db, start, end))
        )

    @shared_tool
    async def series(
        ctx: Context,
        series: str,
        start: dt.date | None = None,
        end: dt.date | None = None,
        bucket: charts.Bucket = "week",
    ) -> dict[str, Any]:
        """Any measurement or training total over time, as the chart builder draws it.
        ``measurement:<metric>`` (keys from list_types_and_metrics) gives each day's average;
        ``training:<distance|duration|load|sessions|elevation>:<all|category:<key>|type:<key>>``
        totals per day, week or month (``bucket``), zeros included. Default: the last 26
        weeks."""

        def work(db: Session, user: User) -> dict[str, Any]:
            if not re.fullmatch(charts.SERIES_PATTERN, series):
                return {"error": f"Unknown series: {series}"}
            try:
                return _dump(charts.chart_series(user, db, series, start, end, bucket))
            except HTTPException as error:
                return {"error": str(error.detail)}

        return await run(ctx, work)

    @shared_tool
    async def nutrition(
        ctx: Context, start: dt.date | None = None, end: dt.date | None = None
    ) -> dict[str, Any]:
        """Food: calories, protein, carbs, fat and fiber eaten each day (supplements with
        nutrition, such as protein shakes, included), with the daily targets; for up to three
        days, what was eaten too. Default: today."""

        def work(db: Session, user: User) -> dict[str, Any]:
            result = food.nutrition(user, db, start, end)
            found = _dump(result)
            if len(result.days) <= 3:
                first, last = result.days[0].date, result.days[-1].date
                found["eaten"] = _dump(food.list_entries(user, db, first, last))
            return found

        return await run(ctx, work)

    @shared_tool
    async def martial_arts(
        ctx: Context, start: dt.date | None = None, end: dt.date | None = None
    ) -> dict[str, Any]:
        """Martial arts (BJJ, Muay Thai and the person's own kinds): sessions and mat time
        (seconds) per week and per discipline, and each discipline's current rank with the
        days, sessions and mat time since it was awarded. Earlier ranks are rank milestones
        (goals_and_milestones). Default: the last 26 weeks."""
        return await run(ctx, lambda db, user: _dump(insights.martial_arts(user, db, start, end)))

    @shared_tool
    async def strength_trends(ctx: Context) -> dict[str, Any]:
        """The last 12 weeks of strength training: workouts and sets per week by kind of
        exercise (push, pull, legs…) and by muscle (a set counts once for its exercise's main
        muscles, half for those that help), weeks in a row with a workout, and the bests
        beaten."""
        return await run(ctx, lambda db, user: _dump(insights.strength_trends(user, db)))

    @shared_tool
    async def strength_progress(ctx: Context, exercise: str) -> dict[str, Any]:
        """One exercise's history (by name, e.g. "bench press"): each session's sets, top set,
        estimated one-rep max and hardest set (one of hardest_rir: reps left in the tank, 0
        is to failure, 4 is four or more; hardest_rpe: out of 10; hardest_feel: easy,
        moderate or hard), and the records."""

        def work(db: Session, user: User) -> dict[str, Any]:
            found = db.scalars(
                select(Exercise)
                .where(
                    Exercise.user_id == user.id,
                    func.lower(Exercise.name).contains(exercise.lower()),
                )
                .order_by(func.length(Exercise.name))
            ).first()
            if found is None:
                names = [e.name for e in exercises.list_exercises(user, db)]
                return {"error": f"No exercise called {exercise!r}", "exercises": names}
            return _dump(exercises.exercise_progress(found.id, user, db))

        return await run(ctx, work)

    return server


def mount_assistant(app: Any, session_factory: sessionmaker) -> MCPServer:
    """Serve the tools at exactly ``/mcp`` (no redirect for clients that post there)."""
    server = build_assistant(session_factory)
    mcp_app = server.streamable_http_app(
        streamable_http_path="/mcp",
        stateless_http=True,
        json_response=True,
        # The token gate protects the endpoint; a Host check would refuse the reverse proxy.
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
    )
    handler = next(route.endpoint for route in mcp_app.routes if route.path == "/mcp")
    app.add_route("/mcp", TokenGate(handler, session_factory), include_in_schema=False)
    return server
