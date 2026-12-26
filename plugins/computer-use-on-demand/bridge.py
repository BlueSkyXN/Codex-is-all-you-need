#!/usr/bin/env python3
"""Serve bounded macOS Computer Use operations over MCP stdio."""

from __future__ import annotations

import argparse
import asyncio
from contextlib import ExitStack, contextmanager
import json
import math
import os
from pathlib import Path
import re
import signal
import stat
import sys
import tempfile
from uuid import uuid4

NAME = "computer-use-on-demand"
VERSION = "0.2.0"
MIN_PYTHON = (3, 11)
PROTOCOL = "2025-06-18"
PROTOCOLS = {"2024-11-05", "2025-03-26", PROTOCOL, "2025-11-25"}
FRAME_LIMIT = 32 * 1024 * 1024
CALL_TIMEOUT = 45
WAIT_MIN_MS = 50
WAIT_MAX_MS = 5000
WAIT_TOTAL_MAX_MS = 15000
MAX_ACTIONS = 12
APP_PROMPT = re.compile(r'Allow Computer Use to use "([^"]+)"\?')
CLICK_BUTTONS = ("left", "right", "middle")
SCROLL_DIRECTIONS = ("up", "down", "left", "right")
# Each action has required and optional fields. Clients may pad unused fields with null.
ACTION_ARGUMENTS = {
    "observe": ((), ()),
    "screenshot": ((), ()),
    "click": (("target",), ("button", "click_count")),
    "scroll": (("target", "direction"), ("pages",)),
    "type_text": (("text",), ()),
    "press_key": (("key",), ()),
    "wait": (("ms",), ()),
}
ACTION_KINDS = tuple(ACTION_ARGUMENTS)
ACTION_FIELDS = {"kind"}.union(*(req + opt for req, opt in ACTION_ARGUMENTS.values()))
CLEANUP_WARNING = (
    "Could not confirm Computer Use cleanup. Check the desktop indicator "
    "and the app before retrying. Actions may already have taken effect."
)
TIMEOUT_MESSAGE = "Computer Use timed out. Inspect the app before retrying any actions."
PROTOCOL_ERROR = "Invalid Computer Use protocol response. Inspect the app before retrying."
SIMPLE_ACTIONS = {
    "observe": "nodeRepl.write(await app.getAXState({emit: false, disableDiffing: true}));",
    "screenshot": "await app.getScreenshot();",
}
TOOL = {
    "name": "computer_use",
    "description": (
        "Perform a short batch of 1 to 12 actions on an allowlisted macOS app. "
        "Supports observe (accessibility tree), screenshot, click (element index or [x, y], "
        "optional button and click_count), scroll (element index or [x, y], direction, optional pages), "
        "type_text, press_key (xdotool-style syntax such as 'a', 'Return', 'Tab', 'Escape', 'Up', "
        "'super+c', 'KP_0'), and wait (50 to 5000 ms, max 15000 ms total per call). "
        "For coordinate click or scroll, use a recent screenshot of the same window. "
        "Request observe or screenshot after actions to verify the result."
    ),
    "inputSchema": {
        "type": "object",
        "additionalProperties": False,
        "required": ["app", "actions"],
        "properties": {
            "app": {
                "type": "string",
                "minLength": 1,
                "description": (
                    "Allowlisted macOS app name matching COMPUTER_USE_ALLOWED_APPS "
                    "(the name shown in the Computer Use consent prompt, not a bundle ID or .app path)."
                ),
            },
            "actions": {
                "type": "array",
                "minItems": 1,
                "maxItems": MAX_ACTIONS,
                "description": "Ordered list of 1 to 12 desktop actions to run in one bounded runtime session.",
                "items": {
                    "type": "object",
                    "required": ["kind"],
                    "additionalProperties": False,
                    "anyOf": [
                        {
                            "required": ["kind", *required],
                            "properties": {
                                "kind": {"const": kind},
                                **{key: {"not": {"type": "null"}} for key in required},
                                **{key: {"type": "null"} for key in sorted(
                                    ACTION_FIELDS.difference({"kind"}, required, optional)
                                )},
                            },
                        }
                        for kind, (required, optional) in ACTION_ARGUMENTS.items()
                    ],
                    "properties": {
                        "kind": {
                            "type": "string",
                            "enum": list(ACTION_KINDS),
                            "description": "Action type to perform.",
                        },
                        "target": {
                            "description": (
                                "For click or scroll: accessibility element index (integer >= 0) "
                                "or [x, y] non-negative pixel coordinates from a recent screenshot."
                            ),
                            "anyOf": [
                                {"type": "null"},
                                {"type": "integer", "minimum": 0},
                                {
                                    "type": "array",
                                    "minItems": 2,
                                    "maxItems": 2,
                                    "items": {"type": "integer", "minimum": 0},
                                },
                            ],
                        },
                        "button": {
                            "type": ["string", "null"],
                            "enum": [*CLICK_BUTTONS, None],
                            "description": "Optional mouse button for click (defaults to left).",
                        },
                        "click_count": {
                            "type": ["integer", "null"],
                            "minimum": 1,
                            "maximum": 3,
                            "description": "Optional click count for click (1=single, 2=double, 3=triple).",
                        },
                        "direction": {
                            "type": ["string", "null"],
                            "enum": [*SCROLL_DIRECTIONS, None],
                            "description": "Scroll direction for scroll.",
                        },
                        "pages": {
                            "type": ["number", "null"],
                            "minimum": 0.1,
                            "maximum": 20,
                            "description": "Optional scroll distance in pages on macOS for scroll (0.1 to 20).",
                        },
                        "text": {
                            "type": ["string", "null"],
                            "maxLength": 4000,
                            "description": "Text to type into the currently focused field for type_text (up to 4000 characters).",
                        },
                        "key": {
                            "type": ["string", "null"],
                            "minLength": 1,
                            "maxLength": 100,
                            "description": (
                                "Key or key combination for press_key using xdotool-style syntax "
                                "(for example, 'a', 'Return', 'Tab', 'Escape', 'Up', 'super+c', 'KP_0'; "
                                "macOS Command is 'super')."
                            ),
                        },
                        "ms": {
                            "type": ["integer", "null"],
                            "minimum": WAIT_MIN_MS,
                            "maximum": WAIT_MAX_MS,
                            "description": (
                                "Wait duration in milliseconds for wait (50 to 5000 ms; "
                                "total wait across a batch cannot exceed 15000 ms)."
                            ),
                        },
                    },
                },
            },
        },
    },
}


