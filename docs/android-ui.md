# FJK Agent Desktop · Android UI Design System（Batch 1）

- 基线：仓库 `jiashuaifu13-blip/fjk-agent-desktop`
- 目标 HEAD：`28e2c64`
- 范围：Android 现有连接、会话列表、聊天、审批四个界面
- 方案：路线 A，自建 Compose Design System；亮色「樱花奶油」为主，暗色用于夜间；跟随系统深浅色
- 依赖策略：不增加 Gradle 依赖，不引入 Miuix、图标库或其他第三方组件库

## 1. 色板

所有基础颜色映射到 Material 3 `ColorScheme`。`success`、`warning`、`danger`、`bubbleUser`、`bubbleAssistant` 属于扩展语义色，由 `LocalFjkExtraColors` 提供。

### 1.1 亮色：樱花奶油

| Material 3 / 语义字段 | HEX | 用途 |
|---|---:|---|
| primary | `#A94770` | 主按钮、强调交互、品牌强调 |
| onPrimary | `#FFFFFF` | 主色按钮文字 |
| primaryContainer | `#F7DCE7` | 主色浅底、品牌徽标底 |
| onPrimaryContainer | `#4A1D31` | 主色浅底文字 |
| secondary | `#806477` | 次级强调 |
| onSecondary | `#FFFFFF` | 次级强调文字 |
| secondaryContainer | `#F0E2E9` | 次级容器 |
| onSecondaryContainer | `#382A33` | 次级容器文字 |
| tertiary | `#6F719A` | 辅助紫调强调 |
| onTertiary | `#FFFFFF` | 辅助强调文字 |
| tertiaryContainer | `#E8E7F6` | 辅助容器 |
| onTertiaryContainer | `#272844` | 辅助容器文字 |
| background | `#FFF8FA` | 页面底色 |
| onBackground | `#30242B` | 页面主文字 |
| surface | `#FFFCFD` | 卡片、输入区、底部弹层 |
| onSurface | `#30242B` | 卡片主文字 |
| surfaceVariant | `#F4E8ED` | 次级面板、提示条 |
| onSurfaceVariant | `#665660` | 次级文字、辅助说明 |
| outline | `#9D8792` | 输入框、控件边界 |
| outlineVariant | `#E5D4DC` | 弱分隔线 |
| error | `#B3263E` | 错误、拒绝、危险操作 |
| onError | `#FFFFFF` | 错误色上的文字 |
| errorContainer | `#FCE1E5` | 错误浅底 |
| onErrorContainer | `#541B28` | 错误浅底文字 |
| inverseSurface | `#3B2B34` | 反色提示面板 |
| inverseOnSurface | `#FFF0F5` | 反色提示文字 |
| inversePrimary | `#F2B4CC` | 反色主色 |
| scrim | `#52000000` | 模态层遮罩 |
| surfaceTint | `#A94770` | Material 表面色调 |
| success | `#286B4F` | 成功状态文字/图标 |
| successContainer | `#DDF2E5` | 成功状态底色 |
| onSuccessContainer | `#143D2B` | 成功状态容器文字 |
| warning | `#80530B` | 等待、倒计时状态 |
| warningContainer | `#FFF0D1` | 警告状态底色 |
| onWarningContainer | `#4B3107` | 警告容器文字 |
| danger | `#A52236` | 危险状态 |
| dangerContainer | `#FBE1E5` | 危险状态底色 |
| onDangerContainer | `#501923` | 危险容器文字 |
| bubbleUser | `#F4DCE7` | 用户消息气泡 |
| bubbleAssistant | `#FFFFFF` | 助手消息气泡 |

### 1.2 暗色：夜樱

