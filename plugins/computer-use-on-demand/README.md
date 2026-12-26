# Computer Use On Demand

一个给 ZCode 和 Antigravity CLI 使用的 macOS 本机 MCP 桥接。客户端空闲时不拉起桌面运行时；仅在收到合法的 `computer_use` 调用时，通过 ChatGPT.app 自带的 Node 启动专用 Codex Computer Use 运行时，并在响应返回前完成收尾。

## 前置条件（macOS）

- **Python 3.11+（必须使用绝对路径）**：macOS 自带的 `/usr/bin/python3`（通常为 3.9.6）会在启动或 `--check` 时直接退出（退出码 `1`）。ZCode 等 GUI 客户端常默认继承系统 `PATH` 并命中 `/usr/bin/python3`，因此配置 `command` 与 `agy mcp add` 时应先检查路径，再写入 Python 3.11+ 的绝对路径（如 `/opt/homebrew/bin/python3` 或 `/usr/local/bin/python3`）：

~~~bash
which python3 && python3 --version
~~~

- **ChatGPT 桌面版与运行时**：ChatGPT.app 安装在 `/Applications` 或 `~/Applications` 且已启用 Computer Use，同时已就绪 `Codex Computer Use.app`（由运行时清单中的 `SKY_CUA_SERVICE_PATH` 指定）。
- **macOS 系统权限**：在「系统设置 → 隐私与安全性」中为相关运行时授予**辅助功能（Accessibility）**与**屏幕录制（Screen Recording）**权限。

## 运行方式与 `COMPUTER_USE_ALLOWED_APPS`

MCP 通过 stdio 暴露 `computer_use` 工具，并在 `tools/list` 描述中动态展示当前允许的应用列表。收到一次合法调用后，桥接器获取本机互斥锁，启动专用运行时并绑定获准应用，在单次会话内执行 1–12 个动作（单次调用超时 45 秒）。成功时发送 `Stop`；失败、超时或收到 `notifications/cancelled` 时，先对在途 JS 请求发送 `notifications/cancelled`，再发送 `Interrupt`，随后关闭启动器并清理本次调用进程组内的全部残留进程。

- **`COMPUTER_USE_ALLOWED_APPS` 规则**：默认为空（未配置时所有调用都会被拒绝）。使用英文逗号 `,` 分隔多个应用名，自动忽略首尾空白且匹配不区分大小写；含空格的名称可用引号包裹整个环境变量值，例如 `"Calculator,Notes"` 或 `"Calculator, System Settings"`。
- **应用名格式**：填入 macOS 授权弹窗 `Allow Computer Use to use "<app>"?` 中显示的应用名称（如 `Calculator`、`Notes`），切勿填 Bundle ID（如 `com.apple.calculator`）或 `.app` 路径。
- **授权与数据边界**：桥接器只接受无额外字段、空表单且精确匹配本次目标应用的确认请求；要求打开 URL、填写表单字段或在关闭阶段迟到的请求均会被拒绝。返回的界面文本与截图由客户端处理，可能进入模型上下文。

## 定位 `bridge.py` 与前置检查

根据安装方式找到 `bridge.py` 的绝对路径：

- 仓库检出：`<repo>/plugins/computer-use-on-demand/bridge.py`
- 插件 ZIP 解压目录：`<release>/computer-use-on-demand/bridge.py`。如果下载了整个仓库的源码包，使用上面的仓库路径。
- Codex 插件缓存：`~/.codex/plugins/cache/codex-is-all-you-need/computer-use-on-demand/{version}/bridge.py`

注册客户端前，先用 Python 3.11+ 绝对路径运行只读发现检查（不会启动桌面运行时）：

~~~bash
/opt/homebrew/bin/python3 /path/to/computer-use-on-demand/bridge.py --check
~~~

`--check` 会依次校验 Python `>= 3.11`、macOS 平台、`.mcp.json` 中的 `node_repl` / `node` / `native.mjs`，以及（若清单声明）`SKY_CUA_SERVICE_PATH` 指向的 `Codex Computer Use.app` 是否存在；通过后输出检测到的 Python 版本与当前 `COMPUTER_USE_ALLOWED_APPS` 状态。

## 配置本机客户端

将下方示例中的 `/opt/homebrew/bin/python3` 替换为本机 Python 3.11+ 绝对路径，将 `/path/to/computer-use-on-demand/bridge.py` 替换为实际路径。首次验收建议先把 `COMPUTER_USE_ALLOWED_APPS` 设为 `"Calculator"`，验收通过后再按需扩展为多应用（如 `"Calculator,Notes"`）。

### ZCode

在 ZCode 中打开「设置 → MCP → 新建 MCP 服务器 → 完整配置」，保留已有服务器条目并新增：

~~~json
{
  "mcpServers": {
    "computer-use-on-demand": {
      "type": "stdio",
      "command": "/opt/homebrew/bin/python3",
      "args": ["/path/to/computer-use-on-demand/bridge.py"],
      "env": {
        "COMPUTER_USE_ALLOWED_APPS": "Calculator"
      }
    }
  }
}
~~~

### Antigravity CLI（`agy`）

运行以下命令注册到用户级配置 `~/.gemini/config/mcp_config.json`：

~~~bash
agy mcp add \
  --env "COMPUTER_USE_ALLOWED_APPS=Calculator" \
  computer-use-on-demand /opt/homebrew/bin/python3 /path/to/computer-use-on-demand/bridge.py
