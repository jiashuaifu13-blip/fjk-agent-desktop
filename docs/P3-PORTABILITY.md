# P3 换机器检查表

## 配置

| 配置键 | 默认值 | 查找位置 |
|---|---|---|
| `FJK_TASK_DEFAULT_WORKSPACE` | 从当前目录向上最多 8 层寻找 `.git` 或 `package.json`，否则用户主目录 | `tools/fjk-task-mcp/server.mjs` 启动日志 `[config] workspace=...` |
| `CLAUDE_CONFIG_DIR` | `%USERPROFILE%/.claude` | 启动日志 `[config] configDir=...` |
| `FJK_TASK_CMD` | `CLAUDE_CLI_NAME`，再回退到 npm 全局 Claude CLI 路径 | 启动日志 `cliPath=...` |
| `FJK_TASK_LOG_DIR` | `%APPDATA%/com.fjk.agent/tasks` | 启动日志 `logDir=...` |
| `FJK_RELAY_PAIR_RATE_PER_MIN` | `10` 次/分钟/IP | relay 进程环境变量 |

工作区、配置目录和 CLI 路径会在启动摘要与 `task_list` 的 `runtimeConfig` 中显示。工作区和 Claude 配置目录会自动推导；CLI、日志目录和中继限流仅在需要覆盖默认值时手工设置。

## 验证顺序

1. 启动 MCP，检查 `[selfcheck]` 与 `[config]` 日志；目录、CLI、日志目录失败都会给出可执行建议。
2. 调用 `/remote/health`，再用有效配对码完成握手。
3. 创建一个只读 `plan` 任务，确认状态、工作区和日志路径正确。

## 常见失败

| 现象 | 错误码/HTTP | 处理 |
|---|---|---|
| 工作区不存在 | `WORKSPACE_MISSING` / selfcheck FAIL | 设置 `FJK_TASK_DEFAULT_WORKSPACE` |
| CLI 不存在 | `SPAWN_FAILED` / selfcheck FAIL | 设置 `FJK_TASK_CMD` |
| 配对码错误 | HTTP 401 | 重新获取当前配对码 |
| 配对尝试过多 | HTTP 429，含 `Retry-After` | 等待窗口结束后重试 |
| Agent 未连接 | HTTP 503 | 先启动 Agent 控制连接 |
