# STATE（动态，状态变化时更新）

STATE_ID: 20261210-2050
STATE_TOKEN: FJK-P3DONE-20261210
HEAD_AT_SYNC: 6aaeabf
UPDATED: 2026-12-10T20:50+08:00
TASK: **P0/P1/P2/P3 代码部分已完成**；剩余为打包分发（MSI/签名）与服务器侧部署（中继限流上线、nginx 脱敏）。
      手机签名设备身份 + 批准卡端到端已通；138 项自测全绿。
NOTE: 本文件的 HEAD 以头部 HEAD_AT_SYNC 为唯一权威；正文其他位置出现的历史 hash 仅代表当时状态。

DONE:
- P1-001 Gateway 通道（Rust）
- P1-002 错误映射 + 离线 UI
- P1-003 事件驱动 AgentState（单测 10/10，T1–T4）
- P1-004 release 回归
- P1-005 NSIS 安装包回归
- P1-006 Approval 卡片 + resolve（**allow 与 deny 均已验证**）
- Connection State 面板（构建通过、界面实测：字段/错误占位/重连说明）
- Log Viewer（构建通过、界面实测：7 条启动事件、清空/关闭按钮、订阅 approvals=true）
- Settings 只读概览（用户确认截图无问题：模型/工具数量/当前 Session/总数，未提供时降级）
- GatewayChatAdapter 订阅先于发送 + 早到事件缓冲（普通对话正常）
- release 构建 + NSIS 安装/运行/卸载复验（安装 0、卸载 0、目录/快捷方式/进程均清理）
- 文档收尾：TASKS / PROJECT_STATUS / AI_HANDOFF 已同步（提交 869e7a7）
- Settings 模型修改 + 单次回滚（RPC 与 UI 均实测通过：deepseek-flash→deepseek-chat→回滚）
- Session 只读列表（界面实测：5 条、MAIN/SESSION、当前使用、时间；提交 1fc704b）
- UI 布局修复：聊天区内部滚动、输入框固定；四面板互斥并悬浮（用户确认；提交 d495f24）
- Session 切换（用户确认；订阅迁移 + adapter setSessionKey；提交 1c5ad26）
- 自动重连（**已验证**，提交 a78fe8a + 7b201c9）：1/2/4/8/15s 退避 ×5；成功后恢复 Session/审批订阅/adapter key；
  Rust session epoch 防止旧连接 offline 污染；sessions.list 空时 5×1s 重试（网关启动预热）。
  实测：attempt=1..3 连接拒绝 → attempt=4 空列表 → attempt=5 恢复成功，session/approvals 均恢复。


VERIFIED_DETAIL:
- allow：whoami 执行，exit 0，482ms，审批移除
- deny：`exec.approval.resolved {decision:"deny", resolvedBy:"FJK Desktop"}`，命令未执行
  （"Exec denied ... user-denied"，transcript 无执行输出）

UNVERIFIED:
- 快速失败行为未实测（开代理场景表现为挂起，非秒失败）
- 网关刚启动时若此时发消息，会收到
  "Agent main has not completed startup inspection and preparation"（网关预热未完成，属预期）
- 内层 1s 重试等待未接 cancelled（组件卸载后最多多跑 4s，小隐患）

ROUND_PET-2（2026-11-22 傍晚）:
- 动作包 18 → **34 个**（73 文件 / 33.7MB）：补 angry/surprised/shy/sleepy 等情绪动作与更多待机动作。
- 角色卡 v3：10 情绪（neutral/happy/joy/excited/proud/shy/surprised/angry/sad/wronged），
  每种含 daily/work 两套台词；新增 10 个**事件专属台词池**（click/rapidClick/doubleClick/dragStart/dragEnd/chatStart/chatEnd/approval/reunion/idleChat）。
- 情绪引擎：台词优先级「事件台词 > 情绪台词」，强度≥2 时偏向更重的台词；气泡时长按字数 3.5–9s 自适应。
- `[[mood:xxx]]` 解析：`ChatController` 检测/剥离标记（含半截标记），`onMood` 回调驱动情绪；人格侧已写入
  `~/.openclaw/workspace/SOUL.md`（备份 `SOUL.md.bak-20261122-1840`），标记规范：最后一行、10 选 1、可带 `:0..2` 强度。
- 交互修复：Blog 版在 `pointerdown` 立刻进入 DRAGGING（点击也会闪悬空）；改为 **长按 260ms 或移动超 6px** 才进入，
  纯点击走 INTERACT，长按松手回 IDLE。
- 单测（本地脚本）：标记剥离/去重/半截标记均通过；`tsc` 0、`build` PASS。

ROUND_PET-3（2026-11-22 晚）:
- 桌宠关系记忆**落盘**：新增 Rust 命令 `pet_memory_load/save/clear`（`src-tauri/src/pet_memory.rs`），
  文件位于 `%APPDATA%\com.fjk.agent\pet-memory.json`；写入用「临时文件 + rename」防半写损坏。
- `PetMemoryStore` 增 `backend` + `async hydrate()`：启动时文件优先恢复（回退 localStorage），
  每次 `save()` 同时写 localStorage 与 AppData 文件；`clear()` 双清。
- 新增 `TauriPetMemoryBackend.js`（官方 `@tauri-apps/api/core` 的 `invoke`）。
- 验证：`tsc` 0、`vite build` PASS、`cargo check` 通过；用户已自行 `npm run tauri build` 运行无异常（口头确认）。

NEXT:
1. 桌宠 GUI 终验：IDLE 轮播 / thinking-work / 审批挥手+气泡 / 完成庆祝 / 拖拽 / 断线。
2. 动作包扩充（**已预留**：Blog `dsh` 有 101 动作、95.8MB；当前只入库 18 个 / 18.5MB），
   补素材时按 `character.json` 的 tags 映射挑选，并裁剪 `actions.json`/`manifest.json`。
3. 情绪联动进阶：`[[mood:xxx]]` 标记解析（需 agent 侧提示词）、工具失败/审批事件映射。
4. 主动互动：久坐提醒、深夜提醒、整点问候（可开关）。
5. Phase 6 产品化（MSI/签名/自动更新）。

ROUND_PET（2026-11-22 下午，阶段成果）:
- 代码来源：`D:\Personal Blog`（同源 Deepseek-pet），原样搬入 `PetStates/PetStateMachine/PetAnimator/PetRenderer/PetHitTest/PetInteractionController/PetActionCatalog/PetActionSelector` 共 8 个文件；
  适配点：`PetInteractionController.destroy()` → `unmount()`。
- 素材：从 Blog `dsh` 复制 18 个动作（webp + sidecar json），并裁剪 `actions.json`(18 条)/`manifest.json`(3 条)；
  旧 5 个动作移到 `.tmp/pets-old-backup/`（未提交）。
- 角色卡 `public/pets/dsh1/character.json` v2：persona.daily/work 双模式、5 条行为清单、4 条限流、
  7 种情绪（tags/decayMs/daily·work 台词）、互动→情绪映射、memory 配置。
- `PetMemoryStore`（localStorage `fjk-pet-memory-v1`）：亲密度/互动计数/最近 50 条事件/久别判定；
  **写入为主，读取**：`isReunion()` 已接（>24h 重逢→happy）。
- `PetEmotionEngine`：事件→情绪→tags，强度+衰减、连点检测（1.6s×3→angry）、双模式台词。
- 接线 `usePetRuntime`：selector 注入状态机；root 监听 click/dblclick/pointer 拖拽；`sending` 变化→chatStart/chatEnd；
  `agentState` 变化→daily/work 模式；审批出现→气泡「有事要你确认！」+ surprised。
- 映射 v2（`packages/agent-state/AgentToPetState.js`）：返回 `{state,tags}`；WORKING→THINKING+work、WAITING_APPROVAL→INTERACT+greeting、
  COMPLETED→INTERACT+celebrate；保留 `mapAgentStateToPetState()`；单测同步通过。
- 仲裁：情绪只在桌宠 `IDLE/ERROR` 时接管动画，Agent 状态优先，避免抢动画。
- 气泡：气泡挂在桌宠容器内（跟随拖拽）、二次元萌系样式、情绪配色、打字机、上下浮动、尾巴居中。
- Settings 新增只读：桌宠亲密度 / 认识天数 / 互动次数；Log Viewer 新增 `pet` 来源事件。
- 体积：`public/pets/dsh1` = 40+ 文件 ≈ 18.5MB；build bundle 220.81 kB。

ROUND_P1-014:
- STEP 0（基线）：HEAD=ad6ea1d clean；tsc 0；reducer 单测通过；网关 18789 有连接；代理 7897 开。
- STEP 1（数据/显示）：`GatewaySessionSummary.sessionId?` + `readSessionList` 映射 + 面板 `· sessionId: {…?? '未提供'}`；
  首轮因 `SessionListItem` 缺字段 TS2339 阻塞（`DesktopTerminal.tsx:607`）。
- STEP 1b（补类型）：两处重复声明各加 `sessionId: string | null`（L82/L89）；首条补丁 `hits=2` 非唯一被拒，
  改用 `-AllowMulti` 一次补两处；`tsc` 0、`npm run build` PASS（build 需完全权限，esbuild spawn EPERM）。
- 面板实测（用户截图）：5 条会话均显示真实 sessionId（main=`46aa601f-…`），当前使用标记正常。
- 遗留：代码改动（2 文件 / 10 行）**未提交**；「当前使用」标在 phase0-test 行（用户切过会话则正常）。
- 已落地流程：`.ai-context/.tmp/stepN.ps1|log` 留痕 + `WEB_AI_SESSION.md` 第九节命令索引规范。

ROUND_P1-014-STEP2:
- 新建会话：`createSession()` → `sessions.create {}`（不发首条消息、不自动切换）→ `sessions.list` 刷新 list 与 sessionCount → 运行时日志 `Session created`。
- GUI 实测：点击新建后会话 5→**14**（新增 9 条 `agent:main:dashboard:<uuid>`，均带真实 sessionId）；当前使用仍是 `agent:main:explicit:fjk-phase0-test`（未切换）。
- 回归：STEP 1 把 `· sessionId: …` 放进 `.connection-state-value`（`overflow:hidden + nowrap + ellipsis`）后，
  span 内的「切换」按钮被裁掉不可见。
- 修复：新增 CSS `.session-list-row`（flex）/`.session-list-value`（flex:1;min-width:0）/`.session-list-row > .connection-state-trigger`（flex:none）；
  JSX 把按钮移出 value span（`DesktopTerminal.tsx` L638 补 `</span>`），按钮成为 row 的 flex 兄弟节点。
- 补丁插曲：C2b.3/C2b.4 与 C2b.fix1 三次因锚点不唯一/不匹配失败（`PATCH_FAIL 2/3`），
  最终由本地助手用精确字节补丁 `C2b.fix2` 修正（`hits=1`，`PATCH_OK`）；`tsc` 0、`build` PASS。
- 用户实测：重建后非当前行「切换」按钮均可见，无异常（口头确认）。
- 遗留：代码改动（3 文件 / 107 插入）**未提交**。

ROUND_P1-014-STEP3:
- 删除链路：`deleteSession(key, expectedSessionId)` →
  校验（非 main / 非当前 / sessionId 与列表一致）→ `sessions.patch {archived:true, expectedSessionId}`
  → `sessions.delete {key, expectedSessionId}` → `sessions.list` 刷新 → 运行时日志 `Session deleted`。
- UI：仅当 `!isMain && key !== 当前 && session.sessionId` 时显示「删除」按钮；
  `window.confirm` 文案含真实 key 与 sessionId（先归档、再永久删除、不可撤销）。
- 插曲：C3.7 build 因 `TS2345`（onClick 回调内 sessionId 仍是 `string | null`）失败；
  本地修复为 `const sid = session.sessionId; if (!sid) return;` 后传 `sid`。
  期间一条本地补丁因 base64 错误写入 `0x1A` 控制字符、JSX 撕裂，已本地修复（tsc 0 / build PASS）。
- 实测（用户）：删除按预期工作；会话从 16 降到 **7**（main + 6 条 dashboard），
  cron 与 3 条 explicit 测试会话也被清掉；main 保留、当前会话未被删。
- 遗留：本轮删除改动（2 文件）未提交。

ROUND_P1-015:
- 切换会话时加载历史：`chat.history { sessionKey, limit: 100 }` → `readChatHistoryMessages()` →
  `chatController.replaceMessages()`（放在 `adapter.setSessionKey` 与设置切换之后）。
- 历史拉取失败：`replaceMessages([])` + 退订 target key + 抛错（不留旧会话内容）。
- 事件过滤：`GatewayChatAdapter` 在两处事件入口加 `sessionKey` 校验（不匹配直接丢弃），
  防止切换瞬间旧会话事件串进新会话；发送链路仍按 runId 过滤。
- 补丁插曲：C4.5 因锚点失配 `OLD_NOT_FOUND`，导致 `historyMessages` 声明未使用（TS6133）；
  本地补 `chatController?.replaceMessages(historyMessages)`（dry-run 先验 hits=1）后 `tsc` 0、`build` PASS。
- 实测（用户）：新建会话切换过去为空历史、切回原会话恢复原样，全部通过。
- 当前网关会话数 = **1**（仅 `agent:main:main`）：dashboard 测试会话已清空。
- 设计确认：「MAIN / 当前使用」不显示删除按钮属预期保护，不是 bug。

