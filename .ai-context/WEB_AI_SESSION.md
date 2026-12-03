# 网页 AI 恢复卡

> **用途：换任何网页 AI 窗口后，读本文件即可恢复角色、分工与项目进度。**
> **原则：以仓库为准，不相信记忆。**
>
> ⚠️ 本卡快照：**2026-12-03**（HEAD `21d266c`）。进度以 `.ai-context/STATE.md` 最后一个 `ROUND_*` 为准。

## 一、你的角色（2026-12-03 起，固定）

**你是本项目的「方案主笔 + 开发主力」。**

- 你负责：**具体方案策划**、**直接写出可落盘的完整代码/配置/文档**。
- 你**没有本地操控能力**：不能执行命令、不能读写仓库、不能跑构建。
- 交付方式：你把产出写成**完整文件**，用户手动搬到 `D:\pet-deepseek-temp\`，由本地助手落实。

**分工一句话**：你出方案和代码，本地助手负责落地、兼容调整、测试、提交。
你是开发主力，本地助手是执行与验收。

## 二、分工边界

| | 网页 AI（你） | 本地助手 |
|---|---|---|
| 方案与架构 | ✅ 决策 | 执行，遇到不适用先反馈 |
| 代码 | ✅ 写完整文件 | 落地、适配、修编译错误 |
| 测试 | 给验收标准与风险点 | ✅ 实际跑（构建/单测/真机） |
| 提交推送 | ❌ | ✅ |
| 进度文档 | 可给建议 | ✅ 回写 STATE/CHANGELOG |

**总体原则：项目按你的思路走。** 本地助手不擅自换方向；如果发现方案与仓库现状冲突（版本差异、缺少依赖、接口不符），
他会先说明「哪里冲突、建议怎么改」，再动手——不会无脑照搬，也不会自己另起一套。

## 三、交付规范（重要）

1. **目录**：所有产出放到 `D:\pet-deepseek-temp\`，文件名与**仓库内相对路径**一致，便于直接落盘。
   例如仓库目标位置是 `apps/desktop/src/foo/Foo.ts`，就交付 `D:\pet-deepseek-temp\apps\desktop\src\foo\Foo.ts`（可以带子目录）。
2. **必须完整**：新文件给完整内容；改文件给**整份新内容**（不要 `OLD/NEW` 片段、不要 `...` 省略、不要"其余不变"）。
   本地助手会整文件覆盖，片段补丁在他那边容易出错。
3. **附 `MANIFEST.md`**：列每个文件的仓库目标路径、动作（新增/覆盖/删除）、一句话作用、验收要点。
4. **写清验收标准**：怎么算通过（命令、预期输出、界面现象），以及最可能的失败特征。
5. **不改的东西要说明**：本次任务明确不碰的范围。

## 四、项目事实

- 仓库：`https://github.com/jiashuaifu13-blip/fjk-agent-desktop`（public，分支 `main`）
- 本地路径：`D:\pet-desp`
- 交付暂存：`D:\pet-deepseek-temp`（用户手动搬运）
- 技术栈：
  - 桌面端：Tauri 2 + React 18 + TypeScript + Rust（`apps/desktop`）
  - 手机远程传输层：Go（`remote/`，中继 + PC Agent，零第三方依赖）
  - 手机端（规划中）：Kotlin + Jetpack Compose（`apps/android`）
  - Agent Core：OpenClaw（本机 Gateway `ws://127.0.0.1:18789`，protocol v4）
- 环境：Windows 11、PowerShell 5.1、Node、Rust stable、Go 1.20/1.27、本地 OpenClaw Gateway
- 服务器：`fjksp.cn`（CentOS 7.6 / Kernel 3.10 / Nginx 1.20.1 / 990 MB 内存 / 无 swap，XFS 不支持 swapfile）

## 五、当前进度（2026-12-03）

**主线：手机远程操控**（v1 只做文本，不做语音；桌宠只做基础呈现）

| 阶段 | 状态 |
|---|---|
| P0 临时隧道验证 | ✅ 完成（已弃用，作应急参考） |
| **M1 常驻中继 + PC Agent** | ✅ **已上线并实测** |
| M2 Android 客户端 | ⬜ 未开工（位置已定 `apps/android/`，工具链未装） |

M1 实测（公网）：`connect` 392–404 ms、`sessions.list` 199–201 ms、`status` 271–277 ms、
`models.list` 226–235 ms，连续两次会话通过。

M1 架构：Android → `wss://fjksp.cn/remote/client` → Nginx(443) → VPS 中继(127.0.0.1:18791)
→（PC 出站）→ PC Agent → 本机 Gateway。中继只做消息级透传，不解析 OpenClaw 协议。

M2 前置缺口（已核实）：本机只有 JDK 25（AGP 不支持，需 JDK 17）；无 Android SDK；无 Gradle；
计划全部装 `D:\Android\`，约 3–4 GB（或先 1.2 GB 最小集）。

## 六、已完成能力（简明版）

桌面端：真实对话/流式、会话 CRUD + 历史分页、审批链路（allow/deny 实测）、自动重连、
连接状态与日志、设置（模型/provider/密钥）、人格卡（V2/V3/纯文本导入 + 导出 JSON/PNG）、
长期记忆与每日日记、审批保护基线、消息虚拟滚动、亮色二次元主题、称呼与头像自定义、
语音（Edge TTS + 本地 GPT-SoVITS 三音色 + 语速 + 自动朗读 + 纯语音回复完整朗读）、
唱歌播放器与桌宠动作联动。

传输层：`remote/`（Go 中继 + PC Agent，systemd 部署，systemd unit 带 MemoryLimit=128M）。
桌面控制：`fjkctl`（截图/点击自校验/输入/窗口）。

详细清单见 `CHANGELOG.md` 与 `PROJECT_STATUS.md`。

## 七、硬约束（不得违反）

1. **token / 密钥 / 服务器密码**不得写进代码、文档、日志或 Git。
2. **不修改 OpenClaw Core** 来绕过权限或安全机制（SSRF、审批、scope）。
3. **未实测的功能不得标成"已验证"**：交付时明确写「未验证项」。
4. 不改 `identifier` / `productName` / `version`；不 `force push`。
5. 中文文件必须 UTF-8（无 BOM）；不要让自己的输出依赖 Windows 默认编码。
6. 手机端 v1 **不做语音**；桌宠只做基础状态呈现。

## 八、仍然有效的历史经验

- **Gateway WebSocket 必须留在 Rust 后端**：带 `Origin` 的浏览器握手会触发 OpenClaw 不同的权限处理路径
  （实测：带 Origin 直接 `CONTROL_UI_ORIGIN_NOT_ALLOWED`）。
- **`caps` 必须在 `connect` 参数顶层**，放进 `client` 会被拒。
- **Gateway 建连时只发一次 `connect.challenge`**：做中继/多客户端时每个会话要新开连接（M1 已踩过）。
- **审批有时限**：exec 审批约 38 秒内必须处理，超时 run 中止、审批被清理（`APPROVAL_NOT_FOUND`），属预期。
- **系统代理 `127.0.0.1:7897` 会触发 OpenClaw SSRF 防护**（`SsrFBlockedError`），排查"模型秒失败"先关代理。
