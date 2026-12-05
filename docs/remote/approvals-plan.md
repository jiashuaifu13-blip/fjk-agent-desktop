# 手机端审批：D → A 执行方案（已定稿，2026-12-05）

**状态：用户已确认范围，可进入实施。**

## 用户决策（2026-12-05）

| 议题 | 决定 |
|---|---|
| 是否给手机 `operator.admin` | **接受**，直接给全权 |
| 38 秒审批窗口是否够用 | **够用**，无需加通知或改超时设计 |
| 是否先做 revoke 再放开 admin | **不需要**。手机丢失的兜底手段是关服务器 / 卸载网关 |
| 因此不做的项 | `fjk-remote revoke` 子命令、令牌 TTL 缩短，均**移出本轮范围** |

## 一、实测结论（决定方案的关键事实）

经公网中继（手机同一路径）实测三种 scope 组合：

| scopes | `includeApprovals:true` |
|---|---|
| read + write + sessions + **approvals** | ❌ `requires a paired device and gateway scope: operator.approvals` |
| read + write + sessions + **admin**（不含 approvals） | ✅ 成功 162 ms |
| admin + read + write + sessions + approvals | ✅ 成功 154 ms |

另外：`sessions.messages.subscribe` 的 schema 把 `includeApprovals` 定义为**常量 true**——
传 `false` 会报 `at /includeApprovals: must be equal to constant`（不传该字段合法）。

`openclaw qr`（官方设备配对）当前不可用，报错要求 `gateway.publicOrigin` / device-pair publicUrl /
tailscale / `bind=lan`。

**因此：手机要收审批，实际条件是连接拥有 `operator.admin`。**

## 二、D 阶段：修正降级逻辑与错误提示

### 现状问题

`RemoteSession.subscribe()` 的降级写法：

```kotlin
try { subscribe(includeApprovals = true) }
catch { approvalUnavailable = true; subscribe(includeApprovals = false) }  // ← 非法值，必然失败
```

后果：第二次失败的错误覆盖了真实原因，用户看到的是
`invalid sessions.messages.subscribe params: at /includeApprovals: must be equal to constant`，
而不是"缺少审批权限"。

### 改动点（D1）

| 文件 | 改动 |
|---|---|
| `net/RemoteSession.kt` | 降级重试改为**不传** `includeApprovals` 字段（不是传 false） |
| `net/RemoteSession.kt` | 首次失败的原因单独保存（`approvalError`），不要用第二次的异常覆盖 |
| `ui/ChatScreen.kt`（可选） | 把审批不可用提示从"红字错误"改为顶部灰色提示条，不干扰对话 |

### 验收标准（D）

1. `gradle assembleDebug` 通过
2. 手机未开 admin：连接后**只出现一条提示**"手机端暂不支持审批（需管理员权限），聊天不受影响"，不出现 `must be equal to constant`
3. 聊天、流式、停止生成、执行命令全部正常（回归）
4. nginx 日志仍无 `?token=`

### 难度与返工

| 项 | 评估 |
|---|---|
| 工作量 | 2 小时（含构建 + 装机验证） |
| 难度 | 低（单文件、逻辑清晰） |
| 返工风险 | **低（~5%）**。A 阶段启用 admin 后第一次订阅就会成功，降级分支自然不再触发，无需回改 |

## 三、A 阶段：给手机授予 `operator.admin`

### 改动点

| 文件 | 改动 |
|---|---|
| `net/GatewayProtocol.kt` | connect 的 `scopes` 增加 `operator.admin`（保留 approvals/sessions） |
| `ui/ApprovalSheet.kt` | 核对事件字段（见下方风险） |
| `net/RemoteSession.kt` | 打开审批事件处理（`session.approval` / `exec.approval.requested` / `exec.approval.resolved`） |

### 配套安全措施（用户已决定：本轮不做）

| 项 | 内容 | 原因 |
|---|---|---|
| ~~A-sec1~~ | ~~中继增加 revoke 子命令~~ | **移出范围**（用户兜底手段是关服务器/卸载网关） |
| ~~A-sec2~~ | ~~令牌 TTL 缩短~~ | **移出范围**（同上） |
| A-sec3 | 手机端审批卡明确显示"该操作将在电脑上执行" | 防误点 |

### 验收标准（A）

1. `assembleDebug` 通过，装机
2. 触发一次真实 exec 审批（如让 Agent 执行 `whoami`）：手机**在 38 秒内**收到卡片
3. 点「允许」→ 电脑上命令真实执行；点「拒绝」→ 命令未执行
4. 审批结束后卡片自动消失；超时后不残留
5. 聊天/流式/执行回归通过
6. （移出范围）吊销命令不做

### 难度与返工

| 项 | 评估 |
|---|---|
| 工作量 | 约 0.5 天（scopes 0.5 小时 + 事件字段核对 1 小时 + 真机审批验收 2–3 小时） |
| 难度 | 中低（改动小，但验收需要真实审批，受 38 秒窗口限制） |
| 返工风险 | **中（~25–30%）** |

返工的三个具体来源：

| 风险 | 说明 | 概率 | 应对 |
|---|---|---|---|
| 审批事件字段与 `ApprovalSheet` 预期不符 | 我们从未通过手机路径收到过真实审批事件；桌面端用的是 `request`/`approval` 内层字段，手机端解析未必一致 | 中 | 先用日志抓一次真实事件再定字段；必要时改解析 |
| 审批卡在手机上无法在 38 秒内响应 | 手机需要亮屏、切 App，用户可能来不及 | 中 | 加通知/声音提醒；或把审批超时视作拒绝并在手机端显示 |
| 后续改走 C（桌面桥）或 B（设备配对） | 那时 admin scope 要撤回、`GatewayProtocol` 一行回改 + 重装 APK | 中低 | 影响面只有一个常量数组，回改成本极低 |

## 四、执行顺序与提交拆分

| 批次 | 内容 | 提交信息 | 预估 |
|---|---|---|---|
| D | 降级修正 + 提示语 | `fix(android): 审批订阅降级改为省略字段，并修正误导性报错` | 2 小时 |
| A1 | scopes 增加 operator.admin | `feat(android): 手机端启用 operator.admin 以接收审批` | 0.5 小时 |
| A2 | 审批卡字段核对 + 真机验收 | `fix(android): 对齐审批事件字段并完成真机验收` | 半天 |

## 五、必须确认的前置条件

1. `operator.admin` 授予手机是否可接受（安全权衡，最终由用户决定）
2. 审批超时 38 秒内响应是否现实；若否，需要先设计"超时告知"而非静默失败
3. 是否需要先做 `revoke` 再启用 admin（建议是：先有吊销能力，再放开权限）