~~~

如需手动编辑 `~/.gemini/config/mcp_config.json`（或插件自带的 `mcp_config.json`），使用以下结构（去掉 ZCode 的 `"type": "stdio"` 字段）：

~~~json
{
  "mcpServers": {
    "computer-use-on-demand": {
      "command": "/opt/homebrew/bin/python3",
      "args": ["/path/to/computer-use-on-demand/bridge.py"],
      "env": {
        "COMPUTER_USE_ALLOWED_APPS": "Calculator"
      }
    }
  }
}
~~~

本插件同时为 Codex 与 Claude Code marketplace 提供配置、验收与排障技能；ZCode 和 `agy` 按上述配置接入 MCP。

## 支持的动作与调用示例

重载客户端后即可发现 `computer_use`。以下调用打开并观察 macOS 计算器：

~~~json
{
  "app": "Calculator",
  "actions": [
    {"kind": "observe"},
    {"kind": "screenshot"}
  ]
}
~~~

每次调用支持 1–12 个动作。按动作填写下表中的必填字段，必填值不能为 `null`。其余已知字段可省略或传 `null`，其他动作专属的字段不能填入非空值。

| `kind` | 必填字段 | 可选字段与说明 |
|---|---|---|
| `observe` | 无 | 返回当前窗口的辅助功能树（`getAXState`） |
| `screenshot` | 无 | 截取当前窗口图像（`getScreenshot`） |
| `click` | `target` | `target` 为元素编号（`>= 0` 整数）或当前窗口截图中的 `[x, y]`；可选 `button`（`"left"` / `"right"` / `"middle"`，默认 `"left"`）与 `click_count`（`1`–`3`） |
| `scroll` | `target`, `direction` | `target` 同 `click`；`direction` 为 `"up"` / `"down"` / `"left"` / `"right"`；可选 `pages`（`0.1`–`20`，按 macOS 页数而非像素滚动） |
| `type_text` | `text` | 向当前焦点输入文本（最多 4000 字符） |
| `press_key` | `key` | 1–100 字符，采用 xdotool 风格语法：如 `"a"`、`"Return"`、`"Tab"`、`"Escape"`、`"Up"`、`"super+c"`（macOS Command 键写作 `"super"`）、`"KP_0"`（小键盘 0） |
| `wait` | `ms` | 等待 `50`–`5000` 毫秒（整数）；单次调用所有 `wait` 累计上限 `15000` 毫秒 |

界面变化后应重新 `observe` 或 `screenshot` 再选目标。初始化或绑定响应格式异常时，桥接器停止后续动作。动作结果无效、调用超时或清理未确认时，先检查共享指示器和应用内的实际状态，再决定是否重试。此前的点击或输入可能已经生效。

## 验收

1. **空闲发现**：打开客户端 MCP 列表并保持空闲，确认能发现 `computer_use` 且未启动专用 Computer Use 运行时。
2. **计算器实测**：仅放行 `Calculator` 执行观察/截图/按键等操作，核对窗口结果并确认返回前专用运行时已退出。
3. **取消与指示器**：在另一轮中途取消调用，确认运行时退出，并确认完成与取消两种场景下桌面 Computer Use 指示器均消失。

## 排障 / Troubleshooting

- **区分正常常驻桥接与泄漏运行时**：

~~~bash
pgrep -fal 'bridge\.py|native\.mjs|node_repl|Codex Computer Use'
ps -o pid,ppid,pgid,command -p <pids>
~~~

  客户端保持 MCP 连接期间看到常驻的 `bridge.py` 属于正常现象；ChatGPT.app / Codex 本身也可能独立运行自己的 `node_repl` 与 `Codex Computer Use.app` 进程。由本桥接造成的运行时泄漏，特征是调用结束或取消后仍有 `native.mjs` 或挂在 `bridge.py` / `native.mjs` 进程树下的子 `node_repl` 存活。终止任何进程前，先用 `ps -o pid,ppid,pgid,command -p <pids>` 核对父进程（`PPID`）与进程组（`PGID`），避免误杀 ChatGPT.app / Codex 自身进程。
- **跨客户端互斥锁**：同一系统用户的客户端共用 `/tmp/computer-use-on-demand-{uid}.lock`，无法获取时本次操作停止。桥接器同时持有当前 Python 临时目录中的 0.1.0 锁，直到进程清理结束。旧客户端使用不同临时目录时，先停止旧连接，统一升级并重启各客户端。若持续报 `Another Computer Use call is active.`，在客户端相同的环境中查看持锁进程：

~~~bash
lock="computer-use-on-demand-$(id -u).lock"
lsof "/tmp/$lock" "$(python3 -c 'import tempfile; print(tempfile.gettempdir())')/$lock" 2>/dev/null
~~~

- **查看 stderr 诊断日志**：客户端 MCP 日志会显示解释器版本问题、授权请求被拒绝的原因、清理失败、异常类型或进程退出码。原生运行时的 stderr 可能含有界面文字或输入内容，桥接器直接丢弃这部分输出。
- **ChatGPT 桌面版更新后**：底层运行时随 ChatGPT.app 更新；更新后重新运行 `--check`（核验 `.mcp.json`、`node_repl`、`node` 与 `SKY_CUA_SERVICE_PATH`）并复测 `Calculator`。
