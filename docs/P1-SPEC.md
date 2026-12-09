# P1 阶段规格（Codex 必读）

前提：P0 已完成并真机验证（见 `docs/ROADMAP-A.md` P0 段、STATE 的 `ROUND_P0-COMPLETE`）。
基线：`main` = `11f4a51`，自测 111 项全绿。

**一次做完 P1 的全部子项**（按 §6.1 工作模式），只在四种情况下停下来问。

## 验收基线（每次改完都要满足）

```powershell
node --check tools/fjk-task-mcp/server.mjs
node --check extensions/fjk-approval/dist/index.js
node --check extensions/fjk-approval/dist/task-store.mjs
node tools/fjk-task-mcp/test-client.mjs     # 当前 111 项，只许增加
```

`extensions/fjk-approval/dist/task-store.mjs` 是新旧协议共享文件，改动必须保持 v1/v2 任务可读。

---

## P1-1：任务列表 / 详情

### 插件新增工具 `fjk_task_list`

不要 spawn 子进程，直接读磁盘（插件已经 import 了 `allTasks`）：

```js
// 参数：{ limit?: number }  limit 默认 20，上限 50
// 鉴权：trustedDevice(context, config)
// 返回：
{
  ok: true,
  count: 12,
  tasks: [{
    taskId, status, prompt,          // prompt 截断到 120 字
    createdAt, endedAt,
    elapsedMs,                        // endedAt - createdAt，运行时用 now
    cost,                             // 复用 server 的估算逻辑；拿不到就用 0
    branch,                           // worktree.branch，没有则 null
    workFolder, permissionMode,
    tail                              // 日志尾 ≤400 字，没有则空串
  }]
}
```

- 排序：`createdAt` 倒序。
- 允许返回终态任务（completed/failed/cancelled），这是历史列表。
- 不返回 `runnerConfig`、`configDir` 等内部字段。

`openclaw.plugin.json` 的 `contracts.tools` 同步加 `fjk_task_list`，版本 0.5.0。

### Android 任务页

- `MainActivity.kt`：会话页顶部加「任务」入口（与「会话列表」并列），`page = "tasks"`。
- 新增 `ui/TasksScreen.kt`：
  - 列表项显示：状态徽标（运行中/待批准/完成/失败/已取消）、提示词首行（1 行省略）、耗时、花费、分支；
  - 点击展开详情（同屏展开即可，不用弹窗）：完整提示词、workFolder、permissionMode、日志尾（等宽字体、可滚动）、taskId；
  - 顶部「刷新」按钮 + 进入页面自动拉一次；下拉不做，避免引入新依赖。
- `RemoteSession.kt`：`suspend fun taskList(limit: Int = 20): List<TaskSummary>`，走 `tools.invoke fjk_task_list`。
- 只读页面，不要在这里启动或取消任务（取消仍在任务卡上）。

---

## P1-2：续跑入口

### 插件新增工具 `fjk_task_continue`

```js
// 参数：{ taskId, prompt, permissionMode?: 'plan'|'acceptEdits' }
// 鉴权：trustedDevice
// 实现：execFile(process.execPath, [serverPath, '--continue-task', taskId, promptFile])
//   prompt 走临时文件，避免命令行长度/转义问题
// 返回：新的待批准任务视图（status 必须是 awaiting_approval）
// 硬性：不得在这里启动 CLI；启动仍然只能由 fjk_task_run 触发
```

MCP 侧新增 CLI 分支 `--continue-task <taskId> <promptFile>`：读 prompt → 调现有 `continueTask`，
并把新任务标记 `route='hard'`（与 `--create-task` 一致），这样它同样受「手机唯一启动方」约束。

### Android

- 任务详情页底部「继续这个任务」按钮 → 打开一个简单输入框（复用现有输入框组件即可）→
  调 `fjk_task_continue` → 成功后回到聊天页，新任务会以任务卡形式出现，**必须重新批准**。
- 提权（`plan` → `acceptEdits`）默认关闭：只有用户在详情页显式勾选「允许修改文件」才传 `acceptEdits`。

---

## P1-3a：桌面端只读待批准列表（本轮做）

- `apps/desktop/src/components/RemoteCard.tsx` 旁边新增 `TaskApprovalCard.tsx`（只读）：
  显示当前待批准任务（提示词、目录、预算、模式）+ 一行提示「请在手机上批准」。
- 数据来源：桌面端已在跑 PC Agent；通过网关 `tools.invoke fjk_task_pending` 读取（桌面端复用现有
  gateway 连接方式，不要新开一套传输）。
- **不做**：桌面端点击批准（那需要 Ed25519 设备签名，见 P1-3b）。

## P1-3b：桌面端可批准（本轮暂不做，需单独批准）

需要在 `src-tauri` 增加 Ed25519 依赖并对 `connect.device` 签名。属于「新增依赖」，
必须由维护方拍板后单独开一轮。

---

## 测试要求

在 `tools/fjk-task-mcp/test-client.mjs` **新增**（不改旧断言）：

- `fjk_task_list` 返回按 createdAt 倒序、最多 limit 条、不含内部字段；
- 终态任务出现在列表里；
- `fjk_task_continue` 产生 `awaiting_approval` 且 `route='hard'`，spawnCount 不增加；
- 续跑任务经 MCP `task_run` 被拒（`CONTROL_PLANE_REQUIRED`）；
- 续跑任务经 `fjk_task_run`（phone-control-plane）可启动。

目标：`PASS >= 120 FAIL = 0`。

## Android 构建

```powershell
$env:JAVA_HOME='D:\Android\jdk17'; $env:GRADLE_USER_HOME='D:\Android\gradle-home'
$env:ANDROID_HOME='D:\Android\Sdk'; $env:ANDROID_SDK_ROOT='D:\Android\Sdk'
cd D:\pet-desp-codex\apps\android
D:\Android\gradle\gradle-8.7\bin\gradle.bat assembleDebug
```

## 交付

- 提交在 `codex/p0`（沿用当前分支），每个子项一个 commit，不 push；
- 回报：子项 commit 号、最终测试输出、Android 构建结果、未验证项、风险。