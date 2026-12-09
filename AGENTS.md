# AGENTS.md — 外包开发规则（Codex 必读）

本仓库属于 **FJK Agent Desktop**：用手机遥控家里电脑上的一个 Claude Code 工人。
你（Codex）是被雇来写代码的；**验收、合入、真机测试由仓库维护方负责**。

## 1. 你的工作区

- 只在 `D:\pet-desp-codex` 里改文件（这是一个独立 git worktree，分支 `codex/p0`）。
- 共享同一个 `.git`，所以你能看到全部历史，但你的提交只落在自己的分支。
- **禁止** `git push`、`git checkout main`、`git reset --hard`、`git rebase`。

## 2. 环境与命令

```powershell
# 语法检查（每次改完必跑）
node --check tools/fjk-task-mcp/server.mjs
node --check extensions/fjk-approval/dist/index.js
node --check extensions/fjk-approval/dist/task-store.mjs

# 回归测试（门禁，必须全绿且数量不减少）
node tools/fjk-task-mcp/test-client.mjs     # 当前 98 项

# Android 构建（需要时）
$env:JAVA_HOME='D:\Android\jdk17'; $env:GRADLE_USER_HOME='D:\Android\gradle-home'
$env:ANDROID_HOME='D:\Android\Sdk'; $env:ANDROID_SDK_ROOT='D:\Android\Sdk'
cd D:\pet-desp-codex\apps\android
D:\Android\gradle\gradle-8.7\bin\gradle.bat assembleDebug
```

- `tools/fjk-task-mcp/**` 零依赖，直接跑。
- 桌面端若要构建，需先 `npm install`（`apps/desktop`）。
- 不要安装新的 npm / Gradle 依赖。

## 2.5 读文件必须显式 UTF-8（否则中文全是乱码）

本机只有 Windows PowerShell 5.1，`Get-Content` 默认按 GBK 解码 UTF-8 文件 → 你会看到 `鈥?` 这类乱码。

**读任何中文文件，必须用下面这条命令，不要用 `Get-Content -Raw`：**

```powershell
powershell -NoProfile -Command "[Console]::OutputEncoding=[Text.Encoding]::UTF8; [IO.File]::ReadAllText('AGENTS.md',[Text.Encoding]::UTF8)"
```

把路径换成目标文件即可。若输出仍乱码，说明宿主把 stdout 按 GBK 解码，改为在命令里把内容包成 base64 再解码，或直接问维护方要纯文本。
## 3. 绝对禁区

1. 不碰 `~/.openclaw/**`（网关配置、插件安装目录）、`D:\ClaudeData/**`、`%APPDATA%\com.fjk.agent\tasks/**`。
2. 不重启、不停止网关；不改模型、不改中继协议、不改 OpenClaw Core。
3. 不安装 APK、不连手机、不执行真实 Claude CLI（会花钱）。
4. 不在代码、文档、提交信息里出现任何 token / 密钥 / 设备 ID 真实值。
5. 中文文件一律 **UTF-8 无 BOM**；用 `[IO.File]::WriteAllText(path, text, UTF8Encoding($false))` 或编辑器直接写，
   **不要**用 `Get-Content -Raw` + `Set-Content`（会把中文写成乱码）。

## 4. 测试门禁（最重要）

- `node tools/fjk-task-mcp/test-client.mjs` 必须退出码 0 且全绿。
- **只许新增断言，不许删除、跳过、放宽现有断言**。若你认为某条断言过时，
  在交付说明里单独提出理由，由维护方决定，不要自己改。
- 你的提交里若修改了 `test-client.mjs`，必须说明：新增了哪几条、为什么。

## 5. 已知坑（踩过，别再踩）

1. 插件代码改动后，网关**必须重启**才生效（热重载不会重新 import）——但重启由维护方做，不是你。
2. `extensions/fjk-approval/dist/task-store.mjs` 在仓库和 `~/.openclaw/extensions/` 各有一份，必须字节一致；
   你只改仓库这份，同步由维护方做。
3. 本机 JCA **没有 Ed25519**，默认 provider 会静默返回 EC 密钥；已用 `net.i2p.crypto:eddsa` 解决，别换方案。
4. `handleToolCall` 已用 `withLock` 包住 `startTask/continueTask`，**不要在 `startTask` 内再加锁**（会嵌套死锁）。
5. Android 聊天页的历史恢复会覆盖本地插入的消息；任务结果要走独立状态，不要塞进 `messages`。

## 6. 交付格式（每次一批）

```text
【批次】P0-1a 等
【改动文件】路径 → 动作（整份/补丁）→ 一句话
【测试输出】粘贴 `node tools/fjk-task-mcp/test-client.mjs` 的真实输出（末尾 PASS/FAIL 行）
【未验证项】如实列出
【风险】你判断最可能出问题的地方
```

## 6.1 工作模式（2026-12-09 起）

**一次做完一个阶段（Phase），不要逐批请示。** 例如“做 P0”就表示 P0 的全部子项（P0-1a/b/c、P0-2、P0-3）
一次做完，中途不停下来问。

流程：

1. 读 `docs/ROADMAP-A.md` 里该阶段的全部条目，列出你要改的文件清单，然后直接开工。
2. 每完成一个子项 → `node tools/fjk-task-mcp/test-client.mjs` → 全绿才继续下一个。
3. 遇到失败：自己定位、自己修，**在同一个阶段内**把它修到全绿，不要回来请示（除非触及下面的“必须停”条件）。
4. 全部子项完成 → 再跑一次完整回归 + `node --check` → 提交（子项可分开提交，但都提交在 `codex/p0`）。
5. 最后一次性回报：改了哪些文件、每个子项的提交号、最终测试输出、未验证项、风险。

**必须停下来问维护方的情况（只有这四种）：**

- 需要在仓库之外改动（`~/.openclaw`、`D:\ClaudeData`、APK、网关重启）。
- 需要删除、跳过或放宽任何现有断言的语义。
- 需要新增依赖。
- 发现规格内部自相矛盾（例如新规则会让旧测试无法成立）。

不要顺手重构、不要"顺便优化"、不要改与本阶段无关的文件。

## 7. 任务清单

见 `docs/ROADMAP-A.md`（P0–P3）与 `.ai-context/HANDOFF-CODEX.md`（现状与下一步）。
