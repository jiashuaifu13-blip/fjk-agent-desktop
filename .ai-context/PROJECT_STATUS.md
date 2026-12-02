# Project Status

## 当前阶段

Phase 0 / Phase 1 完成，Phase 2 基本完成，Phase 3（桌宠整合）已大幅推进，Phase 6（产品化）起步并已产出可安装包。**语音链路、人格卡、长期记忆、审批保护、称呼头像均已落地**（详见下方「2026-12-02 现状补记」）。

> 注：本文件曾误记为「Phase 3 完成」。经核对真实源码并完成 Phase 0 收尾后，现状如下。
>
> 注（2026-12-02）：本文件此前停留在 2026-11-24 的状态，之后 38 个提交（语音 P1–P3、人格卡、
> 长期记忆、审批保护、称呼头像、亮色主题与 UI 性能等）未同步。本次已补记到「2026-12-02 现状补记」，
> 并把阶段号、构建体积等过时数字改正。

## 真实状态概述

- OpenClaw 已验证可作为 FJK Agent Core（Gateway / DeepSeek 模型 / Agent / Session / Tool / Approval 链路跑通）。
- 统一状态层 `packages/agent-state/` 已实现并通过测试（真实代码，非 Mock）。
- `packages/agent-state/AgentStateReducer.js` 已落地为桌面端 AgentState 唯一行为状态源：消费本地请求意图、Gateway 事件与连接状态，支持 runId / seq / ts 隔离、终态 1500ms 回落与可注入时钟测试。
- Deepseek-pet 已作为 gitlink 引入，但 `.gitmodules` 缺失，属「未正确注册的子模块」状态。
- FJK Desktop 前端已建 `/apps/desktop/`（Tauri 2 + React + TS），终端 + 桌宠最小闭环已实现、构建通过。
- **Terminal 已接入真实 Gateway**：WS 连接位于 Rust 侧（`src-tauri/src/gateway.rs`），握手不带 `Origin` 头，避免 OpenClaw 对「浏览器来源 + 共享 token」清空 operator scopes；桌面端真实对话往返成功。
- **AgentState 已改为事件驱动**：`gateway://event` / `gateway://state` → `AgentStateReducer` → `AgentToPetState` → `PetStateMachine`；`ChatController` 不再直接持有或写入 `PetStateMachine`。
- Gateway 错误已映射为未授权 / 未配对 / 来源拒绝 / 离线 / 超时 / 配置等状态并在 UI 呈现。
- **release 发布形态已完成回归**：`npm run tauri build` 成功，生成 `apps/desktop/src-tauri/target/release/fjk-desktop.exe`（**43.11 MiB**，2026-11-29 构建；首次回归时为 20.24 MB）；直接运行 release exe 已验证窗口启动、Gateway 连接、真实流式对话和正常退出。
- NSIS 安装包已生成并完成安装/运行/卸载回归（详见下文「Release 安装包回归（NSIS）」）；MSI、代码签名、自动更新仍未做。
- **Approval 链路已完成**：订阅 `sessions.messages.subscribe(includeApprovals)` + 审批卡片 + `exec.approval.resolve`；allow（命令真实执行）与 deny（user-denied、命令未执行）均已实测。
- **Connection State / Log Viewer / Settings 只读概览均已完成并界面实测**：连接状态与最近错误、最近 200 条运行事件（可展开/清空）、模型/工具数量/当前 Session/总数（缺失显示「未提供」）。
- **GatewayChatAdapter 订阅顺序已修复**：先注册 `onEvent` 再 `sendMessage`，并缓冲 runId 未知前的早到事件；普通对话正常，快速失败场景未实测。
- Gateway Client 接口已定义（`packages/gateway-client/`，仅类型/接口，未实现）。
- 远程仓库 `origin` 已配置并持续推送 `main`。
- 尚未有任何 Extensions。

## 阶段进度对照

