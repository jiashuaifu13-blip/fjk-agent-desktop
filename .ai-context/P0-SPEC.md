# P0 阶段规格（Codex 必读，2026-12-09 修订）

本文件是 `docs/ROADMAP-A.md` 中 P0 的**可实现规格**。与 ROADMAP 冲突时以本文件为准。

## 0. 上一轮失败的原因（先看，别再犯）

你按“待批准任务一律占用槽位”实现 `assertIdle`，结果全量回归崩在既有测试上：

```
== 9 之前 ==
uncaught INVALID_ID (task-store.mjs:14 validId)
```

根因：`test-client.mjs` 里有一段**跨 MCP 实例并发测试**，它会故意同时创建**两个待批准任务**
（`concurrent1`、`concurrent2`），用来验证「两个实例抢同一个槽位时只启动一次 CLI」。
你的规则让第二个 `task_start` 返回 `TASK_BUSY`，于是 `approve(concurrent2)` 拿到 `undefined` 的 taskId → `INVALID_ID`。

**结论：不能无条件禁止第二个待批准任务。** 规则必须收窄。

## 1. P0-1a：待批准占用槽位（收窄版）

改 `tools/fjk-task-mcp/server.mjs` 的 `assertIdle`，**只让硬路由任务占用**：

```js
const live=allTasks(LOG_DIR).find(t=>t.id!==exceptId && (
  (t.route==='hard' && t.status==='awaiting_approval' && Date.parse(t.approvalExpiresAt)>Date.now()) ||
  (LIVE.has(t.status) && (t.status==='starting' || pidAlive(t.pid) || pidAlive(t.workerPid)))))
```

为什么不加 `route` 就把 `route` 写进 JSON 没用：`serializeTask` 只写 `EXTRA_FIELDS` 里的字段。
所以先改 `extensions/fjk-approval/dist/task-store.mjs`，在 `EXTRA_FIELDS` 末尾加 `'route'`（本批只加这一个）。

`runTask` 守卫：

```js
async function runTask(args, origin='mcp') {
  ...
  task=getTask(args.taskId)
  if(task.route==='hard' && origin!=='phone-control-plane') throw fault('CONTROL_PLANE_REQUIRED')
```

CLI 分支传 `'phone-control-plane'`：`await runTask({taskId:...},'phone-control-plane')`。

### 测试（对应 `test-client.mjs` 的 sprintTests 开头）

先把首个任务标成 hard，**再**验证第二个被拒；顺序不能反：

```js
const p=await prepared(a,'hold-init',{isolation:'worktree',workFolder:REPO})
check('准备状态 awaiting_approval',p.status==='awaiting_approval',p)
check('批准前 CLI spawnCount=0',count()===0)
const hard=disk(p.taskId);hard.route='hard';write(hard)          // 先把 p 变成硬路由任务
const blocked=await prepared(a)
check('硬路由待批准任务占用槽位（第二个返回 TASK_BUSY）',blocked.code==='TASK_BUSY',blocked)
const hardRun=await call(a,'task_run',{taskId:p.taskId})
check('硬路由任务经 MCP task_run 返回 CONTROL_PLANE_REQUIRED',hardRun.code==='CONTROL_PLANE_REQUIRED' && count()===0,hardRun)
hard.route=null;write(hard)                                      // 复原，后续测试按旧路径跑
```

**不要**在 `prepared(a)` 之后再放一行无用的 `const busy=await prepared(a)`——那会额外创建一个残留的待批准任务，污染后面的单并发断言。

预期：`PASS=100 FAIL=0`（98 旧 + 2 新）。

## 2. P0-1b：`fjk_task_create`（硬路由创建入口）

插件 `extensions/fjk-approval/dist/index.js`：

- `TOOL_NAMES` 加 `'fjk_task_create'`；`openclaw.plugin.json` 的 `contracts.tools` 同步；版本 `0.4.0`。
- schema 必填 `prompt`、`requestId`；可选 `workFolder`、`permissionMode`（`plan`|`acceptEdits`）。
- 鉴权沿用 `trustedDevice`：**必须**同时满足「无 runId」+「approvalReviewerDeviceIds 匹配」。
- 执行方式：写临时 JSON（含 `requestId`、`creatorDeviceId`、`requestHash`）→
  `execFile(process.execPath,[serverPath,'--create-task',tmp])` → 解析 stdout JSON。
- 返回原样透传：成功 `{taskId,status:'awaiting_approval',approvalId,requestDigest,...}`；
  失败 `{code,error}`，其中 `TASK_BUSY`、`REQUEST_CONFLICT` 要能透给客户端。

MCP 侧 `--create-task`：

- `createHardTask(payload)`：`validId(requestId)` → 查幂等 → 同 `requestId` 且同 `requestHash`
  返回既有任务；**不同 `requestHash` 抛 `REQUEST_CONFLICT`** → 否则 `startTask(args,{route:'hard',requestId,requestHash,creatorDeviceId})`。
- `startTask` 增加第二参数，把四个字段写进任务对象；同时对 MCP 外部传入的 `route/requestId/requestHash/creatorDeviceId`
  **一律拒绝**（`INVALID_ARGUMENT`），防止模型伪造。
- 幂等查询用 `task-store.mjs` 新增的 `findByRequestId(dir,requestId,creatorDeviceId)`。

## 3. P0-1c：Android 分流

`apps/android/app/src/main/java/com/fjk/remote/net/RemoteSession.kt`：

- 新增发送前判定：文本命中 `/task `、`派活：`、`让 Claude `、`让 Claude Code `（大小写/全半角空格不敏感）
  且冒号/前缀后正文非空 → 走硬路由。
- 硬路由：生成并**持久保持** `requestId`（同一条消息重试必须复用同一个），调 `tools.invoke fjk_task_create`；
  **该消息不再发给 Agent**（不发 `chat.send`）。
- 未命中 → 原聊天路径，行为不变。
- 创建失败 → 只把错误显示给用户，**不回退给 Agent**。

`MainActivity.kt` / `ChatScreen.kt`：

- 任务卡展示：准备中 / 待批准 / 运行中 / 完成 / 失败；允许 / 拒绝按钮（已有）。
- 结果通过**独立状态**渲染（例如 `taskOutcomes: Map<taskId, Outcome>`），
  **不要**把结果塞进 `messages`（历史恢复会覆盖）。

## 4. P0-2：结果回写

- `fjk_task_pending` 已能按 taskId 查；扩展为可查终态（completed/failed）并返回
  结论摘要（≤400 字）、花费、耗时、分支名、状态。
- 手机端轮询到终态后，任务卡转为结果卡，5 秒内可见。

## 5. P0-3：取消与过期清理

- 手机任务卡增加「取消」→ `tools.invoke fjk_task_cancel`（插件新增薄封装，调 `--cancel-task <id>`），
  或复用现有 `task_cancel` 路径。取消后**校验进程树已退出**（`taskkill` 的退出码要检查，不能盲杀就报成功）。
- 过期待批任务：`fjk_task_pending` 里过滤掉 `approvalExpiresAt < now` 的条目；且不阻塞新任务（由 `route==='hard'` 收窄规则保证）。

## 6. 门禁

- 每完成一个子项跑一次 `node tools/fjk-task-mcp/test-client.mjs`，全绿才继续。
- 全部完成后：三个 `node --check` + 完整回归（≥100 项，FAIL 0，exit 0）+ Android `assembleDebug` 通过。
- **不许**为凑绿改旧断言语义；确实需要改，按 AGENTS.md §6.1 停下来问。
- 提交在 `codex/p0`，每个子项一个 commit，不 push。