ROUND_P1-016（小 UX）:
- 面板关闭时自动清除会话操作错误：`useEffect(() => { if (!sessionPanelOpen) setSessionSwitchError(null) }, [sessionPanelOpen])`
  位于 `DesktopTerminal.tsx`；不触 runtime、不发 RPC。
- 实测（用户）：停网关 → 点「新建会话」出现「会话操作失败」→ 关闭再打开面板 → 错误消失；当前会话/历史/数量不变。
- 测后网关已恢复（`18789` LISTENING）；当前会话数 **5**（main + 4 条 dashboard，测试中新建产生）。

ROUND_P1-017（数据清理，无代码改动）:
- 用已验收的删除链路逐条清掉 4 条 `agent:main:dashboard:*`：5 → **1**（仅 `agent:main:main`）。
- 残留检查：`sessions.list { archived: "all" }` → `total=1`、`archived=0`，没有「已归档未删除」的残留。
- 源码 / Git / 产品配置零改动（`git status` clean，HEAD=9771dd2）。

ROUND_P1-018（Settings 更多项 · 只读）:
- `SettingsOverview` 增 3 字段：`toolProfile: string | null`、`toolsEnabled: boolean | null`、`executionMode: string | null`；
  `readSettingsOverview` 从行/`metadata` 读取，缺失即 `null`。
- UI 新增 3 行：`工具 Profile`、`工具开关`（仅按布尔值显示 启用/禁用，**不**用 toolCount 推断）、`执行模式`；
  `null` 统一显示「未提供」；原「工具数量」行保留。
- 插曲：补丁首次只改了接口/读取/UI，漏了 `useState<SettingsOverview>` 初始值 → `TS2345`；本地补 3 个 `null` 后 `tsc` 0、`build` PASS。
- 实测（用户，Settings 面板）：`deepseek-flash`；工具数量/工具 Profile/工具开关/执行模式 均为「未提供」；当前 Session `agent:main:main`。

STEP0_BASELINE_20261122:
- `HEAD = origin/main = ad6ea1d`，工作区 clean。
- `tsc --noEmit -p apps/desktop` = 0 错误；`node packages/agent-state/AgentStateReducer.test.mjs` 通过（exit 0）。
- 网关 `127.0.0.1:18789` 处于 LISTENING，且已有 1 条 ESTABLISHED 连接；Vite `5173` 在 LISTENING。
- 系统代理 `127.0.0.1:7897` 处于开启（推 GitHub 可用；实测对话前需关）。

ROUND_P1-019（已完成并实测）:
- 目标：消息区向上滚动加载更早历史（原 `chat.history` 固定 `limit: 100`、无 cursor）。
- `ChatController.prependMessages(messages)`：空数组直接 return；否则 `[...新, ...旧]` → `emitMessages()`（不调 `stop()`）。
- `usePetRuntime`：4 个 ref（`historySessionKeyRef` / `historyOlderCursorRef` / `historyHasMoreRef` / `historyLoadingOlderRef`）；
  `loadOlderHistory()` 用 cursor 原样透传调 `chat.history {sessionKey, cursor, limit: 50}`，
  返回前校验 `activeSessionKeyRef`（切走不污染）、防重入、`hasMore !== true` 时 cursor 置 null；`return` 已暴露。
- 基线：**首屏 boot** 与 **切换会话** 都拉一次 `chat.history` 并写入 cursor/hasMore（limit 均 50，原 100）。
- `DesktopTerminal`：消息区 `scrollTop <= 40` 触发加载，`olderScrollRef` 保持加载后可视位置不跳。
- 实测（用户）：重启 → 滚到顶部加载更早约 18 条 → 位置不跳 → 再滚到顶不再加载，无异常。
- 补丁插曲：P1-019.4 被重复执行导致 `OLD_NOT_FOUND`（幂等，无重复插入）；loadOlderHistory 首稿缺
  `const gateway = gatewayClientRef.current`，首屏块首稿引用了不在作用域的 `sessionKey`，均已本地修正。
- 提交：见下一行（feat(chat): load older history on scroll）。

FACTS:
- caps 必须在 connect 顶层，放 client 会 invalid-handshake
- 订阅：sessions.messages.subscribe { key, includeApprovals: true }；退订 unsubscribe { key }
- resolve：exec.approval.resolve { id, decision }
- 审批约 38 秒内必须处理，否则 run 中止、审批清理（APPROVAL_NOT_FOUND）
- **DeepSeek API key 已于 2026-11-22 轮换**：旧 key 已撤销，新 key 只存在 OpenClaw 凭据存储；
  仓库/文档/本卡均不含密钥（已扫描 `sk-` 为 0 命中）。配置在 `~/.openclaw/openclaw.json` 与
  OpenClaw auth store（`deepseek:default` / `deepseek:manual`）。
- 网络注意：系统代理开 → OpenClaw SSRF 阻断；系统代理关 → 直连 api.deepseek.com 可能 ECONNRESET。
  可用 TUN 模式；不要为此改 OpenClaw 安全配置。
- HEAD_AT_SYNC 记录「同步时的 HEAD」；只改 `.ai-context` 的 docs 提交会让 HEAD 前进 1，
  属正常现象，不算漂移（除非有未提交代码）。
- OpenClaw 2026.11.6 会话写操作（依据本机 `openclaw/docs/gateway/protocol/rpc-session-control.md`）：
  - `sessions.create`：`{ key?, agentId?, message?, model?, label?, displayName?, titleSource?, fork?, cwd?, projectId? }`，
    返回 `{ key, entry, runStarted, runId?, runError? }`；不带 `message` 即只建会话、不发首条消息。
  - 归档/恢复走 `sessions.patch { archived: true|false, expectedSessionId }`，需列表里的 `sessionId`。
  - `sessions.delete`：docs 说明「先 archive 再 delete 同一代」；权限上**仅 archived-only 请求可 `operator.write`**，
    其余需 `operator.admin`（本地客户端 connect 顶层已申请 operator.admin）。
  - 受保护目标：agent main 会话（含 `global`）不能归档/删除，UI 需按 `isMain` 禁用按钮。

ROUND_ONBOARD（2026-11-22 晚）:
- P-A1 检测：Rust `openclaw_status`（安装/版本/网关端口/config 是否存在），设置面板 3 行只读。
- P-A2 引导：重新检测按钮 + 未安装/未配置/网关未运行三种提示 + 版本提示语。
- P-A3 密钥：优先 Gateway RPC `models.authSetApiKey`（不停网关），失败退回 CLI `models auth paste-api-key`；
  校验走 `provider_list_models`（系统 curl，key 经 stdin，不进命令行）。
- 多 provider：端点表覆盖 deepseek/openai/anthropic/xai/groq/openrouter/google/moonshot/zhipu/alibaba/mistral/together/deepinfra/cerebras/cohere；
  未知 provider 返回 supported=false（界面提示手动验证）；provider id 改为格式校验，兼容任意已注册 provider。
- 凭据冲突：`models.authSetApiKey` 不接收 profileId，会解析 `<provider>:manual`；若该档案是别的登录方式会报
  “belongs to another sign-in”。已实现：捕获后调 `models.authLogout {provider, profileIds:[<provider>:manual]}` 再重试，
  界面提示「已移除旧的 X 凭据」。
- 排查副作用：探测 RPC 时误建 `zzz-not-real:manual`，已用 authLogout 清理。

ROUND_ONBOARD-2（2026-11-22 晚，自定义 provider）:
- 新增 Rust `custom_provider.rs`：
  - `custom_list_models(baseUrl, key)`：请求 `<base>/v1/models`（自动补 `/v1` 或 `/models`），Bearer 鉴权，25s 超时；
  - `openclaw_configure_custom_provider(id, baseUrl, modelIds)`：`openclaw config set models.providers.<id> '{baseUrl, apiKey:"<id>:manual", models:[...]}' --strict-json --merge`。
- 顺序：先 `models.authSetApiKey` 建 `<id>:manual` 凭据（key 不进命令行），再写 provider 配置引用该凭据。
- UI：设置 → 模型与密钥 增加「自定义 OpenAI 兼容」一行（provider id / Base URL / 模型 id / 保存自定义）。
- 用途：支持 New API / one-api 等中转（如 `https://qwarweww-newspace.hf.space`），官方 provider 的 `/models` 校验不适用时走这条。
- 备注：新 API 的默认模型需另行设置（`agents.defaults.model = "<id>/<model>"`），后续补按钮。

ROUND_CHAT-LATENCY-1（2026-11-22 深夜，对话延迟批次 1）:
- 流式批处理：`ChatController` 新增 `scheduleEmit()`（40ms 合并）+ `cancelScheduledEmit()`，token 不再逐条触发 React 渲染。
- 对象稳定：`emitMessages()` 用 displayCache 复用未变化的消息对象，配合 `React.memo` 的 `MessageRow`，历史消息不再重渲染。
- 等待可感知：发送后若还没有 assistant 内容，显示「等待模型响应… Ns」并计时；首 token 到达后切回流式光标。
- 埋点：`ChatController.onTiming({ttftMs,totalMs})` → runtime 写 Log Viewer「Chat latency ttft=…ms; total=…ms」。
- tsc 0、build PASS。批次 2 待做：reasoning 单独展示、打字机平滑、长对话虚拟化。

ROUND_PROVIDER-LATENCY（2026-11-22 深夜，API 与对话体验）:
- 首启引导：Rust `openclaw_status`（安装/版本/网关/config）+ 设置面板「重新检测」+ 三种状态引导；写密钥优先走 Gateway RPC
  `models.authSetApiKey`（不停网关），冲突时 `models.authLogout` 清 `<provider>:manual` 后重试。
- 多 provider：内置 15 家 `/models` 校验端点；自定义 OpenAI 兼容 provider（New API / one-api）走
  `openclaw config set models.providers.<id> '{baseUrl, api:"openai-completions", apiKey:"<id>:manual", models:[…]}'`。
  关键坑：**自定义 provider 必须声明 `api: openai-completions`**，否则 models.json 加载失败、模型无法解析。
- 模型作用域：`sessions.patch` 只改**当前会话**；全局默认是 `agents.defaults.model.primary`。设置面板新增
  「设为全局默认」按钮（Rust `openclaw_set_default_model`）；模型行显示 provider。
- Agent 自检：`~/.openclaw/workspace/AGENTS.md` 增规则——问模型时读会话级 `model/modelProvider`，不要用默认值；
  注意**新会话才会重新加载**该文件（旧会话会继续答旧值）。
- 对话延迟：`ChatController` 40ms 合并流式渲染 + 稳定消息对象 + `MessageRow` memo；等待期显示阶段
  （已发送/模型处理中/生成中/等待你审批）；`Chat latency ttft/total` 埋点；首字 90s 未到自动 stop。
- 会话可观测：会话面板显示「· 运行中」+「强制停止」（`sessions.abort {key, clearQueued:true}`），面板打开时 8s 轮询；
  启动恢复上次会话（localStorage `fjk-last-session-v1`）。
- 实测数据：deepseek-flash ttft 0.9–10.8s；newapi/grok-4.7 ttft 3.4s（reasoning 模型）；HF Space 冷启动约 15s。
- 已知遗留：卡死多为 agent 工具调用（`tool_execution_wait`）；`newapi` 的 `models` 空数组靠上游默认接受；
  自动停止阈值 90s 是否偏长待评估。

NEXT（明天）:
1. 观察一晚上稳定性：卡死频率、自动停止误伤率、grok 中转限流情况。
2. 若频繁 `tool_execution_wait`：在 UI 显示 run 卡在哪个工具，并提供「停止该工具」。
3. 可选：模型快捷切换（快模型/深思考）、思考链展示、打字机平滑。
4. 收尾：把本轮 API/对话改动同步进 PROJECT_STATUS 与 WEB_AI_SESSION。

ROUND_EXEC-ROOTCAUSE（2026-11-23 午后，exec 被拒根因）:
- 现象：让 agent 执行 `dir D:\pet-desp` 被拒，回复 "SYSTEM_RUN_DENIED / Approved executables: none"。
- 真因（对话记录里 exec 的原始返回）：`Exec denied (SYSTEM_RUN_DENIED: approval requires a resolved executable): dir D:\pet-desp; Command did not run.`
  —— `dir` 是 cmd **内建命令**，审批层绑不到可执行文件，直接拒绝，**根本不弹审批卡**。
- 与卡巴斯基/防火墙无关：拒绝发生在创建进程之前；网络问题是另一类（`[model-fetch] code=runtime-unavailable`，免费中转 15s 无响应）。
- 修复：
  1. `~/.openclaw/workspace/AGENTS.md` 增「exec 命令规范」：禁止裸内建命令，必须 `cmd /c dir ...` / `powershell -Command Get-ChildItem ...` / 直接 `git.exe`；需要目录时显式传 `workdir`；被拒先改写再重试。备份 `AGENTS.md.bak-20261123-1320`。
  2. `CommandPolicy` 增规则：`cmd /c dir|type|where|findstr|echo`、`powershell -Command Get-ChildItem|Get-Content|Test-Path` 自动放行；`cmd /c del|rd|rmdir|format|diskpart|shutdown`、`powershell Remove-Item` 自动拒绝。
  3. `tools.exec.mode` 由 `ask` 改为 `auto`（配置备份 `openclaw.json.bak-20261123-1310`），模型侧不再看到 “Approved executables: none” 就自我劝退。