| 阶段 | 目标 | 真实状态 | 证据 / 说明 |
|---|---|---|---|
| Phase 0 | OpenClaw 调查与基础验证 | ✅ **完成** | P0-001~023 全部完成；技术选型报告 GO（OpenClaw 作为 Agent Core） |
| Phase 1 | FJK Desktop 基础框架（Tauri 2 + React + TS + Rust） | ✅ **主体完成** | Rust Gateway 通道、权限探测、错误映射、事件驱动 AgentState、Connection State / Log Viewer / Settings、release 与 NSIS 回归均已完成 |
| Phase 2 | Agent Desktop Terminal | ✅ **基本完成** | 真实对话/流式/断线、Approval、Connection State、Log Viewer、Settings（只读 + 工具 Profile/工具开关/执行模式 + 模型回滚）、Session 列表/切换/新建/删除/切换加载历史、UI 布局、自动重连均已验证 |
| Phase 3 | Deepseek-pet 桌宠整合 | 🟢 **大部分完成** | 3A 审计、AgentState→PetState 驱动、人格卡驱动（关键词→情绪权重）、语音/唱歌动作联动（P1.5）、消息内嵌语音条均已落地；3B/3C/3E 剩余为动作包扩充与主动互动 |
| Phase 4 | Blog Adapter | **未开始** | 无对应代码 |
| Phase 5 | Local Project / Git / GitHub | **未开始** | 无对应产品功能代码 |
| Phase 6 | 产品化 | 🟢 **可用** | NSIS 安装包 37.26 MiB 完成安装/运行/卸载回归；首启环境向导、一键修复网关、密钥/模型一键配置、称呼头像自定义已落地；MSI、代码签名、自动更新未做 |
| Phase 7 | 桌宠动作扩展 | 🟡 **部分** | 34 个动作可用；唱歌/说话/音乐播放已联动；101 动作扩充与主动互动未做 |

## 2026-12-02 现状补记（11-24 之后完成的功能）

> 来源：`git log 8c637e2..6648fd0`（38 个提交、120 文件、+15160/−119）。逐条明细见
> `CHANGELOG.md` 的「2026-12-02 — 补记」条目。

### 已完成并实测

| 能力 | 代码 | 验证程度 |
|---|---|---|
| 语音条（Edge TTS 朗读回复） | `src-tauri/src/voice.rs`、`resources/voice_tts.cjs`、`src/components/VoiceBar.tsx` | ✅ 实测合成 2.3 s / 24 KB；超时与 ESM 两处缺陷已修 |
| 本地音色引擎（GPT-SoVITS v2） | `src-tauri/src/local_tts.rs`（28.5 KB） | ✅ 冷启动 15–23 s；RTF 0.25–0.63；退出/空闲回收与孤儿进程清理实测 |
| 多音色（温柔/可爱/原声） | `models/<model>/styles/<id>/` 约定 | ✅ 温柔长句中位 f0 238.6 Hz vs 参考 237.2 Hz |
| 语速三档（1.00/1.12/1.25） | `LocalTtsConfig.speed` | ✅ 47 字：11.80 s → 9.88 s → 9.10 s |
| 自动朗读（生成结束触发） | `src/voice/player.ts` + `useAutoRead` | ⚠️ 代码与构建已验证，**UI 行为待用户确认** |
| 纯语音回复（完整朗读、不丢字） | `src/voice/document.ts` + `player.ts` | ✅ 494 字《长恨歌》10 段 110.9 s，覆盖校验逐字一致；**UI 按钮待用户确认** |
| 唱歌播放器（本地音乐 + 动作联动） | `src-tauri/src/music.rs`、`MusicPlayer.tsx` | ✅ 播放/目录/联动实测 |
| 人格卡（V2/V3 / 纯文本 / 导出） | `persona.rs`、`persona_card.rs`（26.5 KB）、`persona_export.rs` | ✅ 导入/导出/出厂包实测（7+2 单测） |
| 长期记忆（写入脚本 + AGENTS 规范 + 日记） | `memory.rs`、`fjk-mem.ps1` | ✅ 初始化/归档/日记实测 |
| 审批保护（一键启用基线策略） | `guard.rs`、`policy.baseline.json` | ✅ 写入与回退实测 |
| 称呼与头像自定义 | `identity.rs`、`IdentityCard.tsx` | ✅ 真机联调（临时 APPDATA 往返）；**界面点选待用户确认** |
| 首启环境向导 / 一键修复网关 | `env_check.rs`、`onboarding.rs`、`gateway_repair.rs`（15 KB）、`SetupWizard.tsx`、`ConnectionRepair.tsx` | ✅ 三级兜底启动与「服务未安装」场景实测 |
| 桌面控制 `fjkctl` | `src/bin/fjkctl.rs`（1066 行） | ✅ 截图/点击/输入/窗口枚举实测 |
| 内存治理 P0 | `gateway_launch.rs`、`housekeeping.rs` | ✅ 实测：网关主堆 235 MB、worker 合计 948 MB、空闲 RSS 40–88 MB |

