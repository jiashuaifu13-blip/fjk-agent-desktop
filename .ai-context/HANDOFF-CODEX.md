# 交接卡：Codex 外包（P0–P3）

基线：`main` = `11f4a51`（P0 已合入并真机验证），自测 **111/111** 绿。

> 本轮（P1）的规格在 `docs/P1-SPEC.md`，与本文冲突时以 P1-SPEC 为准。

## 一、你的工作区

```powershell
# 已由维护方创建：D:\pet-desp-codex，分支 codex/p0
cd D:\pet-desp-codex
git status        # 应为 clean
git log --oneline -3
```

- 只在这个目录改代码。
- 不要 push、不要切 main、不要 reset。
- 改动完成 → 在**当前分支**提交 → 告诉维护方提交号。

## 二、现在真实的完成度

| 能力 | 状态 |
|---|---|
| 控制面（准备/批准/执行/取消/续跑 API） | ✅ 已实现并实测 |
| worktree 隔离、预算、maxTurns、超时 | ✅ |
| 状态落盘 v2、跨 MCP 实例可查 | ✅ |
| 手机签名设备身份（Ed25519） | ✅ 真机验证 |
| 手机批准卡（pending → 允许 → 批准落盘） | ✅ 真机验证 |
| **硬路由（手机一句话直接建任务，不经 Agent）** | ❌ 未做 → P0-1 |
| **结果回写（任务结束在手机上可见结论）** | ❌ 未做 → P0-2 |
| **取消按钮 / 过期清理** | ❌ 未做 → P0-3 |
| 任务列表/续跑入口/桌面端批准 | ❌ → P1 |
| 自愈/审计/补丁重装 | ❌ → P2 |
| 打包/去硬编码/中继安全项 | ❌ → P3 |

## 三、有一个未合并的分支，可以参考但不要 merge

`wip/p0-1-control-plane`：维护方做到一半的 P0-1 控制面（server.mjs 的 `createHardTask`/`--create-task`、
`assertIdle` 扩展、插件 `fjk_task_create`）。**未验证**，只作参考：

```powershell
git log --oneline wip/p0-1-control-plane -3
git diff handoff/p0-baseline-20261209..wip/p0-1-control-plane --stat
```

如果你觉得它的方向对，可以沿用；如果你有更好的做法，按你的来，但要在交付说明里写明差异原因。

## 四、第一批任务（P0-1a，最小可交付）

1. `tools/fjk-task-mcp/server.mjs`：
   - `assertIdle()` 增加判断：**未过期的 `awaiting_approval` 也算占用**（过期的不算，避免永久阻塞）。
   - `runTask(args, origin)` 增加来源参数：`task.route === 'hard'` 且 `origin !== 'phone-control-plane'`
     → 抛 `CONTROL_PLANE_REQUIRED`；MCP 调用走默认 `'mcp'`，CLI `--run-task` 传 `'phone-control-plane'`。
2. `tools/fjk-task-mcp/test-client.mjs`：**只新增**两条断言（不要改旧的）
   - 第二个待批准任务 → `TASK_BUSY`
   - 硬路由任务经 MCP `task_run` → `CONTROL_PLANE_REQUIRED`

验收：

```powershell
node --check tools/fjk-task-mcp/server.mjs
node tools/fjk-task-mcp/test-client.mjs     # 期望 PASS >= 100，FAIL 0
```

## 五、已知坑（完整版在 AGENTS.md 第 5 节）

- 插件改动要重启网关才生效 → 你**不要**重启，交给维护方。
- `task-store.mjs` 有两份拷贝 → 你只改仓库这份。
- `startTask` 已被 `withLock` 包裹 → 不要再加锁。
- Android 历史恢复会覆盖本地消息 → 结果不要塞进 `messages`。

## 六、交付与验收流程

1. 你按批次提交到 `codex/p0`，每次都附**真实测试输出**。
2. 维护方（本地助手）会：
   - `git diff --stat` 检查范围；
   - `git diff -- '*test*'` 检查断言只增不减；
   - 复跑 98 项 + 你的新增；
   - `node --check`；
   - 编码/BOM/密钥扫描。
3. 全绿才合入 `main`；任何一条不过打回，附失败输出。

## 七、出问题时的边界

- 不确定就问，不要猜着改。
- 不要为了让测试通过而放宽校验、删断言、mock 掉真实路径。
- 一次只做一个批次，做完停下。
