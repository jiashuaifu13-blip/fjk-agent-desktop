# FJK Sprint 1 / v0.3.0

基线：ROUND_ACCEPTANCE-2026-12-08 / HEAD=44370e4。按上传的 server.mjs、test-client.mjs 改造；不改 Core、中继、Android、Tauri，不换模型。所有中文文件 UTF-8 无 BOM。

## 交付与已知边界

- 优先：`package.json` + `openclaw.plugin.json` + `dist/index.js` + `dist/task-store.mjs`，纯 JS、仅 Node 内置模块。
- 备用：`ts/index.ts` + `package.typescript.json`，使用宿主已有 `defineToolPlugin` 与 `typebox`。未新增 npm 依赖，不要求 npm install。宿主若没有这些模块，TS 方案不能运行，不自行补装。
- `dist/task-store.mjs` 同时由仓库 MCP server 引用，**不能只复制 server.mjs 而漏掉它**。安装到 OpenClaw 后，插件使用自身目录中的同版副本。
- 本交付包含可运行的 MCP/worker、磁盘批准状态机及插件执行函数；真实 OpenClaw 加载、真实 tools.invoke、宿主身份字段和 Windows 脱离 MCP 的 worker 生命周期均 **未验证**。假宿主测试不算手机链路验收。
- **不能直接声称插件路线已打通。** 如本机不能提供经过认证的“直接 RPC/HTTP 调用来源 + 设备身份”，工具返回 `AUTH_CONTEXT_UNAVAILABLE` 或 `DEVICE_MISMATCH`；不得删掉检查来换取成功。

## 状态流与 API

1. Agent `task_start({prompt,workFolder?,isolation?,permissionMode?,budgetUsd?,maxTurns?,timeoutSeconds?})`：返回 `awaiting_approval`，不 spawn CLI。默认 plan / $0.20 / 44 轮 / 900 秒，沿用环境预算等默认值；模式每轮固定默认 plan。
2. 返回确认信息：`taskId/approvalId/requestDigest/approvalExpiresAt/prompt/permissionMode/mayModifyFiles/workFolder/actualCwd/worktree/configDir/budgetUsd/maxTurns/timeoutSeconds/allowedTools`。目录创建与 git worktree 准备先完成；“不 spawn”不表示准备过程不创建元数据。
3. 手机调用 `tools.invoke`，name=`fjk_task_approve`，args=`{taskId,approvalId,digest:requestDigest}`；拒绝使用 `fjk_task_deny` 同一参数。不要把 deviceId 放入 args。
4. 批准成功后，经已有聊天入口触发 Agent 调 `task_run({taskId})`。也可手机直接调用插件 `fjk_task_run({taskId})`。无须、不尝试 tools.invoke 调 MCP。
5. `task_run` 校验批准文件并一次性消费，落盘 `starting` 后启动独立 Node worker；通常返回 running，最慢等 3 秒后仍可能返回 starting。`task_status/task_wait` 可查询两种执行状态。重复 run 返回原任务，不增加进程。
6. `task_continue({taskId,prompt,permissionMode?,budgetUsd?,maxTurns?,timeoutSeconds?})` 从最新任务续跑；返回新 taskId、parentTaskId、同 rootTaskId/目录/configDir/sessionId，重新进入 awaiting_approval。旧任务结果保留，不提供任意 sessionId 接口。
7. 首轮 `system/init.session_id` **同步立即落盘**；result 同字段核对。预算终止/取消即使没有 result 也保留 init 的会话。首个任务无 init 的历史数据不推断 session。
8. 续跑用 `--resume=<sessionId>`，保持原 cwd/configDir，不重建工作树、不 reset；CLI 使用参数数组启动。init/result ID 不一致标 `SESSION_ID_MISMATCH`，保留原绑定，sessionState=blocked。
9. plan→acceptEdits 必须新请求、新批准；不传模式又回到 plan。不允许 auto/manual/bypassPermissions，不新增 allowedTools，不把 acceptEdits 理解为所有 Shell 命令均获准。CLI 原有配置权限仍生效，worktree 不是安全沙箱。
10. `task_cleanup({taskId})` 对有 sessionId 且未关闭的会话返回 SESSION_ACTIVE；显式 `task_cleanup({taskId,endSession:true})` 关闭整个 rootTaskId 家族，之后清理工作树。活动/待批准后继需先取消。原 cleanup 行为保留：强制移除工作树；无新提交删分支，有提交留分支；**未提交内容会随工作树删除，先 review/保存**。
11. CLI 明确说 session 不存在时返回 SESSION_UNAVAILABLE；其他错误不猜过期、不自动去掉 resume 重试。用户明确选择新开后使用 `task_start({prompt:<用户确认摘要>,recoveryFromTaskId:<旧taskId>})`，复用尚存目录、生成新会话且重新批准；完整历史不会恢复。目录缺失必须人工恢复，不能偷偷换主目录。