### 明确未做

- **唱歌（SVS / RVC）**：用户 2026-11-29 决定暂不做。现状只有「播放本地音频 + 桌宠哼歌动作」，
  没有歌声合成能力（GPT-SoVITS 只能说话）。
- 语音的流式合成（`media_type` 仍是 wav、`streaming_mode = false`），首字延迟依赖分段 + 预取。
- 朗读文本清洗仍是最小集（去 `[[mood]]`、代码块）；表格/列表/链接会被念成符号。
- MSI 安装包、代码签名、自动更新。
- 文档自发维护（本次是补记，没有机制保证后续同步）。

## Phase 0 子任务明细

| 范围 | 状态 |
|---|---|
| P0-001 项目总纲 / P0-002 AI context / P0-003 Git 基线 | ✅ 完成 |
| P0-004 Deepseek-pet 导入 / P0-005 架构审计 / P0-006 集成边界 / P0-007 AgentState 适配器 | ✅ 完成 |
| P0-008 OpenClaw 安装 / P0-009 Windows Gateway / P0-010 DeepSeek Provider / P0-011 模型推理 | ✅ 完成 |
| P0-012 模型传输 / P0-013 Agent Runtime / P0-014 Session 持久化 / P0-015 Tool + Approval 链路 | ✅ 完成 |
| P0-016 Gateway 事件语义调查 | ✅ 完成 |
| P0-017 Gateway 认证契约 | ✅ 完成 |
| P0-018 Agent turn 事件 / P0-019 Tool 事件 / P0-020 Approval 事件 | ✅ 完成 |
| P0-021 事件→AgentState 映射 / P0-022 Gateway Client 接口 / P0-023 Phase 0 最终技术选型报告 | ✅ 完成 |

## 已实现且验证的功能

- `packages/agent-state/AgentStates.js` — 统一 7 状态（offline/idle/thinking/working/waiting_approval/completed/failed）。
- `packages/agent-state/AgentToPetState.js` — AgentState → PetState 语义适配。
- `packages/agent-state/GatewayEventToAgentState.js` — Gateway 事件 → AgentState 单事件映射。
- `packages/agent-state/AgentStateReducer.js` — AgentState 权威 reducer/service；支持本地 request-started / request-settled、Gateway event、connection state、runId 隔离、seq/ts 乱序保护、终态 1500ms 回落与 epoch 防竞态。
- `packages/agent-state/AgentStateReducer.test.mjs` — reducer 测试；当前 10/10 通过。
- `apps/desktop/src/chat/ChatController.js` — 不再持有 `PetStateMachine`；只 dispatch 本地 Agent action，保留原有聊天流式逻辑。
- `apps/desktop/src/runtime/usePetRuntime.ts` — 订阅 Gateway 事件/连接状态并驱动 AgentState；Agent 生命周期到桌宠的唯一写入链为 `AgentState → AgentToPetState → stateMachine.setState`，另保留 boot 初始化 `setState(IDLE)`。
- `apps/desktop/src/gateway/TauriGatewayClient.ts` — 独立暴露 `onEvent()` 与 `onConnectionState()`，并在 disconnect 时清理两个 Tauri listener。
- `apps/desktop/src/components/DesktopTerminal.tsx` — 运行中断线时显示 `Gateway · 离线`、断线提示并禁用输入。
- `packages/gateway-client/` — `types.ts` + `GatewayClient.ts` 接口契约（P0-022）。
- OpenClaw 本地运行 + 完整 Agent/Tool/Approval 链路（经 OpenClaw Control UI 验证）。
- `/apps/desktop/` — Tauri 2 + React + TS 前端最小闭环（桌宠渲染/动画/拖动/点击 + 终端）。
- **真实 Gateway 通道（Rust）**：`src-tauri/src/gateway.rs` 实现协议 v4 握手（connect.challenge → connect → hello-ok）、请求/响应关联、事件转发、断开清理；Tauri 命令 `gateway_info` / `gateway_connect` / `gateway_request` / `gateway_disconnect`；token 不下发到 WebView。
- **真实对话**：桌面端经 Rust 通道完成 `sessions.list` 权限探测与 `chat.send` 流式回复。
- **Gateway 错误映射**：`src/gateway/GatewayError.ts` 覆盖未授权、未配对、来源拒绝、离线、超时、配置、协议等错误。
- **release 构建与运行**：`npm run tauri build` 已成功；release exe 可直接启动、连接 Gateway、完成真实流式对话并正常退出。
- **Approval 链路**：`usePetRuntime` 订阅 `sessions.messages.subscribe { key, includeApprovals: true }`；
  `DesktopTerminal` 渲染审批卡片（命令/过期/允许/拒绝）；`exec.approval.resolve` 解决；
  allow 与 deny 均实测通过（deny 为 user-denied、命令未执行）。
