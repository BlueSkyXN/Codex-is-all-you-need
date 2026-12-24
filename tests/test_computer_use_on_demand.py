import asyncio
from contextlib import nullcontext, redirect_stderr
import importlib.util
from io import StringIO
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import AsyncMock, patch

ROOT = Path(__file__).resolve().parents[1]
PLUGIN = ROOT / "plugins/computer-use-on-demand"
BRIDGE = PLUGIN / "bridge.py"
SPEC = importlib.util.spec_from_file_location("computer_use_bridge", BRIDGE)
bridge = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(bridge)

BACKEND = r"""
import json
from pathlib import Path
import subprocess
import sys

trace = Path(sys.argv[1])
mode = sys.argv[2]
turn = None

def log(event):
    with trace.open("a") as stream:
        stream.write(event + "\n")

def send(message):
    print(json.dumps({"jsonrpc": "2.0", **message}), flush=True)

def respond(message, result):
    send({"id": message["id"], "result": result})

for line in sys.stdin:
    msg = json.loads(line)
    if msg.get("id") == "consent":
        log(msg["result"]["action"])
        respond(bind, {"isError": msg["result"]["action"] != "accept", "content": []})
    elif msg.get("method") == "initialize":
        log("initialize")
        respond(msg, {"protocolVersion": "2025-06-18", "capabilities": {"tools": {}}})
    elif msg.get("method") == "tools/call":
        params = msg["params"]
        if params["name"] == "turn_ended":
            assert turn == params["_meta"]["x-codex-turn-metadata"]
            assert turn["turn_id"] == params["arguments"]["turn_id"]
            log(params["arguments"]["hook_event_name"])
            if mode == "worker":
                child = subprocess.Popen(
                    [sys.executable, "-c", '''
import os, signal, sys
from pathlib import Path
def stop(*_):
    with Path(sys.argv[1]).open("a") as stream:
        stream.write("worker-exit\\n")
    sys.exit(0)
signal.signal(signal.SIGTERM, stop)
signal.alarm(15)
print(os.getpid(), flush=True)
signal.pause()
''', str(trace)],
                    stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                    stderr=subprocess.DEVNULL, text=True,
                )
                log("worker:" + child.stdout.readline().strip())
                child.stdout.close()
            respond(msg, {"isError": mode == "cleanup-error", "content": []})
        elif "cua.getApp" in params["arguments"]["code"]:
            log("bind")
            bind = msg
            turn = params["_meta"]["x-codex-turn-metadata"]
            app = "Notes" if mode == "wrong-app" else "Calculator"
            send({"id": "consent", "method": "elicitation/create",
                  "params": {"message": f'Allow Computer Use to use "{app}"?',
                             "requestedSchema": {"type": "object", "properties": {}}}})
        else:
            assert turn == params["_meta"]["x-codex-turn-metadata"]
            log("action")
            if mode != "cancel":
                respond(msg, {"isError": mode == "error",
                              "content": [{"type": "text", "text": "Calculator output"}]})
log("exit")
"""

REQUEST = {"app": "Calculator", "actions": [{"kind": "observe"}]}


class PackageTests(unittest.TestCase):
    def test_marketplace_entry_resolves_to_manifest_and_skill(self):
        catalog = json.loads((ROOT / ".agents/plugins/marketplace.json").read_bytes())
        entries = [item for item in catalog["plugins"] if item["name"] == bridge.NAME]
        self.assertEqual(len(entries), 1)
        self.assertEqual((ROOT / entries[0]["source"]["path"]).resolve(), PLUGIN)
        manifest = json.loads((PLUGIN / ".codex-plugin/plugin.json").read_bytes())
        self.assertEqual(manifest["name"], bridge.NAME)
        self.assertEqual(manifest["version"], bridge.VERSION)
        self.assertTrue((PLUGIN / manifest["skills"] / bridge.NAME / "SKILL.md").is_file())

    def test_idle_stdio_discovers_tool_without_native_runtime(self):
        requests = [
            {"id": 1, "method": "initialize", "params": {"protocolVersion": "2025-11-25"}},
            {"id": 2, "method": "tools/list"},
            {"id": 3, "method": "ping"},
        ]
        guard = """
import asyncio
import runpy
import sys

def forbidden(*args, **kwargs):
    raise SystemExit("Idle MCP discovery started a child process")

asyncio.create_subprocess_exec = forbidden
runpy.run_path(sys.argv.pop(1), run_name="__main__")
"""
        result = subprocess.run(
            [sys.executable, "-c", guard, str(BRIDGE)],
            input=b"".join(bridge.encode(request) for request in requests),
            capture_output=True, check=True, timeout=8,
        )
        self.assertEqual(result.stderr, b"")
        initial, discovery, ping = (json.loads(line)["result"] for line in result.stdout.splitlines())
        self.assertEqual(initial["protocolVersion"], "2025-11-25")
        self.assertEqual(discovery["tools"][0]["name"], "computer_use")
        self.assertEqual(ping, {})


class RuntimeLifecycleTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.trace = Path(directory.name) / "events"
        allowlist = patch.dict(os.environ, {"COMPUTER_USE_ALLOWED_APPS": "Calculator"})
        allowlist.start()
        self.addCleanup(allowlist.stop)

    def launch(self, mode):
        return lambda: ([sys.executable, "-c", BACKEND, str(self.trace), mode], os.environ.copy())

    def events(self):
        return self.trace.read_text().splitlines() if self.trace.exists() else []

    async def test_allowed_operation_closes_runtime_before_reply(self):
        result = await bridge.operate(REQUEST, self.launch("ok"), nullcontext)
        self.assertEqual(result["content"][0]["text"], "Calculator output")
        self.assertEqual(self.events(), ["initialize", "bind", "accept", "action", "Stop", "exit"])

    async def test_tool_error_sends_interrupt_and_closes_runtime(self):
        result = await bridge.operate(REQUEST, self.launch("error"), nullcontext)
        self.assertTrue(result["isError"])
        self.assertEqual(self.events(), ["initialize", "bind", "accept", "action", "Interrupt", "exit"])

    async def test_call_cleans_up_worker_after_launcher_exits(self):
        try:
            await bridge.operate(REQUEST, self.launch("worker"), nullcontext)
            self.assertIn("worker-exit", self.events())
        finally:
            for event in self.events():
                if event.startswith("worker:") and "worker-exit" not in self.events():
                    try:
                        os.kill(int(event.removeprefix("worker:")), signal.SIGTERM)
                    except ProcessLookupError:
                        pass

    async def test_unconfirmed_cleanup_reports_error_after_successful_actions(self):
        with redirect_stderr(StringIO()) as diagnostic:
            result = await bridge.operate(REQUEST, self.launch("cleanup-error"), nullcontext)
        self.assertIn("cleanup RPC failed", diagnostic.getvalue())
        self.assertTrue(result["isError"])
        self.assertIn("Calculator output", result["content"][0]["text"])
        self.assertIn("cleanup", result["content"][-1]["text"])
        self.assertEqual(self.events()[-2:], ["Stop", "exit"])

    async def test_unexpected_consent_prompt_is_declined(self):
        result = await bridge.operate(REQUEST, self.launch("wrong-app"), nullcontext)
        self.assertTrue(result["isError"])
        self.assertEqual(self.events(), ["initialize", "bind", "decline", "Interrupt", "exit"])

    async def test_app_allowlist_does_not_approve_url_or_data_requests(self):
        runtime = bridge.NativeRuntime(None, "Calculator")
        runtime.write = AsyncMock()
        for fields in (
            {"mode": "url"},
            {"requestedSchema": {"type": "object", "properties": {"name": {"type": "string"}}}},
        ):
            with self.subTest(fields=fields):
                runtime.write.reset_mock()
                await runtime.answer({"id": 1, "method": "elicitation/create", "params": {
                    "message": 'Allow Computer Use to use "Calculator"?', **fields,
                }})
                runtime.write.assert_awaited_once_with({"id": 1, "result": {"action": "decline"}})

    async def test_cancellation_sends_interrupt_and_closes_runtime(self):
        operation = asyncio.create_task(bridge.operate(REQUEST, self.launch("cancel"), nullcontext))
        try:
            for _ in range(100):
                if "action" in self.events():
                    break
                await asyncio.sleep(0.02)
            self.assertIn("action", self.events())
        finally:
            operation.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await operation
        self.assertEqual(self.events(), ["initialize", "bind", "accept", "action", "Interrupt", "exit"])

    async def test_timeout_sends_interrupt_and_closes_runtime(self):
        with patch.object(bridge, "CALL_TIMEOUT", 1), self.assertRaises(TimeoutError):
            await bridge.operate(REQUEST, self.launch("cancel"), nullcontext)
        self.assertEqual(self.events()[-3:], ["action", "Interrupt", "exit"])

    async def test_rejected_app_and_action_never_start_native_runtime(self):
        for rejected in (
            {"app": "Notes", "actions": [{"kind": "observe"}]},
            {"app": "Calculator", "actions": [{"kind": "javascript", "code": "bad"}]},
        ):
            with self.assertRaises(bridge.BridgeError):
                await bridge.operate(rejected, self.launch("ok"), nullcontext)
        self.assertFalse(self.trace.exists())