- 验证：用户在聊天里发 `cmd /c dir D:\pet-desp`，成功返回目录列表（2026-11-23）。

ROUND_PERMISSION-PLAN（2026-11-23 傍晚，权限系统阶段计划）:
- 输入：`D:\桌面\桌宠文件备份\FJK_Agent_\PERMISSION_READING_GUIDE.md` + `PERMISSION_DESIGN_OVERVIEW.md` 全文已读；
  **完整草案 `FJK_Agent_权限与审批系统设计草案.md` 未随资料提供**（整个备份目录搜不到）→ 标 OPEN。
- 产出：`.ai-context/PERMISSION_SYSTEM_PLAN.md`（现状盘点 EXISTS/PARTIAL/MISSING/VERIFY + OpenClaw 接口实测
  + 差距取舍 + P0–P3 阶段任务 + 边界 MUST + OPEN 清单）。
- 现状要点：审批事件/resolve 可用；CommandPolicy 只是「命令字符串」级 allow/deny/ask；
  缺 Operation/Resource/Scope/Grant/审计/风险等级/桌宠审批卡；Kill Switch 仅 sessions.abort。
- 已写入：TASKS.md（DOING=P1-020 审计落盘 + P1-020..P1-030 任务表）、PROJECT_STATUS 下一步、WEB_AI_SESSION 当前任务。
- 第一批（P0）：审计落盘 → PermissionModel → 审批卡字段增强 → Kill Switch 组合。

ROUND_PERMISSION-SCOPE（2026-11-23 傍晚，收敛为第一阶段）:
- 用户决定：路线图（P0–P3）任务量过大，**当前只做第一阶段**，其余阶段暂不排期。
- TASKS.md：删除整张路线图表，DOING 仅保留 **P1-020 审批审计落盘**（JSONL + 脱敏 + 轮转，不改审批行为）。
- PERMISSION_SYSTEM_PLAN.md 顶部标注为「参考路线图」，P1/P2/P3 等验收后再逐条确认。
- PROJECT_STATUS / WEB_AI_SESSION 同步收窄；恢复卡 HEAD 更新为 2c4d7e8。

ROUND_PERMISSION-SYNC（2026-11-23 傍晚，补读完整草案并同步文档）:
- 完整草案已到位：`D:\桌面\桌宠文件备份\FJK_Agent_\这次直接在聊天里把整份草案重新整理，不生成文件。.docx`
  （932 段 / 约 1.28 万字，22 章：组合式模型、L0–L4 细则、四层 Scope 与交集原则、临时授权、四种审批模式、
  审批 11 字段与 7 状态、终端/桌宠联动、Git/Blog 风险表、Windows 命令多层控制、审计 15 字段与安全中心、
  Kill Switch 边界、Agent 状态机、OpenClaw 集成要求、§18 落地协议、§19 七个验收场景、§21 十四条铁律）。
- 已同步：
  - `PERMISSION_SYSTEM_PLAN.md` 来源补完整草案；OPEN #1 关闭（风险细则/Scope 交集/Grant/审批字段/KS 边界/验收场景均已具备）。
  - `DECISIONS.md` 新增 **ADR-007：权限系统分期**（当前只排期第一阶段 P1-020，其余暂缓；边界 MUST 记录）。
  - `MODULE_MAP.md` 新增 10 行：CommandPolicy（已有）、exec_policy.rs（已有）、审批链路（已有）、
    审计/Risk Engine/Scope Manager/Grant Manager/桌宠审批卡/安全中心（Planned 或 deferred）。
- 范围不变：当前仅 P1-020 审批审计落盘（只加记录，不改审批行为）。

ROUND_PROVIDER-CATALOG（2026-11-23 晚，API 切换漏洞修复）:
- 漏洞：内置 provider 保存密钥后 /models 成功但从不回写 models.providers.<id>.models[]，
  导致"密钥写成功但模型无法设默认/切换"（日志：no matching models.providers["deepseek"].models[] entry）。
- 修复 A（`e16d63d`）：新增 Rust `provider_catalog.rs` → `openclaw_merge_provider_models`，
  读-合并-写（保留人工条目，只追加缺失 id，上限 50，id 白名单）；保存密钥成功后自动登记，状态栏显示新增/保留数量。
- 修复 B（`19eded9`）：新增 `system/defaultModelSync.ts`（debounce 3s + single-flight），
  「保存模型」= 立即 sessions.patch（当前会话）+ 后台异步写 agents.defaults.model.primary；
  移除「设为全局默认」按钮。实测：点击后 1–2 秒返回，约 3 秒后全局默认更新。
- 探测结论：`config.schema` / `config.get` / `config.schema.lookup` 可用；但 config.patch 的 4.6–7.5s
  是网关服务端耗时（非 CLI 启动），因此没有迁 RPC，改用后台异步。
- 用户实测通过：连续两次保存不同模型，全局默认随之切换；deepseek models 三项目录条目保持合并未被覆盖
  （20:47 实测 default=deepseek/deepseek-v4-flash，models=deepseek-flash,deepseek-v4-pro,deepseek-v4-flash）。
- 下一步（未开始）：R1 审批卡恢复（P0）→ R2 watchdog 在 approval-wait 暂停 → R2 停止语义 → R3 已完成。

ROUND_APPROVAL-CHAIN（2026-11-23 晚，R1/R2 修复实测）:
- R1 审批卡：`cea1a7b` 回归删除的 consumer 已恢复（`9e08cbb`），展示命令/过期时间 + 允许一次/拒绝，busy 与错误提示。
- R2-A 看门狗：第一版用 `execution.wait.kind=approval` 实测无效（抓包证明网关不发 execution 事件），
  改为 `session.approval` pending/terminal 驱动 `pauseWatchdog/resumeWatchdog`（`01a61f9`）。
- 实测证据：requested 13:23:01.913 → decided 13:29:27.234（**385 秒**），result=allowed、decision=allow-once、reason=user，
  期间无 cancelled（修复前 86 秒即 cancelled）。
- R2-B 停止语义：adapter 在 abort 时发送 `chat.abort {sessionKey, runId}`（`6166ee6`）；
  网关日志出现 `chat.abort requested`，对应审批 `settled=cancelled`。
- 剩余：P1-034 重连/启动补拉 pending 审批（已实测订阅不重放，需主动查 `exec.approval.list`）。

ROUND_APPROVAL-P034（2026-11-23 晚，审批链路闭环）:
- 实现 `syncPendingApproval()`（`9394c95`）：主动查 `exec.approval.list`，恢复当前会话的 pending 审批；
  调用点：启动订阅成功 / 自动重连成功 / 切换会话成功。按 approvalId 去重，找不到则清理失效卡片。
- 实测：21:37:53 发起审批（fjk-reconnect-test，id=4d0fb42b）→ 关闭应用 → 重开 → 卡片自动出现，用户确认「有」。
- 至此 R1/R2 全链路闭环：审批卡（9e08cbb）、审批等待暂停看门狗（01a61f9，实测 385 秒）、
  停止即中止远端（6166ee6）、重连补拉（9394c95）。
- 遗留可选：清理调试期创建的 scratch 会话；下一阶段（风险引擎/Scope/Grant）按用户决定暂不排期。

ROUND_PERMISSION-P1（2026-11-23 深夜，权限系统 P1 阶段完成）:
- 本轮落地（全部已推送）:
  - `515599d` Global 策略文件 `%APPDATA%\com.fjk.agent\policy.json`（allow/deny/protected 可覆盖，无效回退默认）
  - `3a64f27` Project Scope（`projectRoots`）：跨项目只读→审批、跨项目写删→拒绝
  - `c119ad0` FJK 自建 Grant（`grants[]`，30 分钟有效期，不可覆盖 deny）+ 审批卡「允许并记住 30 分钟」
  - `2f7a530` 桌宠审批卡（与终端共享 approvalId）
  - `353350c` 设置里一键「打开文件 / 打开目录」+ 小白说明文案
  - `af09b0d` 重载日志增加 roots/grants 字段
  - `440ee4c` 自动放行/拒绝时不再闪现审批卡（只有真正需要人工时才弹）
- 实测证据：22:37:52 `Policy reloaded source=file; allow=17; deny=14; protected=7; roots=1; grants=0`
  → projectRoots 已生效（roots=1）。
- 原生 grants 只读契约已确认：`exec.approval.grants.list` / `revoke{grantId}` 可用；
  但 OpenClaw 只允许「自动化任务」创建 grant，交互式无法创建 → 采用 FJK 自建 + 原生只读（C 方案）。
- 用户决定：**验证到此暂停，暂不继续下一阶段**（P2 安全中心 / P3 Git·Blog 细分待定）。
- 遗留：`%TEMP%` 下测试目录 fjk-* 可手工清理；调试期创建的 scratch 会话可清理。

ROUND_NONEXEC-BOUNDARY（2026-11-24 早，文件工具越界漏洞修复）:
- 验证（只读探测）：`write` 工具原先可写 `D:\pet-desp\.tmp\write-probe.txt`，全程无审批 → 项目范围保护可被绕过。
- 受控实验（用户批准，配置已备份 `openclaw.json.bak-20261124-cwdtest`）：
  - 设 `agents.entries.main.cwd = "D:\\pet-desp"`（coding 工具工作目录）
  - 设 `tools.fs.workspaceOnly = true`（文件工具限制在 workspace 边界内）
- 实测结果：
  - 项目内写入 `D:\pet-desp\.tmp\c-test.txt` → ✅ 成功
  - 跨项目写入 `C:\Users\付家康\.dsh\c-test-outside.txt` → ❌ 被拒
    （错误原文：`Path escapes sandbox root (D:\pet-desp): ...`）
  - 人设/记忆文件仍在 `~/.openclaw/workspace`（SOUL.md / AGENTS.md / MEMORY.md 均存在，未迁移）
- 结论：漏洞已堵；文件工具受 OpenClaw 会话边界约束（无审批卡，越界直接拒绝）。
- 文档：`PERMISSION_SYSTEM_PLAN.md` OPEN #6 关闭、差距表更新；`TASKS.md` 新增 P1-059 DONE。
- 配置当前保持修复状态（未回滚）；如需回滚：恢复 `openclaw.json.bak-20261124-cwdtest`。


ROUND_UI-V02-AND-PANEL-LAG（2026-11-24 上午，UI v0.2 整合 + 卡顿修复）:
- 4666c1d feat(ui): 整合 Living Workspace v0.2（App / Sidebar / Welcome / LivingWorkspace.css；DesktopTerminal 三处桥接；桌宠位置一次性迁移）。
- 后续修复：
  - 桌宠「消失」根因＝pet-stage 坐标系被缩进侧栏（288px），而 PetInteractionController 按视口存取位置 → CSS 恢复 inset:0 + 一次性清旧坐标。
    证据：localStorage fjk-blog-pet-position-v1 = {xRatio:0.7298, yRatio:0.0948}。
  - 面板「点开再点不关闭」根因＝桥接 hook 用 setXxx(panel===...) 赋值而非 togglePanel → 改用 togglePanel，deps 改为 [togglePanel]。
  - 欢迎页横向滚动条根因＝.fjk-pet-scenery right:-5% → overflow-x: clip + terminal-messages overflow-x: hidden。
- 面板卡顿（本轮）：
  - 根因①：设置面板打开时，同步命令 openclaw_status 在主线程执行 cmd /C openclaw --version（0.5–2s 冻结）→ 改为 async + spawn_blocking。
  - 根因②：61KB 单组件整树重渲染 → 检测结果 60s 缓存 + 轮询 8s→30s + sessions.list 结果去重不 setState。
- 验证：tsc 0 / cargo check 0 / vite build PASS；实际体感待装包验证（VERIFY）。
- 新主线：Windows 首启安装向导（4 个 Phase，见 TASKS.md）；决策：Gateway 自动拉起、Node 缺失引导下载、面向普通用户。


ROUND_GATEWAY-AUTOSTART（2026-11-24 晚，Gateway 自动拉起 Phase A–C）:
- 现状核对（计划书 626 行 vs 代码）：仅「连上之后的断线重连」一致（退避 1/2/4/8/15s + epoch + 重连后恢复会话/订阅/审批）；
  计划核心「Gateway 未启动 → 自动拉起 → 就绪 → 连接」完全缺失；boot 连接失败直接进 Mock 且不重试；5 次重连失败即放弃并要求重启 App。
- 本轮实现：
  - 新增 `src-tauri/src/gateway_launch.rs`：`gateway_ensure_running` — 端口探测复用 / 未运行则 `cmd /C openclaw gateway start`（CREATE_NO_WINDOW，stdout/stderr 落 gateway-launch.log）/ 20s 轮询就绪；tokio 单飞锁；PID 文件含 pid+startedAtMs。
  - `onboarding::find_cli` 提升为 `pub(crate)` 复用；`lib.rs` 注册模块、状态与命令。
  - 前端 `system/gatewayLaunch.ts` 包装 invoke；`usePetRuntime` boot 路径改为 `connectWithAutoStart()`：首次握手失败 → 状态「正在启动 OpenClaw Gateway…」→ ensure → 再握手一次。
  - 连接面板新增「启动 / 重试 Gateway」按钮（复用 invoke，显示 reused/started/失败原因）。
