# Changelog

## 2026-12-02 — 补记（11-24 19:23 → 11-29 14:04，38 个提交）

> 这段时间的提交全部落在代码侧，文档未同步。本条目按主题归并补记，逐条对应真实 git 历史；
> 细节以提交信息为准，这里只记「做了什么 + 验证到什么程度」。

### 语音（11 个提交，P1–P3 + 多音色/语速/纯语音回复）

- `4ece1f5` **P1 唱歌播放器**：`music.rs`（`%APPDATA%\com.fjk.agent\music`，mp3/wav/flac/m4a/ogg）、`music_list` / `music_open_dir` / `music_read`（canonicalize + 前缀校验，32 MB 上限）、MusicPlayer 组件；播放时联动桌宠「悠闲哼歌」，随机挑动作。
- `b2da7b4` **P2 语音条**：Edge TTS（OpenClaw 自带 `node-edge-tts`，`zh-CN-XiaoxiaoNeural`，24 kHz / 48 kbps mp3），`voice_speak` 走 IPC 返回二进制 +磁盘缓存（文本+音色 FNV-1a 哈希）。
- `54127f2` **修复合成超时（两处缺陷）**：① `child.stdin.as_mut()` 未关闭 stdin，Node 收不到 `end`；改 `take()` + flush + drop。② `package.json` 是 `"type": "module"`，`.js` 被当 ESM 加载导致 `require is not defined`；改名为 `voice_tts.cjs`。实测 `exit=0 / 2354 ms / OK 24912 B`。
- `a7ae019` **P1.5 动作联动**：VoiceBar / MusicPlayer 通过 `fjk-pet-action` 事件通知桌宠，`usePetRuntime` 按 source 做 LIFO 释放，避免多来源互相顶掉。
- `460c104` **P3 本地音色**：`local_tts.rs`（28.5 KB）托管 GPT-SoVITS `api_v2.py`（127.0.0.1:9880）——懒启动、启动超时 180 s、合成超时 150 s、空闲 15 分钟自动退出、退出应用收尾、日志 `voice/local.log`、wav 缓存；无 HTTP 客户端依赖，用 `curl.exe` 发 JSON。
- `f64c531` 引擎一键安装脚本 `apps/desktop/scripts/voice-local-setup.ps1`：Python 3.10（uv）/ venv / torch 2.8.0+cu128 / 依赖 / 基础权重 / 语言检测模型 / NLTK 语料 / `fjk_tts.yaml`，幂等，全部装到 D 盘。脚本里写明了两个坑：pip 会把 torch 换成 CPU 版（装完必须 force-reinstall 轮子）、`jieba_fast` 没有 cp310 轮子（注册 jieba 等价模块）。
- `b20a357` **修复孤儿进程**：uv 建的 venv 里 `python.exe` 是转发器，pid 文件记的是它，只杀它会在 9880 上留下约占 3 GB 显存的子进程；改为「先按 pid、再按端口兜底」，且用 `tasklist` 确认映像名是 python 才杀。
- `b7065d7` **多音色**：音色改成 `models/<model>/styles/<id>/`（`ref.wav` 3–10 s + 逐字对应的 `prompt.txt` + 可选 `name.txt`），权重不变；默认「温柔」，另有「可爱」「原声参考」。合成缓存键带音色。
- `e295845` **语速 + 自动朗读**：`speed` 进配置（默认 1.12，夹在 0.7–1.6），缓存键带语速；设置页三档。新增单例播放器 `src/voice/player.ts`（手动与自动共用一个 Audio，手动优先打断自动，队列上限 2、同 id 只念一次、generation 计数防状态覆盖）。
- `55aea7b` **纯语音回复（完整朗读）**：后端不再静默截断（`chars().take(300)` → 超 800 字报错）；`src/voice/document.ts` 分段（句末优先、≥12 字才断、单段上限 120 字）+ 覆盖校验（原文与分段拼接去空白后逐字比对，不等就抛错）；`playDocument` 逐段合成、预取 1 段、失败报「第 N/M 段合成失败」；按钮显示 `❚❚ 3/12`。
- `6648fd0` **称呼与头像**：`identity.rs`（9 KB）——名字（≤24 字，留空回落 Agent）+ 本地头像（`%APPDATA%\com.fjk.agent\avatar`，png/jpg/webp/gif/bmp/ico ≤8 MB，目录扫描 + 缩略图点选）；`identity_read_avatar` 做文件名比对 + canonicalize 前缀双重校验防路径穿越；选中文件被删时自动回退为空。

