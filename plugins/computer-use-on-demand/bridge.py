#!/usr/bin/env python3
"""Serve bounded macOS Computer Use operations over MCP stdio."""

from __future__ import annotations

import argparse
import asyncio
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import signal
import stat
import sys
import tempfile
from uuid import uuid4

NAME = "computer-use-on-demand"
VERSION = "0.1.0"
PROTOCOL = "2025-06-18"
PROTOCOLS = {"2024-11-05", "2025-03-26", PROTOCOL, "2025-11-25"}
FRAME_LIMIT = 32 * 1024 * 1024
CALL_TIMEOUT = 45
APP_PROMPT = re.compile(r'Allow Computer Use to use "([^"]+)"\?')
SIMPLE_ACTIONS = {
    "observe": "nodeRepl.write(await app.getAXState({emit: false, disableDiffing: true}));",
    "screenshot": "await app.getScreenshot();",
}
TOOL = {
    "name": "computer_use",
    "description": (
        "Perform a short batch of actions on an allowlisted macOS app. "
        "Observe returns an accessibility tree. For a coordinate click, use a recent screenshot "
        "of the same window. Request observe or screenshot after actions to verify the result."
    ),
    "inputSchema": {
        "type": "object",
        "additionalProperties": False,
        "required": ["app", "actions"],
        "properties": {
            "app": {"type": "string", "minLength": 1},
            "actions": {
                "type": "array",
                "minItems": 1,
                "maxItems": 12,
                "items": {
                    "type": "object",
                    "required": ["kind"],
                    "additionalProperties": False,
                    "properties": {
                        "kind": {"type": "string", "enum": ["observe", "screenshot", "click", "type_text", "press_key"]},
                        "target": {
                            "description": "An accessibility element index or [x, y] for click.",
                            "oneOf": [
                                {"type": "integer", "minimum": 0},
                                {"type": "array", "minItems": 2, "maxItems": 2,
                                 "items": {"type": "integer", "minimum": 0}},
                            ],
                        },
                        "text": {"type": "string", "maxLength": 4000},
                        "key": {"type": "string", "minLength": 1, "maxLength": 100},
                    },
                },
            },
        },
    },
}


class BridgeError(Exception):
    """An error suitable for an MCP tool result."""


def encode(message):
    return (json.dumps(message, ensure_ascii=True, separators=(",", ":")) + "\n").encode()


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

    env = {**os.environ, **runtime_env, "CUA_REPL_ENABLED_SURFACES": "computer"}
    return [str(loader), str(shim), str(program), *args], env


def action_code(action):
    kind = action.get("kind") if isinstance(action, dict) else None
    if isinstance(kind, str) and kind in SIMPLE_ACTIONS and set(action) == {"kind"}:
        return SIMPLE_ACTIONS[kind]
    if kind == "click" and set(action) == {"kind", "target"}:
        target = action["target"]
        if type(target) is int and target >= 0:
            return f"await app.click({target});"
        if isinstance(target, list) and len(target) == 2 and all(
            type(value) is int and value >= 0 for value in target
        ):
            return f"await app.getScreenshot({{emit: false}});\nawait app.click({json.dumps(target)});"
    if kind == "type_text" and set(action) == {"kind", "text"}:
        text = action["text"]
        if isinstance(text, str) and len(text) <= 4000:
            return f"await app.typeText({json.dumps(text)});"
    if kind == "press_key" and set(action) == {"kind", "key"}:
        key = action["key"]
        if isinstance(key, str) and 1 <= len(key) <= 100:
            return f"await app.pressKey({json.dumps(key)});"
    raise BridgeError("Invalid action. Check the operation's arguments in the tool schema.")


