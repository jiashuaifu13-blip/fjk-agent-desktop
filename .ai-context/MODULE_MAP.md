# Module Map

| Module | Location | Responsibility | Status |
|---|---|---|---|
| Project Guide | /FJK_AGENT_PROJECT_GUIDE.md | Long-term project guidance | Existing |
| AI Context | /.ai-context/ | Project state and AI handoff | Existing |
| Deepseek-pet | /Deepseek-pet/ | Existing pet runtime and assets | Existing |
| PetStateMachine | /Deepseek-pet/frontend/src/pet/PetStateMachine.js | Pet presentation state transitions | Existing |
| PetAnimator | /Deepseek-pet/frontend/src/pet/PetAnimator.js | Animation playback | Existing |
| PetRenderer | /Deepseek-pet/frontend/src/pet/PetRenderer.js | Canvas rendering | Existing |
| ChatController | /Deepseek-pet/frontend/src/chat/ChatController.js | Current pet chat orchestration | Existing / temporary |
| MockChatClient | /Deepseek-pet/frontend/src/chat/MockChatClient.js | Current mock AI transport | Existing / temporary |
| AgentStates | /packages/agent-state/AgentStates.js | Unified FJK execution state definitions | Added |
| AgentToPetState | /packages/agent-state/AgentToPetState.js | FJK AgentState → existing PetState adapter | Added |
| GatewayEventToAgentState | /packages/agent-state/GatewayEventToAgentState.js | Gateway event → AgentState mapping | Added |
| OpenClaw | TBD | Agent Core | Not integrated |
| Gateway Client | /packages/gateway-client/ | FJK Gateway Client interface (types) | Interface defined |
| FJK Desktop | /apps/desktop/ | Tauri 2 + React + TS desktop shell | In progress |
| Pet runtime (migrated) | /apps/desktop/src/pet/ | Pet canvas runtime, copied from Deepseek-pet | Migrated |
| Chat runtime (migrated) | /apps/desktop/src/chat/ | ChatController + MockChatClient | Migrated |
| Gateway transport (Rust) | /apps/desktop/src-tauri/src/gateway.rs | Protocol v4 WS client: handshake, RPC correlation, event pump; Tauri commands `gateway_info` / `gateway_connect` / `gateway_request` / `gateway_disconnect` | Added / verified |
| TauriGatewayClient | /apps/desktop/src/gateway/TauriGatewayClient.ts | Frontend transport over the Rust bridge (`gateway://event`) | Added / verified |
| GatewayChatAdapter | /apps/desktop/src/gateway/GatewayChatAdapter.ts | Gateway streaming → `ChatController` transport shape | Updated |
| GatewayError | /apps/desktop/src/gateway/GatewayError.ts | Gateway error → unauthorized / not_paired / offline / ... vocabulary | Added / verified |
| Gateway types | /apps/desktop/src/gateway/types.ts | `GatewayTransport` / `GatewayEventFrame` | Added |
| PetRuntime | /apps/desktop/src/runtime/ | React wrapper (usePetRuntime + context), gateway status | Added |
| DesktopTerminal | /apps/desktop/src/components/DesktopTerminal.tsx | Terminal UI, real gateway chat, status banner | Updated |
| PetView | /apps/desktop/src/components/PetView.tsx | Pet canvas host | Added |
| CommandPolicy | /apps/desktop/src/policy/CommandPolicy.ts | exec 审批分级（allow/deny/ask、受保护路径、strict/tiered） | Added / verified |
| Exec policy (Rust) | /apps/desktop/src-tauri/src/exec_policy.rs | 读取/切换 `tools.exec.mode`（deny/allowlist/ask/auto/full） | Added |
| Approval pipeline | /apps/desktop/src/runtime/usePetRuntime.ts | `session.approval` → 分级 → 卡片 / 自动 resolve / 提醒 | Added / verified |
| Permission Plan (docs) | /.ai-context/PERMISSION_SYSTEM_PLAN.md | 权限系统差距分析与分期计划（仅第一阶段排期） | Added |
| Audit log | /apps/desktop/src-tauri/src/audit_log.rs + /apps/desktop/src/system/auditLog.ts | 审批/执行审计 JSONL（`approvals.jsonl`，`sk-`/`Bearer` 脱敏，5 MB 轮转） | Added / verified |
| Risk Engine | TBD（P1-024） | L0–L4 风险判定与原因 | Planned / deferred |
| Scope Manager | TBD（P1-025/27） | Global / Agent / Project / Task 范围校验 | Planned / deferred |
| Grant Manager | TBD（P1-026） | 临时授权范围、有效期、撤销 | Planned / deferred |
| Pet approval card | /apps/desktop/src/components/DesktopTerminal.tsx（审批卡） | 桌宠/终端共享 approvalId 的审批卡 | Added / verified |
| Security Center | TBD（P1-029） | 审计查询 / 筛选 / 导出 | Planned / deferred |
| Extensions | TBD | Blog / Files / Git / GitHub | Not started |