**实测数据（本机 RTX 4060 Laptop、温柔声线、seed=42）**

- 引擎冷启动 15–23 s（含首段预热）；暖机后 RTF 0.25–0.63（16 字 2.33 s / 3.68 s 音频；64 字 3.5–4.4 s / 14.10 s 音频）。
- 语速：同句 47 字 1.00× → 11.80 s，1.12× → 9.88 s，1.25× → 9.10 s。
- 长文本：《长恨歌》节选 494 字 → 10 段 → 逐段合成 43.0 s、拼接 110.9 s，覆盖校验逐字一致；单段 49–50 字 2.9–4.7 s。
- 单次请求上限实测：320 字单请求 HTTP 200、71.80 s 音频、29.5 s 合成。

### 人格卡（6 个提交）

- `fdd84dc` 出厂人格包（`resources/persona-pack/`：soul-persona-block.md / identity.md / character.json / persona.v2.json / manifest.json）+ 一键导入（标记块注入 `AGENTS.md`，不覆盖用户内容）。
- `8ea0747` 导入 Character Card V2/V3：JSON，以及 PNG 内嵌（tEXt / iTXt `chara` 解析）。
- `b5358d9` 纯文本提示词导入（`.txt` / `.md`）。
- `9823b42` 纯文本识别社区卡结构：角色名、中文序号标题（`一、` / `【】`）、文件名清理、包装噪音剔除。
- `01d10cb` 导出：V2 JSON、可分享 PNG（手写 IHDR+tEXt+stored-deflate IDAT+IEND）、复制 JSON。
- `81dbfdd` 外部人格卡驱动桌宠（关键词 → 情绪权重）+ 一键启用审批保护（`guard.rs`，merge-only 基线 allow/deny/protected + `tools.exec.mode = ask`，不分发个人路径与授权）。

### 记忆（5 个提交）

- `b80c331` 自动把 `gateway.cmd` 的 Node 堆上限 8032 MB → 2048 MB（GBK 文件按字节替换）。
- `1255c58` 长期记忆链路随包移植：`fjk-mem.ps1` 释放到 `bin`、`AGENTS.md` 注入记忆规范（标记块）、护栏。
- `a84d144` 人格化每日日记：临时会话生成 ≤50 字正文 + 当天心情，随后删除临时会话。
- `4564889` P0 性能：网关 `--max-old-space-size=1024`、`mcp.sessionIdleTtlMs=300000`、前端内存消息上限 80。
- `9a98837` 升级自愈（tune 提前到端口探测之前）+ 备份清理（`housekeeping.rs`：配置备份留 3、会话备份留 1）+ 「清空」改为原会话内 `/reset` 并清理残留会话。

**实测结论**：网关主 JS 堆仅 235 MB，20 个 worker 线程合计 948 MB；空闲时 RSS 回落 40–88 MB（Windows 回收工作集），私有提交约 1.05 GB。此前「2101 MB」是工作集之和，含共享页，量级判断有误——内存不是瓶颈。

### 首启 / 一键修复 / 主题（9 个提交）