## 安装顺序（本地助手执行）

先按 MANIFEST 把文件放到 `D:\pet-desp`；不要写入现有批准记录，不改 CLI 登录配置。运行：

```powershell
Set-Location D:\pet-desp
node --check tools/fjk-task-mcp/server.mjs
node --check extensions/fjk-approval/dist/index.js
node tools/fjk-task-mcp/test-client.mjs
```

测试使用一次性 `.tmp/task-self-test*` 目录，会删除同名旧测试目录；不操作项目真实任务目录，不启动付费 CLI。测试退出后还会留下测试日志与临时仓库，供审阅。

复制纯 JS 插件：

```powershell
$pluginDir = 'C:\Users\付家康\.openclaw\extensions\fjk-approval'
New-Item -ItemType Directory -Path $pluginDir -Force | Out-Null
Copy-Item -Path 'D:\pet-desp\extensions\fjk-approval\*' -Destination $pluginDir -Recurse -Force
openclaw plugins --help
openclaw plugins list
```

启用方式按本机 CLI help 和现有配置核验后执行。文档中的 `openclaw plugins enable fjk-approval`、`openclaw plugins inspect fjk-approval --runtime --json`、`openclaw plugins reload fjk-approval` 是本地验收候选命令；本机支持情况 **未验证**，不以命令存在当作已加载成功。若本机使用 gateway restart，应在现有会话结束后按已有流程重启。

package 同时带用户指定的 `openclaw.runtimeExtensions` 和官方文档使用的 `openclaw.extensions`。本机识别哪个字段以及是否去重 **未验证**；若发现重复注册，只保留本机识别的一组入口，不能同时启用 JS 与 TS 两套运行时。

对 `C:\Users\付家康\.openclaw\openclaw.json` 做合并编辑，保留原有其他配置。在 `mcp.servers.fjk-task.env` 添加 `FJK_APPROVAL_DEVICE_ID`，值为宿主认证上下文中的真实手机设备 ID（设备标识，不是凭据）；保留现有 CLI 路径、价格、日志目录等环境配置。`CLAUDE_CONFIG_DIR` 保持 `D:\ClaudeData`。插件配置位于 `plugins.entries.fjk-approval`，结构示例：

```json
{
  "enabled": true,
  "config": {
    "logDir": "C:\\Users\\付家康\\AppData\\Roaming\\com.fjk.agent\\tasks",
    "serverPath": "D:\\pet-desp\\tools\\fjk-task-mcp\\server.mjs",
    "deviceId": "<HOST_VERIFIED_PHONE_DEVICE_ID>",
    "deviceContextPath": "requesterDeviceId",
    "sourceContextPath": "invocationSource",
    "directInvocationSources": ["gateway-rpc", "gateway-http"]
  }
}
```

**上面两个上下文字段名和来源字符串是待适配契约，不是已确认的 OpenClaw API。** 本地助手须查看已安装 SDK/调用实现，找到实际宿主认证字段，配置为正确路径和值；不能从工具 args、聊天文本、会话名称、可伪造请求头或用户 profile ID 取设备身份。`requesterSenderId` 不应未经核实就当作设备 ID。若宿主根本不暴露来源或设备身份，保持拒绝，报告插件能力不足。