## 2026-12-02 补齐：Rust 侧（此前只收录 gateway.rs 与 exec_policy.rs）

| Module | Location | Responsibility | Status |
|---|---|---|---|
| Voice (Edge TTS) | /apps/desktop/src-tauri/src/voice.rs | 调 node-edge-tts 合成 mp3，磁盘缓存，IPC 返回二进制 | Added / verified |
| Local TTS (GPT-SoVITS) | /apps/desktop/src-tauri/src/local_tts.rs | 托管 `api_v2.py`（9880）：懒启动/空闲退出/日志/缓存/音色/语速/分段接口 | Added / verified |
| Music (唱歌播放器) | /apps/desktop/src-tauri/src/music.rs | `%APPDATA%\com.fjk.agent\music` 扫描、打开目录、读文件（canonicalize 防穿越） | Added / verified |
| Identity (称呼头像) | /apps/desktop/src-tauri/src/identity.rs | 名字 + 头像目录扫描/点选/读图；`identity.json` 持久化 | Added / verified |
| Persona (出厂包) | /apps/desktop/src-tauri/src/persona.rs | 出厂人格包导入、标记块注入 `AGENTS.md`、人格→情绪权重 | Added / verified |
| Persona card | /apps/desktop/src-tauri/src/persona_card.rs | V2/V3 卡解析（JSON + PNG tEXt/iTXt `chara`）、纯文本/社区卡识别 | Added / verified |
| Persona export | /apps/desktop/src-tauri/src/persona_export.rs | 导出 V2 JSON、可分享 PNG（手写 PNG 编码）、复制 JSON | Added / verified |
| Guard (审批保护) | /apps/desktop/src-tauri/src/guard.rs | 一键写入 merge-only 基线策略 + `tools.exec.mode = ask` | Added / verified |
| Long-term memory | /apps/desktop/src-tauri/src/memory.rs | 写入脚本释放、记忆目录、归档旧笔记、日记追加 | Added / verified |
| Housekeeping | /apps/desktop/src-tauri/src/housekeeping.rs | 配置/工作区/人格备份轮转、语音缓存按容量回收 | Added |
| Gateway launch | /apps/desktop/src-tauri/src/gateway_launch.rs | 端口探测 → 复用/拉起 CLI → 就绪等待；PID 文件与日志；堆上限调优 | Added / verified |
| Gateway repair | /apps/desktop/src-tauri/src/gateway_repair.rs | 一键修复：三级兜底启动 + 状态上报 | Added / verified |
| Env check | /apps/desktop/src-tauri/src/env_check.rs | 首启环境自检（Node / OpenClaw / Gateway / 模型） | Added |
| Onboarding | /apps/desktop/src-tauri/src/onboarding.rs | OpenClaw 安装状态探测、引导 | Added |
| OpenClaw install | /apps/desktop/src-tauri/src/openclaw_install.rs | `npm i -g` 流式安装 + 状态轮询 + 失败分类 | Added |
| OpenClaw CLI | /apps/desktop/src-tauri/src/openclaw_cli.rs | 统一 CLI 调用入口（node 路径解析） | Added |
| OpenClaw auth | /apps/desktop/src-tauri/src/openclaw_auth.rs | 密钥列表/写入（不打印明文） | Added |
| Provider catalog | /apps/desktop/src-tauri/src/provider_catalog.rs | 内置 provider/model 目录、合并到 gateway 配置 | Added |
| Provider models | /apps/desktop/src-tauri/src/provider_models.rs | 拉取/探测可用模型 | Added |
| Custom provider | /apps/desktop/src-tauri/src/custom_provider.rs | 自定义 provider 配置（curl 探测模型列表） | Added |
| Default model | /apps/desktop/src-tauri/src/default_model.rs | 写入默认模型（含未知 provider 校验缺口） | Added |
| Exec policy | /apps/desktop/src-tauri/src/exec_policy.rs | 读取/切换 `tools.exec.mode` | Added / verified |
| Policy file | /apps/desktop/src-tauri/src/policy_file.rs | `policy.json` 读取/保存/打开/定位 | Added |
| Pet memory | /apps/desktop/src-tauri/src/pet_memory.rs | 桌宠关系/记忆的本地 JSON 读写 | Added |
| fjkctl | /apps/desktop/src-tauri/src/bin/fjkctl.rs | 受控桌面操作：截图/裁剪/点击自校验/输入/组合键/launch/focus | Added / verified |

