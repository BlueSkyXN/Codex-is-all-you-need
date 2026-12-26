"""Unit and contract tests for the Computer Use On Demand plugin."""

from __future__ import annotations

import asyncio
from contextlib import nullcontext, redirect_stderr, redirect_stdout
import importlib.util
from io import StringIO
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import AsyncMock, patch

ROOT = Path(__file__).resolve().parents[1]
PLUGIN = ROOT / "plugins" / "computer-use-on-demand"
BRIDGE = PLUGIN / "bridge.py"
NATIVE_SHIM = PLUGIN / "native.mjs"
SKILL_DIR = PLUGIN / "skills" / "computer-use-on-demand"
CODEX_MARKETPLACE = ROOT / ".agents" / "plugins" / "marketplace.json"
CLAUDE_MARKETPLACE = ROOT / ".claude-plugin" / "marketplace.json"


def _load_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


bridge = _load_module("computer_use_bridge", BRIDGE)
surface = _load_module(
    "check_codex_next_surface_for_computer_use",
    ROOT / "scripts" / "check_codex_next_surface.py",
)
skill_metadata = _load_module(
    "check_skill_metadata_for_computer_use",
    ROOT / "scripts" / "check_skill_metadata.py",
)

LOCAL_PATH_RE = re.compile(r"/Users/|/Volumes/|/home/[a-z]")
LINK_RE = re.compile(r"\]\(([^)#\s<>]+)(?:#[^)]*)?\)")
HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")
NODE_BIN = shutil.which("node")

BACKEND = r"""
import json
from pathlib import Path
import subprocess
import sys

trace = Path(sys.argv[1])
mode = sys.argv[2]
turn = None
bind = None

def log(event):
    with trace.open("a", encoding="utf-8") as stream:
        stream.write(event + "\n")

def send(message):
    print(json.dumps({"jsonrpc": "2.0", **message}), flush=True)

def respond(message, result):
    reply = {"id": message["id"], "result": result}
    if mode == "bool-init" and message["id"] == 1:
        reply["id"] = True
    if mode == "wrong-version-bind" and message["id"] == 2:
        reply["jsonrpc"] = "1.0"
    if mode == "wrong-id-bind" and message["id"] == 2:
        reply["id"] = 42
    if mode == "float-action" and message["id"] == 3:
        reply["id"] = 3.0
    send(reply)

for line in sys.stdin:
    msg = json.loads(line)
    if msg.get("id") == "consent":
        log(msg["result"]["action"])
        respond(bind, {} if mode == "invalid-bind" else {"isError": msg["result"]["action"] != "accept", "content": []})
    elif msg.get("id") == "late-consent":
        log("late-" + msg["result"]["action"])
        respond(pending_turn_ended, {"isError": False, "content": []})
    elif msg.get("method") == "notifications/cancelled":
        req_id = msg.get("params", {}).get("requestId")
        log(f"cancelled:{req_id}")
        if mode == "cancel":
            send({"id": req_id, "error": {"code": -32800, "message": "Cancelled"}})
    elif msg.get("method") == "initialize":
        log("initialize")
        respond(msg, {} if mode == "invalid-init" else {"protocolVersion": "2025-06-18", "capabilities": {"tools": {}}})
    elif msg.get("method") == "tools/call":
        params = msg["params"]
        if params["name"] == "turn_ended":
            assert turn == params["_meta"]["x-codex-turn-metadata"]
            assert turn["turn_id"] == params["arguments"]["turn_id"]
            log(params["arguments"]["hook_event_name"])
            if mode == "invalid-end":
                respond(msg, {})
                continue
            if mode == "worker":
                child = subprocess.Popen(
                    [sys.executable, "-c", '''
import os, signal, sys
from pathlib import Path
def stop(*_):
    with Path(sys.argv[1]).open("a", encoding="utf-8") as stream:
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
            if mode == "late-consent":
                pending_turn_ended = msg
                send({
                    "id": "late-consent",
                    "method": "elicitation/create",
                    "params": {
                        "message": 'Allow Computer Use to use "Calculator"?',
                        "requestedSchema": {"type": "object", "properties": {}},
                    },
                })
                continue
            respond(
                msg,
                {
                    "isError": mode in {
                        "cleanup-error",
                        "cleanup-error-bad-content",
                        "timeout-cleanup-error",
                    },
                    "content": [],
                },
            )
        elif "cua.getApp" in params["arguments"]["code"]:
            log("bind")
            bind = msg
            turn = params["_meta"]["x-codex-turn-metadata"]
            app = "Notes" if mode == "wrong-app" else "Calculator"
            send({
                "id": "consent",
                "method": "elicitation/create",
                "params": {
                    "message": f'Allow Computer Use to use "{app}"?',
                    "requestedSchema": {"type": "object", "properties": {}},
                },
            })
        else:
            assert turn == params["_meta"]["x-codex-turn-metadata"]
            log(f"action:{msg['id']}")
            log("action")
            if mode == "crash-stderr":
                sys.stderr.write("PREFIX_DROP " + ("A" * 6000) + " TAIL_MARKER_12345\n")
                sys.stderr.flush()
                sys.exit(2)
            if mode == "ok-stderr":
                sys.stderr.write("HARMLESS_RUNTIME_STDERR_LINE\n")
                sys.stderr.flush()
            if mode == "invalid-action":
                respond(msg, {})
            elif mode == "empty-action":
                respond(msg, {"content": []})
            elif mode == "invalid-block":
                respond(msg, {"content": [{}]})
            elif mode == "invalid-flag":
                respond(msg, {"content": [], "isError": 0})
            elif mode == "cleanup-error-bad-content":
                respond(msg, {"isError": False, "content": "malformed-not-a-list"})
            elif mode not in {"cancel", "late-consent", "timeout-cleanup-error"}:
                # Emulate the JS batch's final write without running any app code.
                last = params["arguments"]["code"].splitlines()[-1]
                marker = json.loads(last.removeprefix("nodeRepl.write(").removesuffix(");"))
                output = {"type": "text", "text": "Calculator output"}
                finished = {"type": "text", "text": marker}
                image = {"type": "image", "mimeType": "image/png", "data": "YQ=="}
                content = {
                    "blank-action": [{"type": "text", "text": ""}],
                    "partial-action": [output],
                    "image-only": [image],
                    "stale-marker": [{"type": "text", "text": "Computer Use actions finished."}],
                    "joined-action": [{"type": "text", "text": output["text"] + marker}, image],
                    "click-only": [finished],
                    "error": [output],
                }.get(mode, [output, finished])
                respond(msg, {"isError": mode == "error", "content": content})
log("exit")
"""

REQUEST = {"app": "Calculator", "actions": [{"kind": "observe"}]}


def _parse_openai_yaml(path: Path) -> dict[str, dict[str, object]]:
    """Parse the strict two-level YAML sidecar format used by standalone plugins."""
    data: dict[str, dict[str, object]] = {}
    section: str | None = None
    for line_no, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        assert "\t" not in raw, f"{path}:{line_no}: tabs not allowed"
        indent = len(raw) - len(raw.lstrip(" "))
        stripped = raw.strip()
        if indent == 0:
            assert stripped.endswith(":") and stripped.count(":") == 1, f"{path}:{line_no}: bad section"
            section = stripped[:-1]
            assert section not in data, f"{path}:{line_no}: duplicate section {section}"
            data[section] = {}
        else:
            assert indent == 2 and section is not None, f"{path}:{line_no}: bad indentation"
            assert ":" in stripped, f"{path}:{line_no}: bad key/value"
            key, value = stripped.split(":", 1)
            key = key.strip()
            value = value.strip()
            assert key not in data[section], f"{path}:{line_no}: duplicate key {key}"
            if value in {"true", "false"}:
                data[section][key] = value == "true"
            else:
                assert len(value) >= 2 and value[0] == '"' and value[-1] == '"', (
                    f"{path}:{line_no}: expected double-quoted string for {key}"
                )
                data[section][key] = value[1:-1]
    return data


def _write_fake_executable(path: Path, *, executable: bool = True) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
    path.chmod(0o755 if executable else 0o644)
    return path