| Material 3 / 语义字段 | HEX | 用途 |
|---|---:|---|
| primary | `#F2A8C6` | 主按钮、强调交互 |
| onPrimary | `#4D1E34` | 主色按钮文字 |
| primaryContainer | `#713B54` | 主色容器 |
| onPrimaryContainer | `#FFE0EC` | 主色容器文字 |
| secondary | `#D7B8C7` | 次级强调 |
| onSecondary | `#3B2832` | 次级强调文字 |
| secondaryContainer | `#59414D` | 次级容器 |
| onSecondaryContainer | `#F5DCE7` | 次级容器文字 |
| tertiary | `#C4C0F1` | 辅助紫调强调 |
| onTertiary | `#302E55` | 辅助强调文字 |
| tertiaryContainer | `#48456F` | 辅助容器 |
| onTertiaryContainer | `#E6E2FF` | 辅助容器文字 |
| background | `#171116` | 页面底色 |
| onBackground | `#F4E8EE` | 页面主文字 |
| surface | `#211920` | 卡片、输入区、底部弹层 |
| onSurface | `#F4E8EE` | 卡片主文字 |
| surfaceVariant | `#3B2D36` | 次级面板、提示条 |
| onSurfaceVariant | `#E1CBD5` | 次级文字、辅助说明 |
| outline | `#B69EAA` | 输入框、控件边界 |
| outlineVariant | `#624B58` | 弱分隔线 |
| error | `#FFB4AB` | 错误、拒绝、危险操作 |
| onError | `#690005` | 错误色上的文字 |
| errorContainer | `#93000A` | 错误容器 |
| onErrorContainer | `#FFDAD6` | 错误容器文字 |
| inverseSurface | `#F4E8EE` | 反色提示面板 |
| inverseOnSurface | `#3B2D36` | 反色提示文字 |
| inversePrimary | `#8E4C68` | 反色主色 |
| scrim | `#99000000` | 模态层遮罩 |
| surfaceTint | `#F2A8C6` | Material 表面色调 |
| success | `#91DDB5` | 成功状态文字/图标 |
| successContainer | `#234A39` | 成功状态底色 |
| onSuccessContainer | `#C2F2D6` | 成功状态容器文字 |
| warning | `#F2C777` | 等待、倒计时状态 |
| warningContainer | `#51401E` | 警告状态底色 |
| onWarningContainer | `#FFE6B0` | 警告容器文字 |
| danger | `#FF9EAA` | 危险状态 |
| dangerContainer | `#5B2932` | 危险状态底色 |
| onDangerContainer | `#FFD9DE` | 危险容器文字 |
| bubbleUser | `#563448` | 用户消息气泡 |
| bubbleAssistant | `#30252D` | 助手消息气泡 |

暗色正文统一使用 `onSurface` / `onSurfaceVariant`，不使用低透明度白字；状态胶囊采用实色前景与容器色组合，不通过降低 alpha 制造层级。

## 2. 字号与字体

| 层级 | sp | 行高 | 字体 | 典型位置 |
|---|---:|---:|---|---|
| displayLarge | 34 | 42 | 得意黑 | 当前四屏不常用，保留主题规格 |
| displayMedium | 30 | 38 | 得意黑 | 大标题 |
| displaySmall | 26 | 34 | 得意黑 | 大标题备用 |
| headlineLarge | 28 | 36 | 得意黑 | 页面主标题 |
| headlineMedium | 24 | 32 | 得意黑 | 页面/卡片标题 |
| headlineSmall | 22 | 30 | 得意黑 | 次级标题 |
| titleLarge | 20 | 28 | 得意黑 | 区块标题 |
| titleMedium | 18 | 26 | 得意黑 | 会话标题、卡片标题 |
| titleSmall | 16 | 22 | 得意黑 | 小标题 |
| bodyLarge | 16 | 26 | 霞鹜文楷 | 聊天消息、主要正文 |
| bodyMedium | 14 | 22 | 霞鹜文楷 | 次级正文、会话 key |
| bodySmall | 12 | 18 | 霞鹜文楷 | 辅助信息 |
| labelLarge | 14 | 20 | 得意黑 | 按钮文字 |
| labelMedium | 12 | 18 | 霞鹜文楷 | 状态、字段说明 |
| labelSmall | 11 | 16 | 霞鹜文楷 | eyebrow、弱提示 |

得意黑官方说明其视觉风格偏标题用途，且不推荐用于手机界面正文，因此本项目只用于短标题和按钮，不用于长文本、会话 key 或聊天正文。官方字体只有单一常规字形，本批次不要求额外 Bold 字重；标题通过字号、留白和颜色建立层级，不合成粗体。霞鹜文楷用于正文，优先选官方 Lite TTF，适合嵌入 App。字体授权均为 SIL Open Font License 1.1。

## 3. 圆角、间距与尺寸

### 3.1 圆角

| 元素 | dp | 说明 |
|---|---:|---|
| 大卡片 | 24 | 连接表单、审批卡、会话行 |
| 普通卡片 | 20 | 提示面板、会话信息面板 |
| 按钮 | 18 | 主按钮、次按钮 |
| 消息气泡 | 22 | 用户/助手消息 |
| 输入框 | 18 | Token、配对码、聊天输入 |
| 状态胶囊 | 999 | 完全圆角 |
| Bottom Sheet 顶部容器 | Material 3 默认 | 不自定义系统拖拽手柄 |

