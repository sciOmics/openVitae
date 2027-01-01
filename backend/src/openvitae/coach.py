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
from openvitae.assistant import ACTING_SHARED, ACTING_USER, CATEGORIES, TOOL_KINDS, shared_tools
from openvitae.config import Settings
from openvitae.crypto import decrypt
from openvitae.models import CoachSettings, User
from openvitae.outgoing import error_text, fetch, public_only

ANTHROPIC_URL = "https://api.anthropic.com/v1"
ANTHROPIC_VERSION = "2023-06-01"
# Rounds of looking things up before the model has to answer with what it has.
MAX_ROUNDS = 6
# A tool's answer is cut short past this, to keep the model's context in bounds.
MAX_RESULT_CHARS = 20_000
# One request to the model, and a whole answer with its lookups.
TIMEOUT_S = 180
DEADLINE_S = 300


SYSTEM = """\
You are the coach in openVitae, one person's training and health log. Look things up with the
tools before answering; never guess numbers. Today is {today}. Dates are local days
(YYYY-MM-DD). Tool values are SI (metres, seconds, kilograms) unless a field says otherwise;
answer in the person's units: distances in {distance}, body weight in {weight}. Load is effort
(RPE, 1 to 10) times minutes, estimated from heart rate for sessions without one. A strength
set's effort is rated one way at most: rir as reps left in the tank (0 is to failure, 4 is four
or more), rpe out of 10 (10 is to failure), or feel (easy, moderate, hard). With every set
easy (3 or more left, RPE 7 or less), the weight can go up; at failure or hard, it should
stay. You can only read the log, not change it. If the data you need isn't shared with you,
say so. Keep answers short and practical, in plain text: short paragraphs or simple lists
starting with "- ", no tables, headings or other formatting. You are not a doctor: for pain,
injury or anything worrying, suggest seeing a professional."""


def instructions(db: Session, user: User) -> str:
    """The coach's instructions, with today's date and the person's units."""
    profile = get_profile(db, user)
    return SYSTEM.format(
        today=_today(db, user).isoformat(),
        distance="miles" if profile.distance_unit == "mi" else "kilometres",
        weight="pounds" if profile.weight_unit == "lb" else "kilograms",
    )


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
        # It carries the API key: not on to wherever a redirect points.
        return json.loads(fetch(request, timeout=TIMEOUT_S))
    except urllib.error.HTTPError as error:
        if 300 <= error.code < 400:
            raise CoachFailed(
                f"the model's server answered {error.code}, a redirect, which isn't followed"
                " (it would take the API key along): check the address"
            ) from error
        detail = error_text(error)
        raise CoachFailed(f"the model's server answered {error.code}: {detail}") from error
    except (urllib.error.URLError, OSError, ValueError) as error:
        raise CoachFailed(f"couldn't reach the model's server ({error})") from error


@dataclass(frozen=True)
class Model:
    provider: str  # openai | anthropic
    base_url: str | None
    model: str
    api_key: str | None
    # Only to a public address: the person may not reach the server's own network.
    public_only: bool = False


def model_of(entry: CoachSettings, settings: Settings) -> Model:
    key = (
        decrypt(settings.secrets_dir, entry.api_key_encrypted) if entry.api_key_encrypted else None
    )
    return Model(
        provider=entry.provider,
        base_url=entry.base_url,
        model=entry.model,
        api_key=key,
        public_only=not entry.user.reaches_local_network,
    )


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


class NeedsApproval(Exception):
    """A tool would look at a kind of data the person wants to be asked about first."""

    def __init__(self, kind: str, name: str, arguments: dict[str, Any]) -> None:
        super().__init__(kind)
        self.kind = kind
        self.name = name
        self.arguments = arguments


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


@dataclass
class Call:
    id: str
    name: str
    arguments: dict[str, Any]


@dataclass
class Talk:
    """A conversation with the model in progress, in its provider's own message format. It can
    stop part-way through a round of lookups, to ask the person, and go on from there."""

    provider: str
    messages: list[dict[str, Any]]
    used: list[ToolUse] = field(default_factory=list)
    round: int = 0
    # The model's calls this round, and the answers to them so far.
    calls: list[Call] = field(default_factory=list)
    results: list[str] = field(default_factory=list)
    # Kinds of data the person was asked about: allowed for this question, or declined.
    allowed: set[str] = field(default_factory=set)
    declined: set[str] = field(default_factory=set)