class PackageManifestTests(unittest.TestCase):
    def test_marketplaces_resolve_to_plugin(self):
        codex_catalog = json.loads(CODEX_MARKETPLACE.read_text(encoding="utf-8"))
        claude_catalog = json.loads(CLAUDE_MARKETPLACE.read_text(encoding="utf-8"))

        codex_entries = [item for item in codex_catalog["plugins"] if item["name"] == bridge.NAME]
        claude_entries = [item for item in claude_catalog["plugins"] if item["name"] == bridge.NAME]

        self.assertEqual(len(codex_entries), 1)
        self.assertEqual(len(claude_entries), 1)

        self.assertEqual(codex_entries[0]["source"]["path"], "./plugins/computer-use-on-demand")
        self.assertEqual((ROOT / codex_entries[0]["source"]["path"]).resolve(), PLUGIN.resolve())
        self.assertEqual(codex_entries[0]["policy"]["installation"], "AVAILABLE")

        self.assertEqual(claude_entries[0]["source"], "./plugins/computer-use-on-demand")
        self.assertEqual((ROOT / claude_entries[0]["source"]).resolve(), PLUGIN.resolve())
        self.assertEqual(claude_entries[0]["description"], codex_entries[0]["description"])

    def test_codex_and_claude_plugin_manifests_are_complete_and_aligned(self):
        self.assertEqual(bridge.VERSION, "0.2.0")

        codex_path = PLUGIN / ".codex-plugin" / "plugin.json"
        claude_path = PLUGIN / ".claude-plugin" / "plugin.json"
        self.assertTrue(codex_path.is_file())
        self.assertTrue(claude_path.is_file())

        codex = json.loads(codex_path.read_text(encoding="utf-8"))
        claude = json.loads(claude_path.read_text(encoding="utf-8"))

        self.assertEqual(codex["name"], bridge.NAME)
        self.assertEqual(codex["version"], bridge.VERSION)
        self.assertEqual(codex["license"], "GPL-3.0-only")
        self.assertEqual(codex["skills"], "./skills/")
        self.assertTrue(isinstance(codex.get("homepage"), str) and codex["homepage"].startswith("https://"))
        self.assertTrue(isinstance(codex.get("keywords"), list) and len(codex["keywords"]) > 0)
        self.assertTrue(all(isinstance(k, str) and k for k in codex["keywords"]))

        interface = codex.get("interface")
        self.assertIsInstance(interface, dict)
        for key in (
            "displayName",
            "shortDescription",
            "longDescription",
            "developerName",
            "category",
            "websiteURL",
        ):
            self.assertIsInstance(interface.get(key), str, key)
            self.assertTrue(interface[key].strip(), key)
        self.assertRegex(interface.get("brandColor", ""), HEX_COLOR_RE)
        self.assertIsInstance(interface.get("capabilities"), list)
        self.assertTrue(interface["capabilities"])
        self.assertIsInstance(interface.get("defaultPrompt"), list)
        self.assertTrue(interface["defaultPrompt"])
        self.assertTrue(all(isinstance(p, str) and p.strip() for p in interface["defaultPrompt"]))

        self.assertEqual(claude["name"], bridge.NAME)
        self.assertEqual(claude["version"], bridge.VERSION)
        self.assertNotIn("interface", claude)
        for key, value in claude.items():
            self.assertEqual(codex[key], value, f"manifest mismatch on {key}")

    def test_skill_markdown_and_openai_sidecar_are_valid(self):
        skill_file = SKILL_DIR / "SKILL.md"
        sidecar_file = SKILL_DIR / "agents" / "openai.yaml"
        self.assertTrue(skill_file.is_file())
        self.assertTrue(sidecar_file.is_file())

        frontmatter, errors, text = surface.parse_frontmatter(skill_file)
        surface.check_spec_frontmatter(skill_file, frontmatter, errors)
        self.assertEqual(errors, [])
        self.assertEqual(frontmatter.get("name"), bridge.NAME)
        self.assertTrue(isinstance(frontmatter.get("description"), str) and frontmatter["description"].strip())
        self.assertLessEqual(len(text.splitlines()), surface.SPEC_BODY_LINE_BUDGET)

        meta = skill_metadata.read_metadata(text)
        self.assertEqual(meta.errors, ())
        self.assertEqual(meta.version, "0.2")
        self.assertIn('maintainer: "BlueSkyXN"', text)
        self.assertIn('updated_by: "BlueSkyXN"', text)

        # Relative links in SKILL.md must resolve inside the plugin package.
        for href in LINK_RE.findall(text):
            if "://" in href:
                continue
            target = (skill_file.parent / href).resolve()
            self.assertTrue(target.exists(), f"broken link in SKILL.md: {href}")
            self.assertTrue(target.is_relative_to(PLUGIN.resolve()), f"link escapes plugin: {href}")

        sidecar = _parse_openai_yaml(sidecar_file)
        self.assertEqual(set(sidecar), {"interface", "policy"})
        for key in ("display_name", "short_description", "default_prompt"):
            self.assertIsInstance(sidecar["interface"].get(key), str, key)
            self.assertTrue(str(sidecar["interface"][key]).strip(), key)
        self.assertIs(sidecar["policy"].get("allow_implicit_invocation"), True)

        # Ensure no machine-local paths leak into the published plugin files.
        for path in sorted(PLUGIN.rglob("*")):
            if not path.is_file() or path.name == ".DS_Store" or "__pycache__" in path.parts:
                continue
            content = path.read_text(encoding="utf-8")
            self.assertIsNone(LOCAL_PATH_RE.search(content), f"private path leaked in {path}")


class NativeLaunchTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.tmp = Path(directory.name)
        self.fake_home = self.tmp / "home"
        self.codex_home = self.tmp / "codex_home"
        self.resources = self.fake_home / "Applications" / "ChatGPT.app" / "Contents" / "Resources"
        self.cache = self.codex_home / "plugins" / "cache" / "openai-bundled" / "unified-computer-use"
        self.resources.mkdir(parents=True)
        self.cache.mkdir(parents=True)

    def _install_binaries(self, *, make_node=True, node_exec=True, program_exec=True):
        program = _write_fake_executable(self.resources / "node_repl", executable=program_exec)
        node = None
        if make_node:
            node = _write_fake_executable(self.resources / "node", executable=node_exec)
        return program, node

    def _write_manifest(self, version: str, payload: object) -> Path:
        manifest = self.cache / version / ".mcp.json"
        manifest.parent.mkdir(parents=True, exist_ok=True)
        if isinstance(payload, str):
            manifest.write_text(payload, encoding="utf-8")
        else:
            manifest.write_text(json.dumps(payload), encoding="utf-8")
        return manifest

    def _run_launch(self, *, platform="darwin", extra_env=None):
        env = {"HOME": str(self.fake_home), "CODEX_HOME": str(self.codex_home)}
        if extra_env:
            env.update(extra_env)
        with patch.object(sys, "platform", platform), patch.dict(os.environ, env, clear=True):
            return bridge.native_launch()

    def test_picks_highest_semantic_numeric_version_and_ignores_non_numeric_dirs(self):
        program, node = self._install_binaries()
        self._write_manifest("26.2", {
            "mcpServers": {"cua_repl": {"command": str(program), "env": {"TEST_VER": "26.2"}}},
        })
        self._write_manifest("26.10", {
            "mcpServers": {
                "cua_repl": {
                    "command": str(program),
                    "args": ["--require-browser-access"],
                    "env": {"TEST_VER": "26.10"},
                }
            },
        })
        # Non-numeric directories must be ignored even if they contain broken JSON.
        self._write_manifest("latest", "{invalid json")
        self._write_manifest("99.0-beta", "{invalid json")

        command, env = self._run_launch()
        self.assertEqual(command, [
            str(node.resolve()),
            str(NATIVE_SHIM.resolve()),
            str(program.resolve()),
            "--require-browser-access",
        ])
        self.assertEqual(env["TEST_VER"], "26.10")

    def test_forces_cua_repl_enabled_surfaces_to_computer(self):
        program, _ = self._install_binaries()
        self._write_manifest("26.1", {
            "mcpServers": {
                "cua_repl": {
                    "command": str(program),
                    "env": {"CUA_REPL_ENABLED_SURFACES": "browser,computer"},
                }
            },
        })
        _, env = self._run_launch(extra_env={"CUA_REPL_ENABLED_SURFACES": "browser"})
        self.assertEqual(env["CUA_REPL_ENABLED_SURFACES"], "computer")

    def test_rejects_non_macos_platform(self):
        program, _ = self._install_binaries()
        self._write_manifest("26.1", {"mcpServers": {"cua_repl": {"command": str(program)}}})
        for platform in ("linux", "win32"):
            with self.subTest(platform=platform):
                with self.assertRaisesRegex(bridge.BridgeError, "macOS"):
                    self._run_launch(platform=platform)

    def test_rejects_missing_manifests(self):
        self._install_binaries()
        # Only a non-numeric directory exists -> treated as no installed manifests.
        self._write_manifest("nightly", {"mcpServers": {}})
        with self.assertRaisesRegex(bridge.BridgeError, "Enable Computer Use"):
            self._run_launch()

    def test_rejects_missing_cua_repl_or_invalid_manifest_json(self):
        self._install_binaries()
        for payload in (
            "{not-json",
            {"mcpServers": {}},
            {"mcpServers": {"other": {"command": "/bin/true"}}},
        ):
            with self.subTest(payload=payload):
                self._write_manifest("26.1", payload)
                with self.assertRaisesRegex(bridge.BridgeError, "unsupported"):
                    self._run_launch()

    def test_rejects_command_outside_chatgpt_app_or_wrong_binary_name(self):
        self._install_binaries()
        outside_bin = _write_fake_executable(self.tmp / "outside" / "node_repl")
        _write_fake_executable(self.tmp / "outside" / "node")
        wrong_name = _write_fake_executable(self.resources / "other_repl")

        for candidate in (outside_bin, wrong_name):
            with self.subTest(candidate=candidate.name):
                self._write_manifest("26.1", {"mcpServers": {"cua_repl": {"command": str(candidate)}}})
                with self.assertRaisesRegex(bridge.BridgeError, "unsupported"):
                    self._run_launch()

    def test_rejects_symlink_escape_outside_chatgpt_app(self):
        outside_dir = self.tmp / "escape"
        outside_program = _write_fake_executable(outside_dir / "node_repl")
        _write_fake_executable(outside_dir / "node")
        _write_fake_executable(self.resources / "node")

        escaped_program = self.resources / "node_repl"
        escaped_program.symlink_to(outside_program)
        self._write_manifest("26.1", {"mcpServers": {"cua_repl": {"command": str(escaped_program)}}})
        with self.assertRaisesRegex(bridge.BridgeError, "unsupported"):
            self._run_launch()

    def test_rejects_node_symlink_escaping_program_directory(self):
        program = _write_fake_executable(self.resources / "node_repl")
        outside_node = _write_fake_executable(self.tmp / "outside_node" / "node")
        (self.resources / "node").symlink_to(outside_node)
        self._write_manifest("26.1", {"mcpServers": {"cua_repl": {"command": str(program)}}})
        with self.assertRaisesRegex(bridge.BridgeError, "unsupported"):
            self._run_launch()

    def test_rejects_disallowed_args_and_non_string_env(self):
        program, _ = self._install_binaries()
        bad_configs = (
            {"command": str(program), "args": ["--eval", "process.exit(0)"]},
            {"command": str(program), "args": "--require-browser-access"},
            {"command": str(program), "env": {"PORT": 8080}},
            {"command": str(program), "env": ["KEY=VAL"]},
        )
        for cfg in bad_configs:
            with self.subTest(cfg=cfg):
                self._write_manifest("26.1", {"mcpServers": {"cua_repl": cfg}})
                with self.assertRaisesRegex(bridge.BridgeError, "unsupported"):
                    self._run_launch()

    def test_rejects_missing_or_non_executable_binaries_and_missing_native_shim(self):
        # Missing node
        program, _ = self._install_binaries(make_node=False)
        self._write_manifest("26.1", {"mcpServers": {"cua_repl": {"command": str(program)}}})
        with self.assertRaisesRegex(bridge.BridgeError, "unsupported"):
            self._run_launch()

        # Non-executable node
        program, node = self._install_binaries(make_node=True, node_exec=False, program_exec=True)
        with self.assertRaisesRegex(bridge.BridgeError, "unsupported"):
            self._run_launch()

        # Non-executable node_repl
        node.chmod(0o755)
        program.chmod(0o644)
        with self.assertRaisesRegex(bridge.BridgeError, "unsupported"):
            self._run_launch()

        # Missing native.mjs next to bridge.py
        program.chmod(0o755)
        fake_bridge = self.tmp / "isolated" / "bridge.py"
        fake_bridge.parent.mkdir(parents=True)
        fake_bridge.write_text("# stub\n", encoding="utf-8")
        with patch.object(bridge, "__file__", str(fake_bridge)):
            with self.assertRaisesRegex(bridge.BridgeError, "unsupported"):
                self._run_launch()

    def test_verifies_sky_cua_service_path_when_declared(self):
        program, _ = self._install_binaries()
        existing_service = self.tmp / "Codex Computer Use.app"
        existing_service.mkdir()

        # Declared and exists -> passes and preserves value in env.
        self._write_manifest("26.1", {
            "mcpServers": {
                "cua_repl": {
                    "command": str(program),
                    "env": {"SKY_CUA_SERVICE_PATH": str(existing_service)},
                }
            },
        })
        _, env = self._run_launch()
        self.assertEqual(env["SKY_CUA_SERVICE_PATH"], str(existing_service))

        # Declared but missing or blank -> raises actionable BridgeError.
        for missing in (str(self.tmp / "DoesNotExist.app"), "", "   "):
            with self.subTest(service_path=missing):
                self._write_manifest("26.1", {
                    "mcpServers": {
                        "cua_repl": {
                            "command": str(program),
                            "env": {"SKY_CUA_SERVICE_PATH": missing},
                        }
                    },
                })
                with self.assertRaisesRegex(bridge.BridgeError, "SKY_CUA_SERVICE_PATH"):
                    self._run_launch()


