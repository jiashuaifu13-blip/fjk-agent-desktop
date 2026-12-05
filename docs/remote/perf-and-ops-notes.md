# 性能与运维笔记（2026-12-03）

本文记录手机远控上线当天做的一组实测与踩坑，供后续优化与排障直接引用。

## 一、结论速查

| 结论 | 证据 |
|---|---|
| 中继不是瓶颈 | 直连 p50 43/p99 144 ms；经公网中继 p50 288/p99 778 ms；只影响首字，流式不受影响 |
| 十几秒卡顿的元凶：**空闲卸载** | 空闲 6 分 50 秒后 `bundle-tools` = **5108 ms**；改成 60 分钟 TTL 后，同样空闲 7 分 20 秒 = **9 ms** |
| 稳态每轮约 4.6 秒 | `preparation` 4552 ms：`actor` 1490、`session-runtime` 1708、`system-prompt` 1595、`ensure_skill_snapshot` 1051、`bundle-tools` 9 |
| 网关冷启动 33–50 秒 | `ready total=34269.9ms`；期间会话建立不了 |
| 中继连接计数会泄漏 | 会话异常结束后 `active` 不清零，之后新客户端一律被拒（见第五节） |

## 二、修复：`mcp.sessionIdleTtlMs`

`~/.openclaw/openclaw.json`：

```json
"mcp": { "sessionIdleTtlMs": 3600000 }   // 原 300000（5 分钟）
```

- 5 分钟内没有对话，MCP 会话被回收；下一条消息要重新拉起并重建工具包，付 5–17 秒。
- 热重载即可生效（`config hot reload applied (mcp.sessionIdleTtlMs)`），**不需要重启网关**。
- 回退：把值改回 `300000`。

## 三、怎么读网关日志里的一次发送

每条用户消息在日志里通常产生**两条** `slow chat send`：

1. `stage=request`：受理/鉴权（`ack` 段），常见 1.5–7.8 秒
2. `stage=startup`：真正执行（`preparation` + `run_agent_turn`）

**用户感知的等待 ≈ 两条之和**。只看其中一条会误判。

关键字段：

| 字段 | 含义 |
|---|---|
| `preparation` | 本轮准备总耗时（模型开口前） |
| `detail.attempt.bundle-tools` | 工具包构建；有空闲卸载时会暴涨到 5–17 秒 |
| `detail.attempt.system-prompt` | 人格卡 + 记忆 + 规则注入的拼装 |
| `detail.reply.ensure_skill_snapshot` | 技能快照 |
| `detail.attempt.actor` / `session-runtime` | 身份解析 / 会话运行时 |
| `detail.reply.run_agent_turn` | 模型推理 + 工具执行 |

## 四、运维铁律（血泪）

1. **不要随意重启网关**：冷启动 33–50 秒，期间桌面端与手机都连不上，且两端都不会自动恢复。
2. **不要从受限沙箱里启动网关或桌面端**：会继承限制，表现为
   `cannot start "pwsh": spawn EPERM` 或 `EPERM mkdir '<乱码路径>'`。
   要么让用户自己双击启动，要么用 WMI（父进程 WmiPrvSE）启动。
3. **改 `openclaw.json` 必须按 UTF-8 读写**：

   ```powershell
   $t = [IO.File]::ReadAllText($path, [Text.UTF8Encoding]::new($false))
   # …替换…
   [IO.File]::WriteAllText($path, $t, [Text.UTF8Encoding]::new($false))
   ```

   用 `Get-Content -Raw` + `Set-Content` 会把中文路径写成乱码（`C:\Users\娴犳ê顔…`），
   网关随后 `mkdir` 失败、每条消息 80 ms 内报 EPERM。改完必须校验：

   ```powershell
   [regex]::Match([IO.File]::ReadAllText($cfg), '"command"\s*:\s*"([^"]*)"').Groups[1].Value
   ```

4. **一次只改一个配置项**，改前 `Copy-Item` 备份，改后确认日志出现 `config hot reload applied`。

