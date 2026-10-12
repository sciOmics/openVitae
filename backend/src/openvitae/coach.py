"""The coach: a conversation with a language model that looks things up with the same read-only
tools assistants use over MCP (see openvitae.assistant).

The model is the person's choice: any OpenAI-compatible endpoint (Ollama, LM Studio, llama.cpp,
vLLM on a computer on the network, or a hosted service) or Anthropic's API. Nothing is sent
anywhere until one is set up, and then only what the tools return for the kinds of data the
person shares with it. The coach only reads: it can't change anything.
"""

import base64
import json
import urllib.error
import urllib.request
import uuid
from collections.abc import Awaitable, Callable, Collection
from dataclasses import dataclass, field
from typing import Any

import anyio
from mcp.server.mcpserver import MCPServer
from sqlalchemy.orm import Session

from openvitae import __version__
from openvitae.api.planning import _today
from openvitae.api.profile import get_profile
from openvitae.assistant import ACTING_SHARED, ACTING_USER
from openvitae.config import Settings
from openvitae.crypto import decrypt
from openvitae.models import CoachSettings, User

ANTHROPIC_URL = "https://api.anthropic.com/v1"
ANTHROPIC_VERSION = "2023-06-01"
# Rounds of looking things up before the model has to answer with what it has.
MAX_ROUNDS = 6
# A tool's answer is cut short past this, to keep the model's context in bounds.
MAX_RESULT_CHARS = 20_000
# One request to the model, and a whole answer with its lookups.
TIMEOUT_S = 180
DEADLINE_S = 300


@dataclass(frozen=True)
class Category:
    label: str
    description: str
    tools: tuple[str, ...]


# What the coach may look at, by kind of data; each tool belongs to exactly one.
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
        ),
    ),
    "body": Category(
        "Body and recovery",
        "Weight, body fat, HRV, resting heart rate, sleep and other measurements, and charts "
        "of them or of training",
        ("measurement_series", "latest_measurements", "recovery", "series"),
    ),
    "symptoms": Category(
        "Symptoms",
        "Pain, injuries and illness, and what came before them",
        ("list_symptoms", "symptom_context"),
    ),
    "plans": Category(
        "Plans and goals",
        "Planned workouts, races, goals and milestones",
        ("plan", "goals_and_milestones"),
    ),
    "food": Category(
        "Food",
        "What you ate, its calories and macros, and your daily targets",
        ("nutrition",),
    ),
}


SYSTEM = """\
You are the coach in openVitae, one person's training and health log. Look things up with the
tools before answering; never guess numbers. Today is {today}. Dates are local days
(YYYY-MM-DD). Tool values are SI (metres, seconds, kilograms) unless a field says otherwise;
answer in the person's units: distances in {distance}, body weight in {weight}. Load is effort
(RPE, 1 to 10) times minutes. You can only read the log, not change it. If the data you need
isn't shared with you, say so. Keep answers short and practical, in plain text: short
paragraphs or simple lists starting with "- ", no tables, headings or other formatting. You
are not a doctor: for pain, injury or anything worrying, suggest seeing a professional."""


def instructions(db: Session, user: User) -> str:
    """The coach's instructions, with today's date and the person's units."""
    profile = get_profile(db, user)
    return SYSTEM.format(
        today=_today(db, user).isoformat(),
        distance="miles" if profile.distance_unit == "mi" else "kilometres",
        weight="pounds" if profile.weight_unit == "lb" else "kilograms",
    )


def shared_tools(shared: Collection[str]) -> set[str]:
    return {tool for key in shared if key in CATEGORIES for tool in CATEGORIES[key].tools}


class CoachFailed(Exception):
    """The model's server couldn't be reached, refused, or answered something unreadable."""


# POST a JSON body (url, headers, body) and return the JSON answer; tests swap in a fake.
Post = Callable[[str, dict[str, str], dict[str, Any]], dict[str, Any]]


def post_json(url: str, headers: dict[str, str], body: dict[str, Any]) -> dict[str, Any]:
    request = urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        headers={
            "Content-Type": "application/json",
            "User-Agent": f"openVitae/{__version__}",
            **headers,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_S) as response:
            return json.loads(response.read())
    except urllib.error.HTTPError as error:
        detail = error.read()[:300].decode("utf-8", "replace")
        raise CoachFailed(f"the model's server answered {error.code}: {detail}") from error
    except (urllib.error.URLError, OSError, ValueError) as error:
        raise CoachFailed(f"couldn't reach the model's server ({error})") from error


@dataclass(frozen=True)
class Model:
    provider: str  # openai | anthropic
    base_url: str | None
    model: str
    api_key: str | None


def model_of(entry: CoachSettings, settings: Settings) -> Model:
    key = (
        decrypt(settings.secrets_dir, entry.api_key_encrypted) if entry.api_key_encrypted else None
    )
    return Model(provider=entry.provider, base_url=entry.base_url, model=entry.model, api_key=key)


@dataclass
class ToolUse:
    name: str
    arguments: dict[str, Any]
    # Exactly what the model was sent back.
    result: str