class BridgeError(Exception):
    """An error suitable for an MCP tool result."""


def python_version_string():
    return ".".join(str(part) for part in sys.version_info[:3])


def ensure_python_version():
    if sys.version_info < MIN_PYTHON:
        message = (
            f"Computer Use On Demand requires Python 3.11+, "
            f"but {sys.executable} is Python {python_version_string()}. "
            "Use an explicit Python 3.11+ interpreter path "
            "(for example, /opt/homebrew/bin/python3 or /usr/local/bin/python3).\n"
        )
        sys.stderr.write(message)
        raise SystemExit(1)


def encode(message):
    return (json.dumps(message, ensure_ascii=True, separators=(",", ":")) + "\n").encode()


def allowed_apps():
    allowed = {}
    for raw in os.environ.get("COMPUTER_USE_ALLOWED_APPS", "").split(","):
        name = raw.strip()
        if name:
            allowed.setdefault(name.casefold(), name)
    return allowed


def tool_definition():
    allowed = allowed_apps()
    if allowed:
        suffix = f" Currently allowlisted apps: {', '.join(allowed.values())}."
    else:
        suffix = (
            " No apps are currently allowlisted (COMPUTER_USE_ALLOWED_APPS is empty); "
            "configure COMPUTER_USE_ALLOWED_APPS before calling this tool."
        )
    return {**TOOL, "description": TOOL["description"] + suffix}