## 五、待修：中继的 `active` 泄漏

`remote/cmd/relay` 用 `active int` 表示"是否有手机会话"。会话异常结束（客户端半开、
agent 侧先断）时计数没有回落，导致之后**所有新连接都被当成第二台设备拒绝**，
手机表现为"配对码失效 / 连不上"。

临时手段：`systemctl restart fjk-remote`（2 秒，不影响网关）。

正确修法：新客户端连接时**顶替**旧客户端（关闭旧的、接管会话），而不是直接拒绝；
并给读写加超时/心跳，让半开连接能自行收敛。

## 六、仍然存在的限制

- `sessions.messages.subscribe includeApprovals` 需要「已配对设备」，operator 连接被拒
  （`INVALID_REQUEST`）。当前降级订阅：聊天可用、审批不可用。做审批必须接 device 配对。
- 网关内存占用偏高：RSS ≈ 1.6 GB、21 个 worker，属 OpenClaw 自身特性。

## 七、下一步可选优化（按性价比）

| 优先级 | 项 | 预期收益 |
|---|---|---|
| ~~P1~~ | ~~修中继 `active` 泄漏~~ | ✅ 已在 `d5535d6` 完成（单会话所有权 + 存活检测） |
| P2 | 精简 `system-prompt`（人格卡/记忆注入量） | 每轮省 0.5–1.5 s |
| P3 | 减少技能数量或按需加载 | 每轮省 0.5–1 s |
| P4 | 中继连接预热（App 启动即连） | 首字省 0.3–0.5 s |
| P5 | 接 device 配对，开放审批 | 功能补齐 |

## 八、TTFT 实测（2026-12-03，34 条真机样本）

采集方式：Android 端埋点，`adb logcat -s FJK_PERF`，标签 `FJK_PERF`，JSON 字段
`enqueueMs / ackMs / ttftMs / uiFirstMs / batchMs / totalMs / outcome`。

样本：34 条，全部 `outcome=completed`，其中 3 条 TTFT ≥ 10 s 视为异常单独列出。

| 指标 | 全部 34 条 | 剔除 3 条异常后 31 条 |
|---|---|---|
| **ACK**（网关受理） | p50 236 / p90 249 / max 1792 ms | p50 235 / p90 249 / p99 1692 ms |
| **TTFT**（首字） | p50 1738 / p90 6254 / max 149662 ms | **p50 1735 / p90 2625 / p99 6254 ms** |
| **total** | p50 1934 / p90 7225 / max 150078 ms | p50 1906 / p90 3723 / p99 7225 ms |

TTFT 分布（31 条正常样本）：<1 s 0 条、1–2 s 约 20 条、2–3 s 约 8 条、3–10 s 1 条。

### 三条异常样本的归因

| TTFT | 归因 | 证据 |
|---|---|---|
| 18489 ms | App 冷启动后第一条 | `preparation=15700ms`，其中 `bundle-tools=8033ms` |
| 21602 ms | 空闲后重建 + provider 慢 | `bundle-tools` 处于重建区间 |
| 149662 ms | **模型 provider 卡顿** | 那 2.5 分钟网关日志几乎为空（22:31 整分钟仅 1 条），随后一次性回补 |

### 结论

1. **我们的链路不是瓶颈**：ACK p90 249 ms，中继与客户端协议层开销稳定。
2. **正常对话 TTFT p50 1.74 s / p90 2.63 s**，与主流 Agent 网页版（1–2 s）基本持平。
3. 长尾来源有两类：**空闲后工具包重建**（已用 `sessionIdleTtlMs=60min` 缓解）与
   **上游模型 provider 卡顿**（客户端无法解决，只能超时兜底）。
4. `uiFirstMs` 与 `ttftMs` 差值仅 1–10 ms，说明 P1 的 60 ms 合并窗口没有增加可观延迟。

> 说明：`uiFirstMs` 测的是 UI 状态发布时间，不是屏幕实际绘制；真实首帧还要加上一帧的合成时间（约 16 ms）。