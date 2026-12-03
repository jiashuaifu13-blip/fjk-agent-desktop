# FJK Agent Desktop · M2 第一阶段交付清单

交付根目录：`D:\pet-deepseek-temp\`。复制 `apps/android/` 到仓库同名目录。本交付不覆盖桌面端、Go 中继或 OpenClaw Core。

| 落地顺序 | 仓库路径 | 动作 | 作用 |
|---:|---|---|---|
| 01 | `apps/android/settings.gradle.kts` | 新增 | 定义单模块工程与插件仓库 |
| 02 | `apps/android/build.gradle.kts` | 新增 | 锁定 AGP 8.5.2、Kotlin 2.0.21、Compose 编译插件 |
| 03 | `apps/android/gradle.properties` | 新增 | AndroidX、JVM 和 Kotlin 基础配置 |
| 04 | `apps/android/gradle/wrapper/gradle-wrapper.properties` | 新增 | 锁定 Gradle 8.7 发行版 |
| 05 | `apps/android/app/build.gradle.kts` | 新增 | 应用 SDK、JDK、Compose BOM、OkHttp 依赖 |
| 06 | `apps/android/app/src/main/AndroidManifest.xml` | 新增 | 网络权限、禁止明文流量、应用入口 |
| 07 | `apps/android/app/src/main/java/com/fjk/remote/net/WsClient.kt` | 新增 | OkHttp WebSocket、发收、断线退避重连 |
| 08 | `apps/android/app/src/main/java/com/fjk/remote/net/GatewayProtocol.kt` | 新增 | Gateway v4 握手、帧模型、请求 ID 对应与超时 |
| 09 | `apps/android/app/src/main/java/com/fjk/remote/data/TokenStore.kt` | 新增 | Keystore AES-GCM 加密存储两种 token |
| 10 | `apps/android/app/src/main/java/com/fjk/remote/data/PairingClient.kt` | 新增 | HTTPS 配对，保存 deviceToken 的前置调用 |
| 11 | `apps/android/app/src/main/java/com/fjk/remote/net/RemoteSession.kt` | 新增 | 中继通道、会话/消息/审批状态与重连恢复订阅 |
| 12 | `apps/android/app/src/main/java/com/fjk/remote/ui/ConnectScreen.kt` | 新增 | Gateway Token + 6 位码输入、配对/重连 |
| 13 | `apps/android/app/src/main/java/com/fjk/remote/ui/SessionListScreen.kt` | 新增 | 会话列表和选择 |
| 14 | `apps/android/app/src/main/java/com/fjk/remote/ui/ChatScreen.kt` | 新增 | 文本对话、流式展示、停止按钮 |
| 15 | `apps/android/app/src/main/java/com/fjk/remote/ui/ApprovalSheet.kt` | 新增 | allow-once/deny 的执行审批卡 |
| 16 | `apps/android/app/src/main/java/com/fjk/remote/MainActivity.kt` | 新增 | Compose 三页导航与 UI 事件串联 |
| 17 | `MANIFEST.md` | 新增 | 本清单、验收与风险说明；交付于暂存根目录 |

## 【任务】
M2 阶段一：原生 Android 文本远控最小闭环，单模块 `com.fjk.remote`。

## 【验收标准】
1. 本地助手配置好 JDK 17、Android SDK 34、Gradle 8.7 后，在 `apps/android` 执行 `gradlew assembleDebug`，产出 `app/build/outputs/apk/debug/app-debug.apk`。
2. **Gradle Wrapper 引导前置**：本交付按请求包含 `gradle/wrapper/gradle-wrapper.properties`，未包含 Wrapper 二进制 `gradle-wrapper.jar` 和启动脚本。本地助手在已安装的 **Gradle 8.7** 环境执行一次 `gradle wrapper --gradle-version 8.7 --distribution-type bin`，生成并保留 `gradlew`、`gradlew.bat`、`gradle/wrapper/gradle-wrapper.jar`，之后使用 `gradlew.bat assembleDebug`。此动作属于本地工具链落地，不涉及网络代理或 App 协议。
3. 安装 APK → 输入真实 Gateway token 与 6 位配对码 → 可正常握手并展示 sessions.list。
4. 选择会话 → chat.history 有历史则展示 → 输入文本经 chat.send → 接收 `chat` / `session.message` 流式更新。
5. 触发正在生成的回复时点「停止生成」：`chat.abort` 成功并结束生成。
6. 触发一次真实 `session.approval`（或 `exec.approval.requested`）→ 可 `allow-once` 或 `deny`；只在服务器回复成功后移除审批卡。
7. 断网后恢复：WebSocket 退避重连，Gateway 再次 challenge/connect，自动恢复当前会话订阅。

## 【风险】
- **尚未运行构建/真机测试**。本交付只完成文件生成与静态检查，不能宣称 `assembleDebug`、流式展示、审批实测通过。
- OpenClaw 事件形状虽按提供的 Gateway v4 事实与常见 `chat` 结构实现，但 **`chat`/`session.message` payload 的具体增量形式、`session.approval` 的 id/字段**没有提供真实完整样本。本地助手优先抓**脱敏**事件样本复核；若与结构冲突，先反馈，不自行改变协议方向。
- `chat.abort` 的 `runId` 只在响应或事件出现时带上；若 Gateway 实际要求必填，请用真实错误反馈协议差异。
- M2 首版使用前台 Activity 连接，未做后台保活、持久化消息数据库；Android 系统回收进程后需重新打开。
- token 不写源码/日志/仓库；Keystore 密钥与 SharedPreferences 密文仅存在设备端；用户清除 App 数据会清除配对。

## 【不碰的范围】
不修改 OpenClaw Core、远程中继、桌面端现有实现；不加语音/TTS、桌宠、WebView、多设备、上传或人格卡编辑；不处理工具链下载及权限。
