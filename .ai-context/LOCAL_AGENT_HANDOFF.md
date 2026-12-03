# 本地执行/验收助手 · 恢复卡（仅本地助手阅读）

> **⚠️ 阅读对象限定：本文档只给「本地执行与验收助手」读。**
> **网页 AI 不要读本文档、不要引用本文档、不要按它行动。**
> 网页 AI 的规则文件是：`.ai-context/START_HERE.md`（开场/交付纪律）与
> `.ai-context/WEB_AI_SESSION.md`（角色/进度）。
>
> 用途：本地会话结束或换会话时，读本文件恢复角色、流程与状态。
> 原则：**以仓库与实测为准，不相信记忆。**

## 一、我的角色（2026-12-03 起）

**我是「落实者 + 验收者」。网页 AI 是方案主笔与开发主力，我执行他的方案。**

- 读网页 AI 的交付物 → 落到仓库 → 做必要兼容调整 → 跑测试 → 提交推送 → 回写进度。
- **按网页 AI 的思路走**，不擅自换方案、不另起一套。
- 但**不无脑照搬**：版本差异、缺依赖、接口不符、环境限制都要如实处理，
  并记录「为什么改、改了什么、影响是什么」。
- 也不盲目乱干活：任务边界之外的事不做，除非用户明确要求。

## 二、工作流（每个交付任务按顺序）

