# P0：用 SSH 反向隧道先验证链路（30 分钟，0 安装）

> **2026-12-02 执行结果：已打通。** 端到端实测（公网 `wss://fjksp.cn/remote` → Nginx → 隧道 → 本机 Gateway）：
> `connect` **257 ms**、`sessions.list` **172 ms**、`status` **232 ms**、`models.list` **169 ms**。
> 实施中遇到的两个坑已记在文末「实施记录」。

目标：证明「手机 → fjksp.cn → 电脑 Gateway」这条链路能通、延迟可接受，
且**不影响现有博客**、可随时完整回滚。

不装任何新软件：只用服务器上已有的 `sshd` + `Nginx`。

## 结构

```
手机 / 探针 ──wss://fjksp.cn/remote──► Nginx ──► 127.0.0.1:18790
                                                    ▲ ssh -R
                                       电脑 127.0.0.1:18789（Gateway）
```

`sshd` 默认 `GatewayPorts no`，所以 `-R` 绑定只监听服务器的 `127.0.0.1`，
**不会直接暴露到公网**——这一点正好符合需要。

## 步骤

### 1. 电脑上开隧道（保持这个窗口）

```powershell
ssh -N -v -R 18790:127.0.0.1:18789 fjkadmin@fjksp.cn
```

- `-N` 不执行命令，只转发
- 日志里应能看到 `remote forward success for: listen 18790, connect 127.0.0.1:18789`

### 2. 服务器上确认端口出现

```bash
ss -lntp | grep 18790
# 期望：127.0.0.1:18790 LISTEN
```

### 3. 服务器上加 Nginx 反代（新增，不改现有 location）

在 `fjksp.cn` 对应的 `server {}` 里加：

```nginx
# FJK 远程通道（P0 临时验证）
location /remote {
    proxy_pass http://127.0.0.1:18790/;   # 末尾的 / 会去掉 /remote 前缀
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
    proxy_buffering off;
}
```

然后：

```bash
sudo nginx -t && sudo nginx -s reload
```

### 4. 验证（电脑上，或手机热点共享给笔记本）

```powershell
node tools/remote-probe.mjs --url wss://fjksp.cn/remote
```

期望输出：

```
✓ 收到握手挑战 {...}
✓ connect 成功，用时 XX ms
sessions.list   ✓ XX ms
status          ✓ XX ms
models.list     ✓ XX ms
```

**判定标准**：

- `connect` 在 500 ms 内 → 可以接受
- 三个 RPC 全部 ✓ → 链路可用
- 若 `connect` 超时 → 先看 `ssh -v` 是否仍连着（睡眠/网络切换会断）

### 5. 顺便确认 Origin 行为

```powershell
node tools/remote-probe.mjs --url wss://fjksp.cn/remote --origin https://fjksp.cn
```

预期：`connect 失败：CONTROL_UI_ORIGIN_NOT_ALLOWED`。
这条是给 P2 用的——如果做 WebView 客户端，就要先在 `openclaw.json` 里设
`gateway.publicOrigin = "https://fjksp.cn"`。原生客户端不需要。

## 回滚（任选，均不影响博客）

1. 注释掉 Nginx 里那段 `location /remote`，`sudo nginx -t && sudo nginx -s reload`
2. 电脑上 `Ctrl+C` 结束 ssh

现有博客的 `location /` 与 `/api/` 完全没有改动。

## 已知限制（P0 就是临时方案）

- `ssh -R` 断线即失效，电脑休眠/切换网络都要重连 → P1 换成常驻中继。
- 没有额外鉴权层，安全性依赖 Gateway 自身的 token + 设备配对。
- 手机端到服务器走公网 HTTPS，服务器到电脑走 SSH 加密。

## 安全注意

- 不要把 18790 绑到 `0.0.0.0`（`GatewayPorts yes`）；当前默认只绑 127.0.0.1。
- token 不要写进 URL 或日志；`tools/remote-probe.mjs` 只打印长度不打印内容。
- 验证完记得回滚，别把临时通道长期留着。

## 实施记录（2026-12-02）

### 实际用了 18791，不是 18790

第一次 `ssh -R 18790` 建好并验证通过后，隧道因网络切换断开，但**服务器上 `sshd` 仍占着 18790**
（`netstat` 能看到 `127.0.0.1:18790 LISTEN`，实际已无客户端），再开隧道就报
`remote port forwarding failed for listen port 18790`。

处理：把 Nginx 上游改成 **18791**（`sed` 一行 + `nginx -t` + `reload`），隧道也改用 18791。

> 教训：`ssh -R` 断线后端口可能残留，换端口比重启 sshd 更省事；P1 的常驻中继要做端口探测与自动换端口。

### 出口 IP 变了，带 `from=` 的部署密钥会失效

部署密钥最初加了 `from="221.193.0.16"`。当天宽带出口变成 `221.195.29.100`，密钥立刻被拒
（服务端连 `Server accepts key` 都不再返回）。已把 `from=` 去掉，保留
`no-pty,no-agent-forwarding,no-x11-forwarding`。

> 教训：家宽 IP 会漂，用 `from=` 锁 IP 会把自己锁在门外；要限制就限制命令，不要限制 IP。

### 服务器上的实际改动

| 对象 | 改动 | 还原 |
|---|---|---|
| `/etc/nginx/nginx.conf` | 在 `server_name fjksp.cn` 的 443 块内插入 `location /remote` → `127.0.0.1:18791` | 备份 `/etc/nginx/nginx.conf.bak-fjk-remote-<时间戳>` / `.bak-portfix-<时间戳>` |
| `~/.ssh/authorized_keys` | 追加 `fjk-deploy` 公钥（无 `from=`，含 `no-pty` 等） | 删掉含 `fjk-deploy` 的那一行 |
| 本机 | `D:\pet-desp\.tmp\deploy_key`（gitignored） | 删除该文件并在服务器删对应行 |

### 复现命令

```powershell
# 1. 建隧道（保持窗口）
ssh -N -R 18791:127.0.0.1:18789 -i D:\pet-desp\.tmp\deploy_key `
    -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes `
    -o ServerAliveInterval=20 -o ExitOnForwardFailure=yes fjkadmin@fjksp.cn

# 2. 验证
node tools/remote-probe.mjs --url wss://fjksp.cn/remote
```