插件工具注册为 optional；需按本机工具策略给直接调用开通这三个名字，例如在已有 `tools.alsoAllow` 中合并。全局 tools.deny 可能也阻止 tools.invoke，不能以“从模型工具列表隐藏”替代来源认证。主 Agent 可见这些名字时也必须因非直接调用来源而拒绝，不依赖模型自觉。

实际手机请求示例（从 task_start 返回值逐字取值，不自行改摘要）：

```json
{"name":"fjk_task_approve","args":{"taskId":"<taskId>","approvalId":"<approvalId>","digest":"<requestDigest>"}}
```

宿主通过 tools.invoke 返回的工具 details 或文本应含 `approvalState:"approved"`；拒绝工具应含 `approvalState:"denied"`。未经批准 task_run 必须返回 APPROVAL_REQUIRED。真实宿主测试还必须验证同一工具名在 Agent 普通回合调用得到拒绝，以及另一设备得到 DEVICE_MISMATCH；两者未通过不能启用写任务。

## TS 备用入口

纯 JS 加载失败且日志明确要求 helper/TS 时才切换：保留 `dist/index.js` 和共享模块，将 `package.typescript.json` 复制为 `package.json`，入口为 `ts/index.ts`。它导入宿主 `openclaw/plugin-sdk/tool-plugin` 与 `typebox`，复用同一 dispatch/磁盘协议。

先看 `openclaw plugins build --help`；若本机支持该源码入口，再执行其支持的 build 流程。**是否必须预编译、是否接受 --entry ./ts/index.ts、能否从安装目录解析宿主依赖，均未验证。** 不提供一个猜测的编译成功承诺；缺少宿主模块时不安装新依赖，不升级 Core。需要宿主已有构建工具时由本地助手使用现有工具产出入口，并按实际产物更新 package。

JS 与 TS 两套都不能加载，或者都拿不到可信直接调用上下文时，插件路线未通过。本轮不修改中继；另案说明必要性后，才考虑在现有 WS 中继链路新增经过设备认证的 approval 控制消息，并由 PC agent 写同一批准记录。禁止退回“聊天说已确认即可执行”。

## 持久化、预算、重启与故障

- `%APPDATA%\com.fjk.agent\tasks\<taskId>.json` v2；原 id/status/usage/worktree 等字段保留。新增会话关联、prompt/configDir、批准字段、执行时间、workerPid、result 标记和 runnerConfig。
- `runnerConfig` 仅保存 CLI 路径、测试参数模板、预算单价（不复制进程环境、不保存凭据），纳入摘要，避免插件进程和 MCP 进程启动配置不同。生产不应配置测试用 FJK_TASK_ARGS_JSON；其参数也会成为状态正文的一部分。
- `tasks/approvals/<approvalId>.json` 保存 approved/denied、设备、摘要、过期与 consumedAt；任务摘要绑定提示词/目录/worktree/session/模式/预算/轮次/超时/设备/CLI 启动配置。5 分钟从准备时起算，批准与执行均检查有效期。
- `.mutation.lock` 只保护短同步事务；互斥覆盖所有 MCP 实例、批准插件和 run 协调进程。锁冲突返回 STORAGE_LOCKED，调用方可稍后重试，不启动 CLI。
- `starting` 先落盘，之后才启动 worker。已消费但未启动或启动结果不明时，不使用旧批准重试；取消故障请求后重新准备、新确认。starting 状态需要核对 worker 存活，不靠猜测重放。
- `running` 由独立 worker 持有 CLI、超时与预算监控；MCP 正常退出或被重启不杀 worker。进度与 init 均落盘，手机/其他 MCP 实例从磁盘查询。Windows 网关若用会清理整个 Job 的方式终止子树，detached 能否存活仍需本地验证。
- 取消通过 `tasks/controls/<taskId>.cancel.json` 通知原 worker，worker 校验自身 PID、杀 CLI 进程树，再落终态；避免 Windows 对远端 worker 的 SIGTERM 直接强杀。所有任务 ID 唯一，控制文件不跨任务复用。
- 进程只留 PID 不能完全证明身份；worker 消失而 CLI 疑似仍存活时返回 PROCESS_IDENTITY_UNVERIFIED，交操作员核实，不按一个可能复用的 PID 盲杀。
- 控制锁所有者崩溃可能留 stale lock。先停请求、核实文件中的 pid 对应进程已退出且没有未完成写入，备份状态，再由本地助手删除该锁。代码不自动抢走身份不明的锁。损坏状态返回 STATE_CORRUPT，先处理损坏文件，不能静默忽略潜在运行任务来突破单并发。
- v1 JSON 可查询；没有可靠 sessionId 时续跑 SESSION_UNKNOWN，不扫描猜测 CLI 私有目录。预算是现有 token 单价估算、以事件到达检查并杀进程，存在启动和事件间隔开销，**不是上游硬账单限额**。