## 2026-12-02 补齐：前端与应用资源

| Module | Location | Responsibility | Status |
|---|---|---|---|
| VoiceBar / VoiceCard | /apps/desktop/src/components/VoiceBar.tsx | 消息语音条 + 设置卡（引擎/音色/语速/自动朗读/纯语音） | Added / verified |
| Voice player | /apps/desktop/src/voice/player.ts | 全局唯一播放器：单段与完整朗读、队列、进度、错误上报 | Added / verified |
| Voice document | /apps/desktop/src/voice/document.ts | 分段 + 覆盖校验（不丢字） | Added / verified |
| Voice speech | /apps/desktop/src/voice/speech.ts | 引擎选择、可朗读文本清洗、合成与播放器封装、开关持久化 | Added / verified |
| Auto read hook | /apps/desktop/src/voice/useAutoRead.ts | 生成结束时把最后一条回复入队 | Added |
| MusicPlayer | /apps/desktop/src/components/MusicPlayer.tsx | 本地音乐列表/播放/切歌/打开目录 + 桌宠动作联动 | Added / verified |
| IdentityCard | /apps/desktop/src/components/IdentityCard.tsx | 称呼与头像设置卡（缩略图网格点选） | Added / verified |
| Identity store | /apps/desktop/src/system/identity.ts | `useSyncExternalStore` 单例：状态/保存/头像 Blob URL | Added / verified |
| PersonaCard | /apps/desktop/src/components/PersonaCard.tsx | 人格卡导入/导出/预览 | Added / verified |
| GuardCard | /apps/desktop/src/components/GuardCard.tsx | 一键启用审批保护 | Added / verified |
| MemoryCard | /apps/desktop/src/components/MemoryCard.tsx | 长期记忆初始化/归档/打开目录 | Added / verified |
| SetupWizard | /apps/desktop/src/components/SetupWizard.tsx | 首启环境向导 | Added |
| ConnectionRepair | /apps/desktop/src/components/ConnectionRepair.tsx | 一键修复网关入口 | Added / verified |
| PerfHud | /apps/desktop/src/components/PerfHud.tsx | 消息数/字符数/渲染数浮层 | Added |
| StyleLab | /apps/desktop/src/components/StyleLab.tsx | 主题/样式试验入口 | Added |
| Workspace sidebar/welcome | /apps/desktop/src/components/WorkspaceSidebar.tsx, WorkspaceWelcome.tsx | 会话/工作区侧栏与欢迎页 | Added |
| Virtual messages | /apps/desktop/src/hooks/useVirtualMessages.ts | 虚拟滚动（可视区渲染 + 高度测量） | Added / verified |
| Memory pipeline | /apps/desktop/src/memory/pipeline.ts | 前端记忆评分/蒸馏挂起状态 | Added |
| App policy | /apps/desktop/src/system/appPolicy.ts | 应用侧策略读写 | Added |
| Resources: persona-pack | /apps/desktop/src-tauri/resources/persona-pack/ | 出厂人格包（soul/identity/character/persona.v2/manifest） | Added |
| Resources: guard-pack | /apps/desktop/src-tauri/resources/guard-pack/ | 基线审批策略 `policy.baseline.json` | Added |
| Resources: voice_tts.cjs | /apps/desktop/src-tauri/resources/voice_tts.cjs | Edge TTS 的 Node 脚本（必须 .cjs，包是 ESM） | Added / verified |
| Tools: fjk-mem.ps1 | /tools/fjk-mem.ps1 | agent 侧记忆写入通道 | Added |
| Tools: fjk-uia.ps1 | /tools/fjk-uia.ps1 | UI 自动化辅助（PowerShell） | Added |
| Tools: fjk-cua.mjs | /tools/fjk-cua.mjs | 桌面操作 MCP/CLI 辅助（Node） | Added |
| Install script | /apps/desktop/scripts/voice-local-setup.ps1 | 本地音色引擎一键安装（幂等，装到 D 盘） | Added / verified |