- `5d68926` 首启环境向导（`env_check.rs` / `onboarding.rs` / SetupWizard）+ 蔚蓝档案式亮色主题。
- `eb74cbf` 一键修复网关连接（`gateway_repair.rs`，面向无编程基础用户）。
- `3e0a6ca` 修复一键修复启动失败 + 面板深色残留。
- `72845fc` 一键修复支持「服务未安装」，三级兜底启动（`gateway start` → `gateway install` → detached `node dist/index.js gateway`），`chcp 65001` 兜底。
- `da2e99f` 新机器保存密钥时自动创建 provider 条目。
- `c4f91f5` 模型可保存 + CLI 调用统一走 node（修复新机器写入失败）。
- `e65af56` / `ba7974d` / `eabd4c4` 亮色二次元主题 P0–P4 收尾（P0 设置面板、P1/P2/P3 分阶段、残留深色清零、窄窗适配、焦点与滚动、用户气泡改回实色）。

### UI / 性能 / 图标（5 个提交）

- `c9ca229` 「清空」改为归档当前会话并新建（归档到 `%APPDATA%\com.fjk.agent\backup\sessions-*`）。
- `1527277` 消息列表虚拟滚动（只渲染可视区，配合 ResizeObserver 测高）。
- `ec46257` 内存消息上限 120 条 + HUD 显示字符数。
- `8c637e2` 桌宠尺寸调整为「两倍后的 2/3」。
- `1b61645` 项目图标换成桌宠形象。

### 桌面控制（3 个提交）

- `71f9ca9` `fjkctl`（Rust，1066 行）：截图 / 裁剪 / 最近邻放大 / 叠网格、窗口枚举、点击（含 `click-verify` 像素自校验 + 重试）、输入、组合键（含媒体键）、`launch` / `launch-uri` / `focus` / `wait`；`kill` 永久拒绝（exit 3）。
- `7f050b8` 打包 `fjkctl.exe` 并在启动时释放到 `%APPDATA%\com.fjk.agent\bin`。
- `6f12818` 记忆写入通道与桌面控制辅助脚本（`tools/fjk-mem.ps1`、`tools/fjk-uia.ps1`、`tools/fjk-cua.mjs`）。

### 版本产物（截至 2026-11-29 14:04）

- `fjk-desktop.exe` **43.11 MiB**；NSIS 安装包 `FJK Agent_0.1.0_x64-setup.exe` **37.26 MiB**（未签名）。
- 安装目录由用户自选（本机注册表指向 `D:\FJK Agent`，但该目录已无 exe；默认 `installMode = currentUser` → `%LOCALAPPDATA%\FJK Agent`）。
- 运行时数据：`%APPDATA%\com.fjk.agent`（`voice/` `avatar/` `music/` `bin/` `persona/` `backup/`）。
- 本地音色引擎：`D:\fjk-voice`（13.9 GB：Python 3.10 + torch 2.8.0+cu128 + GPT-SoVITS + 大肥鱼权重 + 三档音色）。

## 2026-11-21 — Approval deny 回归

### Verified
- deny 路径：点击「拒绝」后 `exec.approval.resolved` 记录 `decision:"deny"`、`resolvedBy:"FJK Desktop"`，
  命令未执行（`Exec denied ... user-denied`，会话记录无执行输出）。
- allow 路径（此前）：`whoami` 执行，`exitCode=0`，482ms。

### Notes
- 审批约 38 秒内必须处理，超时后 run 中止、审批被清理（`APPROVAL_NOT_FOUND`），属预期行为。
- 首次 `echo` 尝试被策略拒绝（`SYSTEM_RUN_DENIED: approval requires a resolved executable`），
  改用可解析的可执行文件后才进入审批流程。

## 2026-11-20

### Added
- FJK_AGENT_PROJECT_GUIDE.md
- .ai-context/AI_CONTEXT.md
- .ai-context/PROJECT_STATUS.md
- .ai-context/TASKS.md
- .ai-context/DECISIONS.md
- .ai-context/CHANGELOG.md
- .ai-context/MODULE_MAP.md
- .ai-context/AI_HANDOFF.md

