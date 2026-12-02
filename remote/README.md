# remote/ — 手机远程操控的传输层

两个 Go 程序，零第三方依赖（只用标准库），因为要跑在 CentOS 7.6 这种已 EOL、
包管理基本不可用的机器上。

| 目录 | 作用 |
|---|---|
| `internal/ws/` | 极简 WebSocket 实现（服务端 Hijack 升级 + 客户端手写握手 + 帧编解码） |
| `cmd/relay/` | 部署在 VPS 上的中继：PC 连 `/remote/agent`，手机连 `/remote/client` |
| `cmd/agent/` | 跑在 PC 上的出站连接器：连中继 + 连本机 Gateway，双向透传 |

## 构建

```powershell
# 本机（Windows）
$env:Path = "C:\Program Files\Go\bin;$env:Path"
$env:GOCACHE = 'D:\pet-desp\.tmp\go-cache'   # 沙箱内必须有可写缓存目录
cd remote
go vet ./...
go build -o ..\.tmp\fjk-remote-agent.exe ./cmd/agent
```

服务器上编译（不需要网络，Go 1.20.14 已在 `/usr/local/go/bin/go`）：

```bash
cd /tmp/fjk-src/remote
PATH=/usr/local/go/bin:$PATH GOCACHE=/tmp/gocache GOPATH=/tmp/gopath go build -o /tmp/fjk-remote ./cmd/relay
```

## 中继命令

```bash
fjk-remote -config config.json serve     # 前台运行（systemd 用这个）
fjk-remote -config config.json pair      # 打印 10 分钟有效的配对码
fjk-remote -config config.json token     # 直接签发一个设备令牌（自测用）
fjk-remote -config config.json devices   # 列出已配设备
```

## Agent 命令

```bash
fjk-remote-agent -config agent.json            # 常驻，断线指数退避重连
fjk-remote-agent -config agent.json -once      # 只连一次，排障用
fjk-remote-agent -gen-key                      # 生成一个 agentKey
```