- **Connection State**：连接徽标、Gateway/模式/Agent/Terminal、连接说明、最近错误、重连说明。
- **Log Viewer**：最近 200 条运行事件，展开/关闭/清空；含 handshake、permission probe、subscription（approvals=true）、runtime ready。
- **Settings 只读概览**：模型、工具数量、当前 Session、Session 总数；Gateway 未返回字段统一显示「未提供」。
- **GatewayChatAdapter 订阅顺序修复**：先注册 `onEvent` 再 `sendMessage`，缓冲 runId 未知前的早到事件。
- **Settings 模型修改 + 单次回滚**：`sessions.patch { key, model }` 修改当前 Session 模型，记录原值并可一键回滚；RPC 与 UI 均实测（`deepseek-flash` → `deepseek-chat` → 回滚）。
- **Session 只读列表**：MAIN/SESSION、key、更新时间、「（当前使用）」标记。
- **Session 切换**：先订阅新 key（includeApprovals）再退订旧 key，成功后 Adapter/UI 切到新 key，失败不留半切换。
- **UI 布局**：聊天区内部滚动、输入框固定；四个面板互斥且悬浮，不再挤压聊天区。
- **自动重连**：断开后按 1/2/4/8/15s 退避 ×5；成功后恢复当前 Session、审批订阅与 adapter key；
  Rust session epoch 防止旧连接 offline 污染；网关预热期 sessions.list 空时 5×1s 重试（已实测）。
- **Session 新建**：`createSession()` → `sessions.create {}`（不发首条消息、不自动切换）→ `sessions.list` 刷新列表与计数 → 日志 `Session created`。
- **Session 删除**：`deleteSession(key, expectedSessionId)` → 校验（非 main / 非当前 / sessionId 一致）
  → `sessions.patch { archived: true, expectedSessionId }` → `sessions.delete` → 刷新列表 → 日志 `Session deleted`；
  UI 二次确认文案含真实 key 与 sessionId，main 与当前会话不显示删除入口（设计保护）。
- **切换加载历史**：`chat.history { sessionKey, limit: 100 }` → `replaceMessages()`；失败则清空消息并退订；
  `GatewayChatAdapter` 事件入口按 `sessionKey` 过滤，避免切换瞬间串消息（已实测）。
- **Settings 更多只读项**：工具 Profile / 工具开关 / 执行模式 三行；`null` 显示「未提供」，
  工具开关只按布尔值显示，不用 toolCount 推断。
- **面板错误自清**：关闭 Session 面板时清除上一次「会话操作失败」，重开不残留。
- **首启引导与 API Key 接入**（2026-11-22 晚）：
  Rust `openclaw_status` 检测安装/版本/网关/config，设置面板提供「重新检测」与三种状态引导；
  Key 写入优先走 Gateway RPC `models.authSetApiKey`（**无需停网关**），遇到凭据冲突自动
  `models.authLogout {provider, profileIds:["<provider>:manual"]}` 后重试。
- **多 provider 与自定义中转**：15 家 provider 的 `/models` 校验端点；支持 New API / one-api 等
  OpenAI 兼容服务（写 `models.providers.<id>`，**必须声明 `api: "openai-completions"`**，否则 models.json 加载失败）。
- **模型作用域**：`sessions.patch` 只改当前会话；全局默认走 `agents.defaults.model.primary`，
  设置面板提供「设为全局默认」；模型行同时显示 provider（如 `claude-opus (newapi)`）。