def native_launch():
    if sys.platform != "darwin":
        raise BridgeError("Computer Use requires macOS and the ChatGPT desktop app.")
    codex_home = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex")
    cache = codex_home / "plugins/cache/openai-bundled/unified-computer-use"
    manifests = [
        path for path in cache.glob("*/.mcp.json")
        if re.fullmatch(r"\d+(?:\.\d+)*", path.parent.name)
    ]
    if not manifests:
        raise BridgeError("Enable Computer Use in the ChatGPT desktop app to install its runtime.")
    manifest = max(manifests, key=lambda path: tuple(map(int, path.parent.name.split("."))))
    try:
        config = json.loads(manifest.read_bytes())["mcpServers"]["cua_repl"]
        program = Path(config["command"]).resolve(strict=True)
        loader = program.with_name("node").resolve(strict=True)
        shim = Path(__file__).resolve().with_name("native.mjs")
        args = config.get("args", [])
        runtime_env = config.get("env", {})
        app_roots = (Path("/Applications/ChatGPT.app"), Path.home() / "Applications/ChatGPT.app")
        if program.name != "node_repl" or not any(
            program.is_relative_to(root.resolve() / "Contents/Resources") for root in app_roots
        ):
            raise ValueError
        if args not in ([], ["--require-browser-access"]):
            raise ValueError
        if not isinstance(runtime_env, dict) or not all(isinstance(v, str) for v in runtime_env.values()):
            raise ValueError
        if loader.parent != program.parent or not all(
            os.access(path, os.X_OK) for path in (program, loader)
        ) or not shim.is_file():
            raise ValueError
    except (KeyError, TypeError, ValueError, OSError) as error:
        raise BridgeError("The installed Codex Computer Use manifest is unsupported.") from error

    service_path = runtime_env.get("SKY_CUA_SERVICE_PATH")
    if service_path is not None:
        try:
            service_exists = bool(service_path.strip()) and Path(service_path).exists()
        except OSError:
            service_exists = False
        if not service_exists:
            raise BridgeError(
                "Codex Computer Use.app (SKY_CUA_SERVICE_PATH) is missing. "
                "Enable or repair Computer Use in the ChatGPT desktop app."
            )

    env = {**os.environ, **runtime_env, "CUA_REPL_ENABLED_SURFACES": "computer"}
    return [str(loader), str(shim), str(program), *args], env


def _integer(value):
    # JSON Schema accepts 1 and 1.0, but bool is never an integer here.
    if type(value) is int or (type(value) is float and value.is_integer()):
        return int(value)
    return None


def _parse_target(target, kind):
    index = _integer(target)
    if index is not None and index >= 0:
        return str(index), False
    if isinstance(target, list) and len(target) == 2:
        coords = [_integer(value) for value in target]
        if all(value is not None and value >= 0 for value in coords):
            return json.dumps(coords), True
    raise BridgeError(
        f"Action '{kind}' requires 'target' to be a non-negative integer element index "
        "or [x, y] non-negative integer coordinates."
    )


