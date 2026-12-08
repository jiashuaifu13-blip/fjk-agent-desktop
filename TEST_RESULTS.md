# Sprint 1 验收记录

基线：ROUND_ACCEPTANCE-2026-12-08 / HEAD=44370e4。交付版本：v0.3.0。

实际执行环境：Linux / Node.js v24.22.3 / Git；使用上传源码作为基线。未连接用户本地 Windows 或真实网关。

```text
node tools/fjk-task-mcp/test-client.mjs
PASS: 98
FAIL: 0
ALL PASS
exit code: 0
```

原 41 个检查覆盖保留，新增 57 项。原工具数断言改为 8；原 MCP 崩溃测试改为验证独立 worker 完成；原启动测试经测试 helper 先批准再运行。没有生产自动批准选项。

已执行：全部 JS/MJS 的 node --check、全部 JSON 解析、交付文件 UTF-8 解码与无 BOM 检查。TS 源码仅交付，没有安装其宿主 SDK，也未宣称完成类型检查或真实构建。

新增验证：init 立即落盘；分块 stream-json 与无末尾换行；result 核对；init/result ID 不一致保留原绑定；预算/取消无 result 仍保留会话；--resume 参数；原 cwd/configDir；新 taskId/parentTaskId；重启后续跑；权限重置；批准前后 spawnCount；批准/运行时设备与摘要核对；时效与重放；已消费批准不重用；v1 查询与 SESSION_UNKNOWN；WORKSPACE_MISSING；SESSION_UNAVAILABLE 且不自动新开；显式恢复；清理保护与死 worker 状态恢复；跨实例竞争至多一次启动。

插件验证范围：真实执行 JS 注册函数和工具 execute 签名，但传入的是明确标记的宿主上下文替身；批准/拒绝执行磁盘状态机，可选 run 启动独立协调器和假 CLI。没有声称真实 tools.invoke 已成功。

仍待本机验收：

- 纯 JS drop-in 的发现/启用和入口键去重。
- TS defineToolPlugin/typebox 的宿主模块解析及 build 流程。
- 真实 tools.invoke 的加载、批准、拒绝和直启。
- 宿主可信调用来源、设备字段是否存在；默认路径/值是待适配契约，缺失会拒绝批准。
- 普通 Agent 回合不能调用批准，以及另一设备被拒绝。
- Windows detached worker 在网关重启/Job 清理时的存活、预算、超时与进程树取消。
- 真实 CLI 的 v0.3.0 集成：本次不重复用户已经完成的付费实测。

未改：OpenClaw Core、中继协议、Android/桌面 UI、Tauri 命令、模型、用户凭据、用户本地仓库 HEAD；未构建桌面/Android，也未提交。
## Windows 本机复验（2026-12-08，本地助手）

- 环境：Windows / Node v26.13.1 / OpenClaw 2026.11.6。
- node --check 四个入口：PASS。
- node tools/fjk-task-mcp/test-client.mjs：**PASS 98 / FAIL 0 / exit 0**。
- 插件采用**纯 JS** 路线（TS 未启用）。
  - 仅放入 ~/.openclaw/extensions/fjk-approval 时 plugins list 不可见；在 openclaw.json 增加 plugins.entries.fjk-approval 与 plugins.allow 后，网关热重载日志出现 "Plugin replacement applied: fjk-approval"，plugins list 显示 enabled（trust=record-missing）。
  - 宿主适配（实测字段，非交付假设）：宿主不提供 invocationSource / requesterDeviceId；可信字段是 context.runId（Agent 回合存在、直接 RPC 不存在）与 context.approvalReviewerDeviceIds（来自签名 connect.device，gateway: tools.invoke → approvalReviewerDeviceId → [ids]）。已据此改写 trustedDevice()，仍 fail-closed。
  - tools.invoke（WS）三个工具均可达；无设备身份时统一返回 AUTH_CONTEXT_UNAVAILABLE (count=0)。
  - **Agent 回合直接调用 fjk_task_approve → AUTH_CONTEXT_UNAVAILABLE（runId present）**，已实测。
- MCP v0.3.0 生命周期冒烟（假 CLI，不花钱）：task_start=awaiting_approval / spawn 0 → task_run=APPROVAL_REQUIRED / spawn 0 → store 批准 → task_run running → 重放不增加 → completed exit 0，spawn 总数 1。
- 未通过/阻塞：Android 未实现签名 connect.device，手机无法提供宿主认证设备身份，真实手机批准必然失败；故**手机批准链路本轮未通过**。Windows 下 worker 跨网关重启存活、真实 CLI 的 --resume 集成、HTTP /tools/invoke 路径均未验证。
补充：插件 `trustedDevice()` 按实测字段改写后，测试里 5 项宿主契约替身（他设备拒绝、参数冒充、批准、run、deny）原先按交付假设的 `invocationSource`/`requesterDeviceId` 构造，已同步改为实测契约（无 `runId` + `approvalReviewerDeviceIds`）；断言语义未变、未删除检查。改后 98 项仍全 PASS。
注：仓库内 `SHA256SUMS.txt` 是**交付时**的原始摘要；本轮对 `dist/index.js`（宿主适配）、`server.mjs`、`test-client.mjs` 的改动会使对应行不再匹配，属预期。