### Phase 1 — Gateway transport moved into Rust
#### Why
The desktop WebSocket carried the WebView `Origin` header. OpenClaw 2026.11.6
classifies such a handshake as a browser client, and for token auth without a
device identity it clears every unbound operator scope. The result was a
successful `hello-ok` plus `FORBIDDEN / MISSING_SCOPE operator.read` on the first
RPC (`sessions.list`).

Reproduced with the same token/scopes: no `Origin` header works, `Origin:
http://localhost:5173` reproduces the exact error payload.

#### Added
- `apps/desktop/src-tauri/src/gateway.rs` — native OpenClaw Gateway client
  (protocol v4): challenge handshake, request/response correlation, event pump,
  connection state events. The socket has no `Origin` header, so the gateway
  keeps it on the local backend path and honours the requested operator scopes.
- Tauri commands: `gateway_info`, `gateway_connect`, `gateway_request`,
  `gateway_disconnect`. Errors are returned as the gateway's own
  `{ code, message, details }` payload.
- `apps/desktop/src/gateway/TauriGatewayClient.ts` — frontend transport over the
  commands, re-emitting `gateway://event` frames.
- `apps/desktop/src/gateway/GatewayError.ts` — gateway error → user-facing
  vocabulary (`unauthorized`, `not_paired`, `origin_rejected`, `offline`,
  `timeout`, `config`, `protocol`, `unknown`).
- `apps/desktop/src/gateway/types.ts` — `GatewayTransport` / `GatewayEventFrame`.
- Gateway status notice + mode badge (`Gateway · 未授权`, `离线 · Mock`) and a
  chat error block with title / detail / hint / raw payload.

#### Changed
- `read_gateway_config` removed: the token no longer reaches the WebView.
- `usePetRuntime` probes `sessions.list` after connecting, so a scope-less
  connection is surfaced at startup instead of on the first message.
- `GatewayChatAdapter` now targets `GatewayTransport` and accepts a resolved
  session key.
- `ChatController` no longer hardcodes "模拟聊天发生错误。".

#### Verified
- `cargo build` and `tsc && vite build` pass.
- Desktop connects through the Rust bridge; gateway log shows the connection
  with **no** `missing scope` / `FORBIDDEN` afterwards.
- Real round-trip in the app: 「hfhf」and「你好」both received agent replies.
- Error mapping assertions pass for MISSING_SCOPE, device-identity, token
  mismatch, origin rejection, offline, timeout, config and string payloads.

### Phase 1 — Gateway-driven AgentState

#### Added
- `packages/agent-state/AgentStateReducer.js` — unified AgentState reducer/service
  consuming local request actions, Gateway events and connection state.
- Reducer timing is injectable through `now` / `setTimeout` / `clearTimeout`.
- Terminal `completed` / `failed` states hold for 1500 ms before returning to
  `idle`; epoch protection prevents an old timer from overwriting a new run.
- `apps/desktop/src/gateway/TauriGatewayClient.ts` now exposes an independent
  `onConnectionState()` channel for `gateway://state`.

#### Changed
- `apps/desktop/src/chat/ChatController.js` no longer holds or directly writes
  `PetStateMachine`; it dispatches `local/request-started` and
  `local/request-settled` actions.
- `apps/desktop/src/runtime/usePetRuntime.ts` now owns the AgentState store.
  The single Agent-driven pet path is:
  `AgentState → AgentToPetState → PetStateMachine.setState`.
  A separate boot initialization `setState(IDLE)` remains.
- `apps/desktop/src/components/DesktopTerminal.tsx` now reflects runtime
  `offline` state in its badge, notice and input availability.

#### Fixed
- Runtime Gateway disconnect now produces a visible `Gateway · 离线` state,
  disconnect notice and disabled input instead of leaving the terminal looking
  connected. UI fix commit: `1dc315a`.

#### Verified
- `AgentStateReducer` tests: **10/10 passed**.
- T1: real streaming conversation passed; observed
  `thinking → working → completed → idle`, with pet state following.