class ActionCodeAndValidationTests(unittest.IsolatedAsyncioTestCase):
    def test_integer_valued_json_numbers_are_normalized(self):
        for action in (
            {"kind": "click", "target": 1, "click_count": 2},
            {"kind": "scroll", "target": [12, 32], "direction": "up"},
            {"kind": "wait", "ms": 250},
        ):
            with self.subTest(action=action):
                floats = json.loads(json.dumps(action), parse_int=float)
                self.assertEqual(bridge.action_code(floats), bridge.action_code(action))
        with self.assertRaisesRegex(bridge.BridgeError, "15000"):
            bridge.compile_actions([{"kind": "wait", "ms": 5000.0}] * 4)

    def test_discovery_allows_null_padding_but_requires_action_values(self):
        item = bridge.tool_definition()["inputSchema"]["properties"]["actions"]["items"]
        fields = item["properties"]
        variants = {v["properties"]["kind"]["const"]: v for v in item["anyOf"]}
        examples = {
            "observe": {}, "screenshot": {}, "click": {"target": 0},
            "scroll": {"target": [1, 2], "direction": "up"},
            "type_text": {"text": ""}, "press_key": {"key": "a"}, "wait": {"ms": 50},
        }
        for kind, inputs in examples.items():
            with self.subTest(kind=kind):
                variant = variants[kind]
                self.assertEqual(set(variant["required"]), {"kind", *inputs})
                action = {"kind": kind, **inputs}
                padded = {**dict.fromkeys(fields), **action}
                self.assertEqual(bridge.action_code(action), bridge.action_code(padded))
                for key, value in padded.items():
                    if value is None:
                        schema = fields[key]
                        if "anyOf" in schema:
                            self.assertIn({"type": "null"}, schema["anyOf"])
                        else:
                            self.assertIn("null", schema["type"])
                        if "enum" in schema:
                            self.assertIn(None, schema["enum"])
                for key in inputs:
                    self.assertEqual(variant["properties"][key], {"not": {"type": "null"}})
                    with self.assertRaises(bridge.BridgeError):
                        bridge.action_code({**action, key: None})

    def test_observe_and_screenshot_and_explicit_null_optional_fields(self):
        self.assertEqual(
            bridge.action_code({"kind": "observe"}),
            "nodeRepl.write(await app.getAXState({emit: false, disableDiffing: true}));",
        )
        self.assertEqual(bridge.action_code({"kind": "screenshot"}), "await app.getScreenshot();")
        # Explicit None on known optional fields is ignored.
        self.assertEqual(
            bridge.action_code({"kind": "observe", "target": None, "text": None, "ms": None}),
            "nodeRepl.write(await app.getAXState({emit: false, disableDiffing: true}));",
        )
        with self.assertRaisesRegex(bridge.BridgeError, "does not accept field"):
            bridge.action_code({"kind": "observe", "ms": 100})

    def test_click_valid_and_invalid_inputs(self):
        self.assertEqual(bridge.action_code({"kind": "click", "target": 0}), "await app.click(0);")
        self.assertEqual(bridge.action_code({"kind": "click", "target": 12}), "await app.click(12);")
        self.assertEqual(
            bridge.action_code({"kind": "click", "target": [10, 20]}),
            "await app.getScreenshot({emit: false});\nawait app.click([10, 20]);",
        )
        self.assertEqual(
            bridge.action_code({"kind": "click", "target": 3, "button": "right", "click_count": 2}),
            'await app.click(3, {"mouseButton": "right", "clickCount": 2});',
        )
        self.assertEqual(
            bridge.action_code({"kind": "click", "target": [5, 6], "button": "middle", "click_count": 3}),
            'await app.getScreenshot({emit: false});\n'
            'await app.click([5, 6], {"mouseButton": "middle", "clickCount": 3});',
        )

        bad_clicks = (
            {"kind": "click"},
            {"kind": "click", "target": True},
            {"kind": "click", "target": False},
            {"kind": "click", "target": -1},
            {"kind": "click", "target": 1.5},
            {"kind": "click", "target": "1"},
            {"kind": "click", "target": []},
            {"kind": "click", "target": [10]},
            {"kind": "click", "target": [10, 20, 30]},
            {"kind": "click", "target": [True, 10]},
            {"kind": "click", "target": [10, False]},
            {"kind": "click", "target": [-1, 10]},
            {"kind": "click", "target": [10, -1]},
            {"kind": "click", "target": [10.5, 20]},
            {"kind": "click", "target": 1, "button": "double"},
            {"kind": "click", "target": 1, "button": 1},
            {"kind": "click", "target": 1, "click_count": 0},
            {"kind": "click", "target": 1, "click_count": 4},
            {"kind": "click", "target": 1, "click_count": True},
            {"kind": "click", "target": 1, "click_count": 2.5},
            {"kind": "click", "target": 1, "text": "unexpected"},
        )
        for action in bad_clicks:
            with self.subTest(action=action):
                with self.assertRaises(bridge.BridgeError):
                    bridge.action_code(action)

    def test_scroll_valid_and_invalid_inputs(self):
        for direction in ("up", "down", "left", "right"):
            self.assertEqual(
                bridge.action_code({"kind": "scroll", "target": 4, "direction": direction}),
                f'await app.scroll(4, "{direction}");',
            )
        self.assertEqual(
            bridge.action_code({"kind": "scroll", "target": [50, 80], "direction": "down", "pages": 1.5}),
            'await app.getScreenshot({emit: false});\nawait app.scroll([50, 80], "down", 1.5);',
        )
        self.assertEqual(
            bridge.action_code({"kind": "scroll", "target": 0, "direction": "up", "pages": 0.1}),
            'await app.scroll(0, "up", 0.1);',
        )
        self.assertEqual(
            bridge.action_code({"kind": "scroll", "target": 0, "direction": "up", "pages": 20}),
            'await app.scroll(0, "up", 20);',
        )

        bad_scrolls = (
            {"kind": "scroll", "target": 1},
            {"kind": "scroll", "direction": "down"},
            {"kind": "scroll", "target": True, "direction": "down"},
            {"kind": "scroll", "target": [-1, 0], "direction": "down"},
            {"kind": "scroll", "target": 1, "direction": "diagonal"},
            {"kind": "scroll", "target": 1, "direction": "down", "pages": 0},
            {"kind": "scroll", "target": 1, "direction": "down", "pages": 0.05},
            {"kind": "scroll", "target": 1, "direction": "down", "pages": 20.1},
            {"kind": "scroll", "target": 1, "direction": "down", "pages": True},
            {"kind": "scroll", "target": 1, "direction": "down", "pages": float("nan")},
            {"kind": "scroll", "target": 1, "direction": "down", "pages": float("inf")},
            {"kind": "scroll", "target": 1, "direction": "down", "pages": "2"},
        )
        for action in bad_scrolls:
            with self.subTest(action=action):
                with self.assertRaises(bridge.BridgeError):
                    bridge.action_code(action)

    def test_type_text_and_press_key_valid_and_invalid_inputs(self):
        self.assertEqual(
            bridge.action_code({"kind": "type_text", "text": 'hello "world"'}),
            'await app.typeText("hello \\"world\\"");',
        )
        self.assertEqual(
            bridge.action_code({"kind": "type_text", "text": "x" * 4000}),
            f'await app.typeText("{"x" * 4000}");',
        )
        for bad_text in (
            {"kind": "type_text"},
            {"kind": "type_text", "text": "x" * 4001},
            {"kind": "type_text", "text": 123},
        ):
            with self.subTest(action=bad_text):
                with self.assertRaises(bridge.BridgeError):
                    bridge.action_code(bad_text)

        for key in ("a", "Return", "Tab", "Escape", "Up", "super+c", "KP_0", "k" * 100):
            self.assertEqual(
                bridge.action_code({"kind": "press_key", "key": key}),
                f"await app.pressKey({json.dumps(key)});",
            )
        for bad_key in (
            {"kind": "press_key"},
            {"kind": "press_key", "key": ""},
            {"kind": "press_key", "key": "k" * 101},
            {"kind": "press_key", "key": 13},
        ):
            with self.subTest(action=bad_key):
                with self.assertRaises(bridge.BridgeError):
                    bridge.action_code(bad_key)

    def test_wait_bounds_and_batch_total_cap(self):
        self.assertEqual(
            bridge.action_code({"kind": "wait", "ms": 50}),
            "await new Promise((resolve) => setTimeout(resolve, 50));",
        )
        self.assertEqual(
            bridge.action_code({"kind": "wait", "ms": 5000}),
            "await new Promise((resolve) => setTimeout(resolve, 5000));",
        )
        for bad_wait in (
            {"kind": "wait"},
            {"kind": "wait", "ms": 49},
            {"kind": "wait", "ms": 5001},
            {"kind": "wait", "ms": 0},
            {"kind": "wait", "ms": -50},
            {"kind": "wait", "ms": True},
            {"kind": "wait", "ms": False},
            {"kind": "wait", "ms": 100.5},
            {"kind": "wait", "ms": "100"},
        ):
            with self.subTest(action=bad_wait):
                with self.assertRaises(bridge.BridgeError):
                    bridge.action_code(bad_wait)

        # 3 * 5000 ms == 15000 ms is allowed; exceeding 15000 ms is rejected.
        compiled = bridge.compile_actions([{"kind": "wait", "ms": 5000}] * 3)
        self.assertEqual(len(compiled.splitlines()), 3)
        with self.assertRaisesRegex(bridge.BridgeError, "15000 ms"):
            bridge.compile_actions([{"kind": "wait", "ms": 5000}] * 3 + [{"kind": "wait", "ms": 50}])

    def test_unknown_keys_bad_shapes_and_batch_error_indexing(self):
        with self.assertRaisesRegex(bridge.BridgeError, "Unknown action field"):
            bridge.action_code({"kind": "observe", "bogus": 1})
        with self.assertRaisesRegex(bridge.BridgeError, "Unknown action field"):
            bridge.action_code({"kind": "observe", "bogus": None})
        with self.assertRaisesRegex(bridge.BridgeError, "must be an object"):
            bridge.action_code("observe")
        with self.assertRaisesRegex(bridge.BridgeError, "Action #1:"):
            bridge.compile_actions([{"kind": "observe"}, {"kind": "click", "target": -5}])

    async def test_operate_validates_top_level_arguments_and_allowlist_distinction(self):
        def forbidden_launch():
            raise AssertionError("launch should not be called on rejected inputs")

        # Empty allowlist produces a distinct message mentioning COMPUTER_USE_ALLOWED_APPS is empty.
        with patch.dict(os.environ, {"COMPUTER_USE_ALLOWED_APPS": " ,  "}, clear=False):
            with self.assertRaisesRegex(bridge.BridgeError, "COMPUTER_USE_ALLOWED_APPS is empty"):
                await bridge.operate(REQUEST, forbidden_launch, nullcontext)

        # Non-empty allowlist reports the rejected app name and lists allowed apps.
        with patch.dict(os.environ, {"COMPUTER_USE_ALLOWED_APPS": " Calculator , Notes "}, clear=False):
            with self.assertRaisesRegex(bridge.BridgeError, 'App "Safari" is not in COMPUTER_USE_ALLOWED_APPS'):
                await bridge.operate({"app": "Safari", "actions": [{"kind": "observe"}]}, forbidden_launch, nullcontext)
            with self.assertRaisesRegex(bridge.BridgeError, "Calculator, Notes"):
                await bridge.operate({"app": "Safari", "actions": [{"kind": "observe"}]}, forbidden_launch, nullcontext)

            for bad_args, pattern in (
                ("not-a-dict", "Provide app"),
                ({"app": "Calculator", "actions": [{"kind": "observe"}], "extra": True}, "Unexpected argument"),
                ({"app": "   ", "actions": [{"kind": "observe"}]}, "non-empty app name"),
                ({"app": "Calculator", "actions": []}, "1 to 12"),
                ({"app": "Calculator", "actions": [{"kind": "observe"}] * 13}, "1 to 12"),
                ({"app": "Calculator", "actions": "observe"}, "1 to 12"),
            ):
                with self.subTest(bad_args=bad_args):
                    with self.assertRaisesRegex(bridge.BridgeError, pattern):
                        await bridge.operate(bad_args, forbidden_launch, nullcontext)


class DesktopLockTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.tmp = Path(directory.name)

    def test_lock_acquires_and_releases_after_exit_or_exception(self):
        lock_file = self.tmp / "bridge.lock"
        with bridge.desktop_lock(lock_file):
            self.assertTrue(lock_file.is_file())
        # Re-acquiring immediately after normal exit succeeds.
        with self.assertRaises(RuntimeError):
            with bridge.desktop_lock(lock_file):
                raise RuntimeError("boom")
        # Re-acquiring immediately after exception succeeds.
        with bridge.desktop_lock(lock_file):
            pass

    def test_concurrent_lock_acquisition_raises_bridge_error(self):
        lock_file = self.tmp / "bridge.lock"
        with bridge.desktop_lock(lock_file):
            with self.assertRaisesRegex(bridge.BridgeError, "Another Computer Use call is active"):
                with bridge.desktop_lock(lock_file):
                    pass

    def test_default_lock_interoperates_with_legacy_temp_lock_in_both_orders(self):
        legacy = self.tmp / f"{bridge.NAME}-{os.getuid()}.lock"
        primary = self.tmp / "cache" / legacy.name
        primary.parent.mkdir()
        with (
            patch.object(bridge, "lock_path", return_value=primary),
            patch.object(tempfile, "gettempdir", return_value=str(self.tmp)),
        ):
            with bridge.desktop_lock(legacy):
                with self.assertRaisesRegex(bridge.BridgeError, "Another Computer Use call"):
                    with bridge.desktop_lock():
                        self.fail("new client entered during legacy call")
                # Failure on the second lock must release the first.
                with bridge.desktop_lock(primary):
                    pass
            with bridge.desktop_lock():
                for path in (legacy, primary):
                    with self.assertRaisesRegex(bridge.BridgeError, "Another Computer Use call"):
                        with bridge.desktop_lock(path):
                            self.fail("concurrent call entered")
            with bridge.desktop_lock(legacy):
                pass

    def test_default_lock_handles_two_names_for_one_directory(self):
        alias = self.tmp / "alias"
        alias.symlink_to(self.tmp, target_is_directory=True)
        with (
            patch.object(bridge, "lock_path", return_value=self.tmp / "bridge.lock"),
            patch.object(tempfile, "gettempdir", return_value=str(alias)),
            bridge.desktop_lock(),
        ):
            self.assertTrue((self.tmp / "bridge.lock").is_file())

    def test_symlink_at_lock_path_is_rejected_with_bridge_error(self):
        real_target = self.tmp / "real.lock"
        real_target.write_text("", encoding="utf-8")
        symlink_path = self.tmp / "link.lock"
        symlink_path.symlink_to(real_target)

        with self.assertRaisesRegex(bridge.BridgeError, "lock is unavailable"):
            with bridge.desktop_lock(symlink_path):
                pass

        missing_parent = self.tmp / "nonexistent-dir" / "bridge.lock"
        with self.assertRaisesRegex(bridge.BridgeError, "lock is unavailable"):
            with bridge.desktop_lock(missing_parent):
                pass

    def test_clients_with_distinct_home_and_temp_share_the_uid_lock(self):
        # Use a per-test name to avoid taking the real desktop lock.
        name = f"test-bridge-{self.tmp.name}"
        homes = [self.tmp / suffix for suffix in ("first", "second")]
        for home in homes:
            (home / "Library/Caches").mkdir(parents=True)
        probe = """
import sys
sys.path.insert(0, sys.argv[1])
import bridge
bridge.NAME = sys.argv[2]
try:
    with bridge.desktop_lock():
        print('acquired')
except bridge.BridgeError as error:
    print(error)
"""
        def other_client():
            return subprocess.check_output(
                [sys.executable, "-c", probe, str(PLUGIN), name], text=True, timeout=5,
                env={**os.environ, "HOME": str(homes[1]), "TMPDIR": str(homes[1])},
            ).strip()

        with (patch.object(bridge, "NAME", name), patch.dict(os.environ, HOME=str(homes[0])),
              patch.object(tempfile, "gettempdir", return_value=str(homes[0]))):
            path = bridge.lock_path()
            self.assertEqual(path, Path("/tmp") / f"{name}-{os.getuid()}.lock")
            self.addCleanup(path.unlink, missing_ok=True)
            with bridge.desktop_lock():
                self.assertIn("Another Computer Use call", other_client())
            self.assertEqual(other_client(), "acquired")


class RuntimeLifecycleTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.trace = Path(directory.name) / "events"
        allowlist = patch.dict(os.environ, {"COMPUTER_USE_ALLOWED_APPS": "Calculator"})
        allowlist.start()
        self.addCleanup(allowlist.stop)

    def launch(self, mode: str):
        return lambda: ([sys.executable, "-c", BACKEND, str(self.trace), mode], os.environ.copy())

    def events(self) -> list[str]:
        return self.trace.read_text(encoding="utf-8").splitlines() if self.trace.exists() else []

    def non_id_events(self) -> list[str]:
        return [e for e in self.events() if not e.startswith("action:")]

    async def test_allowed_operation_closes_runtime_before_reply(self):
        result = await bridge.operate(REQUEST, self.launch("ok"), nullcontext)
        self.assertEqual(result["content"][0]["text"], "Calculator output")
        self.assertEqual(result["content"][1]["text"], "Computer Use actions finished.")
        self.assertEqual(self.non_id_events(), ["initialize", "bind", "accept", "action", "Stop", "exit"])

    async def test_completion_recognizes_joined_text_with_image_and_click_only(self):
        click = {"kind": "click", "target": 3}
        batch = {**REQUEST, "actions": [{"kind": "observe"}, {"kind": "screenshot"}, click]}
        result = await bridge.operate(batch, self.launch("joined-action"), nullcontext)
        self.assertEqual(result["content"][0]["text"], "Calculator outputComputer Use actions finished.")
        self.assertEqual(result["content"][1]["type"], "image")
        result = await bridge.operate({**REQUEST, "actions": [click]}, self.launch("click-only"), nullcontext)
        self.assertEqual(result["content"], [{"type": "text", "text": "Computer Use actions finished."}])
        self.assertEqual(self.events().count("Stop"), 2)

    async def test_incomplete_batch_interrupts_even_with_observation_or_completion_text(self):
        batch = {**REQUEST, "actions": [{"kind": "observe"}, {"kind": "click", "target": 3}]}
        for mode in ("blank-action", "partial-action", "image-only", "stale-marker"):
            with self.subTest(mode=mode):
                self.trace.write_text("")
                with self.assertRaisesRegex(bridge.BridgeError, "Inspect the app before retrying"):
                    await bridge.operate(batch, self.launch(mode), nullcontext)
                self.assertEqual(self.non_id_events()[-3:], ["action", "Interrupt", "exit"])
                self.assertNotIn("Stop", self.events())

    async def test_invalid_rpc_response_stops_before_the_next_step(self):
        for mode in ("bool-init", "wrong-version-bind", "wrong-id-bind", "float-action"):
            with self.subTest(mode=mode), patch.object(bridge, "CALL_TIMEOUT", 2):
                self.trace.write_text("")
                with self.assertRaises(bridge.BridgeError):
                    await bridge.operate(REQUEST, self.launch(mode), nullcontext)
                events = self.non_id_events()
                self.assertNotIn("Stop", events)
                if mode == "bool-init":
                    self.assertEqual(events, ["initialize", "exit"])
                else:
                    self.assertEqual(events[-2:], ["Interrupt", "exit"])
                    self.assertEqual("action" in events, mode == "float-action")

    async def test_tool_error_sends_interrupt_and_closes_runtime(self):
        result = await bridge.operate(REQUEST, self.launch("error"), nullcontext)
        self.assertTrue(result["isError"])
        self.assertEqual(self.non_id_events(), ["initialize", "bind", "accept", "action", "Interrupt", "exit"])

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
        self.assertIn(bridge.CLEANUP_WARNING, result["content"][-1]["text"])
        self.assertEqual(self.non_id_events()[-2:], ["Stop", "exit"])

    async def test_invalid_runtime_results_do_not_advance_the_operation(self):
        for mode in ("invalid-init", "invalid-bind", "invalid-action", "empty-action",
                     "invalid-block", "invalid-flag", "cleanup-error-bad-content"):
            with self.subTest(mode=mode), redirect_stderr(StringIO()):
                self.trace.write_text("")
                with self.assertRaises(bridge.BridgeError) as ctx:
                    await bridge.operate(REQUEST, self.launch(mode), nullcontext)
                events = self.non_id_events()
                self.assertNotIn("Stop", events)
                if mode == "invalid-init":
                    self.assertEqual(events, ["initialize", "exit"])
                else:
                    self.assertEqual(events[-2:], ["Interrupt", "exit"])
                    self.assertEqual("action" in events, mode != "invalid-bind")
                    self.assertIn("before retrying", str(ctx.exception))
                if mode == "cleanup-error-bad-content":
                    self.assertIn(bridge.CLEANUP_WARNING, str(ctx.exception))

    async def test_malformed_end_requires_cleanup_warning(self):
        with redirect_stderr(StringIO()):
            result = await bridge.operate(REQUEST, self.launch("invalid-end"), nullcontext)
        self.assertTrue(result["isError"])
        self.assertIn(bridge.CLEANUP_WARNING, result["content"][-1]["text"])

    async def test_unexpected_consent_prompt_is_declined_with_stderr_reason(self):
        with redirect_stderr(StringIO()) as diagnostic:
            result = await bridge.operate(REQUEST, self.launch("wrong-app"), nullcontext)
        self.assertTrue(result["isError"])
        self.assertIn("prompt app does not match", diagnostic.getvalue())
        self.assertNotIn("Notes", diagnostic.getvalue())
        self.assertEqual(self.non_id_events(), ["initialize", "bind", "decline", "Interrupt", "exit"])

    async def test_app_allowlist_does_not_approve_url_or_data_requests(self):
        runtime = bridge.NativeRuntime(None, "Calculator")
        runtime.write = AsyncMock()
        for fields in (
            {"mode": "url"},
            {"url": "https://example.com"},
            {"requestedSchema": {"type": "object", "properties": {"name": {"type": "string"}}}},
            {"requestedSchema": {"type": "object", "properties": {}, "required": ["name"]}},
            {"requestedSchema": {"type": "object", "properties": {}, "oneOf": []}},
        ):
            with self.subTest(fields=fields):
                runtime.write.reset_mock()
                with redirect_stderr(StringIO()) as diagnostic:
                    await runtime.answer({
                        "id": 1,
                        "method": "elicitation/create",
                        "params": {"message": 'Allow Computer Use to use "Calculator"?', **fields},
                    })
                runtime.write.assert_awaited_once_with({"id": 1, "result": {"action": "decline"}})
                self.assertIn("declined elicitation/create", diagnostic.getvalue())

    async def test_late_elicitation_during_close_interrupt_is_declined(self):
        with patch.object(bridge, "CALL_TIMEOUT", 1.0), redirect_stderr(StringIO()) as diagnostic:
            with self.assertRaises(TimeoutError):
                await bridge.operate(REQUEST, self.launch("late-consent"), nullcontext)
        events = self.events()
        self.assertIn("late-decline", events)
        self.assertNotIn("late-accept", events)
        self.assertIn("runtime is closing", diagnostic.getvalue())
        self.assertEqual(events[-2:], ["late-decline", "exit"])

    async def test_cancellation_sends_notifications_cancelled_before_turn_ended(self):
        operation = asyncio.create_task(bridge.operate(REQUEST, self.launch("cancel"), nullcontext))
        try:
            for _ in range(150):
                if "action" in self.events():
                    break
                await asyncio.sleep(0.02)
            self.assertIn("action", self.events())
        finally:
            operation.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await operation
        events = self.events()
        js_id = next(e.removeprefix("action:") for e in events if e.startswith("action:"))
        cancel_event = f"cancelled:{js_id}"
        self.assertIn(cancel_event, events)
        self.assertIn("Interrupt", events)
        self.assertLess(events.index(cancel_event), events.index("Interrupt"))
        self.assertEqual(events[-1], "exit")

    async def test_timeout_sends_notifications_cancelled_before_turn_ended(self):
        with patch.object(bridge, "CALL_TIMEOUT", 1.0), self.assertRaises(TimeoutError) as ctx:
            await bridge.operate(REQUEST, self.launch("cancel"), nullcontext)
        self.assertNotIn(bridge.CLEANUP_WARNING, str(ctx.exception))
        events = self.events()
        js_id = next(e.removeprefix("action:") for e in events if e.startswith("action:"))
        cancel_event = f"cancelled:{js_id}"
        self.assertIn(cancel_event, events)
        self.assertLess(events.index(cancel_event), events.index("Interrupt"))
        self.assertEqual(events[-2:], ["Interrupt", "exit"])

    async def test_timeout_with_failed_cleanup_surfaces_warning_to_caller(self):
        with patch.object(bridge, "CALL_TIMEOUT", 1.0), redirect_stderr(StringIO()) as diagnostic:
            with self.assertRaises(TimeoutError) as ctx:
                await bridge.operate(REQUEST, self.launch("timeout-cleanup-error"), nullcontext)
        self.assertIn(bridge.TIMEOUT_MESSAGE, str(ctx.exception))
        self.assertIn(bridge.CLEANUP_WARNING, str(ctx.exception))
        self.assertIn("cleanup RPC failed", diagnostic.getvalue())

        # Also verify complete() surfaces the combined timeout + cleanup warning via reply().
        real_operate = bridge.operate
        fake_launch = self.launch("timeout-cleanup-error")
        with (
            patch.object(bridge, "CALL_TIMEOUT", 1.0),
            patch.object(bridge, "operate", lambda args: real_operate(args, fake_launch, nullcontext)),
            patch.object(bridge, "reply") as mock_reply,
            redirect_stderr(StringIO()),
        ):
            await bridge.complete(7, REQUEST)
        mock_reply.assert_called_once()
        _, kwargs = mock_reply.call_args
        reply_text = kwargs["result"]["content"][0]["text"]
        self.assertTrue(kwargs["result"]["isError"])
        self.assertIn(bridge.TIMEOUT_MESSAGE, reply_text)
        self.assertIn(bridge.CLEANUP_WARNING, reply_text)

    async def test_communication_error_and_failed_cleanup_reach_the_client(self):
        operate = bridge.operate
        write = bridge.NativeRuntime.write
        launch = self.launch("timeout-cleanup-error")
        for error in (ConnectionResetError, ValueError):
            async def disconnect(runtime, message):
                await write(runtime, message)
                if message.get("id") == 3:  # The action request has already been dispatched.
                    raise error("private runtime text")

            with (
                self.subTest(error=error),
                patch.object(bridge.NativeRuntime, "write", disconnect),
                patch.object(bridge, "operate", lambda args: operate(args, launch, nullcontext)),
                patch.object(bridge, "reply") as reply,
                redirect_stderr(StringIO()) as diagnostic,
            ):
                self.trace.write_text("")
                await bridge.complete(7, REQUEST)
                reply.assert_called_once()
                result = reply.call_args.kwargs["result"]
                self.assertTrue(result["isError"])
                text = result["content"][0]["text"]
                self.assertIn("could not complete", text)
                self.assertIn(bridge.CLEANUP_WARNING, text)
                self.assertNotIn("private runtime text", text + diagnostic.getvalue())
                self.assertIn("cleanup RPC failed", diagnostic.getvalue())
                self.assertEqual(self.non_id_events()[-2:], ["Interrupt", "exit"])

    async def test_runtime_diagnostics_exclude_native_stderr_even_on_crash(self):
        with redirect_stderr(StringIO()) as diagnostic:
            with self.assertRaises(bridge.BridgeError) as ctx:
                await bridge.operate(REQUEST, self.launch("crash-stderr"), nullcontext)
        self.assertNotIn("TAIL_MARKER_12345", str(ctx.exception))
        err_output = diagnostic.getvalue()
        self.assertIn("runtime exited with code 2", err_output)
        self.assertNotIn("TAIL_MARKER_12345", err_output)
        self.assertNotIn("PREFIX_DROP", err_output)

        # Healthy path with runtime stderr remains silent on bridge stderr.
        with redirect_stderr(StringIO()) as ok_diagnostic:
            result = await bridge.operate(REQUEST, self.launch("ok-stderr"), nullcontext)
        self.assertFalse(result.get("isError"))
        self.assertEqual(ok_diagnostic.getvalue(), "")

    async def test_complete_catches_unexpected_exception_and_replies_with_tool_error(self):
        with (
            patch.object(bridge, "operate", AsyncMock(side_effect=RuntimeError("unexpected-failure"))),
            patch.object(bridge, "reply") as mock_reply,
            redirect_stderr(StringIO()) as diagnostic,
        ):
            await bridge.complete(99, REQUEST)
        mock_reply.assert_called_once()
        args, kwargs = mock_reply.call_args
        self.assertEqual(args, (99,))
        self.assertTrue(kwargs["result"]["isError"])
        self.assertIn("unexpected internal error", kwargs["result"]["content"][0]["text"])
        self.assertIn("RuntimeError", diagnostic.getvalue())
        self.assertNotIn("unexpected-failure", diagnostic.getvalue())

        # CancelledError must propagate and NOT send a reply.
        with (
            patch.object(bridge, "operate", AsyncMock(side_effect=asyncio.CancelledError())),
            patch.object(bridge, "reply") as mock_reply,
        ):
            with self.assertRaises(asyncio.CancelledError):
                await bridge.complete(100, REQUEST)
        mock_reply.assert_not_called()

    async def test_rejected_app_and_action_never_start_native_runtime(self):
        for rejected in (
            {"app": "Notes", "actions": [{"kind": "observe"}]},
            {"app": "Calculator", "actions": [{"kind": "javascript", "code": "bad"}]},
        ):
            with self.assertRaises(bridge.BridgeError):
                await bridge.operate(rejected, self.launch("ok"), nullcontext)
        self.assertFalse(self.trace.exists())


