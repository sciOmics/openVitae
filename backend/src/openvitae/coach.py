"""The coach: a conversation with a language model that looks things up with the same read-only
tools assistants use over MCP (see openvitae.assistant).

The model is the person's choice: any OpenAI-compatible endpoint (Ollama, LM Studio, llama.cpp,
vLLM on a computer on the network, or a hosted service) or Anthropic's API. Nothing is sent
anywhere until one is set up, and then only what the tools return for the kinds of data the
person shares with it. The coach only reads: it can't change anything.
"""

import json
import urllib.error
import urllib.request
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

import anyio
from mcp.server.mcpserver import MCPServer

from openvitae import __version__
from openvitae.assistant import ACTING_USER

ANTHROPIC_URL = "https://api.anthropic.com/v1"
ANTHROPIC_VERSION = "2023-06-01"
# Rounds of looking things up before the model has to answer with what it has.
MAX_ROUNDS = 6
# A tool's answer is cut short past this, to keep the model's context in bounds.
MAX_RESULT_CHARS = 20_000
TIMEOUT_S = 180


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
        "Activities and workouts, load, running, strength and martial arts; the weekly "
        "report also mentions recovery numbers",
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
}


def shared_tools(shared: list[str]) -> set[str]:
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
    return await anyio.to_thread.run_sync(post, url, headers, body)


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
        calls = message.get("tool_calls") or []
        if not calls or round_ == MAX_ROUNDS:
            return Reply(message.get("content") or "", used)
        messages.append(
            {"role": "assistant", "content": message.get("content"), "tool_calls": calls}
        )
        for call in calls:
            function = call.get("function") or {}
            try:
                arguments = json.loads(function.get("arguments") or "{}")
            except ValueError:
                arguments = {}
            result = await run_tool(function.get("name", ""), arguments)
            used.append(ToolUse(function.get("name", ""), arguments, result))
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
        text = "".join(block.get("text", "") for block in content if block.get("type") == "text")
        calls = [block for block in content if block.get("type") == "tool_use"]
        if not calls or round_ == MAX_ROUNDS:
            return Reply(text, used)
        messages.append({"role": "assistant", "content": content})
        results = []
        for call in calls:
            arguments = call.get("input") or {}
            result = await run_tool(call.get("name", ""), arguments)
            used.append(ToolUse(call.get("name", ""), arguments, result))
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
    allowed: set[str],
) -> Reply:
    """The model's answer to the last message of ``history`` (alternating user and assistant
    messages, starting and ending with the person's), looking things up as it goes."""
    tools = [t for t in await server.list_tools() if t.name in allowed]
    token = ACTING_USER.set(user_id)
    try:
        talk = _anthropic if model.provider == "anthropic" else _openai
        return await talk(model, post, system, history, tools, _tool_runner(server, allowed))
    finally:
        ACTING_USER.reset(token)
