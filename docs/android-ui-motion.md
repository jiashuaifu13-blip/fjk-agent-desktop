# FJK Remote · Android UI Motion & Polish（Batch 2A）

基线：589b429。延续 docs/android-ui.md 的樱花奶油/夜樱、标题得意黑、正文霞鹜文楷。仅 Compose 内置动画与 Foundation/Material3；不修改依赖或网络数据层。

## 1. 动效规格

| 动效 | 时长 | 曲线 | 触发与边界 |
|---|---:|---|---|
| 消息入场 | 200ms | LinearOutSlowInEasing | 新 identity 第一次插入聊天列表；alpha 0→1，Y +8dp→0，并行进行 |
| 页面淡入 | 220ms | LinearOutSlowInEasing | page 改变或首次启动；只组合当前页，旧页立即销毁，不重叠交互 |
| 主按钮按下 | 90ms | FastOutSlowInEasing | 按下且 enabled，scale 1→0.97；与 Material ripple 共用 InteractionSource |
| 主按钮释放 | 120ms | FastOutSlowInEasing | 释放/取消/禁用后 scale 恢复 1；不重复 click，不改变布局尺寸 |
| 审批弹层 | 原生组件决定 | Material3 内建 | 保留 ModalBottomSheet 的滑入、遮罩淡入及拖拽/dismiss，不额外套入场动画；scrim 取主题语义色 |
| 首次列表骨架 | 静态，最长250ms | 无 | 首次进入列表且 sessions 为空且无错误；非空或错误出现时立即退出；不是请求完成信号 |
| 状态胶囊 | 180ms | FastOutSlowInEasing | 语义状态容器色变化；文字颜色保持不透明，主题明暗极性变化时重建颜色动画并直接切换 |
| 错误提示 | 无 | 无 | 非空原错误字符串；使用 dangerContainer/onDangerContainer |

新增自定义动效不串联，总体保持克制。审批弹层自身时长受当前 Material3 和系统设置控制，无法在不替换原生实现的情况下严格锁定。

## 2. 聊天 identity 设计

`rememberFjkMessageEntrances` 位于 ChatScreen 中、LazyColumn 外。为当前会话维护已出现过的 identity 集合，在成功组合后的 SideEffect 更新该集合；每条 identity 使用 `key(sessionKey, identity)` 保存独立 Animatable。首次进入时已有消息直接为 1。初次异步历史加载期间，使用原有 busy 状态作为视觉抑制条件；重连期间使用 MainActivity 根据原 state 提供的 UI-only CompositionLocal。历史加载期间出现的身份也登记为 seen。发送时仅解除初次加载动画门控，原 draft 清空和 onSend 表达式保持不变。

动画在列表外启动，绘制层从 progress 读取 alpha/translationY，避免 text delta 驱动动画、LazyColumn item 复用导致重播，离屏时动画也能完成。现有自动滚动 LaunchedEffect(messages.size, messages.lastOrNull()?.text) 保持原样。若身份被移除后在同一屏幕再次出现，则直接展示。离开页面重新进入时已有历史不播放；本方案不是跨会话持久化动画登记。

注意：基线历史恢复时可能生成与 live 消息不同的 ID，因此不能从 identity 单独推断历史/实时。恢复阶段保守抑制所有新入场动画。初次加载抑制依赖已有 busy 和首次快照，极端并发（例如首次进入时旧快照尚未清除且 busy 未被观察到）仍需真机核验；如出现该问题，应优先申请明确的 UI-only history lifecycle 标记，不改 RemoteSession 数据模型。不要以 text 或列表长度充当动画身份。

## 3. 页面与按钮

MainActivity 中原 when(page) 外加 FjkPageEntrance，审批逻辑留在容器之外。旧目的地立即离开组合，避免 Crossfade/AnimatedContent 保留旧页面按钮和旧副作用。页面导航判断、collectAsState、onChoose、onBack、guarded 等均保留原表达式。