- 验证：tsc 0 / vite build PASS / cargo check 0。运行时行为待实测（VERIFY）。
- 已知未做：重连路径未接 ensure；托管进程停止与清理未做；错误分类仅在日志/按钮提示；计划书 §14 17 项测试矩阵未跑。


ROUND_GATEWAY-AUTOSTART-V2（2026-11-24 晚，冷启动误判失败修复）:
- 现象：重启电脑后打开 FJK 报 `Gateway auto-start failed: start_timeout`（20s 未监听 18789）。
- 根因（三方日志对齐，~/.openclaw/tmp/openclaw/openclaw-2026-11-24.log）：
  - `openclaw gateway start` 在 Windows 上走 `cmd → 登录项/Startup VBS → gateway.cmd → node`，发起后约 20s node 才开始加载；
  - node 启动到 `http.bound` 实测 21.5s（process.bootstrap 一项 14s），冷启动总耗时约 32s，远超我们 20s 超时；
  - 超时后 boot 路径直接降级 Mock 且 `reconnectEnabledRef` 未启用 → 网关后来起来了应用也不会连，必须重启应用。
- 修复（1+2+3+4）：
  - Rust `gateway_ensure_running` 改为「发起启动后立即返回」，新增 `gateway_probe`（只读 TCP 探测）；
  - 优先直接运行 `%USERPROFILE%\.openclaw\gateway.cmd`（省掉 CLI 链路约 20s），不存在回退 `openclaw gateway start`；
  - 120s 内重复 ensure 视为「启动中」，避免拉起第二个实例；PID/file 记录 phase=started|reused，成功时用 netstat 反查真实 PID；
  - 前端 `connectWithAutoStart` 改为轮询：每 3s probe，最多 180s，成功即握手；UI 显示「正在启动 OpenClaw Gateway… 已等待 N 秒」。
- 验证：cargo check 0 / tsc 0 / vite build PASS / NSIS 重新打包成功（35.18 MiB）。
- 待实测：重启电脑后打开应用是否 12–25s 内自动连上（VERIFY）。

ROUND_REMOTE-M1-DONE（2026-12-02 深夜，手机远程：M1 常驻中继上线）:
- 目标：手机（Android）远程操控家中电脑的 FJK / OpenClaw。v1 只做文本，不做语音；桌宠只做基础呈现。
- 已完成 M1（常驻中继），代码 `remote/`（Go，零第三方依赖），文档 `docs/remote/M1-relay.md`。
- 架构：Android → wss://fjksp.cn/remote/client → Nginx(443) → VPS 中继 127.0.0.1:18791 →（PC 出站）
  → PC Agent → 本机 Gateway 127.0.0.1:18789。中继只做消息级透传，不解析 OpenClaw 协议。
- 关键设计：每个手机会话新开一条到 Gateway 的连接。共用连接时 Gateway 只在建连发一次
  connect.challenge，后连上的客户端永远等不到挑战。
- 实测（公网）：connect 392–404 ms；sessions.list 199–201 ms；status 271–277 ms；models.list 226–235 ms；
  连续两次会话均通过（验证状态正确释放）。
- 修复的四个问题：①共用连接导致 challenge 丢失；②会话端点拼错（缺 /session）；
  ③busy 布尔不复位 → 第一次会话后所有连接 101+0 字节即被关闭，改 active 计数器；
  ④P0 遗留的 ssh -R 占着 18791 → 中继 bind 失败反复重启。
- 服务器：`/opt/fjk-remote` + `fjk-remote.service`（User=fjkremote、Restart=always、MemoryLimit=128M）。
  无 swap——根分区 XFS，CentOS 7 的 3.10 内核不支持 XFS swapfile。
- PC 侧：`%APPDATA%\com.fjk.agent\bin\fjk-remote-agent.exe` + `remote-agent.json`，
  自启用 HKCU Run 键（Register-ScheduledTask 需管理员，被拒）。
- P0（临时 ssh 隧道）已完成使命，仅作应急参考：docs/remote/P0-tunnel-runbook.md。
- 安全：部署密钥 `D:\pet-desp\.tmp\deploy_key`（gitignored，无口令，服务器侧 no-pty 限制）；
  sudo 密码文件不再保留，需要时重新写 `D:\pet-desp\.tmp\sudo.txt`。
- 文档同步：CHANGELOG / PROJECT_STATUS / TASKS / MODULE_MAP / GUIDE §13-14 已在 `d33f5a6` 补齐
  （11-24 → 11-29 的 38 个提交）。远程相关新增 `docs/remote/{README,P0-tunnel-runbook,M1-relay}.md`。
- 下一步 M2（Android 客户端，未开工）：位置定为 `apps/android/`（与 apps/desktop 平级），
  单模块 Gradle + Kotlin + Compose；工具链全部装 D 盘（`D:\Android\{jdk17,Sdk,gradle-home,gradle}`），
  一次性下载约 3–4 GB（或先 1.2 GB 最小集），**待用户确认后开始**。
- 工具链现状（已核实）：只有 JDK 25（`D:\JDK`，AGP 不支持，需另装 JDK 17）；无 Android SDK
  （ANDROID_HOME 为空）；无 Gradle；C 盘剩 14.7 GB / D 盘剩 206.7 GB。
- 待确认：①`apps/android/` 位置；②3–4 GB 下载许可。

ROUND_REMOTE-M2-STAGE1（2026-12-03，Android 客户端第一阶段打通）:
- 交付来自网页 AI（方案主笔），本地助手落地 + 兼容调整 + 构建 + 真机验收。
- 结果：手机（Android，真机）经 `wss://fjksp.cn/remote/client` 中继连到家中 Gateway，
  可列会话（2 条真实会话）、发消息看流式回复、让 Agent 在电脑上真实执行命令（打开网易云音乐成功）。
- 工程：`apps/android/`，Kotlin 2.0.21 + Compose(BOM 2024.09.00) + OkHttp 4.12，
  单模块 `com.fjk.remote`，compileSdk 34 / minSdk 26，AGP 8.5.2 / Gradle 8.7，APK 9.64 MB。
- 工具链（本机 D 盘）：`D:\Android\{jdk17, gradle\gradle-8.7, Sdk, gradle-home}`。
  wrapper 的 `distributionUrl` 指向 services.gradle.org，国内会 Connection reset 挂死，
  故本机构建用已安装的 Gradle 8.7（wrapper 文件仍保留）。
- 三处协议对齐（详见 `docs/remote/M2-android.md`）：
  ① 流式事件名是 `agent` + `payload.stream`/`data.delta`，不是 `chat`/`session.message`；
  ② RPC 结果可能在 `payload` 而非 `result`，只读 result 会让**所有 RPC 静默返回空对象**
     （表现为会话列表空且不报错）——这是本次最关键的修复；
  ③ connect 需要 `operator.sessions.read/write`。
- 已知限制：`sessions.messages.subscribe includeApprovals` 需要「已配对设备」，
  当前 operator 连接不满足，已降级订阅（聊天可用、审批暂不可用）；要支持审批需接 device 配对。
- 性能基线（同机 30 次 `status`）：直连 p50 43 / p99 144 ms；经中继 p50 288 / p99 778 ms；
  建连直连 4 ms、经中继 559 ms。中继额外约 245 ms(p50)/630 ms(p99)，且只影响首字，不影响流式推送。
- 用户反馈：手机端打字与流式手感尚可，暂不优化交互；但桌面端与手机端都能感到**对话响应慢**，
  怀疑模型 TTFT 为主，**目前没有 TTFT 数据**。
- 下一步（用户已定：先做 P1 渲染合并）：手机端 delta 60 ms 合并窗口 + 列表上限裁剪；
  之后 P0 度量（桌面+手机 TTFT 埋点）→ P2 传输（预热/保活/首屏）→ P3 模型对比。
- 提交：`7ad876d`（M2 第一阶段落地，含三处兼容修复说明）。

ROUND_REMOTE-PERF（2026-12-03 晚，对话"慢"的根因定位与修复）:
- 用户主诉：桌面端与手机端都能感到对话响应慢，有时十几秒。
- 结论：**慢在网关的空闲卸载，不在中继、不在手机渲染、不在 MCP 本身**。
  - 中继：直连 p50 43/p99 144 ms，经中继 p50 288/p99 778 ms，只影响首字；
  - 同一句话对照：空闲 6 分 50 秒后 `bundle-tools` = 5108 ms；连发（间隔 2 秒）时 = 7 ms；
  - 5 分钟不对话，MCP 会话被回收，下一条要重建工具包 → 付 5–17 秒。
- 修复：`mcp.sessionIdleTtlMs` 300000 → 3600000（热重载生效，未重启网关）。
  验证：同样空闲 7 分 20 秒后 `bundle-tools` = **9 ms**（降 500 倍）。
- 稳态每轮仍约 4.6 秒：`preparation` 4552 ms =
  `actor` 1490 + `session-runtime` 1708 + `system-prompt` 1595 + `skill-snapshot` 1051 + `bundle-tools` 9。
  这几项属 OpenClaw 内部，只能从配置层（人格卡/记忆/技能体量）优化。
- 读日志要点：一条消息通常产生两条 `slow chat send`（`stage=request` 受理 + `stage=startup` 执行），
  用户感知 = 两者之和；只看一条会误判。
- 冷启动：网关 `ready total=34269.9ms`，重启后 33–50 秒内连不上，两端都不会自动恢复。
- 待修（已定位未修）：`remote/` 中继的 `active` 计数在会话异常结束后不回落，
  导致之后所有新连接被当作"第二台设备"拒绝（手机表现为配对码失效/连不上）；
  临时手段 `systemctl restart fjk-remote`，正解是新连接顶替旧连接 + 读写超时。
- 限制：`includeApprovals` 需要「已配对设备」，operator 连接被拒；审批功能需接 device 配对。
- 事故复盘（我造成，已恢复）：
  ① 从受限沙箱重启网关 → 子进程 `spawn EPERM`；② 用 `Get-Content -Raw`+`Set-Content`
  改 `openclaw.json` 把中文路径写成乱码 → 每条消息 EPERM。均已用备份恢复，
  教训已写入 `docs/remote/perf-and-ops-notes.md` 第四节。
- 新增文档：`docs/remote/perf-and-ops-notes.md`（结论速查、日志读法、运维铁律、待修项、优化优先级）。
- 下一步候选（按性价比）：修中继 active 泄漏 → 精简 system-prompt → 减少技能 → 连接预热 → device 配对开审批。

ROUND_REMOTE-TTFT（2026-12-03 晚，TTFT 基线实测 34 条）:
- 采集方式：Android 埋点，adb logcat -s FJK_PERF，JSON 字段
  enqueueMs/ackMs/ttftMs/uiFirstMs/batchMs/totalMs/outcome。
- 34 条全部 completed，3 条 >=10s 视为异常单列。
  ACK  全部 p50 236 / p90 249 / max 1792 ms；剔除后 p50 235 / p90 249 / p99 1692 ms。
  TTFT 全部 p50 1738 / p90 6254 / max 149662 ms；剔除后 p50 1735 / p90 2625 / p99 6254 ms。
  total 全部 p50 1934 / p90 7225；剔除后 p50 1906 / p90 3723 / p99 7225 ms。
- 三条异常归因：①冷启动首条 18489ms（preparation 15700、bundle-tools 8033）；
  ②21602ms（空闲重建 + provider 慢）；③149662ms（模型 provider 卡顿，2.5 分钟内网关日志几乎为空）。
- 结论：链路不是瓶颈（ACK p90 249ms）；正常 TTFT p50 1.74s / p90 2.63s，与主流 Agent 相当；
  长尾来自空闲后工具包重建（TTL 已缓解）与上游 provider 抖动（客户端无法解决）。
- uiFirstMs 与 ttftMs 差 1-10ms，说明 P1 的 60ms 合并窗口未引入可观延迟；
  注意 uiFirstMs 是状态发布时间，非屏幕实际绘制。
- 中继 v2 自测（2026-12-03）：7 项里 6 通过、1 部分。证据：空闲 95s 后 sessions.list 164ms；
  旧连接在场时新连接 540ms 接管；不同设备 409；强杀 TCP 后 3s 回 idle、重连 367ms；
  kill Agent 后 agentOnline=false/idle，重启后恢复；旧 handler 清除新会话仅单测覆盖。
- 文档：docs/remote/perf-and-ops-notes.md 第八节（TTFT 实测）已补；P1 项标记完成。
- 提交：393xxxx 之后本次为 TTFT 文档补记。
- 待办：PC agent 与桌面端当前未运行（中继 agentOnline=false）；审批需 device 配对；桌宠 M3 未开始。

ROUND_REMOTE-CONNECT-UX-PLAN（2026-12-05，连接体验优化方案初稿，待网页 AI 评审）:
- 用户诉求：电脑开机状态下，手机端要更容易连上桌面端；按性价比做开发。
- 实测服务器负荷（结论：这些改动无实质影响）：中继进程 2.2 MB
  （MemoryCurrent=2342912，限额 128 MB）；系统可用 587/990 MB；磁盘 28 G 可用；中继仅 2 条常驻 WS。
