---
name: computer-use-on-demand
description: Configure or verify the on-demand macOS Computer Use MCP bridge for ZCode or Antigravity CLI. Use when asked to connect the bridge, test its lifecycle, or diagnose desktop activity that persists after a call.
metadata:
  version: "0.1"
  updated: "2026-12-13"
  maintainer: "BlueSkyXN"
  updated_by: "BlueSkyXN"
---

# Computer Use On Demand

Read the [plugin README](../../README.md) for the client configuration, app allowlist, and verification sequence.

Run the discovery check before registering the MCP server. Restrict the first live test to Calculator. Add or change a client registration only when the user requests that change, and preserve existing entries.

When validating a client, check MCP discovery while idle, then perform an approved action and confirm the UI result and runtime exit. Check the visible Computer Use indicator separately. Report which checks ran and distinguish a connected MCP server from a desktop action that actually completed.
