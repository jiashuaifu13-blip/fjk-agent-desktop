#!/usr/bin/env node
/**
 * FJK Task MCP —— 给「项目 Agent 调本地 Claude Code」加一层异步任务语义。
 *
 * 为什么要有它：
 *   @steipete/claude-code-mcp 是「一次同步调用、跑完才返回」，一个 15 分钟的活会卡住整个会话，
 *   且没有 task id / status / cancel。本 server 把同一件事拆成：
 *     task_start  → 立刻返回 taskId（子进程在后台跑）
 *     task_status → 看状态、耗时、输出尾巴
 *     task_cancel → 杀进程树
 *
 * 实现约束（与项目一致）：
 *   - 零第三方依赖，手写 JSON-RPC over stdio（每行一个 JSON）。
 *   - 单并发：已有 running 任务时 task_start 直接报 TASK_BUSY，不排队。
 *   - 超时：默认 900s，到点走 cancel（杀进程树），状态记 failed(timeout)。
 *   - 日志：每个任务 $FJK_TASK_LOG_DIR/<id>.log（默认 %APPDATA%\com.fjk.agent\tasks）。
 *   - workFolder 必须是绝对路径且存在，且（若配置了）落在 FJK_TASK_ALLOWED_ROOTS 内。
 *
 * 环境变量：
 *   FJK_TASK_CMD                  CLI 路径（缺省 CLAUDE_CLI_NAME 或 npm 全局 claude.exe）
 *   FJK_TASK_ARGS_JSON            （测试用）参数模板 JSON 数组，用 "{{prompt}}" 占位
 *   FJK_TASK_TIMEOUT_SECONDS      默认超时，缺省 900
 *   FJK_TASK_MAX_TIMEOUT_SECONDS  单次允许的最大超时，缺省 3600
 *   FJK_TASK_LOG_DIR              任务日志目录
 *   FJK_TASK_ALLOWED_ROOTS        允许的 workFolder 前缀，分号分隔；为空则不限制
 *   FJK_TASK_PERMISSION_MODE      缺省 plan（plan/manual/auto/acceptEdits/bypassPermissions）
 */

import { spawn, execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import crypto from 'node:crypto'

const SERVER_NAME = 'fjk-task'
const SERVER_VERSION = '0.1.0'

const APP_DATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
const LOG_DIR = process.env.FJK_TASK_LOG_DIR || path.join(APP_DATA, 'com.fjk.agent', 'tasks')
const DEFAULT_TIMEOUT = Number(process.env.FJK_TASK_TIMEOUT_SECONDS || '900')
const MAX_TIMEOUT = Number(process.env.FJK_TASK_MAX_TIMEOUT_SECONDS || '3600')
const DEFAULT_MODE = process.env.FJK_TASK_PERMISSION_MODE || 'plan'
const ALLOWED_ROOTS = (process.env.FJK_TASK_ALLOWED_ROOTS || '')
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean)

const CLi_PATH =
  process.env.FJK_TASK_CMD ||
  process.env.CLAUDE_CLI_NAME ||
  path.join(APP_DATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')

const ARGS_TEMPLATE = process.env.FJK_TASK_ARGS_JSON
  ? JSON.parse(process.env.FJK_TASK_ARGS_JSON)
  : null

const TAIL_LIMIT = 8000
const tasks = new Map()
let activeTaskId = null

function log(...args) {
  console.error('[fjk-task]', ...args)
}

function ensureLogDir() {
  fs.mkdirSync(LOG_DIR, { recursive: true })
}

function nowIso() {
  return new Date().toISOString()
}

function taskView(task) {
  return {
    taskId: task.id,
    status: task.status,
    permissionMode: task.permissionMode,
    workFolder: task.workFolder,
    startedAt: task.startedAt,
    endedAt: task.endedAt,
    elapsedMs: (task.endedAt ? task.endedAtMs : Date.now()) - task.startedAtMs,
    timeoutSeconds: task.timeoutSeconds,
    exitCode: task.exitCode,
    signal: task.signal,
    reason: task.reason ?? null,
    bytesOut: task.bytesOut,
    bytesErr: task.bytesErr,
    logFile: task.logFile,
    tail: task.tail,
  }
}

function appendLog(task, stream, chunk) {
  const text = chunk.toString('utf8')
  if (stream === 'stdout') task.bytesOut += Buffer.byteLength(text)
  else task.bytesErr += Buffer.byteLength(text)
  task.tail = (task.tail + text).slice(-TAIL_LIMIT)
  try {
    fs.appendFileSync(task.logFile, text)
  } catch (error) {
    log('append log failed:', error.message)
  }
}

function killTree(task, reason) {
  const child = task.child
  task.reason = task.reason ?? reason
  if (!child || child.killed || task.status !== 'running') return
  try {
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], () => {})
    } else {
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        child.kill('SIGKILL')
      }
    }
  } catch (error) {
    log('kill failed:', error.message)
  }
}