@dataclass(frozen=True)
class Access:
    """What the coach may look at: kinds it may always see, and kinds to ask about first."""

    always: frozenset[str]
    ask: frozenset[str] = frozenset()

    def visible(self, talk: Talk) -> frozenset[str]:
        """The kinds tools may show now: tools that mix kinds leave out the rest."""
        return self.always | (self.ask & talk.allowed)


def _tool_runner(server: MCPServer, access: Access, talk: Talk) -> RunTool:
    offered = shared_tools(access.always | access.ask)

    async def run(name: str, arguments: dict[str, Any]) -> str:
        if name not in offered:
            return json.dumps({"error": f"{name} isn't shared with the coach"})
        kind = TOOL_KINDS.get(name, "")
        if kind in access.ask - access.always:
            if kind in talk.declined:
                label = CATEGORIES[kind].label.lower()
                return json.dumps({"error": f"The person chose not to share their {label} now"})
            if kind not in talk.allowed:
                raise NeedsApproval(kind, name, arguments)
        token = ACTING_SHARED.set(access.visible(talk))
        try:
            result = await server.call_tool(name, arguments)
        except Exception as error:  # a tool's error goes back to the model, not to the person
            return json.dumps({"error": str(error)})
        finally:
            ACTING_SHARED.reset(token)
        return _as_text(result)

    return run


async def _post(
    model: Model, post: Post, url: str, headers: dict[str, str], body: dict[str, Any]
) -> Any:
    def send() -> Any:
        with public_only(model.public_only):
            return post(url, headers, body)

    # Abandoned (left to finish on its own) when the deadline passes.
    return await anyio.to_thread.run_sync(send, abandon_on_cancel=True)