- **对话延迟优化**：流式 40ms 合并渲染、消息对象复用 + `MessageRow` memo、等待期阶段提示
  （已发送/模型处理中/生成中/等待审批）、`Chat latency ttft/total` 埋点。
- **卡死兜底与会话可观测**：首字 90 秒未到自动 stop；会话面板显示「· 运行中」并提供「强制停止」
  （`sessions.abort {key, clearQueued:true}`，8s 轮询）；启动恢复上次会话（`fjk-last-session-v1`）。
- `.ai-context/OPENCLAW_*` 系列文档 — Gateway 事件语义 / 认证契约 / 活动事件 / 状态映射 / Client 接口 / 技术选型报告。

## AgentState 验证

- reducer 单元测试：**10/10 通过**。
- T1：真实一问一答逐字流式正常，UI 实测 `thinking → working → completed → idle`，桌宠同步。
- T2：`completed` 后 1.5 秒内追发新请求，无旧 timer 将新 run 打回 idle 的抖动。
- T3：运行中关闭 Gateway，AgentState 进入 `offline`；终端显示离线、输入禁用。
- T4：重启 Gateway 后重新启动桌面端，恢复连接与正常运行路径。
- `waiting_approval` / approval 路径：**部分验证（allow only）**。
  - 桌面端已订阅 `sessions.messages.subscribe { key, includeApprovals: true }`，可收到 `session.approval`；
  - 审批卡片可渲染（命令、过期时间、允许/拒绝）；
  - allow 路径实测通过：点击「允许」后 `whoami` 真实执行（输出 `laptop-qqmq9j32\付家康`，`exitCode=0`，482ms），随后审批记录被移除；
  - **deny 路径已验证**：点击「拒绝」后命令未执行（user-denied），run 正常结束。

## Release 构建回归

- 执行位置：`D:\pet-desp\apps\desktop`
- 构建命令：`npm run tauri build`
- 结果：**成功，无 error**。
- 前端产物：`apps/desktop/dist/` 已生成，检查到 12 个文件、约 11.6 MB，包含 `index.html`、`assets` 与 `pets` 资源。
- release exe：
  `apps/desktop/src-tauri/target/release/fjk-desktop.exe`
- exe 大小：**20.24 MB**（2026-11-24 首次回归时的值；2026-11-29 最新构建为 **43.11 MiB**，
  增长来自本地音色引擎接入、人格卡、长期记忆、语音播放器与桌面控制等模块）。
- 构建时间：**13:20:32**（本次本机构建）。
- 发布形态运行验证：
  1. 直接运行 release exe，窗口正常打开，无白屏、无崩溃。
  2. 成功连接本地 Gateway，界面徽标为 `Gateway`，`agent: idle`。
  3. 真实 `chat.send` 成功并获得逐字流式回复；本次记录 runId `83a787ed`，耗时约 4865ms。
  4. 关闭窗口后 `fjk-desktop` 进程正常退出，无残留。
  5. 验证期间 Gateway 日志未出现 `SsrFBlockedError`。
- 结论：**当前 release exe 发布形态回归通过，不阻断后续 Phase 1 工作。**
- 边界：release exe 已回归；NSIS 安装包后续已单独完成安装/运行/卸载验证（见下文）。

## Approval 链路（部分验证）

- 订阅：桌面端在拿到 session key 后调用 `sessions.messages.subscribe { key, includeApprovals: true }`，
  卸载时 `sessions.messages.unsubscribe { key }`；失败只记录，不阻断聊天。
- 握手：`caps` 必须放在 `connect` 参数**顶层**；放进 `client` 会被网关以
  `invalid connect params: at /client: unexpected property 'caps'` 拒绝。
- 事件：`exec.approval.requested`、`session.approval`（pending → terminal）、`exec.approval.resolved`。
- 解决：`exec.approval.resolve { id, decision }`，decision 为 `allow-once` 或 `deny`。
- 实测（allow）：卡片出现后点击「允许」，`whoami` 真实执行，输出 `laptop-qqmq9j32\付家康`，
  `exitCode=0`、482ms，随后审批记录被移除（再查为 `APPROVAL_NOT_FOUND`）。