## 威胁模型

用户已实测主 Agent 没有 tools.invoke；但是注册的插件工具本身也可能被直接暴露给模型。因此实现不只依靠该事实，而要求宿主证明调用来自直接 RPC/HTTP 且属于指定手机设备。只认宿主上下文，不接受 args 中的 approved/deviceId/source。缺失上下文拒绝，不允许兼容开关关闭认证。

本设计覆盖网关模型/提示注入伪造批准；**不防同账号本地进程写文件**，也不防已经获准执行 Bash 的 Claude Code 进程、其子代理或恶意本地插件改写同账号数据。同一 OS 身份下，落盘批准不是操作系统级安全边界。worktree 仅隔离 Git 工作内容，不隔离文件系统访问。

## 验收与原 41 项迁移

`node tools/fjk-task-mcp/test-client.mjs` 必须退出 0 并输出 ALL PASS。原 41 个检查位置/覆盖项保留，只有两个预期随新语义修改：工具清单 6→8；MCP 崩溃测试改为“独立 worker 可完成”。原测试中的启动操作经测试专用 helper 先调用同一批准函数、再 task_run，生产无自动批准开关。

新增检查使用真正 Node 假 CLI，记录 argv/cwd/CLAUDE_CONFIG_DIR/spawnCount；验证 init 即时落盘、result 无末尾换行、分块 JSON、取消/预算无 result、resume 参数和目录、ID 不一致、v1 兼容、清理保护、新开降级、逐次权限、摘要/设备/时效、重放、消费崩溃、单并发和跨实例。插件注册/调用使用宿主契约替身，不能当作真实网关 RPC 成功。

真实宿主验收清单：JS 或 TS 加载成功；tools.invoke 批准/拒绝成功；Agent 直接调用批准失败；其他设备失败；批准前没有 CLI；批准后 MCP task_run 启动一次；MCP 重启后 worker 继续受预算/超时控制。Android 确认 UI 留下一轮。

参考（官方文档，用于解释候选 SDK 形状，不代表用户版本已验证）：
- https://docs.openclaw.ai/plugins/tool-plugins
- https://docs.openclaw.ai/plugins/sdk-entrypoints/define-tool-plugin
- https://docs.openclaw.ai/plugins/manifest
- https://docs.openclaw.ai/gateway/tools-invoke-http-api


## 本地适配记录（2026-12-08，Windows / OpenClaw 2026.11.6）

本机宿主不提供 `invocationSource` / `requesterDeviceId`。实测可信字段为：

- `context.runId`：Agent 回合存在、直接 RPC/HTTP 调用不存在 → 用于区分「模型调用」与「直接调用」；
- `context.approvalReviewerDeviceIds`：来自签名 `connect.device`（gateway `tools.invoke` 把 `i.connect.device.id` 传给 `approvalReviewerDeviceId`，再由工具层转成数组）。

`dist/index.js` 的 `trustedDevice()` 已按上述字段改写，仍为 fail-closed；配置项 `deviceContextPath` / `sourceContextPath` / `directInvocationSources` 目前不再参与判定，仅为兼容保留。

已实测：插件经 `plugins.entries.fjk-approval` + `plugins.allow` 热加载；`tools.invoke` 可达 approve/deny/run；无签名设备时返回 `AUTH_CONTEXT_UNAVAILABLE`；Agent 回合调用同一工具返回 `AUTH_CONTEXT_UNAVAILABLE (runId present)`。