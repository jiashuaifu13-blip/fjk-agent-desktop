# P1 Android 渲染合并交付

基线：ROUND_REMOTE-M2-STAGE1（记录中的提交 7ad876d）。以仓库实际 RemoteSession.kt 为接口基线。
将 ZIP 解压到 `D:\pet-deepseek-temp`，本地助手核对后按下表整文件落地。

| 仓库路径 | 动作 | 作用 | 顺序 |
|---|---|---|---|
| apps/android/app/src/main/java/com/fjk/remote/net/DeltaBatcher.kt | 新增 | 60ms 固定窗口；按消息 ID 累积 StringBuilder；取消陈旧计时器；立即 flush | 1 |
| apps/android/app/src/main/java/com/fjk/remote/net/RemoteSession.kt | 覆盖 | 主线程串行状态更新、流式合并、终止/切换/断线刷新、全部列表入口裁剪至 200 条 | 2 |
| apps/android/tools/p1/DeltaBatcherCheck.kt | 新增 | 独立 Kotlin/JVM 虚拟时间回归，不进入 APK | 3 |
| MANIFEST.md | 交付清单 | 本地验收指南；留在交付暂存目录，不覆盖仓库同名文件 | 4 |

## 验收标准

1. 使用本机已安装 JDK 17 / Gradle 8.7 / SDK 34，进入 apps/android 执行 `gradle assembleDebug`。构建成功、安装正常；不触发 wrapper 下载。
2. 可选独立测试（需 Kotlin CLI；不要求新增工具链依赖）：在 apps/android 目录执行 `kotlinc app/src/main/java/com/fjk/remote/net/DeltaBatcher.kt tools/p1/DeltaBatcherCheck.kt -include-runtime -d p1-check.jar`，再执行 `java -jar p1-check.jar`。JAR 仅临时产物，不提交。预期 PASS，虚拟时钟 500 个 delta、间隔 1ms、最后立即 flush，恰好 9 次 publish，逐字符文本一致（含空格、换行、中文）；多 run 隔离、计时器取消、空 flush 不额外发布。
3. 真机或本地模拟网关重放相同 500 delta 流。分别记录 RemoteSession 聊天列表发布次数及 Compose ChatScreen/消息项实际重组次数（Layout Inspector 或临时测试计数）。在 500ms 的密集流下，目标约 9 次非空批次发布（调度抖动允许合理差异），最终内容完全一致；不得将 publish 数直接当作 Compose 重组数。低速流不要求同样压缩比例，基线和 P1 必须使用同一输入节奏。
4. 真机覆盖 lifecycle.end/error 在 60ms 内到达、chat.abort 成功、断线/重连、会话 A/B 快速切换、迟到历史、连续两轮发送。末尾增量立即显示、旧计时器不再污染新列表、空格换行不丢、不同 run 不混合；恢复订阅仍有效。对含累计快照的旧事件路径，验证快照替换而非追加。
5. 模拟超过 200 条用户/助手消息：每次列表发布均 <=200，保留最新 200 条（只裁剪内存 UI，不删除服务器历史）；确认稳定消息 key、原有滚动行为与会话列表正常。
6. 回归配对、连接、会话列表、文本发送/流式、停止。审批继续原有降级订阅，不以审批可用为本轮标准。不得改协议 scopes、RPC payload/result 兼容、Origin 或权限保护。

## 风险与未验证

- 已在交付容器运行独立 Kotlin/JVM 虚拟时钟测试并通过。未执行 Android 工程编译、APK 安装、真机重组测量、网络重连验证。
- 60ms 是从首个待刷新 delta 起算的固定窗口，不是每次重置的 debounce。主线程繁忙会推迟刷新；额外 UI 等待通常不超过一个窗口（不含调度阻塞）。此轮不承诺改善模型 TTFT。
- 现有 WebSocket 回调来自后台线程；统一投递 Main，避免 timer 与列表竞争。connect/disconnect 沿用现有 Compose 主线程调用契约。重连事件顺序和过期回调仍需现场验证。
- 历史加载期间保留已接收实时行，以 identity 去重；若网关历史消息 ID 和实时 runId 不一致，可能出现重复气泡，需现场检查；没有改协议来猜测 ID 对应关系。
- 保留既有无 sessionKey 事件归属假设及旧事件快照兼容；如实测发现跨会话污染或重复文本，应先记录事件结构（脱敏），不要擅改 Gateway 权限。
- ChatScreen 原滚动动画及 Compose 结构未调整；发布次数减少不等同于重组次数或帧耗时同比减少。

## 不碰的范围

GatewayProtocol.kt、WsClient.kt、ChatScreen.kt、其他 UI、Gradle 依赖、配对与加密存储、中继、OpenClaw Core、审批设备配对、语音、桌宠；P0 TTFT、P2 传输、P3 模型对比另排期。