def action_code(action):
    if not isinstance(action, dict):
        raise BridgeError("Each action must be an object.")
    unknown = sorted(set(action) - ACTION_FIELDS)
    if unknown:
        raise BridgeError(f"Unknown action field(s): {', '.join(unknown)}.")
    cleaned = {key: value for key, value in action.items() if value is not None}
    kind = cleaned.get("kind")
    if not isinstance(kind, str) or kind not in ACTION_KINDS:
        raise BridgeError(
            f"Unsupported action kind {kind!r}. Supported kinds: {', '.join(ACTION_KINDS)}."
        )

    required, optional = ACTION_ARGUMENTS[kind]
    extra = sorted(set(cleaned).difference({"kind"}, required, optional))
    if extra:
        raise BridgeError(f"Action '{kind}' does not accept field(s): {', '.join(extra)}.")
    if kind in SIMPLE_ACTIONS:
        return SIMPLE_ACTIONS[kind]

    if kind == "click":
        target_js, needs_screenshot = _parse_target(cleaned.get("target"), "click")
        options = {}
        if "button" in cleaned:
            button = cleaned["button"]
            if not isinstance(button, str) or button not in CLICK_BUTTONS:
                raise BridgeError(
                    f"Action 'click' field 'button' must be one of: {', '.join(CLICK_BUTTONS)}."
                )
            options["mouseButton"] = button
        if "click_count" in cleaned:
            click_count = _integer(cleaned["click_count"])
            if click_count is None or not 1 <= click_count <= 3:
                raise BridgeError("Action 'click' field 'click_count' must be an integer between 1 and 3.")
            options["clickCount"] = click_count
        call = (
            f"await app.click({target_js}, {json.dumps(options)});"
            if options else f"await app.click({target_js});"
        )
        if needs_screenshot:
            return f"await app.getScreenshot({{emit: false}});\n{call}"
        return call

    if kind == "scroll":
        target_js, needs_screenshot = _parse_target(cleaned.get("target"), "scroll")
        direction = cleaned.get("direction")
        if not isinstance(direction, str) or direction not in SCROLL_DIRECTIONS:
            raise BridgeError(
                f"Action 'scroll' requires 'direction' to be one of: {', '.join(SCROLL_DIRECTIONS)}."
            )
        if "pages" in cleaned:
            pages = cleaned["pages"]
            if type(pages) not in (int, float) or not math.isfinite(pages) or not 0.1 <= pages <= 20:
                raise BridgeError("Action 'scroll' field 'pages' must be a number between 0.1 and 20.")
            call = f"await app.scroll({target_js}, {json.dumps(direction)}, {json.dumps(pages)});"
        else:
            call = f"await app.scroll({target_js}, {json.dumps(direction)});"
        if needs_screenshot:
            return f"await app.getScreenshot({{emit: false}});\n{call}"
        return call

    if kind == "type_text":
        text = cleaned.get("text")
        if not isinstance(text, str) or len(text) > 4000:
            raise BridgeError("Action 'type_text' requires 'text' to be a string of at most 4000 characters.")
        return f"await app.typeText({json.dumps(text)});"

    if kind == "press_key":
        key = cleaned.get("key")
        if not isinstance(key, str) or not 1 <= len(key) <= 100:
            raise BridgeError("Action 'press_key' requires 'key' to be a non-empty string of at most 100 characters.")
        return f"await app.pressKey({json.dumps(key)});"

    if kind == "wait":
        ms = _integer(cleaned.get("ms"))
        if ms is None or not WAIT_MIN_MS <= ms <= WAIT_MAX_MS:
            raise BridgeError(
                f"Action 'wait' requires 'ms' to be an integer between {WAIT_MIN_MS} and {WAIT_MAX_MS}."
            )
        return f"await new Promise((resolve) => setTimeout(resolve, {ms}));"

    raise BridgeError("Invalid action. Check the operation's arguments in the tool schema.")


def compile_actions(actions):
    compiled = []
    total_wait_ms = 0
    for index, action in enumerate(actions):
        try:
            snippet = action_code(action)
        except BridgeError as error:
            raise BridgeError(f"Action #{index}: {error}") from error
        if action.get("kind") == "wait":
            total_wait_ms += int(action["ms"])
            if total_wait_ms > WAIT_TOTAL_MAX_MS:
                raise BridgeError(
                    f"Total wait duration ({total_wait_ms} ms) exceeds the {WAIT_TOTAL_MAX_MS} ms limit per call."
                )
        compiled.append(snippet)
    return "\n".join(compiled)


def lock_path():
    # HOME and TMPDIR can differ across clients sharing one macOS desktop.
    # If this lock is inaccessible, refuse the call instead of splitting it.
    return Path("/tmp") / f"{NAME}-{os.getuid()}.lock"


@contextmanager
def desktop_lock(path=None):
    primary = Path(path) if path is not None else lock_path()
    with ExitStack() as locks:
        locks.enter_context(_lock_file(primary))
        if path is None:
            # Version 0.1 used the client's temporary directory. Hold both locks
            # through teardown, including when a client still uses the old bridge.
            legacy = Path(tempfile.gettempdir()) / primary.name
            if legacy.parent.resolve() != primary.parent.resolve():
                locks.enter_context(_lock_file(legacy))
        yield