FjkPressButton 复用 Material3 Button；配对、刷新、停止生成、发送、允许一次采用统一按压缩放。OutlinedButton/TextButton 保持原生反馈。无额外 pointerInput、点击拦截或延时回调。动画 scale 只作用于图层，不改变页面布局。

## 4. 键盘与 WindowInsets

基线 AndroidManifest.xml 已配置 adjustResize，保留原窗口策略，不增加全局 edge-to-edge。连接页在外层 Box 使用 imePadding，内部表单仍 verticalScroll；聊天页根 Column 使用 imePadding，消息列表继续 weight(1f)，输入区随可用高度调整。

每屏只添加一处 imePadding；它消费 Compose 收到的 IME inset，不叠加手动键盘高度，不给输入框或内层卡片重复加 padding。传统 decorFits 窗口通常由 adjustResize 处理，若系统已消费 inset，额外 inset 应为零。API 26/34 与不同键盘仍需实测，若发现双重底部空白，优先在对应传统窗口路径取消额外 imePadding，保留 adjustResize，不全局切换窗口策略。

## 5. 空状态、错误和审批

无会话使用原 FjkEmptyState 与原文案。首次进入使用三个静态卡片占位。基线仅提供 sessions 列表，没有独立自动加载完成标志；空响应和未完成请求可能同样是 emptyList，故无法精确区分。骨架是有限视觉缓冲而非网络状态，250ms 后恢复原空状态，不阻塞刷新/断开，也不在慢请求上无限显示。

FjkNoticeBar 保留原签名和普通提示样式，FjkErrorNotice 复用其布局，采用 FjkExtraColors 中的 dangerContainer 与 onDangerContainer。连接和聊天保留“错误：”前缀，会话列表保留原错误字符串。没有待审批事项时不显示弹层；不增加虚假的空审批卡或文案。原审批倒计时、过期逻辑、允许/拒绝回调保留。

## 6. 刻意不做

不做桌宠、语音、共享元素转场、导航库替换、Lottie、shimmer 无限循环、弹簧/多段动画、全局 Edge-to-Edge、历史加载协议改造、列表精确请求状态新增、消息文本变化动画、自动滚动策略改动、原生审批弹层时长强制重写、主题/字体/Gradle 依赖变化。

## 7. 本地验证清单

1. `gradle assembleDebug`；若动画 API 解析失败，先核对当前 Compose BOM 实际传递依赖，不新增依赖。
2. 进入有历史的会话：不逐条播放历史入场；进入空历史后发送第一条消息，用户消息及新助手气泡分别只入场一次。
3. 一次长流式回复至少观察 20 次文本更新；同一 identity 不重新淡入，不反复位移；上下滑动让 item 离屏再进入，不重播。
4. 重连恢复、切换会话、历史批次晚到、终止生成后继续发送；历史不重播、功能不变。
5. 连续快速切换页面；旧页面不能收到点击或保留副作用。
6. 首次会话列表为空：短时骨架；非空/错误立即结束；慢请求、真实空响应和刷新操作分别核验。
7. 按下、拖出、取消、快速点击主按钮；松开恢复，禁用状态不可触发，原回调次数不增加。
8. 审批出现、遮罩、拒绝、允许、过期、点击遮罩和滑动关闭分别核验。
9. API 26 和较新设备分别测试连接页两个输入框、聊天多行输入、键盘收起、横竖屏和小屏；输入框不能遮挡或出现两倍键盘高度的留白。
10. 双主题及系统动画关闭场景；检查错误条、状态胶囊颜色与文字清晰度；核对字体、APK、dependencies 不变。

## 8. 交付验证边界

交付已做静态文件检查；未运行 Android 构建或真机测试。最终验收必须以本地真实工程执行结果为准。固定提交网页源码与上一批文件的功能部分一致，但没有直接下载 raw 字节做逐字节 diff；本地落地时必须对比真实基线。