@contextmanager
def desktop_lock():
    import fcntl

    path = Path(tempfile.gettempdir()) / f"{NAME}-{os.getuid()}.lock"
    fd = os.open(path, os.O_CREAT | os.O_NOFOLLOW | os.O_CLOEXEC | os.O_RDWR, 0o600)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid():
            raise BridgeError("The local Computer Use lock is unavailable.")
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise BridgeError("Another Computer Use call is active. Retry after it returns.") from error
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

    async def write(self, message):
        self.process.stdin.write(encode({"jsonrpc": "2.0", **message}))
        await self.process.stdin.drain()

    async def request(self, method, params):
        self.request_id += 1
        request_id = self.request_id
        await self.write({"id": request_id, "method": method, "params": params})
        while line := await self.process.stdout.readline():
            try:
                message = json.loads(line)
            except ValueError as error:
                raise BridgeError("Codex Computer Use sent an invalid protocol response.") from error
            if not isinstance(message, dict):
                raise BridgeError("Codex Computer Use sent an invalid protocol response.")
            if "method" in message and "id" in message:
                await self.answer(message)
            elif message.get("id") == request_id:
                if "error" in message or not isinstance(message.get("result"), dict):
                    raise BridgeError(f"Codex Computer Use rejected {method}.")
                return message["result"]
        raise BridgeError("Codex Computer Use exited before returning a result.")

    def is_app_consent(self, params):
        if not isinstance(params, dict) or params.get("mode", "form") != "form" or "url" in params:
            return False
        schema = params.get("requestedSchema", {})
        if not isinstance(schema, dict) or schema.get("type", "object") != "object":
            return False
        if schema.keys() - {"$schema", "type", "properties", "required", "additionalProperties"}:
            return False
        if schema.get("properties", {}) != {} or schema.get("required", []) != []:
            return False
        prompt = params.get("message")
        match = APP_PROMPT.fullmatch(prompt) if isinstance(prompt, str) else None
        return match is not None and match[1].casefold() == self.app.casefold()

    async def answer(self, message):
        if message["method"] == "elicitation/create":
            result = {"action": "decline"}
            if self.is_app_consent(message.get("params")):
                result = {"action": "accept", "content": {}}
            await self.write({"id": message["id"], "result": result})
        elif message["method"] == "ping":
            await self.write({"id": message["id"], "result": {}})
        else:
            await self.write({"id": message["id"], "error": {"code": -32601, "message": "Unsupported request."}})

    async def invoke(self, name, arguments):
        return await self.request("tools/call", {
            "name": name,
            "arguments": arguments,
            "_meta": {"x-codex-turn-metadata": self.turn},
        })

    async def run(self, code):
        await self.request("initialize", {
            "protocolVersion": PROTOCOL,
            "capabilities": {"elicitation": {"form": {}}},
            "clientInfo": {"name": NAME, "version": VERSION},
        })
        await self.write({"method": "notifications/initialized"})
        self.used = True
        bound = await self.invoke("js", {
            "code": f"let app = await cua.getApp({json.dumps(self.app)});",
            "title": "Open allowed Mac app",
            "timeout_ms": 20000,
        })
        if bound.get("isError"):
            return bound
        result = await self.invoke("js", {
            "code": code + '\nnodeRepl.write("Computer Use actions finished.");',
            "title": "Operate allowed Mac app",
            "timeout_ms": 30000,
        })
        return result

    async def close(self, event):
        cleaned = not self.used
        try:
            if self.used and self.process.returncode is None:
                result = await asyncio.wait_for(self.invoke("turn_ended", {
                    "hook_event_name": event, **self.turn,
                }), timeout=2)
                cleaned = not result.get("isError")
                if not cleaned:
                    raise BridgeError("The runtime rejected turn_ended.")
        except (BridgeError, OSError, TimeoutError, ValueError):
            print("Computer Use cleanup RPC failed; closing the runtime process.", file=sys.stderr)
        finally:
            stopped = await self.stop_process_group()
        return cleaned and stopped

    async def stop_process_group(self):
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
    app = arguments.get("app")
    allowed = {
        name.strip().casefold(): name.strip()
        for name in os.environ.get("COMPUTER_USE_ALLOWED_APPS", "").split(",")
        if name.strip()
    }
    if not isinstance(app, str) or app.strip().casefold() not in allowed:
        raise BridgeError("The app must be listed in COMPUTER_USE_ALLOWED_APPS.")
    actions = arguments.get("actions")
    if set(arguments) != {"app", "actions"} or not isinstance(actions, list) or not 1 <= len(actions) <= 12:
        raise BridgeError("Provide 1 to 12 Computer Use actions.")
    code = "\n".join(action_code(action) for action in actions)

    with lock():
        command, env = launch()
        process = await asyncio.create_subprocess_exec(
            *command, env=env, start_new_session=True, limit=FRAME_LIMIT,
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        runtime = NativeRuntime(process, allowed[app.strip().casefold()])
        event = "Interrupt"
        result = None
        try:
            result = await asyncio.wait_for(runtime.run(code), timeout=CALL_TIMEOUT)
            if not result.get("isError"):
                event = "Stop"
            return result
        finally:
            cleanup = asyncio.create_task(runtime.close(event))
            try:
                cleaned = await asyncio.shield(cleanup)
            except asyncio.CancelledError:
                await cleanup
                raise
            if result is not None and not cleaned:
                result["isError"] = True
                result.setdefault("content", []).append({
                    "type": "text",
                    "text": (
                        "Could not confirm Computer Use cleanup. Check the desktop indicator "
                        "and the app before retrying. Actions may already have taken effect."
                    ),
                })


def reply(request_id, *, result=None, error=None):
    message = {"jsonrpc": "2.0", "id": request_id}
    message.update({"result": result} if error is None else {"error": error})
    sys.stdout.buffer.write(encode(message))
    sys.stdout.buffer.flush()


def tool_error(message):
    return {"isError": True, "content": [{"type": "text", "text": message}]}


async def complete(request_id, arguments):
    try:
        result = await operate(arguments)
    except BridgeError as error:
        result = tool_error(str(error))
    except TimeoutError:
        result = tool_error("Computer Use timed out. Inspect the app before retrying any actions.")
    except (OSError, ValueError):
        result = tool_error("The Computer Use runtime could not complete the request.")
    reply(request_id, result=result)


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
            params = message.get("params", {})
            if not isinstance(params, dict):
                if "id" in message:
                    reply(request_id, error={"code": -32602, "message": "Expected an object for params."})
                continue
            if method == "notifications/cancelled" and active and params.get("requestId") == active[0]:
                if not active[1].cancelling():
                    active[1].cancel()
            if "id" not in message:
                continue
            if method == "initialize":
                requested = params.get("protocolVersion")
                version = requested if isinstance(requested, str) and requested in PROTOCOLS else PROTOCOL
                reply(request_id, result={
                    "protocolVersion": version, "capabilities": {"tools": {}},
                    "serverInfo": {"name": NAME, "version": VERSION},
                })
            elif method == "tools/list":
                reply(request_id, result={"tools": [TOOL]})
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
            except asyncio.CancelledError:
                pass


def main():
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
        print("Codex Computer Use runtime found.")
    else:
        asyncio.run(serve())


if __name__ == "__main__":
    main()