function finish(task, code, signal) {
  if (task.status !== 'running') return
  task.status = code === 0 ? 'completed' : 'failed'
  task.exitCode = code
  task.signal = signal ?? null
  task.endedAt = nowIso()
  task.endedAtMs = Date.now()
  if (task.timer) clearTimeout(task.timer)
  if (activeTaskId === task.id) activeTaskId = null
  log(`task ${task.id} ${task.status} code=${code}`)
}

function startTask(args) {
  const prompt = typeof args?.prompt === 'string' ? args.prompt.trim() : ''
  if (!prompt) throw new Error('prompt is required')

  const workFolder = typeof args?.workFolder === 'string' ? args.workFolder.trim() : ''
  if (!workFolder) throw new Error('workFolder is required')
  const resolved = path.resolve(workFolder)
  if (!path.isAbsolute(resolved)) throw new Error('workFolder must be absolute')
  if (!fs.existsSync(resolved)) throw new Error(`workFolder does not exist: ${resolved}`)
  if (ALLOWED_ROOTS.length > 0) {
    const normalized = resolved.toLowerCase()
    const ok = ALLOWED_ROOTS.some((root) =>
      normalized.startsWith(path.resolve(root).toLowerCase()),
    )
    if (!ok) throw new Error(`workFolder outside allowed roots: ${resolved}`)
  }

  const mode = typeof args?.permissionMode === 'string' && args.permissionMode.trim()
    ? args.permissionMode.trim()
    : DEFAULT_MODE
  if (!['plan', 'manual', 'auto', 'acceptEdits', 'bypassPermissions'].includes(mode)) {
    throw new Error(`invalid permissionMode: ${mode}`)
  }

  const requested = Number(args?.timeoutSeconds ?? DEFAULT_TIMEOUT)
  const timeoutSeconds = Number.isFinite(requested) && requested > 0
    ? Math.min(Math.round(requested), MAX_TIMEOUT)
    : DEFAULT_TIMEOUT

  if (activeTaskId) {
    throw Object.assign(new Error('TASK_BUSY: another task is running'), { code: 'TASK_BUSY' })
  }

  ensureLogDir()
  const id = `task_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`
  const logFile = path.join(LOG_DIR, `${id}.log`)

  const cliArgs = ARGS_TEMPLATE
    ? ARGS_TEMPLATE.map((part) => (part === '{{prompt}}' ? prompt : part))
    : ['--permission-mode', mode, '-p', prompt]

  fs.writeFileSync(
    logFile,
    `# task ${id}\n# started ${nowIso()}\n# cwd ${resolved}\n# mode ${mode}\n# timeout ${timeoutSeconds}s\n# cli ${CLi_PATH}\n# prompt:\n${prompt}\n# ---- output ----\n`,
  )

  const task = {
    id,
    status: 'running',
    permissionMode: mode,
    workFolder: resolved,
    startedAt: nowIso(),
    startedAtMs: Date.now(),
    endedAt: null,
    endedAtMs: 0,
    timeoutSeconds,
    exitCode: null,
    signal: null,
    reason: null,
    bytesOut: 0,
    bytesErr: 0,
    tail: '',
    logFile,
    child: null,
    timer: null,
  }

  const child = spawn(CLi_PATH, cliArgs, {
    cwd: resolved,
    shell: false,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  task.child = child

  child.stdout.on('data', (chunk) => appendLog(task, 'stdout', chunk))
  child.stderr.on('data', (chunk) => appendLog(task, 'stderr', chunk))
  child.on('error', (error) => {
    appendLog(task, 'stderr', `\n[spawn error] ${error.message}\n`)
    task.reason = `spawn_error: ${error.message}`
    finish(task, -1, null)
  })
  child.on('close', (code, signal) => {
    const wasRunning = task.status === 'running'
    finish(task, code, signal)
    if (wasRunning && task.reason === 'timeout') task.reason = 'timeout'
  })

  task.timer = setTimeout(() => {
    if (task.status !== 'running') return
    task.reason = 'timeout'
    killTree(task, 'timeout')
  }, timeoutSeconds * 1000)

  tasks.set(id, task)
  activeTaskId = id

  if (tasks.size > 50) {
    for (const [key, value] of tasks) {
      if (value.status !== 'running' && tasks.size > 50) tasks.delete(key)
      else break
    }
  }

  log(`task ${id} started pid=${child.pid} mode=${mode}`)
  return taskView(task)
}

function getTask(taskId) {
  const task = tasks.get(taskId)
  if (!task) throw new Error(`unknown taskId: ${taskId}`)
  return task
}

function statusTask(args) {
  const taskId = typeof args?.taskId === 'string' ? args.taskId : ''
  if (!taskId) throw new Error('taskId is required')
  return taskView(getTask(taskId))
}

function cancelTask(args) {
  const taskId = typeof args?.taskId === 'string' ? args.taskId : ''
  if (!taskId) throw new Error('taskId is required')
  const task = getTask(taskId)
  if (task.status === 'running') {
    task.reason = 'cancelled'
    killTree(task, 'cancelled')
  }
  return taskView(task)
}

function listTasks() {
  const items = [...tasks.values()].map((task) => ({
    taskId: task.id,
    status: task.status,
    startedAt: task.startedAt,
    elapsedMs: (task.endedAt ? task.endedAtMs : Date.now()) - task.startedAtMs,
    workFolder: task.workFolder,
    reason: task.reason ?? null,
  }))
  return { count: items.length, tasks: items, activeTaskId }
}

const TOOLS = [
  {
    name: 'task_start',
    description:
      'Start a background Claude Code task and return immediately with a taskId. Use when the job may take minutes. Then poll task_status. One task at a time.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'The full natural-language instruction for the worker.' },
        workFolder: {
          type: 'string',
          description: 'Absolute working directory for the worker; must exist and be inside allowed roots.',
        },
        permissionMode: {
          type: 'string',
          enum: ['plan', 'manual', 'auto', 'acceptEdits', 'bypassPermissions'],
          description: 'Permission mode; defaults to plan (read-only).',
        },
        timeoutSeconds: { type: 'number', description: 'Hard timeout; killed when exceeded. Default 900.' },
      },
      required: ['prompt', 'workFolder'],
    },
  },
  {
    name: 'task_status',
    description: 'Get status, elapsed time, exit code and the tail of output for a task.',
    inputSchema: {
      type: 'object',
      properties: { taskId: { type: 'string' } },
      required: ['taskId'],
    },
  },
  {
    name: 'task_cancel',
    description: 'Cancel a running task (kills the whole process tree).',
    inputSchema: {
      type: 'object',
      properties: { taskId: { type: 'string' } },
      required: ['taskId'],
    },
  },
  {
    name: 'task_list',
    description: 'List known tasks in this MCP process (memory only).',
    inputSchema: { type: 'object', properties: {} },
  },
]