@contextmanager
def _lock_file(target):
    import fcntl

    try:
        fd = os.open(target, os.O_CREAT | os.O_NOFOLLOW | os.O_CLOEXEC | os.O_RDWR, 0o600)
    except OSError as error:
        raise BridgeError("The local Computer Use lock is unavailable.") from error
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid():
            raise BridgeError("The local Computer Use lock is unavailable.")
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise BridgeError("Another Computer Use call is active. Retry after it returns.") from error
        except OSError as error:
            raise BridgeError("The local Computer Use lock is unavailable.") from error
        yield
    finally:
        os.close(fd)


class NativeRuntime:
    def __init__(self, process, app):
        self.process = process
        self.app = app
        self.request_id = 0
        self.turn = {"session_id": str(uuid4()), "turn_id": str(uuid4())}
        self.used = False
        self.closing = False
        self.in_flight_js_id = None

    async def write(self, message):
        self.process.stdin.write(encode({"jsonrpc": "2.0", **message}))
        await self.process.stdin.drain()

    async def request(self, method, params, *, track_js=False):
        self.request_id += 1
        request_id = self.request_id
        if track_js:
            self.in_flight_js_id = request_id
        try:
            await self.write({"id": request_id, "method": method, "params": params})
        except OSError:
            if track_js and self.in_flight_js_id == request_id:
                self.in_flight_js_id = None
            raise
        while line := await self.process.stdout.readline():
            try:
                message = json.loads(line)
            except ValueError as error:
                raise BridgeError(PROTOCOL_ERROR) from error
            if not isinstance(message, dict) or message.get("jsonrpc") != "2.0":
                raise BridgeError(PROTOCOL_ERROR)
            if "method" in message:
                if not isinstance(message["method"], str) or "result" in message or "error" in message:
                    raise BridgeError(PROTOCOL_ERROR)
                if "id" in message:
                    if type(message["id"]) not in (int, str):
                        raise BridgeError(PROTOCOL_ERROR)
                    await self.answer(message)
                continue
            response_id = message.get("id")
            if type(response_id) is not int:
                raise BridgeError(PROTOCOL_ERROR)
            # A cancelled JS call can still reply while we wait for turn_ended.
            if self.closing and response_id == self.in_flight_js_id:
                self.in_flight_js_id = None
                continue
            if response_id != request_id:
                raise BridgeError(PROTOCOL_ERROR)
            if track_js:
                self.in_flight_js_id = None
            if "error" in message or not isinstance(message.get("result"), dict):
                raise BridgeError(f"Codex Computer Use rejected {method}.")
            return message["result"]
        if track_js and self.in_flight_js_id == request_id:
            self.in_flight_js_id = None
        raise BridgeError("Codex Computer Use exited before returning a result.")

    def consent_decline_reason(self, params):
        if not isinstance(params, dict):
            return "invalid elicitation payload"
        if params.get("mode", "form") != "form" or "url" in params:
            return "non-form or URL elicitation"
        schema = params.get("requestedSchema", {})
        if not isinstance(schema, dict) or schema.get("type", "object") != "object":
            return "unsupported consent schema"
        if schema.keys() - {"$schema", "type", "properties", "required", "additionalProperties"}:
            return "unsupported consent schema fields"
        if schema.get("properties", {}) != {} or schema.get("required", []) != []:
            return "non-empty consent schema"
        prompt = params.get("message")
        match = APP_PROMPT.fullmatch(prompt) if isinstance(prompt, str) else None
        if match is None:
            return "unrecognized consent prompt format"
        if match[1].casefold() != self.app.casefold():
            return "prompt app does not match the allowlisted app"
        return None

    def is_app_consent(self, params):
        return self.consent_decline_reason(params) is None

    async def answer(self, message):
        if message["method"] == "elicitation/create":
            if self.closing:
                print("Computer Use declined elicitation/create: runtime is closing.", file=sys.stderr)
                result = {"action": "decline"}
            else:
                reason = self.consent_decline_reason(message.get("params"))
                if reason is None:
                    result = {"action": "accept", "content": {}}
                else:
                    print(f"Computer Use declined elicitation/create: {reason}.", file=sys.stderr)
                    result = {"action": "decline"}
            await self.write({"id": message["id"], "result": result})
        elif message["method"] == "ping":
            await self.write({"id": message["id"], "result": {}})
        else:
            await self.write({"id": message["id"], "error": {"code": -32601, "message": "Unsupported request."}})

    async def invoke(self, name, arguments):
        result = await self.request(
            "tools/call",
            {
                "name": name,
                "arguments": arguments,
                "_meta": {"x-codex-turn-metadata": self.turn},
            },
            track_js=(name == "js"),
        )
        items = result.get("content")
        if (type(result.get("isError", False)) is not bool
                or not isinstance(items, list)
                or not all(self.valid_content(item) for item in items)):
            raise BridgeError(f"Invalid {name} result. Inspect the app before retrying.")
        return result

    @staticmethod
    def valid_content(item):
        if not isinstance(item, dict):
            return False
        if item.get("type") == "text":
            return isinstance(item.get("text"), str)
        if item.get("type") == "image":
            return all(isinstance(item.get(key), str) and item[key] for key in ("data", "mimeType"))
        return False

    async def run(self, code):
        hello = await self.request("initialize", {
            "protocolVersion": PROTOCOL,
            "capabilities": {"elicitation": {"form": {}}},
            "clientInfo": {"name": NAME, "version": VERSION},
        })
        capabilities = hello.get("capabilities")
        if (not isinstance(hello.get("protocolVersion"), str)
                or hello["protocolVersion"] not in PROTOCOLS
                or not isinstance(capabilities, dict)
                or not isinstance(capabilities.get("tools"), dict)):
            raise BridgeError("Invalid Computer Use initialization response.")
        await self.write({"method": "notifications/initialized"})
        self.used = True
        bound = await self.invoke("js", {
            "code": f"let app = await cua.getApp({json.dumps(self.app)});",
            "title": "Open allowed Mac app",
            "timeout_ms": 20000,
        })
        if bound.get("isError"):
            return bound
        completion = "Computer Use actions finished."
        marker = f"{completion} [{self.turn['turn_id']}]"
        result = await self.invoke("js", {
            "code": code + f"\nnodeRepl.write({json.dumps(marker)});",
            "title": "Operate allowed Mac app",
            "timeout_ms": 30000,
        })
        if not result.get("isError"):
            # The REPL may combine writes into one text block and put images after it.
            # Only this turn's final write confirms the whole batch ran.
            last = next((item for item in reversed(result["content"]) if item["type"] == "text"), None)
            if last is None or not last["text"].endswith(marker):
                raise BridgeError("Could not confirm the full action batch. Inspect the app before retrying.")
            last["text"] = last["text"].removesuffix(marker) + completion
        return result

    async def close(self, event):
        self.closing = True
        cleaned = not self.used
        try:
            if self.used and self.process.returncode is None:
                if event == "Interrupt" and self.in_flight_js_id is not None:
                    js_id = self.in_flight_js_id
                    await asyncio.wait_for(
                        self.write({
                            "method": "notifications/cancelled",
                            "params": {"requestId": js_id, "reason": "Bridge interrupted"},
                        }),
                        timeout=1,
                    )
                result = await asyncio.wait_for(self.invoke("turn_ended", {
                    "hook_event_name": event, **self.turn,
                }), timeout=2)
                cleaned = not result.get("isError")
                if not cleaned:
                    raise BridgeError("The runtime rejected turn_ended.")
        except (BridgeError, OSError, TimeoutError, ValueError):
            print("Computer Use cleanup RPC failed; closing the runtime process.", file=sys.stderr)
        finally:
            self.in_flight_js_id = None
            stopped = await self.stop_process_group()
            if self.process.returncode not in (None, 0):
                print(f"Computer Use runtime exited with code {self.process.returncode}.", file=sys.stderr)
        return cleaned and stopped

    async def stop_process_group(self):
        if self.process.stdin is not None and not self.process.stdin.is_closing():
            self.process.stdin.close()
        try:
            await asyncio.wait_for(self.process.wait(), timeout=1)
        except TimeoutError:
            pass

        # The launcher can exit while another process in its group is still running.
        for sig in (signal.SIGTERM, signal.SIGKILL):
            try:
                os.killpg(self.process.pid, sig)
                async with asyncio.timeout(1):
                    while True:
                        await asyncio.sleep(0.05)
                        os.killpg(self.process.pid, 0)
            except ProcessLookupError:
                return True
            except TimeoutError:
                continue
        return False