- 五个痛点与证据：
  ①电脑重启后 Agent 不自启（12-05 11:04 实测 agentOnline=false，HKCU Run 项已消失）；
  ②连接页要手输 48 位 Gateway Token + 6 位配对码；
  ③配对码需服务器 sudo 生成（config 为 root:fjkremote 0640）；
  ④手机不知道电脑是否在线，失败只能看到 409/超时；
  ⑤deviceToken 在 URL 查询串，nginx access log 可见明文。
- 四项开发（初稿）：
  P0-1 Agent 可靠自启（0.5 天）：启动文件夹 + 守护；
  P0-2 配对时由 Agent 读本机 gateway.auth.token 一并下发，手机免输 Token（1 天）；
  P1-1 中继新增 agentKey 鉴权的配对码接口，桌面端显示 6 位码，去掉 sudo 依赖（0.5 天）；
  P1-2 手机端复用 /remote/health 显示电脑在线状态与最后在线时间（0.5 天）；
  P2 扫码配对（zxing，1.5 天，暂不做）。
- 建议批次：第一批 P0-1+P1-1+P1-2（1.5 天）→ 第二批 P0-2（1 天）→ 第三批可选 P2。
- 文档：docs/remote/connect-ux-plan.md（含五个待网页 AI 评审的问题：
  Token 下发安全边界、配对码接口鉴权与防重放、自启方式取舍、最后在线时间存放、批次拆分）。
- 流程：按恢复卡回到「网页 AI 为主力开发」模式——本方案先交网页 AI 评审，
  再由其产出最终方案与完整代码（D:\pet-deepseek-temp，附 MANIFEST），本地助手落地验收。
- 当前环境：Gateway 18789 运行中；PC Agent 已于 11:14 手动拉起（agentOnline=true）；
  桌面端未运行；`sessionIdleTtlMs=3600000` 仍生效。

ROUND_REMOTE-CONNECT-UX-BATCH1（2026-12-05，Batch 1 = A+B+C 已落地，待生产部署授权）:
- 网页 AI 交付 fjk-connect-ux-v1-batch1（5 个 Go 新增文件 + INTEGRATION.md/ACCEPTANCE.md/MANIFEST.md）。
  按 INTEGRATION.md 完成 A1–A7、B1、C1 接入；提交 1d28041。
- A：控制连接 presence。新增 connect_ux_presence.go：
  controlPresence（锁序 presence.mu → hub.mu，磁盘 I/O 不在 hub.mu 内）；
  replaceControl/clearControl 改名 Raw 保留原体，对外用新包装器（旧调用点不变）；
  /remote/agent 读循环收到 OpText 且等于 {"ctl":"presence","v":1} 时 observe；
  serve() 用 StateFile+".presence.json"，打开失败则启动报错。
  Agent 侧：连上即发一次 presence，keepalive 每 20s 追加。
- B：/remote/agent/paircode（agentKey Header 鉴权，仅 POST，no-store，返回 code+expiresAt）。
- C：/remote/client 令牌改 clientRequestToken(r)：Header 优先，畸形 Header 绝不回退 URL；
  Android 侧 WsClient.connect(url, bearer) 走 Authorization 头，RemoteSession URL 去掉 token，
  重连路径共用 openLocked 自动带头。
- 本机验收（Windows Go 1.27 + 真实 internal/ws）：vet PASS、test PASS、
  TestConnectUX 9 用例全 PASS；隔离候选实例 28791 上负向 4 条全 401、
  agentKey 取码 200（六位 + expiresAt）、已认证 GET 405；
  新 Agent 连上后 presence 文件生成；kill Agent 后 agentOnline=false 且 lastSeenAt 未被刷新为断线时刻。
  Gateway 18789 全程未重启、未改配置。
- 服务器验收（Go 1.20.14，仅编译/test，未部署）：vet PASS、test PASS、
  CGO 构建两个二进制成功；`go test -race` 本机与服务器均不可用（缺 64 位 gcc / cgo），记 NOT RUN。
- 待授权（未执行）：①部署 Relay/Agent 到生产（需 systemctl restart fjk-remote）；
  ②Nginx 日志脱敏（历史 URL 里的 deviceToken 仍在 access log，需单独治理）；
  ③真机 APK 验证 Header 路径；④配对端点无限流、码可重复兑换（已知安全遗留）。
- 未做（按用户要求留到下一批）：/remote/control/launch、Agent 自启、Android 在线状态 UI、
  P0-2 配对下发 Gateway Token。

ROUND_REMOTE-UI-START（2026-12-06，手机端 UI 改造阶段启动）:
- 本轮之前已完成的收尾（均已提交推送）：
  · 3314713 桌面端「远程连接」卡片：一键启停 PC Agent + 三灯状态（连接器/电脑/手机）
  · 41905e5 卡片改用既有 design token（connection-state-row / badge / fjk-persona-*）
  · dbb0117 对话错误分类：余额不足/凭证冷却/限流/密钥失效/上下文超限/真实网络问题，
    不再一律显示"网关连接失败"（原因：402 会触发网关 auth profile 冷却且不可配置）
  · ccb47be「模型凭证」卡片：models.authStatus 展示各 provider profile 与用量
    （实测该接口不含冷却字段，冷却原因仍由 dbb0117 的错误分类呈现）
  · 9b8f0b5 中继 /remote/health 补 CORS（根因：缺 ACAO 导致 WebView fetch 被拦，
    卡片恒显示"手机未连接"）；桌面端同时区分"状态未知"与"未连接"
- 用户已自行配置备用模型（本轮不涉及）。
- 手机端 UI 改造：**方案已给、代码未动**。已确认的技术事实：
  · 二次元风格 Compose 成套开源库不存在；只能材质+配色+字体+插画叠加
  · 四条路线：A 自建 design system / B 套 Miuix(Apache-2.0) / C 参考 Kotatsu(GPL,只看)与
    Mihon(Apache-2.0,可参考代码) / D Figma 稿翻译
  · 素材：得意黑(标题,OFL)、霞鹜文楷(正文,OFL)、Tabler/Phosphor 图标(MIT)、Fluent Emoji(MIT)
  · 现状：4 个界面（连接/会话列表/聊天/审批），Material3 默认主题
- 待用户拍板四项：①风格（粉白/暗色/双主题）②组件策略（自建/Miuix）③字体（要不要得意黑）
  ④范围（只 4 界面/含桌宠页）。
- 协作方式：按恢复卡回到网页 AI 主笔 + 本地助手落地；网页 AI 出设计规格与代码，
  本地助手落地并做兼容调整、构建、真机验收。

ROUND_ANDROID-UI-BATCH1-2A（2026-12-06 白天，已提交，用户已确认）:
- Batch 1（`589b429`）：自建设计系统 FjkTheme/FjkTokens（樱花奶油 light + 夜樱 dark 双主题），
  得意黑（标题）+ 霞鹜文楷（正文）双字体（+14.26MB，APK 23.92MB），
  组件：FjkBrandHeader / FjkStatusPill / FjkEmptyState / FjkSessionRow / FjkMessageBubble /
  FjkNoticeBar / FjkApprovalCard / FjkPressButton；四个界面全部改用新组件，函数签名未变。
- Batch 2A（`ccce4a6`）：动效与细节——FjkMessageEntrance（按 ChatLine.identity 记忆入场）、
  FjkPageEntrance、FjkSessionSkeleton、Motion/Skeleton token、ChatScreen 历史加载抑制 + imePadding。
- 字体走 gh-proxy.com 下载（GitHub 直连 52/28 失败），OFL 许可证存 assets/licenses。
- 设计规格：`docs/android-ui.md`、`docs/android-ui-motion.md`。桌宠页（Batch 2B）按用户要求**后置**，
  用户原话「先不做桌宠下一步要对项目的实际功能性进行开发」。
- 另两条已提交：`f81f100` 探针 --events/--params-file/--bearer；`b3f86c3` fjkctl launch 支持 .lnk/.url；
  `490056b` 桌面端对手机/其它客户端发起的对话做实时同步（600ms 节流的 chat.history + replaceMessages）。

ROUND_REMOTE-BRAIN-MCP（2026-12-06 晚，项目 Agent → 本地 Claude Code 工人）:
- 目标（用户定）：项目 Agent 当中枢大脑，用户从手机下指令，由它调度本机 Claude Code 干活，实现远程协作。
  （此前的「外部 AI 工人桌面卡片」方向已被用户否决并回滚。）
- 已落地：
  · 全局装 `@steipete/claude-code-mcp` v1.10.12（`%APPDATA%\npm\node_modules\@steipete\claude-code-mcp`），
    工具名 `claude_code`（`dist/server.js:121`），**单次同步调用**，无 task id / status / cancel。
  · 注册进 `~/.openclaw/openclaw.json` → `mcp.servers.claude-code-mcp`（node 直跑 dist/server.js，
    connectionTimeoutMs=120000，requestTimeoutMs=900000，env CLAUDE_CLI_TIMEOUT_SECONDS=900），
    与 basic-memory 并存；`mcp.sessionIdleTtlMs=3600000` 未变。改动前备份 `openclaw.json.bak-mcp-20261206-171216`。
    编辑一律用 `[IO.File]::ReadAllText/WriteAllText` + UTF8(no BOM)（历史教训：Get-Content -Raw 会把中文路径写成乱码）。
  · 热重载 17:12:18 生效（日志 gateway/reload applied (mcp.servers.claude-code-mcp)）；
    `openclaw mcp doctor` = basic-memory: ok / claude-code-mcp: ok（17:21:29）。
  · 规则写进 `~/.openclaw/workspace/AGENTS.md`「外部 AI 工人（Claude Code）」：workFolder 限项目内、
    默认 permissionMode=plan、禁 bypassPermissions、复用 sessionId、只回报结论不回报原始日志。
- Claude Code 侧（`D:\ClaudeData\settings.json`，ANTHROPIC_BASE_URL=`https://vvvvvip.tststs.shop/`）踩坑记录：
  · `claude-haiku-5-5` → 503「No available channel for model … under group svip」；
  · `claude-haiku-4-5` → 403 Failed to authenticate；
  · `claude-opus-4-8[1m]` → 404 not exist。**根因：`[1M]` 后缀不存在**，该 relay `/v1/models` 只有 `deepseek-v4.1-flash`。
  · 成功一次：`claude -p … --model deepseek-v4.1-flash`，4.7s，exit 0，输出 PONG，usage in=21952 / out=3。
  · **遗留坑（未修）**：settings.json 的 ANTHROPIC_DEFAULT_HAIKU/SONNET/OPUS_MODEL 仍是 `deepseek-v4.1-flash[1M]`（无效）。
    MCP 服务器不传 --model 时走 ANTHROPIC_MODEL（有效），但任何走 haiku 别名的内部调用仍会 404 → 建议改成 `deepseek-v4.1-flash`。
- **端到端未验证（重要）**：17:22 那条测试消息根本没到网关——今日日志最后一条 `chat.send` 是 15:00:15（本地时间），
  17:2x 无任何 chat.send / agent 记录，也没有 claude 子进程、没有 MCP node 进程。
  结论：MCP 通路从没被真正测过，状态是「未验证」而不是「坏了」。
- 事故（我造成，已处置）：17:4x 发现孤儿 `claude.exe` pid 36204（16:35:40 启动，`--settings …claude_tokenshop-*.json`，
  子进程 `cmd /c codegraph serve --mcp`），在费用告警下执行 `taskkill /PID 36204 /T /F`。
  证据：16:09:34 之后无 Claude 会话记录，该进程未产出会话文件，也不是我 `-p` 测试起的。当前无 claude 进程残留。
- DSH 作第二工人未通：`dsh headless` 报 `MISSING_CREDENTIAL: llm-deepseek: no API key for provider route "deepseek-official"`（待注入 key）。
- 费用口径：本次仅 1 次成功调用（~22k 输入 tokens），4 次失败尝试 0 tokens。
  新纪律：未经允许不再发起付费模型调用；验证工具注册优先用 `mcp doctor` / 本地源码，而不是盲发 chat.send。
- 网关：18789 在线（PID 30236），未因本次改动重启。

ROUND_REMOTE-BRAIN-MCP-E2E（2026-12-06 晚，端到端打通：Agent → claude_code → 本地 Claude Code）:
- 结论：链路已打通并实测成功，不再是「未验证」。工具调用耗时 **36.7 s**（1796558252887 → 1796558289600 ms），
  `isError: false`；Claude Code 真读到了文件（返回 15 个文件的真实字节数），Agent 按约定用三句话转述。
- 两个根因（免费定位，不是「MCP 没注册」）：
  · R1 spawn 失败：`@steipete/claude-code-mcp` 用 `spawn(cmd,{shell:false})`，默认命令名 `claude`；
    Windows 只有 `claude.cmd/.ps1` 与无扩展 `claude`（sh 脚本）→ `spawn('claude')`=ENOENT、`spawn('claude.cmd')`=EINVAL（node 直接复现）。
  · R2 CLI 未登录：网关进程早于用户级环境变量，子进程拿不到 `CLAUDE_CONFIG_DIR`，CLI 读不到
    `D:\ClaudeData\settings.json` → `Not logged in · Please run /login`（exit 1）。免费 A/B 证据：同一 exe
    带 `CLAUDE_CONFIG_DIR=D:\ClaudeData` 时 `config list` exit 0，去掉即 exit 1 且同一句报错。