@dataclass
class Reply:
    text: str
    tools: list[ToolUse] = field(default_factory=list)


RunTool = Callable[[str, dict[str, Any]], Awaitable[str]]


def _as_text(result: Any) -> str:
    structured = getattr(result, "structured_content", None)
    if structured is not None:
        if isinstance(structured, dict) and set(structured) == {"result"}:
            structured = structured["result"]
        text = json.dumps(structured, separators=(",", ":"), ensure_ascii=False, default=str)
    else:
        text = "\n".join(getattr(part, "text", "") for part in result.content)
    if len(text) > MAX_RESULT_CHARS:
        text = text[:MAX_RESULT_CHARS] + " …(cut short)"
    return text


def _tool_runner(server: MCPServer, allowed: set[str]) -> RunTool:
    async def run(name: str, arguments: dict[str, Any]) -> str:
        if name not in allowed:
            return json.dumps({"error": f"{name} isn't shared with the coach"})
        try:
            result = await server.call_tool(name, arguments)
        except Exception as error:  # a tool's error goes back to the model, not to the person
            return json.dumps({"error": str(error)})
        return _as_text(result)

    return run


async def _post(post: Post, url: str, headers: dict[str, str], body: dict[str, Any]) -> Any:
    # Abandoned (left to finish on its own) when the deadline passes.
    return await anyio.to_thread.run_sync(post, url, headers, body, abandon_on_cancel=True)


async def _openai(
    model: Model,
    post: Post,
    system: str,
    history: list[dict[str, str]],
    tools: list[Any],
    run_tool: RunTool,
) -> Reply:
    url = f"{(model.base_url or '').rstrip('/')}/chat/completions"
    headers = {"Authorization": f"Bearer {model.api_key}"} if model.api_key else {}
    messages: list[dict[str, Any]] = [{"role": "system", "content": system}, *history]
    specs = [
        {
            "type": "function",
            "function": {
                "name": t.name,
                "description": t.description or "",
                "parameters": t.input_schema,
            },
        }
        for t in tools
    ]
    used: list[ToolUse] = []
    for round_ in range(MAX_ROUNDS + 1):
        body: dict[str, Any] = {"model": model.model, "messages": messages}
        if specs:
            body["tools"] = specs
            # The last round has to answer with what it has.
            body["tool_choice"] = "none" if round_ == MAX_ROUNDS else "auto"
        data = await _post(post, url, headers, body)
        try:
            message = data["choices"][0]["message"]
        except (KeyError, IndexError, TypeError) as error:
            raise CoachFailed("the model's answer wasn't understood") from error
        if not isinstance(message, dict):
            raise CoachFailed("the model's answer wasn't understood")
        calls = [call for call in message.get("tool_calls") or [] if isinstance(call, dict)]
        if not calls or round_ == MAX_ROUNDS:
            return Reply(str(message.get("content") or ""), used)
        messages.append(
            {"role": "assistant", "content": message.get("content"), "tool_calls": calls}
        )
        for call in calls:
            function = call.get("function") or {}
            arguments = _arguments(function.get("arguments") or "{}") or {}
            name = str(function.get("name", ""))
            result = await run_tool(name, arguments)
            used.append(ToolUse(name, arguments, result))
            messages.append({"role": "tool", "tool_call_id": call.get("id", ""), "content": result})
    raise AssertionError("unreachable")


async def _anthropic(
    model: Model,
    post: Post,
    system: str,
    history: list[dict[str, str]],
    tools: list[Any],
    run_tool: RunTool,
) -> Reply:
    url = f"{(model.base_url or ANTHROPIC_URL).rstrip('/')}/messages"
    headers = {"x-api-key": model.api_key or "", "anthropic-version": ANTHROPIC_VERSION}
    messages: list[dict[str, Any]] = list(history)
    specs = [
        {"name": t.name, "description": t.description or "", "input_schema": t.input_schema}
        for t in tools
    ]
    used: list[ToolUse] = []
    for round_ in range(MAX_ROUNDS + 1):
        body: dict[str, Any] = {
            "model": model.model,
            "max_tokens": 2048,
            "system": system,
            "messages": messages,
        }
        if specs:
            body["tools"] = specs
            if round_ == MAX_ROUNDS:
                body["tool_choice"] = {"type": "none"}
        data = await _post(post, url, headers, body)
        content = data.get("content") if isinstance(data, dict) else None
        if not isinstance(content, list):
            raise CoachFailed("the model's answer wasn't understood")
        blocks = [block for block in content if isinstance(block, dict)]
        text = "".join(str(b.get("text", "")) for b in blocks if b.get("type") == "text")
        calls = [block for block in blocks if block.get("type") == "tool_use"]
        if not calls or round_ == MAX_ROUNDS:
            return Reply(text, used)
        messages.append({"role": "assistant", "content": content})
        results = []
        for call in calls:
            arguments = _arguments(call.get("input")) or {}
            name = str(call.get("name", ""))
            result = await run_tool(name, arguments)
            used.append(ToolUse(name, arguments, result))
            results.append(
                {"type": "tool_result", "tool_use_id": call.get("id", ""), "content": result}
            )
        messages.append({"role": "user", "content": results})
    raise AssertionError("unreachable")


