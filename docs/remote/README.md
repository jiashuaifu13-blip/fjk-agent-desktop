# FJK 远程操控（Android v1）

**范围：只做基础远程操控（文本），不做语音。**

- 目标：手机上能连上电脑里的 FJK / OpenClaw，发消息、看回复、处理审批。
- 不做（v1 明确排除）：语音合成/播放、桌宠画面、人格卡编辑、图片/文件上传、流式音频。
- 手机平台：Android。服务器：`fjksp.cn`（CentOS 7.6 / Kernel 3.10 / Nginx 1.20.1）。

## 一、已验证的事实（2026-12-02 实测）

用 `tools/remote-probe.mjs`（零依赖，手写 WebSocket 客户端）在本机对 Gateway 实测：

| 场景 | 结果 |
|---|---|
| **不带 `Origin` 头**（原生客户端行为） | `connect` ✓ 4 ms；`sessions.list` ✓ 5 ms；`status` ✓ 92 ms；`models.list` ✓ 4 ms |
| **带 `Origin: https://fjksp.cn`**（浏览器/WebView 行为） | `connect` ✗ `CONTROL_UI_ORIGIN_NOT_ALLOWED` |

结论：

1. **原生 Android 客户端（不带 Origin）开箱即用**，不需要改任何网关配置。
2. **WebView / 浏览器方案**必须先配置 `gateway.publicOrigin = "https://fjksp.cn"`（或把来源加进
   `gateway.controlUi.allowedOrigins`），否则握手直接被拒。
3. 这个拒绝是**硬失败**（不会静默清空 scopes），比预期安全，排查也容易。

## 二、为什么落在“出站隧道 + 现有 Nginx”

服务器是 **CentOS 7.6 + Kernel 3.10**：

- 内核版 WireGuard 需要 ≥ 5.6 → 只能上 DKMS 现编模块，而 CentOS 7 已 EOL、yum 源失效，风险高。
- 但服务器已有现成地基：Nginx 终止 TLS（`fjksp.cn` 证书可复用）、Go 1.20 工具链、
  `/opt/fjk-chat` + systemd 的部署范式。

所以走「**PC 主动出站 → 服务器 → 手机**」：

```
Android App ──wss://fjksp.cn/remote──► Nginx（现有）
                                        └─► 127.0.0.1:18790（中继/隧道）
                                              ▲
                                   PC 出站连接（无需公网 IP）
                                              ▲
                                  OpenClaw Gateway 127.0.0.1:18789
```

- PC 不需要公网 IP、路由器不用端口映射，CGNAT 也能用。
- 服务器只转发字节，不解析聊天内容。

## 三、阶段

| 阶段 | 内容 | 产物 | 状态 |
|---|---|---|---|
| P0 | SSH 反向隧道打通链路 | `docs/remote/P0-tunnel-runbook.md` + `tools/remote-probe.mjs` | ✅ 已打通（connect 257 ms） |
| P1 | 常驻中继（Go，systemd）+ PC Agent | `remote/` 源码 + `docs/remote/M1-relay.md` | ✅ **已上线**（公网 connect 392–404 ms，连续两次会话通过） |
| P2 | Android 客户端（原生 Kotlin） | `apps/android/` + `docs/remote/M2-android.md` | 🟡 **第一阶段已打通**（真机：会话/聊天/真实执行）；待做 P1 渲染合并、审批设备配对 |

## 四、Android v1 功能清单

必须：

1. 配对：扫码或粘贴 `openclaw qr` 生成的 setup code，token 存 Android Keystore。
2. 会话列表（`sessions.list`），可切换。
3. 聊天：`chat.send` 发送，订阅 `sessions.messages.subscribe` 收流式回复。
4. 停止生成（`chat.abort`）。
5. 审批：收 `session.approval`，显示卡片，允许 / 拒绝。
6. 断线自动重连 + 明确的离线提示。

不做：语音、桌宠、人格、文件、图片、多账号。

## 五、待定事项

- 客户端技术选型：**原生 Kotlin（推荐 v1）** vs WebView 复用现有 React UI。
  - 原生：无 Origin 问题、包体小、聊天/审批这类界面重写成本低。
  - WebView：复用 UI 但要先配 `gateway.publicOrigin`，且桌面布局需要重新适配手机。
- 服务器带宽与月流量（决定后续是否可能加语音）。
- 中继选型：自研 Go 中继（可控）vs frp（现成，省事）。