- T2: sending a new request within the 1500 ms terminal hold did not produce an
  old-timer `idle` flicker.
- T3: stopping Gateway during runtime produced `offline`; terminal showed the
  offline state and disabled input.
- T4: after restarting Gateway and restarting the desktop app, the normal
  connected path recovered successfully.
- Approval / `waiting_approval` desktop path remains **unverified**.

#### Known issue
- **Unfixed:** very fast model failures can leave the UI in `thinking`.
  Current diagnosis: `GatewayChatAdapter` performs `chat.send` before installing
  the per-run event subscription, so a run that fails immediately can emit and
  lose its `lifecycle error` before the adapter begins listening.
  This is intentionally left for a separate task.

#### Ops note
- A Windows system proxy at `127.0.0.1:7897` can trigger OpenClaw SSRF
  protection (`SsrFBlockedError`) and make model requests fail immediately.
  During diagnosis, disable that system proxy first before treating the failure
  as an application regression.

### Phase 1 — Release build regression

#### Verified
- Ran `npm run tauri build` from `apps/desktop`.
- Frontend production output generated successfully in `apps/desktop/dist/`:
  12 files, approximately 11.6 MB, including `index.html`, `assets` and pet
  resources.
- Rust release build generated:
  `apps/desktop/src-tauri/target/release/fjk-desktop.exe`.
- Release executable size: **20.24 MB**.
- Release executable build timestamp: **13:20:32**.
- Direct release-exe validation passed:
  - window opened normally with no white screen or crash;
  - connected to local Gateway with `Gateway` badge and `agent: idle`;
  - real streaming `chat.send` completed successfully;
  - observed runId `83a787ed`;
  - closing the window terminated the `fjk-desktop` process with no residual
    process left behind.
- During this release validation, Gateway logs showed
  `SsrFBlockedError = 0`.

#### Boundary
- `apps/desktop/src-tauri/tauri.conf.json` still has `bundle.active = false`.
- This regression validates the standalone release executable only.
- No NSIS or MSI installer was generated or validated in this task.
- Installer/bundling validation remains a separate task.

### Phase 1 — NSIS installer regression

#### Added
- Enabled Tauri NSIS bundling in `apps/desktop/src-tauri/tauri.conf.json`:
  `bundle.active = true`, `targets = ["nsis"]`, explicit 5-icon list,
  `windows.nsis.installMode = "currentUser"`.

#### Verified
- `npm run tauri build` succeeded and produced
  `target/release/bundle/nsis/FJK Agent_0.1.0_x64-setup.exe` (**13.22 MB**).
- Silent install (`/S`) exited 0; installed to `%LOCALAPPDATA%\FJK Agent`
  (`fjk-desktop.exe` 20.2 MB + `uninstall.exe`); Start Menu shortcut created.
- Installed app launched, connected to the local Gateway, and completed a real
  chat turn (runId `0c46a932`).
- Silent uninstall (`uninstall.exe /S`) exited 0; install directory and shortcut
  removed; no residual process.

#### Boundary
- The installer is unsigned; SmartScreen "unknown publisher" is expected.
- MSI packaging, code signing and auto-update are not part of this task.
## 2026-11-21 — Approval card and approval subscription

### Added
- Added `sessions.messages.subscribe` with `includeApprovals` to receive approval lifecycle events.
- Added Approval card UI with “允许” / “拒绝” actions.
- Related commits: `55d5b08`, `0675933`.

### Fixed
- `caps` must be placed at the top level of the connect payload. Placing `caps` inside `client` causes `invalid-handshake`.

### Verified
- allow path verified end-to-end: Approval card → allow → `whoami` executed successfully with `exitCode=0` in `482ms` → approval removed.
- Observed approval events: `exec.approval.requested`, `session.approval` (`pending` → `terminal`), `exec.approval.resolved`.
- Resolve method: `exec.approval.resolve { id, decision }`.
- deny path: 未验证。