### 3.2 间距

| Token | dp | 用途 |
|---|---:|---|
| xxs | 4 | 图文微间距 |
| xs | 8 | 标签/辅助文字 |
| sm | 12 | 字段与控件间距 |
| md | 16 | 常规元素间距 |
| lg | 20 | 卡片内部间距 |
| xl | 24 | 页面左右边距、卡片间距 |
| xxl | 32 | 大区块间距 |
| xxxl | 40 | 页面首尾留白 |

页面边距：连接页 24dp；会话列表 20dp；聊天页 16dp。按钮高度 52–54dp；输入框最小触控高度由 Material 3 默认保证；列表行内边距 18dp；消息气泡内边距水平 16dp、垂直 12dp。

## 4. 自定义 Composable 清单

| 文件 / Composable | 用途与视觉要点 |
|---|---|
| `FjkBrandHeader` | 页面品牌标题，短 eyebrow + 得意黑标题，不加入插画或外部图标 |
| `FjkStatusPill` | 连接状态、发送状态和审批倒计时，按 success/warning/danger/neutral 显示 |
| `FjkEmptyState` | 会话为空时的轻量占位，使用主色容器圆形点缀，不增加新业务文案 |
| `FjkSessionRow` | 会话列表行，标题突出、key 弱化，整行可点击 |
| `FjkMessageBubble` | 用户与助手消息分色，角色名与消息正文分层显示 |
| `FjkNoticeBar` | 审批订阅降级提示，使用 surfaceVariant，不遮挡聊天输入 |
| `FjkApprovalCard` | 审批信息与拒绝/允许一次操作，倒计时到期后只禁用允许按钮 |

## 5. 四屏布局

### 5.1 连接页 `ConnectScreen`

1. 页面使用 `background`，左右边距 24dp，内容垂直居中并允许滚动，适配较短屏幕。
2. 顶部为 FJK 品牌眉题与「FJK Remote · 文本控制」标题，标题使用得意黑。
3. Token 与配对码放入单张 surface 卡片，卡片圆角 24dp，内部间距 16–20dp。
4. 两个输入框统一 18dp 圆角，标签和输入内容使用文楷。
5. 「配对并连接」使用 primary 实心按钮；已配对设备连接使用次级文字按钮。
6. busy 时保留原有 CircularProgressIndicator；连接状态使用状态胶囊。
7. 错误信息使用 danger 色，保持原始「错误：」前缀与错误正文不变。

### 5.2 会话列表 `SessionListScreen`

1. 页面使用 background，左右边距 20dp。
2. 顶部「会话列表」使用得意黑，下面并列「刷新会话」与「断开连接」。
3. 刷新为 primary 实心按钮，断开为 outlined 次级按钮，按钮高度统一。
4. 错误信息单独显示在列表上方，使用 danger 色，不与空状态混淆。
5. 空列表且无错误时显示 `FjkEmptyState`，保留原文「暂无会话，尝试刷新」。
6. 会话行使用 surface 卡片，标题使用得意黑/标题样式，key 使用文楷 bodySmall 与 onSurfaceVariant。
7. 每行整体点击区域不变，仍调用原有 `onChoose(session.key)`。

### 5.3 聊天页 `ChatScreen`

1. 页面左右边距 16dp，顶部操作区保留「会话列表」和「停止生成」。
2. 当前 sessionKey 放入轻量 surface 面板，使用文楷，避免长 key 挤压操作按钮。
3. 审批订阅提示条使用 surfaceVariant，仍位于消息列表上方。
4. 消息列表占据中间剩余空间，维持原有 `LazyListState` 和自动滚动行为。
5. 用户消息靠右、使用 bubbleUser；助手消息靠左、使用 bubbleAssistant。
6. 角色标签与消息正文分层，正文 16sp/26sp 文楷；消息气泡最大宽度约 88%。
7. 发送状态与错误信息放在输入区上方，状态使用胶囊，错误使用 danger 色。
8. 底部输入区使用 surface 圆角面板，输入框与「发送」按钮并列；发送后清空草稿的逻辑保持原样。

### 5.4 审批卡 `ApprovalSheet`

1. 保留 Material 3 `ModalBottomSheet`，只调整容器颜色和内容排版。
2. 卡片标题「远程执行审批」使用得意黑。
3. approval.title 使用文楷 bodyLarge，优先保证长命令/长标题可读。
4. 非空 sessionKey 显示为辅助信息，使用 onSurfaceVariant。
5. 倒计时使用 warning 状态胶囊；过期后使用 danger 状态胶囊。
6. 原提示「请确认是否允许本次执行；允许仅生效一次。」保持原样。
7. 「拒绝」为 outlined 次级按钮，「允许一次」为 primary 按钮；过期后只禁用允许操作。
8. `approval.id`、`expiresAtMs`、倒计时循环与 `onDecision`/`onDismiss` 逻辑不变。