function ok(id, result) {
  send({ jsonrpc: '2.0', id, result })
}

function fail(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } })
}

function send(message) {
  process.stdout.write(JSON.stringify(message) + '\n')
}

function handleToolCall(id, params) {
  const name = params?.name
  const args = params?.arguments ?? {}
  try {
    let payload
    if (name === 'task_start') payload = startTask(args)
    else if (name === 'task_status') payload = statusTask(args)
    else if (name === 'task_cancel') payload = cancelTask(args)
    else if (name === 'task_list') payload = listTasks()
    else throw new Error(`unknown tool: ${name}`)

    ok(id, { content: [{ type: 'text', text: JSON.stringify(payload) }], isError: false })
  } catch (error) {
    ok(id, {
      content: [{ type: 'text', text: JSON.stringify({ error: error.message, code: error.code ?? 'ERROR' }) }],
      isError: true,
    })
  }
}

function handle(message) {
  const { id, method, params } = message
  if (method === 'initialize') {
    ok(id, {
      protocolVersion: params?.protocolVersion ?? '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
    })
    return
  }
  if (method === 'notifications/initialized') return
  if (method === 'ping') {
    ok(id, {})
    return
  }
  if (method === 'tools/list') {
    ok(id, { tools: TOOLS })
    return
  }
  if (method === 'tools/call') {
    handleToolCall(id, params)
    return
  }
  if (id !== undefined) fail(id, -32601, `method not found: ${method}`)
}

const rl = readline.createInterface({ input: process.stdin })
rl.on('line', (line) => {
  const text = line.trim()
  if (!text) return
  let message
  try {
    message = JSON.parse(text)
  } catch {
    log('bad json line')
    return
  }
  handle(message)
})

function shutdown() {
  for (const task of tasks.values()) {
    if (task.status === 'running') killTree(task, 'server_shutdown')
  }
  process.exit(0)
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
process.stdin.on('end', shutdown)

log(`ready cli=${CLi_PATH} mode=${DEFAULT_MODE} logDir=${LOG_DIR}`)