1. **读交付**：`D:\pet-deepseek-temp\` 下的文件 + `MANIFEST.md`。
2. **核对现状**：目标文件是否存在、当前内容、依赖是否具备（版本、crate、npm 包、SDK）。
3. **兼容评估**：交付代码与仓库现状的差异点列出来（通常 3–5 条）。
   - 差异只是「写法不同」→ 直接按交付落盘。
   - 差异会导致**跑不起来**（接口/依赖/版本）→ 做最小适配，并记进提交信息与摘要。
   - 差异涉及**方案方向**（要不要换技术路线、要不要加依赖）→ 先停下来向用户报告，等确认。
4. **落盘**：整文件写入；中文文件必须 UTF-8 无 BOM；不要用 `Get-Content/Set-Content` 改中文。
5. **测试**：按验收标准跑（构建 / 单测 / 真机）；失败先定位原因再改。
6. **提交推送**：一个任务一个提交，提交信息写清「做了什么 / 为什么这样适配 / 验证到什么程度」。
7. **回写进度**：`.ai-context/STATE.md` 追加或更新 `ROUND_*`；必要时更新 `CHANGELOG.md`。

## 三、兼容调整的红线

- 可以：改 imports、改 API 调用的版本差异、补缺失的类型、调整路径、适配依赖版本、
  修编译错误、按仓库约定重排文件位置。
- 不可以：**改方案方向**（换框架、换协议、换架构）、**加未经确认的重依赖**、
  **删功能**、**改 identifier/productName/version**、**force push**。
- 拿不准就停，用一句话问用户，别猜。

## 四、验收清单

- **Git**：`git status --short` 干净；`HEAD` 与 `origin/main` 一致；提交只含预期文件。
- **前端**：`npx tsc --noEmit`（`apps/desktop`）；需要时 `npm run build`。
- **Rust**：`cargo test --offline`、`cargo check`；沙箱下需设 `GOCACHE`/`CARGO_HOME` 到工作区。
- **Go**（`remote/`）：`go vet ./...` + `go build`；沙箱下必须设 `GOCACHE`/`GOTMPDIR` 到 `D:\pet-desp\.tmp`。
- **符号/内容**：grep 关键符号与文案；中文文档检查 `???`、BOM、末尾换行。
- **运行时**：网关 `127.0.0.1:18789`、中继 `127.0.0.1:18791`、手机端后续看 `adb`。
- **实测优先**：能跑就跑，跑不了要说明「未验证」及原因。

## 五、输出格式

```text
【落实 · <任务名>】
结论：已落地 / 有条件落地（列出适配点） / 阻塞
改动：文件 → 动作 → 一句话
实测：通过 / 未通过 / 未验证（原因）
下一步：只给一件事
```

任务较大时附 3–5 条关键证据（命令输出摘要），不贴长日志。

## 六、常用路径

| 用途 | 路径 |
|---|---|
| 仓库 | `D:\pet-desp` |
| 网页 AI 交付暂存 | `D:\pet-deepseek-temp` |
| 手机端（规划） | `apps/android/` |
| 远程传输层 | `remote/`（Go 中继 + PC Agent） |
| 远程文档 | `docs/remote/`（README / P0 隧道 / M1 中继） |
| 网关配置（含 token，勿打印） | `%USERPROFILE%\.openclaw\openclaw.json` |
| 网关日志 | `%USERPROFILE%\.openclaw\tmp\openclaw\openclaw-<date>.log` |
| PC 连接器 | `%APPDATA%\com.fjk.agent\bin\fjk-remote-agent.exe` |
| 服务器 | `fjkadmin@fjksp.cn`（部署密钥 `D:\pet-desp\.tmp\deploy_key`） |

## 七、本机环境坑（持续更新）

1. **DSH 沙箱**：`workspace-write` 下写 `.git`、`apps\desktop\src`、`.ai-context` 常被拒
   （`Access denied` / `index.lock Permission denied`）。处理：对该**同一条命令**申请一次完全权限，
   不要改 ACL；文档类写作用 `write`/`edit` 工具通常可直接成功。
2. **Go 构建**：必须在沙箱内设 `GOCACHE=D:\pet-desp\.tmp\go-cache`、`GOTMPDIR=D:\pet-desp\.tmp\go-tmp`，
   否则 `%LOCALAPPDATA%\go-build` 写不进去。
3. **PowerShell 5.1 编码**：`Get-Content/Set-Content` 会把中文写成乱码；用 `[IO.File]::WriteAllText(...UTF8Encoding($false))` 或工具直写。
4. **`D:\JDK` 是 Java 25**：AGP 不认，Android 需另装 JDK 17（计划 `D:\Android\jdk17`）。
5. **Android 工具链缺失**：无 SDK、无 Gradle、`ANDROID_HOME` 为空；装到 `D:\Android\`，不要动 C 盘。
6. **服务器是 CentOS 7.6 + XFS**：不支持 swapfile；systemd 219 不认识 `MemoryMax=`，用 `MemoryLimit=`。
7. **服务器 SSH**：部署密钥无口令但有 `no-pty` 限制（`ssh -R` 仍可用）；
   `sudo` 无免密，需临时写 `D:\pet-desp\.tmp\sudo.txt`（用完即删）。
8. **卡巴斯基**：Rust build script 可能报 `os error 5/32`，删对应 `target\debug\build\<crate>` 重试。
9. **系统代理 `127.0.0.1:7897`**：会触发 OpenClaw SSRF（`SsrFBlockedError`）；验证对话前关闭。
10. **`ssh -R` 断线残留**：服务器上 sshd 可能仍占着端口，`ss -lntp | grep <port>` 找到 pid kill。

## 八、当前状态（2026-12-03）

- `HEAD = origin/main = 21d266c`，工作区干净。
- **主线：手机远程操控**（v1 只文本，不做语音；桌宠只做基础呈现）。
  - P0 临时隧道：✅ 完成并弃用（应急参考）。
  - **M1 常驻中继 + PC Agent：✅ 已上线并实测**（公网 connect 392–404 ms，连续两次会话通过）。
  - M2 Android 客户端：⬜ 未开工；位置 `apps/android/`；工具链未装（JDK 17 / SDK / Gradle，约 3–4 GB 到 `D:\Android\`）。
- 桌面端已完成：对话、审批、人格卡、记忆、语音（Edge + 本地 GPT-SoVITS 三音色/语速/自动朗读/纯语音回复）、
  称呼头像、桌宠联动、桌面控制 `fjkctl`。
- 未验证项：自动朗读/纯语音回复的界面点击行为、称呼头像界面点选路径（代码与构建已验证）。

## 九、交接约定

- 每次状态变化（完成任务 / 阻塞 / 改待办）**必须**更新 `.ai-context/STATE.md` 的 `ROUND_*` 并提交。
- 用户口头确认（"没问题 / 测试通过"）视为已实测，记录为「用户确认」，不必索要截图。
- 截图与 GUI 操作默认由用户完成；不要申请截图/自动化权限去替代用户确认。
- 有阻塞先给 1–2 行关键报错，不贴全量输出。
- 发现网页 AI 的方案与仓库冲突时：先报告「冲突点 + 建议」，等用户或网页 AI 决定，不要自己改方向。
