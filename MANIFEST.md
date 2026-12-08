# FJK Agent Desktop — Sprint 1 / v0.3.0

基线：ROUND_ACCEPTANCE-2026-12-08 / HEAD=44370e4。完整文件覆盖，UTF-8 无 BOM。先落地共享模块，再覆盖 MCP；插件 JS 优先，TS 备用不同时启用。测试通过后再启用插件，真实宿主认证上下文未验证时保持拒绝批准。

| 仓库路径 | 动作 | 作用 | 落地顺序 |
| --- | --- | --- | --- |
| extensions/fjk-approval/dist/task-store.mjs | 新增 | MCP 与插件共享的 v2 磁盘契约、摘要、互斥锁及一次性批准消费 | 1 |
| tools/fjk-task-mcp/server.mjs | 完整替换 | v0.3.0；续跑、准备/批准/启动状态机、独立 worker、跨实例状态与清理保护 | 2 |
| tools/fjk-task-mcp/test-client.mjs | 完整替换 | 原 41 项覆盖迁移；新增会话、授权、并发与插件契约测试 | 3 |
| extensions/fjk-approval/dist/index.js | 新增 | 零依赖 JS 插件，固定 approve/deny/run 工具，宿主来源和设备检查 | 4 |
| extensions/fjk-approval/package.json | 新增 | 优先 JS 入口；含 runtimeExtensions 与 extensions 兼容声明 | 5 |
| extensions/fjk-approval/openclaw.plugin.json | 新增 | 插件元数据、固定工具清单及配置 schema | 6 |
| extensions/fjk-approval/ts/index.ts | 新增 | defineToolPlugin + 宿主 typebox 的备用入口，共用磁盘协议 | 7，仅 JS 路线不通且宿主支持时启用 |
| extensions/fjk-approval/package.typescript.json | 新增 | TS 备用 package；切换时替代 package.json，不与 JS 并行启用 | 8，仅备用 |
| extensions/fjk-approval/README.md | 新增 | 安装/启用、认证适配、威胁模型、API、故障恢复和本地验收说明 | 9 |
| TEST_RESULTS.md | 新增 | 实际执行结果、41 项迁移说明与未验证项 | 10 |
| SHA256SUMS.txt | 新增 | 除本文件外的交付文件 SHA-256 摘要 | 11 |
| MANIFEST.md | 新增 | 本清单及落地顺序 | 12 |

外部部署位置：将仓库 `extensions/fjk-approval` 内容复制到 `C:\Users\付家康\.openclaw\extensions\fjk-approval\`。手工合并 openclaw.json 中 MCP 的 FJK_APPROVAL_DEVICE_ID 与插件配置，保留现有其他配置，不覆盖整份用户配置。

不包含：桌面/Android UI、Tauri 命令、中继协议修改、Core 修改、模型切换、真实 CLI 付费实验、提交或对 HEAD 的更改。