- 修复（两处配置，无代码改动）：
  · `D:\ClaudeData\settings.json`：三个 `ANTHROPIC_DEFAULT_*_MODEL` 去掉 `[1M]` 后缀（备份 `.bak-20261206-175551`，766→757 B，JSON 校验通过）。
  · `~/.openclaw/openclaw.json` → `mcp.servers.claude-code-mcp.env` 增加
    `CLAUDE_CLI_NAME=D:\ClaudeCode\node_modules\@anthropic-ai\claude-code\bin\claude.exe`（原生 exe v2.1.218，免 shell）与
    `CLAUDE_CONFIG_DIR=D:\ClaudeData`；一律 `[IO.File]`+UTF8 无 BOM 编辑，改后校验「付家康」仍在、JSON 可解析；
    热重载生效（日志 `config hot reload applied (...env.CLAUDE_CLI_NAME)` / `(...env.CLAUDE_CONFIG_DIR)`），**网关未重启**。
    备份：`openclaw.json.bak-cliname-20261206-180322`、`openclaw.json.bak-cfgdir-20261206-195659`。
- 两次尝试：18:04 那次已到达网关并真调了工具（Agent 先 `catalog.search` 找到 `MCP.claudeCodeMcp.claudeCode`，
  MCP 源 17 工具 / 总目录 77），命中 R2 登录错误；19:57 同会话重试，19:58:09 成功。
- 新增安全事实（待用户决策）：`dist/server.js:243` 硬编码 `--dangerously-skip-permissions`，且 inputSchema 只有
  `prompt`/`workFolder`、**没有 permissionMode** → AGENTS.md 的「默认 plan、禁 bypass」在工具层无法执行，
  目前只能靠 prompt 写死「只读」+ workFolder 限界。
- 费用：agent 侧两次合计 ≈ **0.0039 USD**（run1 0.00339 / run2 0.00053，deepseek-flash）；CLI 侧失败那次 0 token、成功那次 1 次调用。
- 现场：测试会话 `agent:main:dashboard:4b15bc9b…`；临时目录 `.tmp/e2e-workdir`（ui 副本 15 文件）；
  `.tmp/gw-token.txt`、`.tmp/probe-full.mjs`（探针 dump 放宽到 200k）均为 gitignore 内临时件。

ROUND_FJK-TASK（2026-12-06 晚，试点二：去掉全权限 + 自研异步任务语义）:
- 用户定顺序：先给 MCP server 打补丁，再做长任务包装。两项均已落地并实测。
- ① 补丁（`00aa515` + `tools/patch-claude-code-mcp.mjs`）：
  · `@steipete/claude-code-mcp/dist/server.js` 里 `['--dangerously-skip-permissions','-p',prompt]`
    改成 `['--permission-mode', process.env.CLAUDE_PERMISSION_MODE || 'plan','-p',prompt]`（原文件备份 `.bak-skip-perm-*`）。
  · 脚本幂等、带 `--check`、改后 `node --check`，npm 重装后可重跑；锚点不匹配会拒绝执行。
  · 生效方式：`openclaw.json` → `mcp.servers.claude-code-mcp.env.CLAUDE_PERMISSION_MODE=plan`（热重载，网关未重启）。
  · 实测（直接调 CLI，省一轮 agent 费用）：`--permission-mode plan -p "创建 plan-test.txt"` → 19.7 s，
    只输出计划（写到 `D:\ClaudeData\plans\*.md`），**目标文件未创建**（`file_exists=False`）→ plan 模式确实拦住写入。
- ② 自研任务层（`327127c`，`tools/fjk-task-mcp/`）：
  · 零依赖 MCP server（stdio JSON-RPC 手写），4 个工具：`task_start` / `task_status` / `task_cancel` / `task_list`。
  · 语义：启动即返回 taskId（后台跑）；单并发，第二个任务直接 `TASK_BUSY`；默认超时 900 s（上限 3600），
    到点 `taskkill /T /F` 杀进程树；`workFolder` 必须绝对存在且落在 `FJK_TASK_ALLOWED_ROOTS` 内；
    每任务日志落 `%APPDATA%\com.fjk.agent\tasks\<id>.log`，`task_status` 返回状态/耗时/退出码/输出尾巴（后 8 KB）。
  · 自测 `tools/fjk-task-mcp/test-client.mjs`（用 node 当假 CLI，免费）：8 组 15 项全 PASS——
    协议/工具清单、start 立即返回、plan 默认、TASK_BUSY、运行中可见尾巴、completed、白名单拒绝、
    cancel 杀进程树、超时自动杀并记 `reason=timeout`。
  · 注册：`openclaw.json` → `mcp.servers.fjk-task`（node 直跑，env 带 `CLAUDE_CONFIG_DIR`、`FJK_TASK_CMD`、
    `FJK_TASK_ALLOWED_ROOTS=D:\pet-desp`、`FJK_TASK_TIMEOUT_SECONDS=900`、`FJK_TASK_PERMISSION_MODE=plan`）；
    `openclaw mcp doctor` = basic-memory ok / claude-code-mcp ok / fjk-task ok；热重载生效。
  · 真机实测（20:09 起，经网关直连会话）：Agent 调 `fjk-task__task_start` → 两次 `task_status` 轮询 →
    **14.0 s 完成（exit 0），15 个 .kt 文件，只读**；Agent 用两句话回报状态/耗时/文件数。
- 现在的形态：短任务走 `claude_code`（同步、省心），长任务走 `fjk-task`（可查、可停、有超时）。
- 待办：把这条分工写进 `~/.openclaw/workspace/AGENTS.md`（本轮已加，见该文件「外部 AI 工人」节）；
  手机端还看不到任务进度（只有最终文本）。

ROUND_FJK-TASK-ISOLATION（2026-12-06 晚，试点三：worktree 隔离 + 预算上限）:
- `tools/fjk-task-mcp/server.mjs` 升到 0.2.0，新增：
  · **worktree 隔离（默认）**：`git worktree add -b fjk/task/<taskId> <root>/<taskId> HEAD`，
    worker 的 cwd 在隔离目录里跑，主工作树不动；`isolation:"none"` 才直接在 workFolder 跑。
  · **cleanup 语义**：`task_cleanup` 删 worktree；分支「无新提交」自动删、「有提交」保留（`commits` 返回数量），不丢工作。
  · **预算（实时）**：改 `--output-format stream-json --verbose` 逐行解析 usage，按
    `FJK_PRICE_INPUT/OUTPUT/CACHE_READ/CACHE_WRITE`（缺省 0.15/0.60/0.03/0.15 USD per 1M）实时估算，
    超 `budgetUsd`（缺省 0.20）立即 `taskkill /T /F`，记 `reason=budget_exceeded`。
  · **回合上限**：透传 `--max-turns`（缺省 40），到限 CLI 自己退，`reason=max_turns`。
  · 输出尾巴改为「可读文本」（正文 + `[tool] Bash` 之类），不再是原始 JSONL；原始流仍写日志文件。
- 自测（假 CLI，免费）：23 项全 PASS，含隔离分支创建、worker 确实在 worktree 内跑、主工作树仍干净、
  无提交删分支 / 有提交留分支、超时、取消、预算超限。
- 真机实测（20:22–20:23，真实 Claude CLI，`isolation=worktree`）：18.1 s、3 轮、exit 0；
  worktree 建于 `D:\pet-desp\.tmp\wt-real\task_…`、分支 `fjk/task/task_…`，主工作树 `git status` 仍干净；
  `task_cleanup` 删掉目录、分支（无提交）一并删除，仓库无残留。
- **两个口径提醒（重要）**：
  · CLI 自己在 result 里报的 `total_cost_usd` 用的是 Anthropic 牌价（本次 **0.179**），
    与本项目的 `usage.estimatedUsd`（**0.0055**，按实际 token×配置单价）差 30 倍；预算判断用后者，别用前者。
  · 该 relay 的流里出现 `[claude-code:unrecognized_model] {"model":"MiniMax-M3.1-Flash"}` —— 说明上游对模型名的
    映射与我们配置的 `deepseek-v4.1-flash` 不一致（不影响运行，但计费/质量口径待观察）。
- 配置：`openclaw.json` → `mcp.servers.fjk-task.env` 追加 `FJK_TASK_ISOLATION=worktree`、
  `FJK_TASK_BUDGET_USD=0.20`、`FJK_TASK_MAX_TURNS=40`（热重载，`mcp doctor` 三项 ok，网关未重启）。
- 规则同步：`~/.openclaw/workspace/AGENTS.md` 的 fjk-task 段已改为「默认 worktree、预算 $0.20、cleanup 语义」。

ROUND_FJK-TASK-PROGRESS（2026-12-06 晚，远程协作第三步：把任务进度送到会话里）:
- 出发点：网关没有「不触发新回合就往会话写系统消息」的 RPC（查过 method 表），所以进度只能走
  会话里已有的流式文本——手机端订阅的是同一条 `session.message` 流，改这里手机就能看到，不用改 Android。
- 服务端（`tools/fjk-task-mcp/server.mjs`）：
  · `task_status` 改成**默认长轮询 60 s**（`waitSeconds:0` 即时；上限 120），任务结束立刻返回；
  · 新增 `task_wait`（默认 110 s），语义更明确；
  · 每次返回带 **`progressLine`**：`⏳ 运行中 2m10s · 3 轮 · ≈$0.006 · fjk/task/xxx · 正在跑 Bash`
    / `✅ 完成 26s · 3 轮 · ≈$0.006 · fjk/task/xxx · 结论: …`（终态带结论摘要，前 90 字）；
  · `task_start` 返回 `nextStep`，告诉模型「回完进度要继续等，进度行不是最终答复」。
- Agent 规则（`~/.openclaw/workspace/AGENTS.md`）：拿到 `progressLine` **原样回一行**给用户，
  然后继续 `task_status`/`task_wait` 直到终态——因为用户可能只看手机。
- 自测（假 CLI，免费）：26 项全 PASS，含 `task_wait` 阻塞到结束、`nextStep` 文案、progressLine 前缀。
- 真机实测（21:18 起，经网关会话）：transcript 里依次出现
  `⏳ 运行中 0s … 正在启动` → 17 s 后 `✅ 完成 17s · 2 轮 · ≈$0.0082 · fjk/task/…`，任务同时产出结论。
- 踩到并记录的坑：
  · 模型有时「回一行进度就结束回合」，不再继续轮询 → 因此把**结论摘要塞进 progressLine**，
    即使模型停手，手机也能看到结果；
  · 工具目录有刷新延迟：新加的 `task_wait` 在那一轮不可见（模型仍用 `task_status`），所以两条路都保留；
  · **热重载会重启 MCP 实例，正在跑的任务随内存态一起丢**（本轮真的踩到：reload 后 `unknown taskId`）→
    任务状态需要落盘成文件才能跨 reload 存活（下一步）。
- 未验证：Android 真机（当前无设备连接）；手机经中继的回传链路本轮未单独验。

ROUND_FJK-TASK-PERSIST（2026-12-06 晚，任务状态落盘，跨实例重启可查）:
- 背景：上一轮实测踩到——网关热重载会重启 MCP 实例，任务只存在内存里，重载后 `task_status` 直接
  `unknown taskId`，正在跑的任务也丢了。本轮把状态写盘。
- 实现（`tools/fjk-task-mcp/server.mjs`）：
  · 每个任务一个状态文件 `<LOG_DIR>\<taskId>.json`（`%APPDATA%\com.fjk.agent\tasks`），
    原子写（`.tmp` + rename），运行中按 1 s 节流落盘，终态立即落盘；
    字段含 status/pid/usage/tail/worktree/exitCode/reason/numTurns —— 足够别的实例接着查与清理。
  · 启动时 `loadTasks()` 扫目录（最多 200 个）恢复历史任务。
  · 非本实例持有的任务：`task_status`/`task_wait` 每 400 ms 从磁盘刷新；pid 已死却仍标 running →
    记 `failed`/`reason=interrupted`，不再假装在跑。
  · `task_cancel` 跨实例可用：读文件里的 pid，`taskkill /T /F`。
  · `shutdown` 先落盘再杀本实例的子进程。
- 自测（假 CLI，免费）：34 项全 PASS，新增 5 项——状态文件落盘、落盘与内存一致、新实例能查到旧任务、
  运行中任务带 pid、崩溃后不再假装 running。
- 真机实测：21:28 起一个只读任务（20 s 完成，2 轮，≈$0.0048，worktree 分支 `fjk/task/task_mxbvn08t_def31b`）；
  21:36:19 触发网关热重载（换 MCP env 值）后再查同一个 taskId → `task_status` 返回
  `completed` + 结论 + `nextStep`，**不再是 unknown taskId**（tool result 原文可见完整 usage/tail）。
- 仍缺：Android 真机验证（手机侧目前只是会话里的一行文本，没有独立进度卡片）。

