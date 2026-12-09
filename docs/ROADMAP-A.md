# ROADMAP-A（当前目标：一个人用手机遥控一个工人，一次一件事）

> 范围已由用户拍板：**不做多任务并发、不做跨任务依赖、不做任务编排**。
> 规划与拆解归 Claude Code 原生能力；本项目只做**控制面**（启动/预算/超时/隔离/批准/落盘/投递）。

## 已完成（基线 `handoff/p0-baseline-20261209`）

- `tools/fjk-task-mcp/server.mjs` v0.3.0：8 个 MCP 工具
  （task_start 准备 / task_run 凭批准启动 / task_status / task_wait / task_continue /
  task_cancel / task_cleanup / task_list），worktree 隔离、预算 $0.20、maxTurns 44、超时 900s、
  状态落盘 v2、跨实例可查、单并发。
- `extensions/fjk-approval/dist/index.js`：4 个插件工具（approve / deny / run / pending），
  鉴权基于宿主字段（无 runId = 直接调用；approvalReviewerDeviceIds = 签名设备）。
- Android：Ed25519 设备身份（`net.i2p.crypto:eddsa`）、`connect.device` 签名、批准卡、4 秒轮询 pending。
- 端到端实测：手机点「允许」→ 批准落盘 → task_run → 7 秒 completed。

---

## P0 收口（做完 = 可日常使用）

| 编号 | 内容 | 验收 |
|---|---|---|
| P0-1a | `assertIdle` 纳入「未过期的待批准」占用；`task_run` 对硬路由任务返回 `CONTROL_PLANE_REQUIRED` | 第二个任务返回 `TASK_BUSY`；MCP 调 run 被拒；旧任务行为不变 |
| P0-1b | 插件新增 `fjk_task_create`（准备任务，不启动 CLI），requestId 幂等 | create 后 spawn=0；同 requestId 返回同 taskId；内容不同返回 `REQUEST_CONFLICT` |
| P0-1c | Android 分流：`/task `、`派活：`、`让 Claude `、`让 Claude Code ` → 直接建任务，不再发给 Agent | 手机一句话出任务卡；网关日志无该消息触发的 Agent 回合；非触发词仍走聊天 |
| P0-2 | 结果回写：任务终态（completed/failed + 结论 + 花费 + 分支）在会话/任务卡可见，不依赖 Agent 转述 | 任务结束后 5 秒内手机可见结论 |
| P0-3 | 取消 + 过期清理：手机一键 `task_cancel`；过期任务自动从 pending 消失 | 取消后无残留进程；过期任务不阻塞新任务 |

## P1 可用性（做完 = 顺手）

| 编号 | 内容 | 验收 |
|---|---|---|
| P1-1 | 任务列表/详情：历史、耗时、花费、分支、日志尾、worktree 改动摘要 | 手机上可查最近 20 个任务 |
| P1-2 | 续跑入口：`task_continue`，提权必须重新批准 | 第二轮沿用原 session 与 worktree |
| P1-3 | 桌面端对齐：设备身份 + 批准 UI | 桌面端可批准，行为与手机一致 |

## P2 可靠性（做完 = 放心）

| 编号 | 内容 | 验收 |
|---|---|---|
| P2-1 | 崩溃/重启自愈：worker 存活检测、`interrupted` 收敛 | 网关重启后状态自动一致 |
| P2-2 | 保留策略 + 审计：状态文件按天数/数量清理；谁批准、花多少、改什么可查 | 审计可导出 |
| P2-3 | 补丁重装：npm 升级后一键重打 `claude-code-mcp` 权限补丁 | 一条命令恢复 |

## P3 产品化（做完 = 可分发）

| 编号 | 内容 | 验收 |
|---|---|---|
| P3-1 | 去硬编码（`D:\pet-desp`、`D:\ClaudeData`）+ MSI/签名/自动更新 + 干净机器验收 | 新机器安装即可用 |
| P3-2 | 中继生产项：deviceToken 真机验证、nginx 日志脱敏、配对端点限流 | 安全项清零 |

---

## 不做（明确排除）

- 多任务并发、任务队列、跨任务依赖图
- 让 Agent 决定派活（Agent 只做翻译与转述）
- 修改 OpenClaw Core / 中继协议 / 模型
