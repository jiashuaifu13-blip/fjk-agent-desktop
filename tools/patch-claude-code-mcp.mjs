#!/usr/bin/env node
/**
 * 给 @steipete/claude-code-mcp 打补丁：把硬编码的 `--dangerously-skip-permissions`
 * 换成可配置的 `--permission-mode`（默认 plan）。
 *
 * 背景（2026-12-06 实测）：
 *   该包 dist/server.js 里写死 ['--dangerously-skip-permissions', '-p', prompt]，
 *   而工具 inputSchema 只有 prompt/workFolder，没有 permissionMode，
 *   所以 OpenClaw 侧 AGENTS.md 的「默认 plan、禁 bypass」在工具层根本无法执行。
 *   补丁后由 MCP 进程环境变量 CLAUDE_PERMISSION_MODE 决定（缺省 plan）。
 *
 * 用法：
 *   node tools/patch-claude-code-mcp.mjs            # 应用到默认安装位置
 *   node tools/patch-claude-code-mcp.mjs --check    # 只检查是否已打过补丁
 *   node tools/patch-claude-code-mcp.mjs --server <path/to/server.js>
 *
 * 注意：npm 升级 / 重装 @steipete/claude-code-mcp 会覆盖 dist/server.js，需要重跑本脚本。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const OLD = "const claudeProcessArgs = ['--dangerously-skip-permissions', '-p', prompt];"
const NEW = [
  "const permissionMode = process.env.CLAUDE_PERMISSION_MODE || 'plan';",
  "                const claudeProcessArgs = ['--permission-mode', permissionMode, '-p', prompt];",
].join('\n')

function defaultServerPath() {
  const base = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
  return path.join(base, 'npm', 'node_modules', '@steipete', 'claude-code-mcp', 'dist', 'server.js')
}

function parseArgs(argv) {
  const out = { check: false, server: null }
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--check') out.check = true
    else if (argv[i] === '--server') {
      out.server = argv[i + 1]
      i += 1
    }
  }
  return out
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const server = args.server ?? defaultServerPath()

  if (!fs.existsSync(server)) {
    console.error(`找不到 server.js：${server}`)
    process.exit(2)
  }

  const text = fs.readFileSync(server, 'utf8')
  const hasOld = text.includes(OLD)
  const hasNew = text.includes("'--permission-mode', permissionMode")

  if (hasNew && !hasOld) {
    console.log(`已打过补丁：${server}`)
    return
  }
  if (!hasOld) {
    console.error('锚点不匹配：源码可能已升级或结构变化，请人工核对后再处理')
    process.exit(3)
  }
  if (args.check) {
    console.log(`未打补丁：${server}`)
    process.exit(1)
  }

  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
  const backup = `${server}.bak-patch-${stamp}`
  fs.copyFileSync(server, backup)

  fs.writeFileSync(server, text.replace(OLD, NEW), 'utf8')

  try {
    execFileSync(process.execPath, ['--check', server], { stdio: 'pipe' })
  } catch (error) {
    fs.copyFileSync(backup, server)
    console.error(`补丁后语法检查失败，已回滚：${error.message}`)
    process.exit(4)
  }

  console.log(`已打补丁：${server}`)
  console.log(`备份：${backup}`)
  console.log('生效方式：让 MCP 进程拿到 CLAUDE_PERMISSION_MODE（plan/manual/auto/acceptEdits/bypassPermissions），')
  console.log('          再触发一次 openclaw 配置热重载，使 MCP server 重启。')
}

main()