class _OpenAI:
    """Any OpenAI-compatible endpoint's chat completions."""

    def __init__(self, model: Model, system: str, tools: list[Any]) -> None:
        self.model = model
        self.url = f"{(model.base_url or '').rstrip('/')}/chat/completions"
        self.headers = {"Authorization": f"Bearer {model.api_key}"} if model.api_key else {}
        self.system = system
        self.specs = [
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

    def start(self, history: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [{"role": "system", "content": self.system}, *history]

    def body(self, talk: Talk, last: bool) -> dict[str, Any]:
        body: dict[str, Any] = {"model": self.model.model, "messages": talk.messages}
        if self.specs:
            body["tools"] = self.specs
            # The last round has to answer with what it has.
            body["tool_choice"] = "none" if last else "auto"
        return body

    def read(self, data: Any) -> tuple[str, list[Call], dict[str, Any]]:
        try:
            message = data["choices"][0]["message"]
        except (KeyError, IndexError, TypeError) as error:
            raise CoachFailed("the model's answer wasn't understood") from error
        if not isinstance(message, dict):
            raise CoachFailed("the model's answer wasn't understood")
        raw = [call for call in message.get("tool_calls") or [] if isinstance(call, dict)]
        calls = []
        for call in raw:
            function = call.get("function") or {}
            arguments = _arguments(function.get("arguments") or "{}") or {}
            calls.append(Call(str(call.get("id", "")), str(function.get("name", "")), arguments))
        turn = {"role": "assistant", "content": message.get("content"), "tool_calls": raw}
        return str(message.get("content") or ""), calls, turn

    def answer(self, talk: Talk) -> None:
        for call, result in zip(talk.calls, talk.results, strict=True):
            talk.messages.append({"role": "tool", "tool_call_id": call.id, "content": result})


class _Anthropic:
    """Anthropic's Messages API."""

    def __init__(self, model: Model, system: str, tools: list[Any]) -> None:
        self.model = model
        self.url = f"{(model.base_url or ANTHROPIC_URL).rstrip('/')}/messages"
        self.headers = {"x-api-key": model.api_key or "", "anthropic-version": ANTHROPIC_VERSION}
        self.system = system
        self.specs = [
            {"name": t.name, "description": t.description or "", "input_schema": t.input_schema}
            for t in tools
        ]

    def start(self, history: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return list(history)

    def body(self, talk: Talk, last: bool) -> dict[str, Any]:
        body: dict[str, Any] = {
            "model": self.model.model,
            "max_tokens": 2048,
            "system": self.system,
            "messages": talk.messages,
        }
        if self.specs:
            body["tools"] = self.specs
            if last:
                body["tool_choice"] = {"type": "none"}
        return body

    def read(self, data: Any) -> tuple[str, list[Call], dict[str, Any]]:
        content = data.get("content") if isinstance(data, dict) else None
        if not isinstance(content, list):
            raise CoachFailed("the model's answer wasn't understood")
        blocks = [block for block in content if isinstance(block, dict)]
        text = "".join(str(b.get("text", "")) for b in blocks if b.get("type") == "text")
        calls = [
            Call(str(b.get("id", "")), str(b.get("name", "")), _arguments(b.get("input")) or {})
            for b in blocks
            if b.get("type") == "tool_use"
        ]
        return text, calls, {"role": "assistant", "content": content}

    def answer(self, talk: Talk) -> None:
        results = [
            {"type": "tool_result", "tool_use_id": call.id, "content": result}
            for call, result in zip(talk.calls, talk.results, strict=True)
        ]
        talk.messages.append({"role": "user", "content": results})


async def _go_on(provider: Any, post: Post, talk: Talk, run_tool: RunTool) -> Reply:
    """Talk until the model answers: look up what it asks for (finishing a round stopped
    part-way first), and send the results back. Raises NeedsApproval to stop and ask."""
    while True:
        while len(talk.results) < len(talk.calls):
            call = talk.calls[len(talk.results)]
            result = await run_tool(call.name, call.arguments)
            talk.used.append(ToolUse(call.name, call.arguments, result))
            talk.results.append(result)
        if talk.calls:
            provider.answer(talk)
            talk.calls, talk.results = [], []
            talk.round += 1
        last = talk.round == MAX_ROUNDS
        data = await _post(
            provider.model, post, provider.url, provider.headers, provider.body(talk, last)
        )
        text, calls, turn = provider.read(data)
        if not calls or last:
            return Reply(text, talk.used)
        talk.messages.append(turn)
        talk.calls = calls


@dataclass
class Paused:
    """A question stopped to ask the person about a kind of data, to go on once they choose."""

    talk: Talk
    kind: str
    name: str
    arguments: dict[str, Any]


async def ask(
    model: Model,
    post: Post,
    server: MCPServer,
    user_id: uuid.UUID,
    system: str,
    history: list[dict[str, str]],
    shared: Collection[str] | Access,
    talk: Talk | None = None,
) -> Reply | Paused:
    """The model's answer to the last message of ``history`` (alternating user and assistant
    messages, starting and ending with the person's), looking things up as it goes with the
    tools for the kinds of data it may see. When it wants a kind the person wants to be asked
    about, it stops with Paused; ``talk`` (the paused one, with the person's choice in it) goes
    on from there."""
    access = shared if isinstance(shared, Access) else Access(frozenset(shared))
    offered = shared_tools(access.always | access.ask)
    tools = [t for t in await server.list_tools() if t.name in offered]
    provider_class = _Anthropic if model.provider == "anthropic" else _OpenAI
    provider = provider_class(model, system, tools)
    if talk is None:
        talk = Talk(model.provider, provider.start(history))
    elif talk.provider != model.provider:
        raise CoachFailed("the coach's model changed meanwhile: ask again")
    user_token = ACTING_USER.set(user_id)
    try:
        with anyio.fail_after(DEADLINE_S):
            return await _go_on(provider, post, talk, _tool_runner(server, access, talk))
    except NeedsApproval as pause:
        return Paused(talk, pause.kind, pause.name, pause.arguments)
    except TimeoutError as error:
        raise CoachFailed(f"no answer within {DEADLINE_S // 60} minutes") from error
    finally:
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
        data = await _post(model, post, url, headers, body)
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
        data = await _post(model, post, url, headers, body)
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