async def operate(arguments, launch=native_launch, lock=desktop_lock):
    if not isinstance(arguments, dict):
        raise BridgeError("Provide app and 1 to 12 Computer Use actions.")
    extra = sorted(set(arguments) - {"app", "actions"})
    if extra:
        raise BridgeError(f"Unexpected argument(s): {', '.join(extra)}.")
    app = arguments.get("app")
    if not isinstance(app, str) or not app.strip():
        raise BridgeError("Provide a non-empty app name.")
    allowed = allowed_apps()
    if not allowed:
        raise BridgeError(
            "COMPUTER_USE_ALLOWED_APPS is empty. Set a comma-separated list of allowed "
            "macOS app names (for example, Calculator) in the MCP server environment."
        )
    app_key = app.strip().casefold()
    if app_key not in allowed:
        raise BridgeError(
            f'App "{app.strip()}" is not in COMPUTER_USE_ALLOWED_APPS. '
            f"Allowed apps: {', '.join(allowed.values())}."
        )
    actions = arguments.get("actions")
    if not isinstance(actions, list) or not 1 <= len(actions) <= MAX_ACTIONS:
        raise BridgeError(f"Provide 1 to {MAX_ACTIONS} Computer Use actions.")
    code = compile_actions(actions)

    with lock():
        command, env = launch()
        process = await asyncio.create_subprocess_exec(
            *command, env=env, start_new_session=True, limit=FRAME_LIMIT,
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
            # Native diagnostics can contain arbitrary UI text and user input.
            stderr=asyncio.subprocess.DEVNULL,
        )
        runtime = NativeRuntime(process, allowed[app_key])
        event = "Interrupt"
        result = None
        failure = None
        try:
            result = await asyncio.wait_for(runtime.run(code), timeout=CALL_TIMEOUT)
            if not result.get("isError"):
                event = "Stop"
            return result
        except Exception as exc:
            failure = exc
            raise
        finally:
            cleanup = asyncio.create_task(runtime.close(event))
            try:
                cleaned = await asyncio.shield(cleanup)
            except asyncio.CancelledError:
                await cleanup
                raise
            except Exception as error:
                print(f"Computer Use cleanup failed ({type(error).__name__}).", file=sys.stderr)
                cleaned = False
            if not cleaned:
                if result is not None:
                    result["isError"] = True
                    content = result.get("content")
                    if not isinstance(content, list):
                        content = []
                        result["content"] = content
                    content.append({"type": "text", "text": CLEANUP_WARNING})
                elif isinstance(failure, TimeoutError):
                    raise TimeoutError(f"{TIMEOUT_MESSAGE} {CLEANUP_WARNING}") from failure
                elif failure is not None:
                    raise BridgeError(f"{failure_message(failure)} {CLEANUP_WARNING}") from failure


