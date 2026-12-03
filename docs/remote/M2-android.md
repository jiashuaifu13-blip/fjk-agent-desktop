# M2：Android 客户端（远程操控）

**状态：第一阶段打通并真机验收（2026-12-03）。** 手机经公网中继连到家中 Gateway，
可列会话、发消息看流式回复、让 Agent 在电脑上真实执行命令。

## 一、链路

```
Android App ──wss://fjksp.cn/remote/client?token=<deviceToken>──┐
                                                                ▼
                                                   Nginx(443) → 中继 127.0.0.1:18791
                                                                ▲ wss://fjksp.cn/remote/agent
                                                   PC Agent（出站，HKCU 自启）
                                                                ▼ ws://127.0.0.1:18789
                                                      OpenClaw Gateway（protocol v4）
```

手机端不直连网关，也不带 `Origin`（带了会被 `CONTROL_UI_ORIGIN_NOT_ALLOWED` 拒）。

## 二、工程

| 项 | 值 |
|---|---|
| 位置 | `apps/android/`（单模块 `com.fjk.remote`） |
| 技术栈 | Kotlin 2.0.21 + Jetpack Compose（BOM 2024.09.00）+ OkHttp 4.12 |
| SDK | compileSdk 34 / minSdk 26 / AGP 8.5.2 / Gradle 8.7 |
| 工具链（本机） | JDK 17 `D:\Android\jdk17`、Gradle `D:\Android\gradle\gradle-8.7`、SDK `D:\Android\Sdk` |
| 依赖缓存 | `GRADLE_USER_HOME=D:\Android\gradle-home`（含阿里云镜像 init 脚本） |
| 构建 | `gradle assembleDebug`（用已安装的 Gradle，绕开 wrapper 发行版下载） |
| 产物 | `app/build/outputs/apk/debug/app-debug.apk`，9.64 MB |

> wrapper 的 `distributionUrl` 指向 `services.gradle.org`，国内会 `Connection reset` 挂死。
> 本机改用已安装的 Gradle 8.7 构建；`gradlew.bat` 仍保留在仓库里。

## 三、代码结构

| 文件 | 职责 |
|---|---|
| `net/WsClient.kt` | OkHttp WebSocket 封装、指数退避重连、ping |
| `net/GatewayProtocol.kt` | v4 握手（challenge → connect）、帧模型、请求 ID 关联、超时 |
| `net/RemoteSession.kt` | 中继连接、会话列表、聊天流式、审批状态、重连后恢复订阅 |
| `data/TokenStore.kt` | AndroidKeyStore AES-GCM 加密存 deviceToken / gatewayToken |
| `data/PairingClient.kt` | `POST /remote/pair` 用 6 位码换 deviceToken |
| `ui/ConnectScreen.kt` | 填 Gateway Token + 配对码 |
| `ui/SessionListScreen.kt` | 会话列表（空态时显示真实错误） |
| `ui/ChatScreen.kt` | 聊天、流式、停止生成 |
| `ui/ApprovalSheet.kt` | 审批卡（当前受设备配对限制，见下） |
| `MainActivity.kt` | 三页导航与状态串联 |

## 四、协议踩坑（都已修复，重要）

### 1. 流式事件名不是 `chat`，是 `agent`

网关的增量是：

```json
{"type":"event","event":"agent","payload":{
  "stream":"assistant","data":{"delta":"…"},"runId":"…","sessionKey":"…"}}
```

`stream` 取值：`lifecycle`（`data.phase` = start/model/end/error）、`execution`（`data.wait.kind`）、
`assistant`（`data.delta`）。依据：桌面端 `GatewayChatAdapter.ts` 的 `processEvent`。

### 2. RPC 结果可能在 `payload` 而不是 `result`

桌面端 Rust/JS 都写了两者兼容，安卓端最初只读 `result`，导致**所有 RPC 拿到空对象**：
会话列表空、且不抛错（空对象不触发异常）。这是“界面没会话也没报错”的真正原因。

```kotlin
obj.optJSONObject("result") ?: obj.optJSONObject("payload")
```

### 3. `includeApprovals` 需要「已配对设备」

```
INVALID_REQUEST: sessions.messages.subscribe includeApprovals requires
a paired device and gateway scope: operator.approvals
```

当前走 operator 连接不满足。已改为**降级订阅**：被拒则不订阅审批但保证聊天可用，
界面提示“审批订阅不可用”。要真正支持审批，需要接 OpenClaw 的 device 配对流程（独立任务）。

### 4. 作用域要带 sessions

`operator.read/write/approvals` 之外还要 `operator.sessions.read` 与 `operator.sessions.write`。

## 五、性能基线（2026-12-03 实测）

同一台机器、同一网关，各打 30 次 `status`：

| 路径 | 建连 | p50 | p90 | p99 |
|---|---|---|---|---|
| 直连网关（loopback） | 4 ms | 43 ms | 54 ms | 144 ms |
| 经公网中继（手机同款） | 559 ms | 288 ms | 380 ms | 778 ms |

结论：
- 中继额外开销 ≈ 245 ms（p50）/ 630 ms（p99）每个 RPC 往返；
- 流式回复只有**首字**受 RTT 影响，后续 token 是单向推送；
- 用户感知的“慢”主体是**模型 TTFT**（桌面端不走中继也一样慢），但**尚无 TTFT 数据**。

## 六、下一步方案（P1：渲染合并，待开工）

### 问题
手机端现在**每个 delta 都 `_chat.value = …`**，一条长回复会触发数百次 Compose 重组，
叠加公网抖动时尤其明显。

### 方案
1. `RemoteSession` 内加 **60 ms 合并窗口**：delta 先写入 `StringBuilder`，
   由定时器每 60 ms flush 一次到 `_chat`；`lifecycle.end/error` 时立即 flush。
2. 消息列表上限（如 200 条）裁剪，避免长会话变慢。
3. 保持“用户消息乐观回显”（已有）。

### 验收
- 连续 20 次对话，列表刷新不卡顿；长回复（>800 字）滚动流畅；
- 与合并前对比：同样 500 个 delta，Compose 重组次数从 ~500 降到 ~9；
- 不改变最终文本完整性（首尾字符一致）。

### 后续（P0/P2/P3，待排期）
- **P0 度量**：桌面 + 手机加 TTFT 埋点（send → 首个 assistant delta），分桶 p50/p95/p99。
- P2 传输：连接预热、断线保活、首屏分页与本地缓存。
- P3 模型：对比 deepseek-flash / chat 的 TTFT；检查网关预热等待。