async def ask(
    model: Model,
    post: Post,
    server: MCPServer,
    user_id: uuid.UUID,
    system: str,
    history: list[dict[str, str]],
    shared: Collection[str],
) -> Reply:
    """The model's answer to the last message of ``history`` (alternating user and assistant
    messages, starting and ending with the person's), looking things up as it goes with the
    tools for the ``shared`` kinds of data."""
    allowed = shared_tools(shared)
    tools = [t for t in await server.list_tools() if t.name in allowed]
    user_token = ACTING_USER.set(user_id)
    shared_token = ACTING_SHARED.set(frozenset(shared))
    try:
        talk = _anthropic if model.provider == "anthropic" else _openai
        with anyio.fail_after(DEADLINE_S):
            return await talk(model, post, system, history, tools, _tool_runner(server, allowed))
    except TimeoutError as error:
        raise CoachFailed(f"no answer within {DEADLINE_S // 60} minutes") from error
    finally:
        ACTING_SHARED.reset(shared_token)
        ACTING_USER.reset(user_token)


# A photo sent with a request: its media type (image/jpeg…) and its bytes.
Image = tuple[str, bytes]


def _user_content(text: str, image: Image | None, provider: str) -> str | list[dict[str, Any]]:
    """The person's message: the text, with the photo when there is one."""
    if image is None:
        return text
    media, data = image
    encoded = base64.b64encode(data).decode()
    if provider == "anthropic":
        source = {"type": "base64", "media_type": media, "data": encoded}
        return [{"type": "image", "source": source}, {"type": "text", "text": text}]
    photo = {"type": "image_url", "image_url": {"url": f"data:{media};base64,{encoded}"}}
    return [{"type": "text", "text": text}, photo]


def _arguments(raw: Any) -> dict[str, Any] | None:
    """A tool call's arguments, given as JSON text (OpenAI) or an object (Anthropic)."""
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
        except ValueError:
            return None
        return parsed if isinstance(parsed, dict) else None
    return None


async def fill_in(
    model: Model,
    post: Post,
    system: str,
    text: str,
    tool: str,
    description: str,
    schema: dict[str, Any],
    image: Image | None = None,
) -> dict[str, Any]:
    """Have the model read ``text`` (and the photo, when there is one) into the arguments of
    one tool, which isn't run: its arguments are the answer (a form filled in from a note, or
    from a photo of a label)."""
    try:
        with anyio.fail_after(DEADLINE_S):
            return await _fill_in(model, post, system, text, tool, description, schema, image)
    except TimeoutError as error:
        raise CoachFailed(f"no answer within {DEADLINE_S // 60} minutes") from error


async def _fill_in(
    model: Model,
    post: Post,
    system: str,
    text: str,
    tool: str,
    description: str,
    schema: dict[str, Any],
    image: Image | None,
) -> dict[str, Any]:
    content = _user_content(text, image, model.provider)
    if model.provider == "anthropic":
        url = f"{(model.base_url or ANTHROPIC_URL).rstrip('/')}/messages"
        headers = {"x-api-key": model.api_key or "", "anthropic-version": ANTHROPIC_VERSION}
        body: dict[str, Any] = {
            "model": model.model,
            "max_tokens": 2048,
            "system": system,
            "messages": [{"role": "user", "content": content}],
            "tools": [{"name": tool, "description": description, "input_schema": schema}],
            "tool_choice": {"type": "tool", "name": tool},
        }
        data = await _post(post, url, headers, body)
        content = data.get("content") if isinstance(data, dict) else None
        for block in content if isinstance(content, list) else []:
            if block.get("type") == "tool_use" and block.get("name") == tool:
                found = _arguments(block.get("input"))
                if found is not None:
                    return found
    else:
        url = f"{(model.base_url or '').rstrip('/')}/chat/completions"
        headers = {"Authorization": f"Bearer {model.api_key}"} if model.api_key else {}
        body = {
            "model": model.model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": content},
            ],
            "tools": [
                {
                    "type": "function",
                    "function": {"name": tool, "description": description, "parameters": schema},
                }
            ],
            "tool_choice": {"type": "function", "function": {"name": tool}},
        }
        data = await _post(post, url, headers, body)
        try:
            message = data["choices"][0]["message"]
        except (KeyError, IndexError, TypeError) as error:
            raise CoachFailed("the model's answer wasn't understood") from error
        for call in message.get("tool_calls") or []:
            function = call.get("function") or {}
            if function.get("name") == tool:
                found = _arguments(function.get("arguments"))
                if found is not None:
                    return found
        # Some local models answer with the JSON as text instead of a tool call.
        found = _arguments((message.get("content") or "").strip().strip("`").removeprefix("json"))
        if found is not None:
            return found
    raise CoachFailed("the model didn't fill it in")
