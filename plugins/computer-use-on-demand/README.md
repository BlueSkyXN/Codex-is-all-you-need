# Computer Use On Demand

一个给 ZCode 和 Antigravity CLI 使用的 macOS 本机 MCP。它在需要操作桌面时复用已安装的 Codex Computer Use 运行时。要求 Python 3.11 或更新版本，以及安装在 `/Applications` 或 `~/Applications` 并已启用 Computer Use 的 ChatGPT 桌面版。底层进程由 ChatGPT.app 自带的 Node 启动。

## 运行方式

MCP 通过 stdio 提供工具列表。收到一次合法的 `computer_use` 调用后，才启动一个专用运行时并绑定获准的应用。一次调用最多执行 12 个动作，可组合观察、截图、点击、输入和按键。同一批动作在同一个运行时内执行。成功时发送 `Stop`，失败、超时或取消时发送 `Interrupt`，随后关闭启动器并清理本次调用进程组中余下的进程。

客户端可以长期开着 MCP 连接。每次实际操作都建立新运行时，返回响应前完成收尾。多步交互可以把已知动作合成一次调用，遇到依赖新界面状态的步骤时，再根据观察结果发下一次调用。

`COMPUTER_USE_ALLOWED_APPS` 是用户配置的应用名列表，默认空。桥接器只接受绑定本次所选应用的确认请求。要求打开 URL 或填写表单的请求会被拒绝。通过 MCP 返回的界面文字和截图由所选客户端处理，可能进入该客户端的模型上下文。

## 配置本机客户端

将路径换成插件目录里 `bridge.py` 的绝对路径。先检查运行时发现，这一步只读取已安装的配置。

~~~bash
python3 /path/to/computer-use-on-demand/bridge.py --check
~~~

**ZCode** 在本地会话使用。到「设置 → MCP → 新建 MCP 服务器 → 完整配置」粘贴以下配置。

~~~json
{
  "mcpServers": {
    "computer-use-on-demand": {
      "type": "stdio",
      "command": "python3",
      "args": ["/path/to/computer-use-on-demand/bridge.py"],
      "env": {"COMPUTER_USE_ALLOWED_APPS": "Calculator"}
    }
  }
}
~~~

**Antigravity CLI** 可以运行以下命令，也可以在测试项目的 `.agents/mcp_config.json` 使用上面的 `mcpServers` 结构。命令注册到用户级配置。

~~~bash
agy mcp add \
  --env COMPUTER_USE_ALLOWED_APPS=Calculator \
  computer-use-on-demand python3 /path/to/computer-use-on-demand/bridge.py
~~~

重载后的客户端会发现 `computer_use`。例如，这个调用打开并观察 macOS 自带的计算器。

~~~json
{
  "app": "Calculator",
  "actions": [{"kind": "observe"}, {"kind": "screenshot"}]
}
~~~

`click` 的 `target` 可以是辅助功能元素编号，也可以是在当前窗口截图中读到的 `[x, y]`。界面变动后重新观察再选目标。`type_text` 接收 `text`，`press_key` 接收 `key`。调用超时或提示无法确认清理时，先看共享指示器和应用内的实际结果，再决定是否重试。之前的点击或输入可能已经生效。

Codex marketplace 提供这个插件的配置技能。ZCode 和 agy 通过以上配置分别接入。

## 验收

1. 打开客户端的 MCP 列表并保持空闲，确认可发现工具且没有为这条连接启动专用 Computer Use 运行时。
2. 用计算器验收观察和点击，核对窗口里的结果，检查调用返回前专用运行时是否退出。
3. 在另一轮取消操作，核对运行时退出，并观察这两种情况的 Computer Use 提示是否在操作结束后消失。

本地运行时由 ChatGPT 桌面版更新。脚本在执行动作前核对运行时入口和已知启动参数。桌面版更新后重新跑发现检查和计算器验收。
