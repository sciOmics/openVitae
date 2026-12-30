"""The coach's weekly review: written on the first morning of each week about the week before,
kept in the conversation, and sent with the notifications if they're set up."""

import datetime as dt
import logging
import uuid
from functools import partial
from zoneinfo import ZoneInfo

import anyio
from mcp.server.mcpserver import MCPServer
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from openvitae.api.profile import get_profile, hidden_features, hidden_of
from openvitae.assistant import visible_kinds
from openvitae.coach import CoachFailed, Post, Reply, ask, instructions, model_of
from openvitae.config import Settings
from openvitae.models import CoachMessage, CoachSettings, NotificationSettings, User
from openvitae.services.notify import SUMMARY_HOUR, NotifyFailed, Sender, destination_of, send

log = logging.getLogger(__name__)

# Notifications are kept short: the review is cut to this many characters there.
NOTIFICATION_CHARS = 1500


def review_question(first: dt.date, last: dt.date) -> str:
    return (
        f"Weekly review of {first:%a %b} {first.day} to {last:%a %b} {last.day}: look at that "
        "week's report, training load and recovery, then tell me in under 150 words what went "
        "well, what to watch, and one thing to focus on this week."
    )


def _week_start(local: dt.datetime, week_start: str) -> dt.date:
    first_day = 0 if week_start == "monday" else 6
    return local.date() - dt.timedelta(days=(local.weekday() - first_day) % 7)


def run_reviews(
    settings: Settings,
    session_factory: sessionmaker,
    server: MCPServer,
    post: Post,
    sender: Sender = send,
    now: dt.datetime | None = None,
) -> None:
    """Write the reviews that are due: from 7:00 on the first day of the week. Runs every hour;
    a review that fails (the model's server is off, say) is tried again the next hour, until
    the week is over."""
    now = now or dt.datetime.now(dt.UTC)
    due: list[tuple[uuid.UUID, dt.date]] = []
    with session_factory() as db:
        entries = db.scalars(select(CoachSettings).where(CoachSettings.weekly_review.is_(True)))
        for entry in entries:
            user = db.get(User, entry.user_id)
            profile = get_profile(db, user)
            if "coach" in hidden_of(profile) or user.disabled_at is not None:
                continue  # turned off (the coach, or the account): no calls to the model
            local = now.astimezone(ZoneInfo(profile.timezone))
            this_week = _week_start(local, profile.week_start)
            if entry.last_review_week == this_week:
                continue
            if local.date() == this_week and local.hour < SUMMARY_HOUR:
                continue
            due.append((entry.user_id, this_week))
    for user_id, this_week in due:
        _review(settings, session_factory, server, post, sender, user_id, this_week)


def _review(
    settings: Settings,
    session_factory: sessionmaker,
    server: MCPServer,
    post: Post,
    sender: Sender,
    user_id: uuid.UUID,
    this_week: dt.date,
) -> None:
    question = review_question(this_week - dt.timedelta(days=7), this_week - dt.timedelta(days=1))
    with session_factory() as db:
        user = db.get(User, user_id)
        entry = db.get(CoachSettings, user_id)
        model = model_of(entry, settings)
        system = instructions(db, user)
        shared = visible_kinds(entry.shared, hidden_features(db, user_id))
    history = [{"role": "user", "content": question}]
    try:
        reply = anyio.run(partial(ask, model, post, server, user_id, system, history, shared))
    except CoachFailed as error:
        log.warning("Weekly review for %s not written yet: %s", user_id, error)
        return
    assert isinstance(reply, Reply)  # only kinds it may always see: nothing to ask
    text = reply.text.strip()
    if not text:
        log.warning("Weekly review for %s came back empty", user_id)
        return
    with session_factory() as db:
        db.add(CoachMessage(user_id=user_id, role="user", text=question, tools=[]))
        db.flush()  # the question's created_at comes first
        tools = [
            {"name": t.name, "arguments": t.arguments, "result": t.result} for t in reply.tools
        ]
        db.add(CoachMessage(user_id=user_id, role="assistant", text=text, tools=tools))
        db.get(CoachSettings, user_id).last_review_week = this_week
        destination = db.get(NotificationSettings, user_id)
        target = destination_of(settings, destination) if destination is not None else None
        db.commit()
    if target is not None:
        try:
            sender(target, "Your week, reviewed", text[:NOTIFICATION_CHARS])
        except NotifyFailed as error:
            log.warning("Weekly review for %s not sent: %s", user_id, error)