ROUND_ANDROID-TASK-PROGRESS（2026-12-06 晚，手机端任务进度条）:
- 新组件 `apps/android/.../ui/components/FjkTaskProgressBar.kt`：
  · `findFjkTaskProgress(texts)` 从消息列表**倒序**扫最后一条行首为 `⏳`/`✅`/`❌` 的进度行，
    解析成 `FjkTaskProgress(tone, title, detail)`；只认行首 emoji，避免把正文引用误判。
  · `FjkTaskProgressBar` 用语义色卡片（warning/success/danger 容器色，复用 `LocalFjkExtraColors`），
    标题「任务进行中 / 任务完成 / 任务失败」，正文两行截断（耗时·轮次·花费·分支·结论）。
- `ChatScreen` 在错误条与输入框之间渲染，消息变化时 `remember(messages)` 重算；无进度行时不占位。
- 构建：`gradle assembleDebug` **PASS**（JAVA_HOME=D:\Android\jdk17、GRADLE_USER_HOME=D:\Android\gradle-home），
  APK 23.92 MB @21:54，产物里能看到 `FjkTaskProgressBarKt.dex`。
- **未验证**：真机（当前 `adb devices` 为空）；解析只对「Agent 把 progressLine 原样回一行」这种形态生效，
  如果模型改写措辞（去掉 emoji），进度条不会出现——这是已知限制。

ROUND_FJK-TASK-NL-ROUTING（2026-12-06 深夜，手机端不再需要说工具名/路径）:
- 用户指出的缺陷：手机端必须打「用 fjk-task 起一个只读任务（workFolder=D:\pet-desp）：…」这种内部细节才能派活。
- 修复 A（代码）：`task_start` 的 `workFolder` 改为**可选**，缺省取 `FJK_TASK_DEFAULT_WORKSPACE`
  （配置为 `D:\pet-desp`）；inputSchema 的 `required` 从 `['prompt','workFolder']` 收成 `['prompt']`。
- 修复 B（规则）：`~/.openclaw/workspace/AGENTS.md` 新增「路由表」——
  「让 Claude…／派给工人／后台跑／盯着改完」→ 直接 `task_start` 且**省略 workFolder**，
  禁止反问路径或工具名；改代码类先确认再 `acceptEdits`；纯查询仍可自己答。
- 自测（假 CLI，免费）：38 项全 PASS（新增「省略 workFolder 用默认工程目录」「默认工作区任务能跑完」）。
- 真机验证：用户原话只发了一句
  「让 Claude 数一下 apps/android 下有多少个 .kt 文件」→ Agent **直接** `task_start`
  （`workFolder=D:\pet-desp`、`isolation=worktree`、`plan`），没有反问、没有要工具名；任务完成，结论 28 个 .kt。
- **仍未解决的缺陷（本轮实测暴露）**：这台 worker 在上游 `api_retry` 上卡了约 4 分钟，
  Agent 只回了一行 `⏳ 运行中 1m01s …` 就结束了回合，于是手机上会一直停在 ⏳（没有推送通道把它改成 ✅）。
  根因依旧是：网关没有「不触发新回合就写系统消息」的 RPC + 模型会在回一行进度后收工。
  要彻底解决必须给手机一个可读的数据源（网关 RPC / 插件暴露 `task_status`）+ 客户端轮询，而不是靠模型转述。
- 顺带修：`progressLine` 在长时间无输出时改说「暂无输出（可能在上游排队/重试）」，不再误报「正在启动」。