class ServeAndCliTests(unittest.TestCase):
    def _run_idle_bridge(self, raw_input: bytes, *, extra_env: dict[str, str] | None = None):
        guard = """
import asyncio
import runpy
import sys

def forbidden(*args, **kwargs):
    raise SystemExit("Idle MCP discovery started a child process")

asyncio.create_subprocess_exec = forbidden
runpy.run_path(sys.argv.pop(1), run_name="__main__")
"""
        env = os.environ.copy()
        if extra_env is not None:
            env.update(extra_env)
        return subprocess.run(
            [sys.executable, "-c", guard, str(BRIDGE)],
            input=raw_input,
            env=env,
            capture_output=True,
            check=True,
            timeout=10,
        )

    def test_idle_stdio_discovers_tool_accepts_params_null_and_surfaces_allowlist(self):
        requests = [
            {"id": 1, "method": "initialize", "params": {"protocolVersion": "2025-11-25"}},
            {"id": 2, "method": "initialize", "params": {"protocolVersion": "1999-01-01"}},
            {"id": 3, "method": "tools/list"},
            {"id": 4, "method": "tools/list", "params": None},
            {"id": 5, "method": "ping", "params": None},
        ]
        result = self._run_idle_bridge(
            b"".join(bridge.encode(req) for req in requests),
            extra_env={"COMPUTER_USE_ALLOWED_APPS": "Calculator, Notes"},
        )
        self.assertEqual(result.stderr, b"")
        responses = [json.loads(line) for line in result.stdout.splitlines()]
        self.assertEqual([r["id"] for r in responses], [1, 2, 3, 4, 5])

        self.assertEqual(responses[0]["result"]["protocolVersion"], "2025-11-25")
        self.assertEqual(responses[0]["result"]["serverInfo"]["version"], bridge.VERSION)
        self.assertEqual(responses[1]["result"]["protocolVersion"], bridge.PROTOCOL)

        for discovery in (responses[2]["result"], responses[3]["result"]):
            self.assertEqual(len(discovery["tools"]), 1)
            tool = discovery["tools"][0]
            self.assertEqual(tool["name"], "computer_use")
            self.assertIn("Currently allowlisted apps: Calculator, Notes.", tool["description"])
            self.assertEqual(
                tool["inputSchema"]["properties"]["actions"]["items"]["properties"]["kind"]["enum"],
                list(bridge.ACTION_KINDS),
            )
        self.assertEqual(responses[4]["result"], {})

        # Empty allowlist is also surfaced cleanly in tools/list.
        empty_result = self._run_idle_bridge(
            bridge.encode({"id": 1, "method": "tools/list", "params": None}),
            extra_env={"COMPUTER_USE_ALLOWED_APPS": ""},
        )
        empty_tool = json.loads(empty_result.stdout)["result"]["tools"][0]
        self.assertIn("COMPUTER_USE_ALLOWED_APPS is empty", empty_tool["description"])

    def test_serve_jsonrpc_error_codes_and_null_id_handling(self):
        raw = b"".join([
            b"{invalid json\n",
            bridge.encode([1, 2, 3]),
            bridge.encode({"id": None, "method": "ping"}),
            bridge.encode({"id": True, "method": "ping"}),
            bridge.encode({"id": 10, "method": 123}),
            bridge.encode({"id": 11, "method": "ping", "params": [1]}),
            bridge.encode({"id": 12, "method": "no/such/method"}),
            bridge.encode({"id": 13, "method": "tools/call", "params": {"name": "other", "arguments": {}}}),
            bridge.encode({"id": 14, "method": "ping"}),
        ])
        result = self._run_idle_bridge(raw, extra_env={"COMPUTER_USE_ALLOWED_APPS": "Calculator"})
        self.assertEqual(result.stderr, b"")
        responses = [json.loads(line) for line in result.stdout.splitlines()]
        self.assertEqual(len(responses), 9)

        self.assertEqual((responses[0]["id"], responses[0]["error"]["code"]), (None, -32700))
        self.assertEqual((responses[1]["id"], responses[1]["error"]["code"]), (None, -32600))
        self.assertEqual((responses[2]["id"], responses[2]["error"]["code"]), (None, -32600))
        self.assertEqual((responses[3]["id"], responses[3]["error"]["code"]), (None, -32600))
        self.assertEqual((responses[4]["id"], responses[4]["error"]["code"]), (10, -32600))
        self.assertEqual((responses[5]["id"], responses[5]["error"]["code"]), (11, -32602))
        self.assertEqual((responses[6]["id"], responses[6]["error"]["code"]), (12, -32601))
        self.assertEqual((responses[7]["id"], responses[7]["error"]["code"]), (13, -32602))
        self.assertEqual((responses[8]["id"], responses[8]["result"]), (14, {}))

    def test_serve_active_call_concurrent_rejection_and_cancellation(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            trace = Path(tmp_dir) / "serve_events"
            backend_file = Path(tmp_dir) / "backend.py"
            backend_file.write_text(BACKEND, encoding="utf-8")

            harness = f"""
import asyncio
from contextlib import nullcontext
import importlib.util
import os
import sys

spec = importlib.util.spec_from_file_location("bridge_under_test", {str(BRIDGE)!r})
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
real_operate = mod.operate
fake_launch = lambda: ([sys.executable, {str(backend_file)!r}, {str(trace)!r}, "cancel"], os.environ.copy())
mod.operate = lambda args: real_operate(args, fake_launch, nullcontext)
asyncio.run(mod.serve())
"""
            env = {**os.environ, "COMPUTER_USE_ALLOWED_APPS": "Calculator"}
            with subprocess.Popen(
                [sys.executable, "-c", harness],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                env=env,
            ) as proc:
                try:
                    assert proc.stdin is not None and proc.stdout is not None and proc.stderr is not None
                    # 1. Start active tools/call id=1.
                    proc.stdin.write(bridge.encode({
                        "id": 1,
                        "method": "tools/call",
                        "params": {"name": "computer_use", "arguments": REQUEST},
                    }))
                    proc.stdin.flush()

                    deadline = time.monotonic() + 8.0
                    while time.monotonic() < deadline:
                        if trace.exists() and "action" in trace.read_text(encoding="utf-8").splitlines():
                            break
                        time.sleep(0.02)
                    self.assertTrue(trace.exists() and "action" in trace.read_text(encoding="utf-8").splitlines())

                    # 2. Send concurrent second tools/call id=2 -> rejected cleanly.
                    proc.stdin.write(bridge.encode({
                        "id": 2,
                        "method": "tools/call",
                        "params": {"name": "computer_use", "arguments": REQUEST},
                    }))
                    proc.stdin.flush()
                    concurrent_reply = json.loads(proc.stdout.readline())
                    self.assertEqual(concurrent_reply["id"], 2)
                    self.assertTrue(concurrent_reply["result"]["isError"])
                    self.assertIn(
                        "Another Computer Use call is active.",
                        concurrent_reply["result"]["content"][0]["text"],
                    )

                    # 3. Cancel active call id=1 via notifications/cancelled.
                    proc.stdin.write(bridge.encode({
                        "method": "notifications/cancelled",
                        "params": {"requestId": 1, "reason": "user cancelled"},
                    }))
                    proc.stdin.flush()

                    deadline = time.monotonic() + 8.0
                    while time.monotonic() < deadline:
                        if "exit" in trace.read_text(encoding="utf-8").splitlines():
                            break
                        time.sleep(0.02)
                    events = trace.read_text(encoding="utf-8").splitlines()
                    self.assertIn("Interrupt", events)
                    self.assertIn("exit", events)
                    js_id = next(e.removeprefix("action:") for e in events if e.startswith("action:"))
                    self.assertLess(events.index(f"cancelled:{js_id}"), events.index("Interrupt"))

                    # 4. Server remains alive and responds to ping without stray reply for id=1.
                    proc.stdin.write(bridge.encode({"id": 3, "method": "ping"}))
                    proc.stdin.flush()
                    ping_reply = json.loads(proc.stdout.readline())
                    self.assertEqual(ping_reply, {"jsonrpc": "2.0", "id": 3, "result": {}})

                    proc.stdin.close()
                    proc.wait(timeout=8)
                    self.assertEqual(proc.returncode, 0)
                    self.assertEqual(proc.stderr.read(), b"")
                finally:
                    if proc.poll() is None:
                        proc.kill()
                        proc.wait(timeout=5)

    def test_main_and_check_reject_python_below_3_11(self):
        for argv in (["bridge.py", "--check"], ["bridge.py"]):
            with self.subTest(argv=argv):
                with (
                    patch.object(sys, "version_info", (3, 9, 6, "final", 0)),
                    patch.object(sys, "argv", argv),
                    redirect_stderr(StringIO()) as err,
                ):
                    with self.assertRaises(SystemExit) as ctx:
                        bridge.main()
                self.assertEqual(ctx.exception.code, 1)
                self.assertIn("Python 3.11+", err.getvalue())
                self.assertIn("3.9.6", err.getvalue())
                self.assertIn("/opt/homebrew/bin/python3", err.getvalue())

    def test_cli_check_reports_runtime_and_allowlist_status(self):
        with (
            patch.object(sys, "argv", ["bridge.py", "--check"]),
            patch.object(bridge, "native_launch", return_value=(["node"], {})),
            patch.dict(os.environ, {"COMPUTER_USE_ALLOWED_APPS": "Calculator, Notes"}),
            redirect_stdout(StringIO()) as out,
        ):
            bridge.main()
        self.assertIn("Codex Computer Use runtime found", out.getvalue())
        self.assertIn("Allowed apps (COMPUTER_USE_ALLOWED_APPS): Calculator, Notes", out.getvalue())

        with (
            patch.object(sys, "argv", ["bridge.py", "--check"]),
            patch.object(bridge, "native_launch", return_value=(["node"], {})),
            patch.dict(os.environ, {"COMPUTER_USE_ALLOWED_APPS": ""}),
            redirect_stdout(StringIO()) as out,
        ):
            bridge.main()
        self.assertIn("COMPUTER_USE_ALLOWED_APPS is empty", out.getvalue())

        with (
            patch.object(sys, "argv", ["bridge.py", "--check"]),
            patch.object(bridge, "native_launch", side_effect=bridge.BridgeError("missing runtime")),
            redirect_stderr(StringIO()) as err,
        ):
            with self.assertRaises(SystemExit) as ctx:
                bridge.main()
        self.assertEqual(ctx.exception.code, 1)
        self.assertIn("missing runtime", err.getvalue())


@unittest.skipUnless(NODE_BIN, "node is not installed on PATH")
class NativeShimTests(unittest.TestCase):
    def test_native_mjs_pipes_stdin_stdout_and_propagates_exit_code(self):
        child = (
            "import sys\n"
            "data = sys.stdin.readline().strip()\n"
            "print('echo:' + data, flush=True)\n"
            "sys.exit(int(sys.argv[1]))\n"
        )
        for expected_code in (0, 7):
            with self.subTest(exit_code=expected_code):
                result = subprocess.run(
                    [NODE_BIN, str(NATIVE_SHIM), sys.executable, "-c", child, str(expected_code)],
                    input=b"hello-shim\n",
                    capture_output=True,
                    timeout=8,
                )
                self.assertEqual(result.returncode, expected_code)
                self.assertEqual(result.stdout, b"echo:hello-shim\n")
                self.assertEqual(result.stderr, b"")

    def test_native_mjs_forwards_sigterm_to_child(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            trace = Path(tmp_dir) / "sigterm_trace"
            child = (
                "import signal, sys\n"
                "from pathlib import Path\n"
                "def on_term(*_):\n"
                "    Path(sys.argv[1]).write_text('got-sigterm\\n', encoding='utf-8')\n"
                "    sys.exit(0)\n"
                "signal.signal(signal.SIGTERM, on_term)\n"
                "signal.alarm(10)\n"
                "print('ready', flush=True)\n"
                "signal.pause()\n"
            )
            with subprocess.Popen(
                [NODE_BIN, str(NATIVE_SHIM), sys.executable, "-c", child, str(trace)],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
            ) as proc:
                try:
                    assert proc.stdout is not None and proc.stderr is not None
                    self.assertEqual(proc.stdout.readline(), b"ready\n")
                    proc.send_signal(signal.SIGTERM)
                    proc.wait(timeout=8)
                    self.assertEqual(proc.returncode, 0)
                    self.assertEqual(trace.read_text(encoding="utf-8").strip(), "got-sigterm")
                    self.assertEqual(proc.stderr.read(), b"")
                finally:
                    if proc.poll() is None:
                        proc.kill()
                        proc.wait(timeout=5)

    def test_native_mjs_missing_command_exits_nonzero(self):
        result = subprocess.run(
            [NODE_BIN, str(NATIVE_SHIM)],
            capture_output=True,
            text=True,
            timeout=8,
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("Missing Computer Use runtime command.", result.stderr)

    def test_native_mjs_handles_parent_stdout_epipe_cleanly(self):
        child = (
            "import signal, sys, time\n"
            "signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))\n"
            "signal.alarm(10)\n"
            "print('ready', flush=True)\n"
            "while True:\n"
            "    try:\n"
            "        print('x' * 1024, flush=True)\n"
            "    except BrokenPipeError:\n"
            "        sys.exit(0)\n"
            "    time.sleep(0.02)\n"
        )
        with subprocess.Popen(
            [NODE_BIN, str(NATIVE_SHIM), sys.executable, "-c", child],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        ) as proc:
            try:
                assert proc.stdout is not None and proc.stderr is not None
                self.assertEqual(proc.stdout.readline(), b"ready\n")
                proc.stdout.close()
                proc.wait(timeout=8)
                stderr_output = proc.stderr.read().decode("utf-8", errors="replace")
                self.assertNotIn("Unhandled 'error' event", stderr_output)
                self.assertNotIn("EPIPE", stderr_output)
            finally:
                if proc.poll() is None:
                    proc.kill()
                    proc.wait(timeout=5)


if __name__ == "__main__":
    unittest.main()
