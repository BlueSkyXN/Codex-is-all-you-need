---
name: computer-use-on-demand
description: Configure or verify the on-demand macOS Computer Use MCP bridge for ZCode or Antigravity CLI. Use when asked to connect the bridge, test its lifecycle, or diagnose desktop activity that persists after a call.
metadata:
  version: "0.2"
  updated: "2026-12-26"
  maintainer: "BlueSkyXN"
  updated_by: "BlueSkyXN"
---

# Computer Use On Demand

Operational playbook for the `computer-use-on-demand` macOS stdio MCP bridge (`bridge.py` + `native.mjs`). Full copy-paste client snippets also live in [plugin README](../../README.md).

## 1. Configure or Connect a Client

1. **Check macOS prerequisites**: ChatGPT desktop app installed in `/Applications` or `~/Applications` with Computer Use enabled, `Codex Computer Use.app` present, and Accessibility + Screen Recording permissions granted.
2. **Resolve an explicit Python 3.11+ path**: Run `which python3 && python3 --version`. GUI apps such as ZCode often inherit macOS `/usr/bin/python3` (3.9.6), which exits `1`. Always configure an absolute Python 3.11+ path (for example `/opt/homebrew/bin/python3` or `/usr/local/bin/python3`).
3. **Locate `bridge.py`**: Check the repo checkout (`<repo>/plugins/computer-use-on-demand/bridge.py`), unzipped plugin ZIP (`<release>/computer-use-on-demand/bridge.py`), or Codex cache (`~/.codex/plugins/cache/codex-is-all-you-need/computer-use-on-demand/{version}/bridge.py`).
4. **Run read-only discovery before registering**:
   ```bash
   <python3.11+> <path-to-bridge.py> --check
   ```
   Confirm exit `0` (`Codex Computer Use runtime found (Python x.y.z).`). `--check` verifies Python `>= 3.11`, macOS, `.mcp.json` (`node_repl`, `node`, `native.mjs`), `SKY_CUA_SERVICE_PATH` when declared, and prints `COMPUTER_USE_ALLOWED_APPS` status without spawning a runtime.
5. **Confirm before editing client configs**: Modify ZCode or Antigravity CLI registrations only when the user explicitly requests it, and preserve every existing `mcpServers` entry.
   - **ZCode**: Paste into full MCP JSON config with `"type": "stdio"`, absolute Python 3.11+ `command`, `args: ["<path-to-bridge.py>"]`, and `env.COMPUTER_USE_ALLOWED_APPS`.
   - **Antigravity CLI (`agy`)**: Run `agy mcp add --env "COMPUTER_USE_ALLOWED_APPS=Calculator" computer-use-on-demand <python3.11+> <path-to-bridge.py>` (writes `~/.gemini/config/mcp_config.json`), or edit `~/.gemini/config/mcp_config.json` (or plugin `mcp_config.json`) manually omitting `"type": "stdio"`.
6. **Set `COMPUTER_USE_ALLOWED_APPS` safely**: Use comma-separated, trimmed, case-insensitive app names matching the macOS consent prompt (`Allow Computer Use to use "<app>"?`) — use names like `"Calculator,Notes"`, avoiding bundle IDs or `.app` paths. Restrict the first live test to `Calculator`.

## 2. Verify Lifecycle

Run checks in order and record each check as run or skipped:

1. **Idle discovery**: Reload the client, inspect `tools/list` / `ping` while idle, and confirm `computer_use` appears (with expected allowlist text in its description) while zero `native.mjs` or new bridge-owned `node_repl` processes start.
2. **Approved `Calculator` action and teardown**: Execute a small batch on `Calculator` (1–12 actions; supported kinds: `observe`, `screenshot`, `click` with `target` + optional `button`/`click_count`, `scroll` with `target`/`direction` + optional `pages`, `type_text`, `press_key` using xdotool syntax such as `Escape`/`Return`/`super+c`/`KP_0`, and `wait` 50–5000 ms up to 15000 ms total). Confirm the visible UI result in `Calculator` and verify zero `native.mjs` or bridge-owned child `node_repl` processes remain after the tool returns.
3. **Cancellation**: Start a call, send/trigger cancel (`notifications/cancelled`), confirm the runtime exits cleanly, and confirm the MCP bridge still responds to `ping`.
4. **Visual indicator**: Check (or ask the user to verify) that the macOS Computer Use sharing indicator disappears after both completed and cancelled calls.
5. **Honest reporting**: Explicitly separate checks that actually ran from checks skipped, and distinguish an idle connected MCP server from a desktop action that completed end to end.

## 3. Diagnose Persistent Desktop Activity

1. **Inspect processes and parentage**:
   ```bash
   pgrep -fal 'bridge\.py|native\.mjs|node_repl|Codex Computer Use'
   ps -o pid,ppid,pgid,command -p <pids>
   ```
   An idle `bridge.py` process is expected while an MCP client keeps stdio open, and ChatGPT.app/Codex may independently run its own `node_repl` and `Codex Computer Use.app` processes. A leak from this bridge specifically shows lingering `native.mjs` or bridge-owned child `node_repl` processes; check `PPID`/`PGID` via `ps` before terminating anything.
2. **Inspect both locks** when calls fail with `Another Computer Use call is active.` Use the [README troubleshooting commands](../../README.md#排障--troubleshooting) in the client's environment. All current clients share a per-user lock in `/tmp`. The bridge also holds the 0.1.0 lock in Python's temporary directory. If an old client uses a different temporary directory, stop its calls before switching clients and restart it on the new version.
3. **Read client MCP stderr** for Python version errors, consent decline reasons, cleanup failures, exception types, and exit codes. The bridge discards raw runtime stderr because it can include user input.
4. **Safe recovery**: Inspect the desktop indicator and target app before retrying after an invalid result, timeout, or cleanup warning because earlier actions may already have taken effect. Terminate only confirmed bridge-owned leftover `native.mjs` or child `node_repl` processes with user awareness. After ChatGPT desktop app updates, re-run `--check` and the `Calculator` test.
