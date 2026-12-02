# P0：用 SSH 反向隧道先验证链路（30 分钟，0 安装）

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