- 未验证：无（allow 与 deny 均已验证）。
- 相关提交：`55d5b08`（订阅 + caps 顶层）、`0675933`（审批卡片 UI）。

## 已知问题（需处理）

1. **快速失败场景未实测**：`GatewayChatAdapter` 已改为「先订阅、再发送，并缓冲早到事件」；普通对话正常，
   但"run 秒失败"无法稳定构造（开系统代理表现为挂起而非秒失败），该路径仍标未实测。
2. **Approval 双路径已验证**：allow（命令执行）与 deny（命令未执行、user-denied）均已真实回归。
3. **自动重连已实现**：断线后按 1/2/4/8/15s 退避 ×5，成功后恢复当前 Session、审批订阅与 adapter key；
   已知小隐患：重连内层 1s 等待未接 `cancelled`（组件卸载后最多多跑 4s）。
4. **子模块未正确注册**：`Deepseek-pet` 为 gitlink，但无 `.gitmodules`，新克隆无法按标准子模块流程拉取。
5. **安全风险**：`frontend/tauri/tauri.conf.json` 的历史配置存在过宽权限问题，仍需后续核查。
6. **MSI 安装包未做**：NSIS 安装器已生成并完成安装/运行/卸载验证；MSI、代码签名、自动更新仍未做。
7. **`packages/gateway-client/client.js` 已不被桌面端使用**，保留为协议参考/烟测脚本。

## 故障排查

- Windows 系统代理若指向 `127.0.0.1:7897`，当前 OpenClaw 环境可能触发 SSRF 防护，网关日志出现 `SsrFBlockedError`，模型请求会快速失败。遇到“请求秒失败 / UI 停 thinking”时，先确认并关闭该系统代理，再判断是否为代码问题。
- 卡巴斯基可能拦截 Rust 新生成的 build script，表现为 `os error 5` / `32`。遇到时先删除错误中对应的 `src-tauri\target\debug\build\<crate>` 目录再重试；持续出现则考虑将 `src-tauri\target` 加入排除项。
- 自动重连不属于当前任务范围；运行中断线后需恢复 Gateway，并手动重启桌面端重新建立连接。

## Release 安装包回归（NSIS）

- 配置：`bundle.active = true`、`targets = ["nsis"]`、显式 5 个图标、`windows.nsis.installMode = "currentUser"`。
- 构建：`npm run tauri build` 成功；首次自动下载 NSIS 工具。
- 产物：`target/release/bundle/nsis/FJK Agent_0.1.0_x64-setup.exe`（**13.22 MB**）。
- 安装：`/S` 静默安装，退出码 0；安装目录由卸载注册表解析（本机为 `D:\fjk-agent\FJK Agent`，exe 20.25 MB + uninstall.exe）；开始菜单与桌面快捷方式已创建。
- 运行：安装版启动正常、成功连接 Gateway（网关日志 `client connected`）、真实对话成功（runId `0c46a932`）。
- 卸载：`uninstall.exe /S` 退出码 0；安装目录与快捷方式清理，无进程残留。
- 边界：安装包未签名（SmartScreen「未知发布者」属预期）；MSI、代码签名、自动更新未做。

## 下一步

Phase 2 已基本完成（剩余为增强项），Phase 3 桌宠已大幅推进，后续按以下顺序：

1. **权限系统第一阶段（当前唯一开发任务）**：P1-020 审批审计落盘（JSONL + 脱敏 + 轮转），
   **不改现有审批行为**；后续阶段见 `.ai-context/PERMISSION_SYSTEM_PLAN.md`（暂不排期）。
2. **稳定性观察**：`tool_execution_wait` 卡死频率、90s 自动停止误伤率、`newapi` 中转限流。
2. **Phase 3 桌宠补完**：动作包从 34 → 101（体积需压缩或懒加载）、`[[mood:x]]` 端到端稳定性、主动互动（久坐/深夜/整点）。
3. **Phase 6 产品化收尾**：MSI 安装包、代码签名、自动更新（NSIS 已完成安装/运行/卸载回归）。
4. （可选）快速失败场景的确定性复现；模型快捷切换（快模型 / 深思考）。
5. **Phase 4 Blog Adapter / Phase 5 本地项目·GitHub 集成 / Phase 7 动作扩展**：未开始。