## 6. 动效

1. 消息气泡入场：后续可采用约 120ms 的轻微淡入，不做位移或弹簧动画；本批代码不增加动画 API，避免干扰流式列表。
2. 发送反馈：本批沿用原有 busy 状态与 CircularProgressIndicator/状态胶囊，不额外制造 loading 动画。
3. 状态变化：状态胶囊即时切换语义色，不做循环闪烁。

## 7. 字体资源清单（由用户下载并放入 Android 工程）

目标目录：`apps/android/app/src/main/res/font/`

| 本地文件名 | Compose 资源名 | 用途 | 来源与许可 |
|---|---|---|---|
| `smiley_sans.ttf` | `R.font.smiley_sans` | 页面标题、卡片标题、按钮 | 得意黑 Smiley Sans 官方 Release 的 TTF，SIL OFL 1.1 |
| `lxgw_wenkai.ttf` | `R.font.lxgw_wenkai` | 正文、聊天消息、会话 key、辅助信息 | 霞鹜文楷 Lite 官方仓库 `fonts/TTF` 中的常规 TTF，SIL OFL 1.1 |

下载与落盘要求：
- 得意黑来源：`https://github.com/atelier-anchor/smiley-sans`，下载 Release 中的 `.ttf` 文件，重命名为 `smiley_sans.ttf`。不要用 WOFF2。
- 霞鹜文楷优先来源：`https://github.com/lxgw/LxgwWenKai-Lite`，下载 `fonts/TTF` 中的常规 TTF，重命名为 `lxgw_wenkai.ttf`。Lite 版是官方为嵌入软件提供的精简版，常用简体字覆盖充分；如业务会话可能出现 Lite 未覆盖的生僻字，再换完整版。
- 只需常规字重，不需要额外 Bold/Medium 文件。得意黑本身是单一风格标题字体；霞鹜文楷正文以常规字重为主。
- 两款字体的 `OFL.txt` / `LICENSE` 请随字体资产留档；字体再分发时保留完整 SIL OFL 1.1 许可文本。
- 为确保 APK 再分发时一并附带许可文本，另将官方许可原文复制到 `apps/android/app/src/main/assets/licenses/SmileySans-OFL.txt` 与 `apps/android/app/src/main/assets/licenses/LXGW-WenKai-OFL.txt`；这两份是普通 assets，不是 Gradle 依赖，也不放进 `res/font/`。
- Android 资源名只由文件名决定；`.ttf` 改为 `.otf` 时需同步保持基础名 `smiley_sans` / `lxgw_wenkai`，代码不变。

### APK 体积建议

不要把完整霞鹜文楷和 Lite 同时打包。首选 Lite TTF；若仍然偏大，优先评估业务文本覆盖范围后再做字体子集化，并保留所需汉字、标点、拉丁字母、数字及动态消息常用字符。子集化后应检查所有 UI 文案和实际会话样本，避免缺字回退。字体子集文件仍需遵守 OFL 1.1，并保留许可信息。得意黑只用于短标题，单独文件通常比全量正文 CJK 字体更轻。

## 8. 主题行为与验收

- `FjkTheme(darkTheme: Boolean = isSystemInDarkTheme(), content)` 默认跟随 Android 系统深浅色。
- 本批次不增加主题切换按钮或 DataStore 偏好；系统主题状态由 Android 系统管理，App 冷启动时重新读取系统配置，因此重启后仍跟随当前系统主题。
- 不使用动态取色，避免设备壁纸导致品牌色漂移。
- 本批次不改 `net/`、`data/`、`MainActivity` 状态流、导航分支、Gradle 依赖。
- 构建前必须先放入上述两个字体文件；未放字体资源时 `R.font.*` 会报 unresolved reference。

## 9. 代码接入

`MainActivity.kt` 增加：

```kotlin
import com.fjk.remote.theme.FjkTheme
```

将 `setContent` 内原来的 `MaterialTheme { ... }` 替换为：

```kotlin
FjkTheme {
    Surface(Modifier.fillMaxSize()) {
        RemoteApp(store)
    }
}
```

同时删除不再使用的 `import androidx.compose.material3.MaterialTheme`。其余 `MainActivity.kt` 内容保持不变。
