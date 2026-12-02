# M1：常驻中继部署记录

**状态：已上线并验证（2026-12-02）。** 手机/客户端经公网 `wss://fjksp.cn/remote/client` 连到家中的
OpenClaw Gateway，连续两次会话均通过。

## 架构

```
Android App ──wss://fjksp.cn/remote/client?token=…──┐
                                                    ▼
                                        Nginx 1.20.1（现有 443 + 证书）
                                                    ▼ 127.0.0.1:18791
                                     VPS 中继 fjk-remote（Go，systemd）
                                                    ▲ wss://fjksp.cn/remote/agent
                                     PC: fjk-remote-agent（出站 + 自启）
                                                    ▼ 127.0.0.1:18789
                                          OpenClaw Gateway
```

- 中继**不解析** OpenClaw 协议，只做消息级透传（文本/二进制原样转发）。
- **每个手机会话新开一条到 Gateway 的连接**：Gateway 一建立连接就发 `connect.challenge`，
  共用连接会让后连上的客户端永远等不到挑战（第一版踩过）。
- PC 只做出站连接，家宽 IP 漂移不影响。

## 服务器侧

| 项 | 值 |
|---|---|
| 二进制 | `/opt/fjk-remote/fjk-remote`（Go 1.20.14 在服务器本地编译，静态 6.8 MB，零依赖） |
| 配置 | `/opt/fjk-remote/config.json`（root:fjkremote 0640） |
| 状态 | `/var/lib/fjk-remote/state.json`（设备令牌表） |
| 服务 | `fjk-remote.service`，User=fjkremote，Restart=always，MemoryLimit=128 MB |
| 监听 | `127.0.0.1:18791`（不对外，只经 Nginx） |
| 源码 | 与仓库 `remote/` 一致；服务器上从 `/tmp/fjk-src` 编译 |

## PC 侧

| 项 | 值 |
|---|---|
| 二进制 | `%APPDATA%\com.fjk.agent\bin\fjk-remote-agent.exe`（8.51 MB） |
| 配置 | `%APPDATA%\com.fjk.agent\remote-agent.json`（relayURL / agentKey / target） |
| 自启 | `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` → `FJK Remote Agent` |
| 重连 | 指数退避 1→30 s；连接稳定超过 1 分钟则重置退避 |

> 计划任务（`Register-ScheduledTask`）在本机返回 `Access is denied`（需要管理员），
> 所以用 HKCU Run 键实现登录自启。进程若崩溃不会自动拉起，需要时可改注册为 Windows 服务（需管理员）。

## 实测（公网，2026-12-02）

| 指标 | 第一次 | 第二次 |
|---|---|---|
| `connect` | 392 ms | 404 ms |
| `sessions.list` | 199 ms | 201 ms |
| `status` | 271 ms | 277 ms |
| `models.list` | 226 ms | 235 ms |

连续两次都成功，说明会话结束后中继状态正确释放。

## 踩过的坑（都已修）

### 1. 共用 Gateway 连接 → 挑战丢失

第一版中继让所有手机共用一条 agent↔Gateway 连接。Gateway 在连接建立时只发一次
`connect.challenge`，等手机连上时这条消息早已被丢弃，客户端永远等不到挑战。
改成「每个手机会话新开一条 Gateway 连接」。

### 2. 会话端点拼错

agent 把 `?sid=` 直接接在 `/remote/agent` 后面，得到 `/remote/agent?sid=…`，
被中继当成第二条控制连接（还顶掉了原来那条）。修正为 `/remote/agent/session?sid=…`。

### 3. `busy` 标志粘住（最隐蔽）

`serveClient` 用了一个粘性 `bool busy` 表示"有会话进行中"。第一次会话成功后
没有清零，导致**之后每个连接都握手成功（HTTP 101）却立刻被关闭**——客户端表现为
"10 秒内没收到 connect.challenge"，而 relay 日志里连"client attached"都不打印
（检查发生在升级之后）。nginx access log 里表现为 `101` + `0` 字节。

修法：改成 `active int` 计数器，会话建立 +1、结束 -1，冲突判断用
`active > 0 || len(waiting) > 0`。

> 教训：用 access log 的响应字节数（101 + 0）区分"被应用层立刻关闭"和"根本没连上"，
> 比在客户端加超时日志快得多。

### 4. 端口被 P0 遗留的 ssh 转发占用

P0 的 `ssh -R 18791` 断线后，服务器上的 sshd 仍占着 18791，中继 bind 失败、
服务反复重启（systemd Restart=always）。用 `ss -lntp | grep 18791` 找到 pid 并 kill 后恢复。
**换常驻中继后这类问题不会再出现。**

## 已知限制

- **XFS 不支持 swapfile**（CentOS 7 的 3.10 内核），所以服务器没有 swap；
  改为 `MemoryLimit=128M` 限制中继自身，避免它成为 OOM 推手。
- systemd 219 不认识 `ProtectSystem=strict` / `ReadWritePaths`（会打印警告，被忽略）。
- 单设备：同一时刻只允许一个手机连接（第二个会 400/关闭）。
- 手机令牌 90 天有效，可通过 `fjk-remote devices` 查看。

## 运维命令

```bash
# 服务器
systemctl status fjk-remote
journalctl -u fjk-remote -f
/opt/fjk-remote/fjk-remote -config /opt/fjk-remote/config.json pair     # 生成配对码（10 分钟）
/opt/fjk-remote/fjk-remote -config /opt/fjk-remote/config.json devices  # 看已配设备

# PC
%APPDATA%\com.fjk.agent\bin\fjk-remote-agent.exe -config %APPDATA%\com.fjk.agent\remote-agent.json
```