def reply(request_id, *, result=None, error=None):
    message = {"jsonrpc": "2.0", "id": request_id}
    message.update({"result": result} if error is None else {"error": error})
    sys.stdout.buffer.write(encode(message))
    sys.stdout.buffer.flush()


def tool_error(message):
    return {"isError": True, "content": [{"type": "text", "text": message}]}


def failure_message(error):
    if isinstance(error, BridgeError):
        return str(error)
    if isinstance(error, TimeoutError):
        return str(error) or TIMEOUT_MESSAGE
    if isinstance(error, (OSError, ValueError)):
        print(f"Computer Use runtime error ({type(error).__name__}).", file=sys.stderr)
        return "The Computer Use runtime could not complete the request."
    print(f"Unexpected Computer Use bridge error ({type(error).__name__}).", file=sys.stderr)
    return "The Computer Use bridge hit an unexpected internal error. Inspect the app before retrying."


async def complete(request_id, arguments):
    try:
        result = await operate(arguments)
    except Exception as error:
        result = tool_error(failure_message(error))
    try:
        reply(request_id, result=result)
    except BrokenPipeError:
        pass


async def serve():
    reader = asyncio.StreamReader(limit=FRAME_LIMIT)
    loop = asyncio.get_running_loop()
    transport, _ = await loop.connect_read_pipe(lambda: asyncio.StreamReaderProtocol(reader), sys.stdin.buffer)
    for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        loop.add_signal_handler(sig, transport.close)

    active = None
    try:
        while line := await reader.readline():
            try:
                message = json.loads(line)
            except ValueError:
                reply(None, error={"code": -32700, "message": "Invalid JSON."})
                continue
            if not isinstance(message, dict):
                reply(None, error={"code": -32600, "message": "Expected a JSON-RPC object."})
                continue
            method, request_id = message.get("method"), message.get("id")
            params = message.get("params")
            if params is None:
                params = {}
            if "id" not in message:
                if (
                    method == "notifications/cancelled"
                    and isinstance(params, dict)
                    and active
                    and not active[1].done()
                    and type(params.get("requestId")) is type(active[0])
                    and params.get("requestId") == active[0]
                    and not active[1].cancelling()
                ):
                    active[1].cancel()
                continue
            if not (isinstance(request_id, str) or type(request_id) is int):
                reply(None, error={"code": -32600, "message": "Request id must be a non-null string or integer."})
                continue
            if not isinstance(method, str):
                reply(request_id, error={"code": -32600, "message": "Expected a string method."})
                continue
            if not isinstance(params, dict):
                reply(request_id, error={"code": -32602, "message": "Expected an object for params."})
                continue
            if method == "initialize":
                requested = params.get("protocolVersion")
                version = requested if isinstance(requested, str) and requested in PROTOCOLS else PROTOCOL
                reply(request_id, result={
                    "protocolVersion": version, "capabilities": {"tools": {}},
                    "serverInfo": {"name": NAME, "version": VERSION},
                })
            elif method == "tools/list":
                reply(request_id, result={"tools": [tool_definition()]})
            elif method == "ping":
                reply(request_id, result={})
            elif method == "tools/call":
                arguments = params.get("arguments")
                if params.get("name") != TOOL["name"] or not isinstance(arguments, dict):
                    reply(request_id, error={"code": -32602, "message": "Expected computer_use and its arguments."})
                elif active and not active[1].done():
                    reply(request_id, result=tool_error("Another Computer Use call is active."))
                else:
                    active = request_id, asyncio.create_task(complete(request_id, arguments))
            else:
                reply(request_id, error={"code": -32601, "message": "Method not found."})
    finally:
        transport.close()
        if active and not active[1].done():
            if not active[1].cancelling():
                active[1].cancel()
            try:
                await active[1]
            except (asyncio.CancelledError, BrokenPipeError):
                pass


def main():
    ensure_python_version()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Check local runtime discovery without starting it.")
    args = parser.parse_args()
    if os.name != "posix":
        parser.exit(1, "Computer Use requires macOS and the ChatGPT desktop app.\n")
    if args.check:
        try:
            native_launch()
        except BridgeError as error:
            parser.exit(1, f"{error}\n")
        print(f"Codex Computer Use runtime found (Python {python_version_string()}).")
        allowed = allowed_apps()
        if allowed:
            print(f"Allowed apps (COMPUTER_USE_ALLOWED_APPS): {', '.join(allowed.values())}")
        else:
            print(
                "COMPUTER_USE_ALLOWED_APPS is empty; set a comma-separated list of app names "
                "(for example, Calculator) before calling computer_use."
            )
    else:
        asyncio.run(serve())


if __name__ == "__main__":
    main()