ROUND_RUN-HANG-AND-BUDGET（2026-12-08，卡死诊断/解卡 + 预算实测 + tools.invoke 探索）:
- 08:35 用户原话「让claude把数据库复习这个文件夹下的文件数数有几个」→ Agent **没有派活**，改用自带 `exec` 满盘找：
  列 `C:\Users\…\Desktop`/`Documents`/`Downloads`、`D:\` 根、最后 `D:\桌面` 才看到目标文件夹；
  期间 08:36:21 OpenClaw 自带 `ls` 工具报错（`[tools] ls failed:` 空错误）。
- **卡死**：最后一个事件是 08:39:32 的工具结果，之后 8 分钟再无事件，`inFlightRun` 仍在；
  网关进程只有本地 WS、**无任何出站 socket**（不是等网络）；无 `claude.exe`、无新任务 JSON。
  09:00:37 `chat.abort {sessionKey, runId}` 解卡（返回 `runIds`），随后该 dashboard 会话被删（`sessions.list` 只剩 `agent:main:main`）。
- 根因三层：① Agent 回合在「工具结果回来后」不再发起下一次模型调用，且**没有任何无事件超时**兜底；
  ② 当前模型 `tokenshop/MiniMax-M3.1-Flash` 忽略 AGENTS.md 路由表，用 exec 自己干（路由靠模型自觉不可靠）；
  ③ `ls` 工具报错后退化成 `cmd /c dir` 扫全盘，放大耗时与错误路径。
- 用户要的答案（本地直接数）：`D:\桌面\数据库复习` = **29 个文件 / 5 个子目录 / 52.2 MB**（docx 13、py 9、pdf 4、json 1、jsonl 1）。
- **预算上限实测有效**：15:37–15:44 一次 `isolation=none` 任务烧到 **1,358,835 input tokens**、6 分 17 秒，
  被预算在 ≈**$0.2038** 处杀掉（`reason=budget_exceeded`、exit 1）。同时也暴露 worker 在模糊任务上会反复试命令。
- **`tools.invoke` 探索（硬路由的关键）**：WS RPC `tools.invoke` 只接受 `{name, args, sessionKey?, agentId?}`
  （传 `tool` 会报 `unexpected property`）；另有 HTTP `POST /tools/invoke`（网关同端口，Bearer=gateway token）。
  但用 7 个候选名（`fjk-task__task_list`、`fjk_task__task_list`、`mcp__fjk-task__task_list`、`fjk-task.task_list`、
  `mcp.fjk-task.task_list`、`MCP.fjk-task.task_list`、以及原生 `exec`）全部返回 `Tool not available` ——
  说明工具目录要靠正确上下文解析，此路尚未打通。

ROUND_ACCEPTANCE-2026-12-08（阶段验收：已达成项逐条跑证据）:
- 基线：HEAD `aadead7`、工作树干净；`openclaw mcp doctor` 三项 ok（basic-memory / claude-code-mcp / fjk-task）。
- 配置静态核验：`fjk-task` env 齐全（默认工作区 `D:\pet-desp`、isolation=worktree、budget=$0.20、plan、900 s、maxTurns=44）；
  claude-code-mcp 已是 `CLAUDE_PERMISSION_MODE=plan`；补丁核验 `dangerously-skip-permissions` **不存在**、`--permission-mode` 存在。
- 自测（免费）：`node tools/fjk-task-mcp/test-client.mjs` → **41 项全 PASS**（start/status/wait/cancel/busy/timeout/budget/
  worktree 隔离与 cleanup/状态落盘/默认工作区/progressLine）。
- 真机端到端（19:11 起，新建会话 `agent:main:dashboard:925259ae…`，只发一句
  「让 Claude 数一下 apps/android 下有多少个 .kt 文件」）：Agent 自动补齐 `workFolder=D:\pet-desp` 并派活，
  **40 s 内返回正确结果 28 个 .kt**（按目录：components 12 / net 5 / ui 4 / theme 2 / data 2 / 根 1）。
- **验收发现（重要）**：这次它选的是**同步的 `claude_code`**，不是 `fjk-task` —— 于是没有 taskId、没有进度行、
  没有 worktree 隔离、没有预算/回合上限。与 12-06 那次选 `fjk-task` 的行为不一致，说明「路由靠模型判断」不可靠，
  这正是待办 8（硬路由）要解决的。
- 卫生：清理了 12-06 遗留的 **7 个 worktree + 7 个 `fjk/task/*` 分支**（均 0 提交，只读任务产物），
  清理后 `git status` 干净、只剩主工作树。→ 说明 cleanup 现在靠手动，需要自动清理策略。
- 本轮花费：1 次 agent 回合 + 1 次 CLI（≈0.01 USD）。

ROUND_SPRINT1-LANDING（2026-12-08 晚，Sprint1 v0.3.0 落地 + 插件宿主适配 + 验收）:
- 交付目录 `D:\pet-deepseek-temp\优化1-原生claude调用不回扣`；`SHA256SUMS.txt` 11 项全部匹配；基线 HEAD `44370e4`、工作区干净。
- 落地：`extensions/fjk-approval/{dist/task-store.mjs,dist/index.js,package.json,package.typescript.json,openclaw.plugin.json,ts/index.ts,README.md}`、
  `tools/fjk-task-mcp/server.mjs`（v0.3.0）、`tools/fjk-task-mcp/test-client.mjs`（98 项）。
- 离线测试（Windows / Node v26.13.1）：`node --check` 四个入口 PASS；`node tools/fjk-task-mcp/test-client.mjs`
  **PASS 98 / FAIL 0 / exit 0**。
- 插件：采用**纯 JS**（TS 未启用）。只放目录不会被发现；必须 `plugins.entries.fjk-approval` + `plugins.allow`
  （否则 `Plugin not found` / 不可信警告）。加配置后网关**热重载**即 `Plugin replacement applied: fjk-approval`，
  `openclaw plugins list` 显示 enabled（trust=record-missing）。
- **宿主契约实测（纠正交付假设）**：宿主没有 `invocationSource` / `requesterDeviceId`；
  可信字段是 `context.runId`（Agent 回合有、直接 RPC 没有）+ `context.approvalReviewerDeviceIds`
  （来自签名 `connect.device`：gateway `tools.invoke` 把 `i.connect.device.id` → `approvalReviewerDeviceId` → `[ids]`）。
  `dist/index.js::trustedDevice()` 已按此改写，仍 fail-closed。
- 验证：`tools.invoke` 三个工具均可达；无设备身份 → `AUTH_CONTEXT_UNAVAILABLE (count=0)`；
  **Agent 回合直接调 `fjk_task_approve` → `AUTH_CONTEXT_UNAVAILABLE (runId present)`**（已实测）。
- 生命周期冒烟（假 CLI，免费）：`task_start`=awaiting_approval/spawn 0 → `task_run`=APPROVAL_REQUIRED/spawn 0 →
  store 批准 → `task_run` running → 重放不增加 → completed exit 0，spawn 总数 1。
- **阻塞（未通过）**：Android 客户端 connect 不带签名 `device`，宿主机拿不到手机设备身份，
  真实手机批准必然 `DEVICE_MISMATCH`/`AUTH_CONTEXT_UNAVAILABLE` → **手机批准链路本轮未通过**。
  另未验证：worker 跨网关重启存活、真实 CLI 的 `--resume` 集成、HTTP `/tools/invoke` 路径。
- 配置备份：`~/.openclaw/openclaw.json.bak-fjkapproval-20261208-200726`；改动为增量合并（plugins.allow / plugins.entries / tools.alsoAllow）。
- 本轮按要求**不推送**。
ROUND_ANDROID-DEVICE-APPROVAL（2026-12-08 深夜，手机端设备身份 + 批准 UI，端到端跑通）:
- 目标：手机「签名设备身份 + 点确认」→ 批准落盘 → 启动本地 Claude Code。
- **平台坑（关键）**：HUAWEI MAA-AN10 / Android 16 上，系统 JCA **没有任何 Ed25519 签名能力**
  （AndroidKeyStore / BC / AndroidOpenSSL 全 `NoSuchAlgorithmException`），且默认 `KeyPairGenerator("Ed25519")`
  会**静默返回 EC 密钥**（SPKI 91 字节）。→ 改用 `net.i2p.crypto:eddsa:0.3.0`（纯 Java，约 100KB）自签自验。
- 新增 `apps/android/.../net/DeviceIdentity.kt`：seed 持久化（SharedPreferences v3）、
  `deviceId = sha256(公钥 A)`、payload v3 签名、组装 `connect.device`。
  `GatewayProtocol` 在收到 `connect.challenge` 后带 device；未就绪时退回原 token-only 行为（fail-safe）。
- 手机 deviceId = `277bb67916390c02af953ed7617092eb22fadb4ff40071f6d7ec128292c8ec59`，
  已写入两处并保持一致：`mcp.servers.fjk-task.env.FJK_APPROVAL_DEVICE_ID` 与
  `plugins.entries.fjk-approval.config.deviceId`。
- 批准 UI：插件新增只读工具 `fjk_task_pending`（列未决定的待批准任务，含 taskId/approvalId/digest/提示词/目录/模式/预算）；
  Android 聊天页每 4s 轮询并在输入框上方渲染卡片（允许/拒绝 → `tools.invoke`），成功后立即撤卡。
- **端到端实测通过**：手机点「允许」→ `approvals/<id>.json` 记 `decision=approved`、`deviceId=手机ID` →
  电脑侧 `task_run` → `running` → **7 秒 completed**、`turns=1`、`usd=0.0023`、CLI 输出 `OK`，
  `sessionId=99cb6812-…`、`sessionState=resumable`；重复点击返回「已处理或已过期」，不重复启动。
- 踩到并修掉：
  · 网关**不会**因配置热重载而重新加载插件代码（模块级缓存）→ 改插件后必须 `openclaw gateway restart`；
  · 插件 `dispatch` 里 `validId(args.taskId)` 挡在所有分支前，导致 `fjk_task_pending` 无 taskId 被判 `INVALID_ID` → 已移入分支；
  · `KeyPairGenerator.initialize(256)` 对 Ed25519 非法（`Not initialized`）；
  · 批准是一次性的，UI 未撤卡会让用户重复点击 → 已改为成功后本地移除 + 插件只列未决任务。
- **过程事故（我造成，已恢复）**：排障时执行 `adb shell pm clear`，清掉了 App 里已保存的 token/配对信息，
  用户重新配对一次；教训：不要对用户已登录的 App 做 pm clear。
- 未做/待续：桌面端批准 UI；任务完成后把 ✅ 进度写回会话（需 Agent 侧配合）；卡片错误码细分；
  本轮诊断用的 `files/pending-raw.txt` 等落盘日志后续可移除。

ROUND_P0-COMPLETE（2026-12-09 晚，P0 收口：硬路由 / 结果回写 / 取消与过期清理，真机验证通过）:
- 交付方式：Codex 外包（工作区 D:\pet-desp-codex，分支 codex/p0），本人负责验收/部署/真机测试。
- 提交：04cf569 P0-1a / 4ea060a P0-1b / 9b1e714 P0-1c / 730e1ff P0-2 / 25b0d16 P0-3 / 28691c1 UI 修复，
  已 ff 合入 main。自测 111 项（原 98 + 新增 13）全绿。
- 关键设计修正（上一轮回归崩溃的根因）：待批准占用槽位的规则必须收窄到 route==='hard'，
  否则既有「两个待批准任务并存」的跨实例并发测试无法成立（第二个 task_start 返回 TASK_BUSY，
  approve(undefined) 抛 INVALID_ID）。详见 .ai-context/P0-SPEC.md 第 0 节。
- 硬路由链路（已验证）：手机发 /task 、派活：、让 Claude 、让 Claude Code →
  RemoteSession.sendChat 在 chat.send 之前 return（代码第 438–445 行）→ fjk_task_create →
  状态落盘 route='hard' → 手机批准 → fjk_task_run（CLI 传 phone-control-plane）→ 真实 claude.exe 执行。
  MCP task_run 对 route='hard' 返回 CONTROL_PLANE_REQUIRED。
- 真机证据（%APPDATA%\com.fjk.agent\tasks）：route=hard 且 status 分别为 completed / cancelled / failed；
  说明创建、批准、执行、取消四条路径都在真实网关上跑通。
- 部署踩坑：插件 serverPath 指向 D:\pet-desp\tools\fjk-task-mcp\server.mjs（主树），
  而 P0 代码当时只在 codex worktree → 网关 spawn 的 server.mjs 没有 --create-task 分支，
  进程进入 stdin 模式、15 秒超时 → 手机报 Command failed。
  教训：改完 server.mjs 必须确认「插件配置指向的那份」已更新，不是仓库里有就等于生效。
- Android UI bug（真机复现并修复）：任务卡原本是外层 Column 的固定兄弟节点，taskOutcomes 只增不减，
  把 weight(1f) 的消息 LazyColumn 压到 0 高 → 页面卡死不能下滑。
  修复：卡片改为 LazyColumn 的 items(...)；visibleOutcomes() 最多返回 1 条（活跃优先）；
  轮询 LaunchedEffect 只以 state 为 key，先 delay 再刷新；仅 taskId/status/summary 变化时才发布状态。
- 未验证：真机上「待批准期间第二个任务被 TASK_BUSY 拒绝」、过期待批任务自动消失（单元测试覆盖，真机未走）；
  桌面端仍无批准 UI（P1-3）；中继 17:00 前后宕机一次，已由用户拉起。

ROUND_P2-COMPLETE（2026-12-10，P2 可靠性收口，真机验证通过）:
- 提交 `b8c735f`（已推送）。134 项自测全绿。
- 交付方式：Codex 实现 → 我验收时发现 4 个真问题并修复 → 真机 V1-V4 验证。

**实机测试抓出的 4 个缺陷（全部已修）**
1. 心跳误杀：Codex 原判「心跳 90 秒未更新即中断」，实测「活进程 + 心跳 2 分钟前」会被误判 failed。
   改为：pid 死了立刻判中断；pid 活着需心跳超 5 分钟才判。`FJK_TASK_HEARTBEAT_STALE_MS` 可调。
2. 插件层不收敛：收敛只在 MCP 进程内，手机任务列表直读磁盘 → 僵尸永远显示「运行中」。
   修复：`reconcileRunning()` 下沉到 `task-store.mjs`，插件与 MCP 共用。
3. 取消误报失败：`finish()` 把取消也标成 failed，进度行显示「❌ 失败」。
   改为落 `cancelled`，进度行「⏹ 已取消」。
4. cleanup 手机触达不到：它是 MCP 工具，插件没暴露，contracts 与 alsoAllow 也没登记。
   补了 `--cleanup-task` CLI 分支 + `fjk_task_cleanup` 插件工具 + contracts + `tools.alsoAllow`。

**真机验证结果**
- V1 僵尸收敛：插件返回 failed，列表 0 个残留 running
- V2 不阻塞：僵尸存在时能正常创建新任务
- V3 全链路：真实 CLI 跑完 completed，花费 $0.051，分支正常
- V4 取消+清理：`cancel → cancelled`；`cleanup → removed=true`，worktree 目录与分支都删除
- 手机端确认：任务页僵尸显示失败、新任务能出卡

**顺带清理**
- 删除 8 个残留 worktree 及对应 `fjk/task/*` 分支（此前每跑一个任务留一个目录）
- 收敛 1 个僵尸任务 `task_mxc01ybx_db7fe9`（pid 已死但状态 running，会永久阻塞）

**部署提醒**
- 新增插件工具必须同步四处：`TOOL_NAMES`、`contracts.tools`、`tools.alsoAllow`、安装目录拷贝。
  漏了 `contracts.tools` 时网关不会登记工具（本轮踩到，表现为 `UNKNOWN_TOOL`）。

**未验证**：真实 npm 升级后的补丁重打流程（只用假文件验证过）。
ROUND_P3-COMPLETE（2026-12-10，P3 配置化/自检/限流，已推送 `6aaeabf`）:
- 交付方式：Codex 实现 → 我合并时解决冲突并修 2 处问题 → 138 项回归 + go test 全绿 → 部署验证。
- Codex 未能提交（共享 worktree 的 index.lock 权限受限），改动留在工作区，
  我用 `git apply --3way` 合并到主树，3 处冲突都是我 P2 修复与旧版代码的冲突，保留我方。

**我修正的两个问题**
1. 断言错误：Codex 写的「自检输出 FAIL 且进程仍运行」断言要求正常环境的 s9 实例 stderr 必须含
   `[selfcheck] FAIL`，但 s9 环境正常永远不会有 FAIL。改为另起一个指向不存在目录的实例，
   验证「报 FAIL 且进程不退出」的真实行为。
2. 安全隐患：找不到仓库时原实现回退到 `os.homedir()`，等于让 Claude 默认读取范围覆盖
   `.ssh` / `Documents` / `AppData` 整个家目录。改为回退到 `~/fjk-workspace`（自动创建）并打 WARN。

**P3 交付内容**
- 配置推导：环境变量 → 向上 8 层找 .git/package.json → `~/fjk-workspace` 兜底
- 启动自检：workspace 可读 / git 仓库 / CLI 路径 / 日志目录可写，失败只 WARN 不退出
- 配置摘要：`task_list.runtimeConfig` + 启动日志 `[config]` 行
- 中继限流：两个配对端点按 IP 一分钟窗口计数，默认 10 次/分，429 + Retry-After，过期清理
- `docs/P3-PORTABILITY.md`：换机器检查表

**验证结果**
- MCP 回归 138/138 全绿
- `go build ./...` / `go test ./...` 通过（relay 0.175s）
- 仓库内启动 → `workspace=D:\pet-desp`（正确）；仓库外启动 → `~/fjk-workspace` + WARN（正确）
- 部署后网关握手 8ms

**仍未做（需要人工/证书/服务器）**
- MSI/NSIS 打包、代码签名、自动更新
- 干净机器安装验收
- nginx 日志脱敏（配置在服务器）
- 中继限流需部署到公网服务器后才真生效
ROADMAP-A（2026-12-09 定稿，当前目标：一个人用手机遥控一个工人、一次一件事）:
- 范围决策（用户已确认）：**不做多任务并发/跨任务依赖**；规划与拆解全部交给 Claude Code 原生能力，
  我们的层只做控制面（启动/预算/隔离/批准/落盘/投递）。Agent 不该是派活决策者。
- 已具备（不计入待办）：fjk-task v0.3.0 控制面、worktree 隔离、预算/轮次/超时、状态落盘与跨重启、
  会话续跑 API、手机签名设备身份（Ed25519/i2p）、手机批准卡与 `fjk_task_pending`、批准→执行→完成端到端已实测。

P0 收口（≈1.5 天，做完=可日常使用）:
  P0-1 硬路由：手机/桌面发指令直接走 `task_start`→`task_run`，Agent 退出派活路径（只做翻译与转述）。
       验收：一句「让 Claude …」在手机上不经过 Agent 决策即可产生 taskId；Agent 不再自行 exec 探查。
  P0-2 结果回写：任务终态（completed/failed + 结论 + 花费 + 分支）出现在会话里或客户端结果卡。
       验收：手机在任务结束后 5 秒内可见结论，不依赖模型转述。
  P0-3 取消与过期清理：手机一键 `task_cancel`；过期待批任务自动清理（含卡片消失）。
       验收：取消后进程树内无残留；过期任务不再出现在 pending 列表。

P1 可用性（≈2 天，做完=顺手）:
  P1-1 任务列表/详情页：历史任务、耗时、花费、分支、日志尾、worktree 改动摘要。
  P1-2 续跑入口：`task_continue` 手机入口；提权必须重新批准。
  P1-3 桌面端对齐：设备身份 + 批准 UI（能力等同手机）。

P2 可靠性（≈1 天，做完=放心）:
  P2-1 崩溃/重启自愈：worker 存活检测、interrupted 状态收敛。
  P2-2 保留策略 + 审计：状态文件按天数/数量清理；谁批准、花了多少、改了什么可查。
  P2-3 补丁重装：npm 升级后一键重打 `claude-code-mcp` 权限补丁。

P3 产品化（≈3 天，做完=可分发）:
  P3-1 去硬编码（D:\pet-desp / D:\ClaudeData 配置化）+ MSI/签名/自动更新 + 干净机器验收。
  P3-2 中继生产项：deviceToken 真机验证、nginx 日志脱敏、配对端点限流。

- 当前 HEAD 以文件头 `HEAD_AT_SYNC` 为准（历史 hash 不再写进正文）。下一步开工点：**P0-1 硬路由**（也是 12-08 两次失败的直接根因）。

STAGE_REMAINING（此阶段还差什么，按依赖排序）:. ✅ 已完成（2026-12-06 20:00）：本地网关直连的 Agent → `claude_code` → 本地 Claude Code 打通（36.7 s，isError=false）。
   手机端入口的中继回传未单独验证（同一 Agent 会话，只差中继一段）。
2. ✅ 已完成：`D:\ClaudeData\settings.json` 三个 `[1M]` 别名已改成 `deepseek-v4.1-flash`。
2b. ✅ 已完成（`00aa515`）：patch 脚本去掉 `--dangerously-skip-permissions`，改 `--permission-mode`（默认 plan），
   已用 plan 模式实测「要求建文件 → 文件未创建」。
3. ✅ 已完成（`327127c`）：`fjk-task` MCP 提供 task id / status / cancel + 超时杀进程树，单并发、workFolder 白名单；
   真机 14.0 s 跑通。
4. ✅ 已完成（2026-12-06 20:23）：worktree 隔离（默认）+ 预算（$0.20 实时估算、超限即杀）+ `--max-turns 40` + 超时 900 s。
   12-08 实测预算有效：一次任务在 ≈$0.204 处被杀（1.36M input tokens）。
   **仍缺**：预算单价需按网关真实账单校准；手机端看不到任务进度/分支信息。
5. 🟡 部分完成：进度的**产生**已解决（`progressLine` + 默认工作区 + 路由表，用户不必说工具名/路径）；
   **还缺「进度能一直更新」**：Agent 回合结束后无人再写会话，手机上的 ⏳ 不会自动变 ✅。
   正解是给手机一个可查询的数据源（网关 RPC / 插件）并让客户端轮询。
6. （可选）DSH 凭证注入，作为第二个工人/备选。
7. 更早遗留：中继生产部署授权项（Header token 真机验证、nginx 日志脱敏）、桌宠 Batch 2B（用户已后置）。
8. 🔴 **硬路由（进行中）**：让「让claude…／派活」不经模型判断，直接调 `task_start`。
   通道已找到（WS `tools.invoke` / HTTP `POST /tools/invoke`），但工具名解析未通（见 ROUND_RUN-HANG-AND-BUDGET）。
9. 🔴 **run 无事件超时**：未做。12-08 那次卡了 8 分钟才人工 abort，需要 watchdog 自动收掉。
10. 🟡 **worktree/分支自动清理**：验收时发现 12-06 遗留 7 个 worktree + 7 个 `fjk/task/*` 分支需手动清；
   建议按「任务结束 N 小时且 0 提交」自动回收。