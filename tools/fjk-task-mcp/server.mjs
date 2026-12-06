#!/usr/bin/env node
/**
 * FJK Task MCP —— 给「项目 Agent 调本地 Claude Code」加异步任务语义。
 *
 * 为什么要有它：
 *   @steipete/claude-code-mcp 是「一次同步调用、跑完才返回」，一个 15 分钟的活会卡住整个会话，
 *   且没有 task id / status / cancel。本 server 把同一件事拆成：
 *     task_start  → 立刻返回 taskId（子进程在后台跑）
 *     task_status → 看状态、耗时、token、花费、输出尾巴
 *     task_cancel → 杀进程树
 *     task_cleanup→ 清理 worktree
 *
 * 三个硬约束（与项目一致）：
 *   1) 隔离：默认每个任务新建一个 git worktree + 分支 fjk/task/<id>，worker 只在里面改，
 *      主工作树永远干净；任务结束目录保留，供人 review 后自行 merge/清理。
 *   2) 预算：默认按 deepseek-flash 单价实时估算 token 花费，超 FJK_TASK_BUDGET_USD 立即杀进程；
 *      另有 --max-turns 回合上限与整体超时。
 *   3) 单并发：已有任务在跑时新任务直接 TASK_BUSY。
 *
 * 环境变量：
 *   FJK_TASK_CMD                   CLI 路径（缺省 CLAUDE_CLI_NAME 或 npm 全局 claude.exe）
 *   FJK_TASK_ARGS_JSON             （测试用）参数模板 JSON 数组，"{{prompt}}" 为占位符
 *   FJK_TASK_TIMEOUT_SECONDS       默认超时，缺省 900
 *   FJK_TASK_MAX_TIMEOUT_SECONDS   单次允许的最大超时，缺省 3600
 *   FJK_TASK_BUDGET_USD            默认预算（美元），缺省 0.20；0 表示不限
 *   FJK_TASK_MAX_TURNS             默认回合上限，缺省 40
 *   FJK_TASK_ISOLATION             worktree | none，缺省 worktree
 *   FJK_TASK_LOG_DIR               任务日志目录
 *   FJK_TASK_WORKTREE_ROOT         worktree 落盘根目录
 *   FJK_TASK_ALLOWED_ROOTS         允许的 workFolder 前缀，分号分隔；为空则不限制
 *   FJK_TASK_PERMISSION_MODE       缺省 plan
 *   FJK_PRICE_INPUT / OUTPUT / CACHE_READ / CACHE_WRITE   USD / 1M tokens，缺省 0.15 / 0.60 / 0.03 / 0.15
 */

import { spawn, execFile, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import crypto from 'node:crypto'

const SERVER_NAME = 'fjk-task'
const SERVER_VERSION = '0.2.0'

const APP_DATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
const LOG_DIR = process.env.FJK_TASK_LOG_DIR || path.join(APP_DATA, 'com.fjk.agent', 'tasks')
const WORKTREE_ROOT =
  process.env.FJK_TASK_WORKTREE_ROOT || path.join(APP_DATA, 'com.fjk.agent', 'worktrees')
const DEFAULT_TIMEOUT = Number(process.env.FJK_TASK_TIMEOUT_SECONDS || '900')
const MAX_TIMEOUT = Number(process.env.FJK_TASK_MAX_TIMEOUT_SECONDS || '3600')
const DEFAULT_BUDGET = Number(process.env.FJK_TASK_BUDGET_USD || '0.20')
const DEFAULT_MAX_TURNS = Number(process.env.FJK_TASK_MAX_TURNS || '40')
const DEFAULT_ISOLATION = (process.env.FJK_TASK_ISOLATION || 'worktree').toLowerCase()
const DEFAULT_WORKSPACE = process.env.FJK_TASK_DEFAULT_WORKSPACE || 'D:\\pet-desp'
const DEFAULT_MODE = process.env.FJK_TASK_PERMISSION_MODE || 'plan'
const ALLOWED_ROOTS = (process.env.FJK_TASK_ALLOWED_ROOTS || '')
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean)

const PRICE = {
  input: Number(process.env.FJK_PRICE_INPUT || '0.15'),
  output: Number(process.env.FJK_PRICE_OUTPUT || '0.60'),
  cacheRead: Number(process.env.FJK_PRICE_CACHE_READ || '0.03'),
  cacheWrite: Number(process.env.FJK_PRICE_CACHE_WRITE || '0.15'),
}

const CLi_PATH =
  process.env.FJK_TASK_CMD ||
  process.env.CLAUDE_CLI_NAME ||
  path.join(APP_DATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')

const ARGS_TEMPLATE = process.env.FJK_TASK_ARGS_JSON
  ? JSON.parse(process.env.FJK_TASK_ARGS_JSON)
  : null

const TAIL_LIMIT = 8000
const WAIT_LIMIT_SECONDS = 120
const STATE_VERSION = 1
const tasks = new Map()
const waiters = new Map()
let activeTaskId = null

function stateFile(taskId) {
  return path.join(LOG_DIR, `${taskId}.json`)
}

function pidAlive(pid) {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function serializeTask(task) {
  return {
    v: STATE_VERSION,
    id: task.id,
    status: task.status,
    permissionMode: task.permissionMode,
    isolation: task.isolation,
    workFolder: task.workFolder,
    worktree: task.worktree ?? null,
    startedAt: task.startedAt,
    startedAtMs: task.startedAtMs,
    endedAt: task.endedAt ?? null,
    endedAtMs: task.endedAtMs ?? 0,
    timeoutSeconds: task.timeoutSeconds,
    budgetUsd: task.budgetUsd,
    maxTurns: task.maxTurns,
    exitCode: task.exitCode ?? null,
    signal: task.signal ?? null,
    reason: task.reason ?? null,
    usage: task.usage,
    reportedCostUsd: task.reportedCostUsd ?? null,
    numTurns: task.numTurns ?? null,
    bytesOut: task.bytesOut,
    bytesErr: task.bytesErr,
    tail: task.tail,
    logFile: task.logFile,
    pid: task.child?.pid ?? task.pid ?? null,
  }
}

function persistTask(task) {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true })
    const file = stateFile(task.id)
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(serializeTask(task)))
    fs.renameSync(tmp, file)
  } catch (error) {
    log('persist failed:', error.message)
  }
}

function schedulePersist(task) {
  if (task.persistTimer) return
  task.persistTimer = setTimeout(() => {
    task.persistTimer = null
    persistTask(task)
  }, 1000)
  if (typeof task.persistTimer.unref === 'function') task.persistTimer.unref()
}

function hydrateTask(raw) {
  const task = {
    id: raw.id,
    status: raw.status,
    permissionMode: raw.permissionMode,
    isolation: raw.isolation,
    workFolder: raw.workFolder,
    worktree: raw.worktree ?? null,
    startedAt: raw.startedAt,
    startedAtMs: raw.startedAtMs,
    endedAt: raw.endedAt ?? null,
    endedAtMs: raw.endedAtMs ?? 0,
    timeoutSeconds: raw.timeoutSeconds,
    budgetUsd: raw.budgetUsd,
    maxTurns: raw.maxTurns,
    exitCode: raw.exitCode ?? null,
    signal: raw.signal ?? null,
    reason: raw.reason ?? null,
    usage: raw.usage ?? { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    reportedCostUsd: raw.reportedCostUsd ?? null,
    numTurns: raw.numTurns ?? null,
    bytesOut: raw.bytesOut ?? 0,
    bytesErr: raw.bytesErr ?? 0,
    tail: raw.tail ?? '',
    stdoutBuffer: '',
    logFile: raw.logFile,
    child: null,
    timer: null,
    persistTimer: null,
    owned: false,
    pid: raw.pid ?? null,
  }
  // 进程已不在却还标 running：说明上次实例是崩掉/被重启的，记为中断，而不是假装还在跑
  if (task.status === 'running' && !pidAlive(task.pid)) {
    task.status = 'failed'
    task.reason = task.reason ?? 'interrupted'
    if (!task.endedAt) {
      task.endedAt = nowIso()
      task.endedAtMs = Date.now()
    }
  }
  return task
}

function loadTasks() {
  try {
    if (!fs.existsSync(LOG_DIR)) return
    const files = fs
      .readdirSync(LOG_DIR)
      .filter((name) => name.endsWith('.json'))
      .sort()
      .slice(-200)
    for (const name of files) {
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(LOG_DIR, name), 'utf8'))
        if (!raw?.id || !raw.startedAtMs) continue
        tasks.set(raw.id, hydrateTask(raw))
      } catch {
        /* 单个文件坏了不影响启动 */
      }
    }
    if (tasks.size > 0) log(`hydrated ${tasks.size} task(s) from ${LOG_DIR}`)
  } catch (error) {
    log('load failed:', error.message)
  }
}

function refreshFromDisk(task) {
  if (task.owned) return
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile(task.id), 'utf8'))
    Object.assign(task, {
      status: raw.status,
      exitCode: raw.exitCode ?? null,
      signal: raw.signal ?? null,
      reason: raw.reason ?? null,
      usage: raw.usage ?? task.usage,
      reportedCostUsd: raw.reportedCostUsd ?? null,
      numTurns: raw.numTurns ?? null,
      bytesOut: raw.bytesOut ?? 0,
      bytesErr: raw.bytesErr ?? 0,
      tail: raw.tail ?? task.tail,
      endedAt: raw.endedAt ?? null,
      endedAtMs: raw.endedAtMs ?? 0,
      pid: raw.pid ?? task.pid,
      worktree: raw.worktree ?? task.worktree,
    })
    if (task.status === 'running' && !pidAlive(task.pid)) {
      task.status = 'failed'
      task.reason = task.reason ?? 'interrupted'
      task.endedAt = task.endedAt ?? nowIso()
      task.endedAtMs = task.endedAtMs || Date.now()
    }
  } catch {
    /* 文件还没写出来就用内存值 */
  }
}

function notifyWaiters(task) {
  const set = waiters.get(task.id)
  if (!set) return
  for (const resolve of set) resolve()
  set.clear()
}

function oneLine(text, max = 70) {
  const flat = String(text).replace(/\s+/g, ' ').trim()
  return flat.length > max ? flat.slice(0, max) + '…' : flat
}

function log(...args) {
  console.error('[fjk-task]', ...args)
}

function nowIso() {
  return new Date().toISOString()
}

function estimateUsd(usage) {
  return (
    (usage.inputTokens / 1e6) * PRICE.input +
    (usage.outputTokens / 1e6) * PRICE.output +
    (usage.cacheReadTokens / 1e6) * PRICE.cacheRead +
    (usage.cacheWriteTokens / 1e6) * PRICE.cacheWrite
  )
}

function formatDuration(ms) {
  const total = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return minutes > 0 ? `${minutes}m${String(seconds).padStart(2, '0')}s` : `${seconds}s`
}

function progressLine(task) {
  const elapsed = formatDuration((task.endedAt ? task.endedAtMs : Date.now()) - task.startedAtMs)
  const usd = estimateUsd(task.usage).toFixed(4)
  const turns = task.numTurns ? ` · ${task.numTurns} 轮` : ''
  const branch = task.worktree ? ` · ${task.worktree.branch}` : ''
  if (task.status === 'running') {
    const lastText = task.tail
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('[tool]'))
      .pop()
    const lastTool = [...task.tail.matchAll(/\[tool\] (\S+)/g)].pop()
    const elapsedMs = (task.endedAt ? task.endedAtMs : Date.now()) - task.startedAtMs
    const doing = lastText
      ? `最近: ${oneLine(lastText, 60)}`
      : lastTool
        ? `正在跑 ${lastTool[1]}`
        : elapsedMs > 20000
          ? '暂无输出（可能在上游排队/重试）'
          : '正在启动'
    return `⏳ 运行中 ${elapsed}${turns} · ≈$${usd}${branch} · ${doing}`
  }
  if (task.status === 'completed') {
    const conclusion = task.tail
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('[tool]') && !line.startsWith('[budget]'))
      .pop()
    const summary = conclusion ? ` · 结论: ${oneLine(conclusion, 90)}` : ''
    return `✅ 完成 ${elapsed}${turns} · ≈$${usd}${branch}${summary}`
  }
  return `❌ 失败(${task.reason ?? 'unknown'}) ${elapsed}${turns} · ≈$${usd}${branch}`
}

function taskView(task) {
  const estimated = estimateUsd(task.usage)
  return {
    taskId: task.id,
    status: task.status,
    permissionMode: task.permissionMode,
    workFolder: task.workFolder,
    worktree: task.worktree,
    isolation: task.isolation,
    startedAt: task.startedAt,
    endedAt: task.endedAt,
    elapsedMs: (task.endedAt ? task.endedAtMs : Date.now()) - task.startedAtMs,
    timeoutSeconds: task.timeoutSeconds,
    budgetUsd: task.budgetUsd,
    maxTurns: task.maxTurns,
    exitCode: task.exitCode,
    signal: task.signal,
    reason: task.reason ?? null,
    usage: { ...task.usage, estimatedUsd: Number(estimated.toFixed(6)) },
    progressLine: progressLine(task),
    reportedCostUsd: task.reportedCostUsd,
    numTurns: task.numTurns,
    bytesOut: task.bytesOut,
    bytesErr: task.bytesErr,
    logFile: task.logFile,
    tail: task.tail,
  }
}

function appendRaw(task, stream, text) {
  if (stream === 'stdout') task.bytesOut += Buffer.byteLength(text)
  else task.bytesErr += Buffer.byteLength(text)
  try {
    fs.appendFileSync(task.logFile, text)
  } catch (error) {
    log('append log failed:', error.message)
  }
}

function pushTail(task, text) {
  if (!text) return
  task.tail = (task.tail + text).slice(-TAIL_LIMIT)
}

/** stream-json：逐行解析，抽取正文、工具名、usage、最终花费。 */
function consumeStdout(task, chunk) {
  const text = chunk.toString('utf8')
  appendRaw(task, 'stdout', text)
  task.stdoutBuffer += text
  let index
  while ((index = task.stdoutBuffer.indexOf('\n')) >= 0) {
    const line = task.stdoutBuffer.slice(0, index).trim()
    task.stdoutBuffer = task.stdoutBuffer.slice(index + 1)
    if (!line) continue
    handleStreamLine(task, line)
  }
}

function handleStreamLine(task, line) {
  let event
  try {
    event = JSON.parse(line)
  } catch {
    pushTail(task, line + '\n')
    return
  }

  if (event.type === 'assistant' && event.message) {
    const message = event.message
    if (message.usage) {
      task.usage.inputTokens += Number(message.usage.input_tokens ?? 0)
      task.usage.outputTokens += Number(message.usage.output_tokens ?? 0)
      task.usage.cacheReadTokens += Number(message.usage.cache_read_input_tokens ?? 0)
      task.usage.cacheWriteTokens += Number(message.usage.cache_creation_input_tokens ?? 0)
    }
    for (const block of message.content ?? []) {
      if (block?.type === 'text' && block.text) pushTail(task, block.text + '\n')
      else if (block?.type === 'tool_use') pushTail(task, `[tool] ${block.name}\n`)
    }
    checkBudget(task)
    return
  }

  if (event.type === 'result') {
    if (typeof event.total_cost_usd === 'number') task.reportedCostUsd = event.total_cost_usd
    if (typeof event.num_turns === 'number') task.numTurns = event.num_turns
    if (event.usage) {
      task.usage.inputTokens = Number(event.usage.input_tokens ?? task.usage.inputTokens)
      task.usage.outputTokens = Number(event.usage.output_tokens ?? task.usage.outputTokens)
      task.usage.cacheReadTokens = Number(
        event.usage.cache_read_input_tokens ?? task.usage.cacheReadTokens,
      )
      task.usage.cacheWriteTokens = Number(
        event.usage.cache_creation_input_tokens ?? task.usage.cacheWriteTokens,
      )
    }
    if (typeof event.result === 'string' && event.result) pushTail(task, event.result + '\n')
    if (event.subtype && String(event.subtype).includes('max_turns')) task.reason = 'max_turns'
    if (event.is_error) task.reason = task.reason ?? 'cli_error'
    checkBudget(task)
  }
}

function checkBudget(task) {
  if (!(task.budgetUsd > 0)) return
  if (task.status !== 'running') return
  const estimated = estimateUsd(task.usage)
  if (estimated > task.budgetUsd) {
    pushTail(task, `\n[budget] 估算 $${estimated.toFixed(4)} 超过上限 $${task.budgetUsd}，已中止\n`)
    task.reason = 'budget_exceeded'
    killTree(task, 'budget_exceeded')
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
  if (task.persistTimer) {
    clearTimeout(task.persistTimer)
    task.persistTimer = null
  }
  persistTask(task)
  notifyWaiters(task)
  log(
    `task ${task.id} ${task.status} code=${code} turns=${task.numTurns ?? '?'} ` +
      `usd≈${estimateUsd(task.usage).toFixed(4)}`,
  )
}

function runGit(repo, args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', windowsHide: true }).trim()
}

function createWorktree(taskId, repo) {
  const root = runGit(repo, ['rev-parse', '--show-toplevel'])
  const base = runGit(root, ['rev-parse', 'HEAD'])
  fs.mkdirSync(WORKTREE_ROOT, { recursive: true })
  const dir = path.join(WORKTREE_ROOT, taskId)
  const branch = `fjk/task/${taskId}`
  runGit(root, ['worktree', 'add', '-b', branch, dir, 'HEAD'])
  return { repo: root, path: dir, branch, base, createdAt: nowIso() }
}

function startTask(args) {
  const prompt = typeof args?.prompt === 'string' ? args.prompt.trim() : ''
  if (!prompt) throw new Error('prompt is required')

  const requestedFolder = typeof args?.workFolder === 'string' ? args.workFolder.trim() : ''
  const workFolder = requestedFolder || DEFAULT_WORKSPACE
  if (!workFolder) throw new Error('workFolder is required when no default workspace is configured')
  const resolved = path.resolve(workFolder)
  if (!fs.existsSync(resolved)) throw new Error(`workFolder does not exist: ${resolved}`)
  if (ALLOWED_ROOTS.length > 0) {
    const normalized = resolved.toLowerCase()
    const ok = ALLOWED_ROOTS.some((root) =>
      normalized.startsWith(path.resolve(root).toLowerCase()),
    )
    if (!ok) throw new Error(`workFolder outside allowed roots: ${resolved}`)
  }

  const mode =
    typeof args?.permissionMode === 'string' && args.permissionMode.trim()
      ? args.permissionMode.trim()
      : DEFAULT_MODE
  if (!['plan', 'manual', 'auto', 'acceptEdits', 'bypassPermissions'].includes(mode)) {
    throw new Error(`invalid permissionMode: ${mode}`)
  }

  const isolation =
    typeof args?.isolation === 'string' && args.isolation.trim()
      ? args.isolation.trim().toLowerCase()
      : DEFAULT_ISOLATION
  if (!['worktree', 'none'].includes(isolation)) throw new Error(`invalid isolation: ${isolation}`)

  const requested = Number(args?.timeoutSeconds ?? DEFAULT_TIMEOUT)
  const timeoutSeconds =
    Number.isFinite(requested) && requested > 0 ? Math.min(Math.round(requested), MAX_TIMEOUT) : DEFAULT_TIMEOUT

  const budgetRequested = args?.budgetUsd === undefined ? DEFAULT_BUDGET : Number(args.budgetUsd)
  const budgetUsd = Number.isFinite(budgetRequested) && budgetRequested >= 0 ? budgetRequested : DEFAULT_BUDGET

  const turnsRequested = args?.maxTurns === undefined ? DEFAULT_MAX_TURNS : Number(args.maxTurns)
  const maxTurns =
    Number.isFinite(turnsRequested) && turnsRequested > 0 ? Math.round(turnsRequested) : DEFAULT_MAX_TURNS

  if (activeTaskId) {
    throw Object.assign(new Error('TASK_BUSY: another task is running'), { code: 'TASK_BUSY' })
  }

  fs.mkdirSync(LOG_DIR, { recursive: true })
  const id = `task_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`
  const logFile = path.join(LOG_DIR, `${id}.log`)

  let cwd = resolved
  let worktree = null
  if (isolation === 'worktree') {
    try {
      worktree = createWorktree(id, resolved)
      cwd = worktree.path
    } catch (error) {
      throw new Error(`worktree isolation failed (set isolation:"none" to bypass): ${error.message}`)
    }
  }

  const cliArgs = ARGS_TEMPLATE
    ? ARGS_TEMPLATE.map((part) => (part === '{{prompt}}' ? prompt : part))
    : [
        '--permission-mode',
        mode,
        '-p',
        prompt,
        '--output-format',
        'stream-json',
        '--verbose',
        '--max-turns',
        String(maxTurns),
      ]

  fs.writeFileSync(
    logFile,
    `# task ${id}\n# started ${nowIso()}\n# cwd ${cwd}\n# mode ${mode}\n# isolation ${isolation}\n` +
      `# timeout ${timeoutSeconds}s\n# budget $${budgetUsd}\n# maxTurns ${maxTurns}\n# cli ${CLi_PATH}\n` +
      `# prompt:\n${prompt}\n# ---- stream ----\n`,
  )

  const task = {
    id,
    status: 'running',
    permissionMode: mode,
    isolation,
    workFolder: resolved,
    worktree,
    startedAt: nowIso(),
    startedAtMs: Date.now(),
    endedAt: null,
    endedAtMs: 0,
    timeoutSeconds,
    budgetUsd,
    maxTurns,
    exitCode: null,
    signal: null,
    reason: null,
    usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    reportedCostUsd: null,
    numTurns: null,
    bytesOut: 0,
    bytesErr: 0,
    tail: '',
    stdoutBuffer: '',
    logFile,
    child: null,
    timer: null,
  }

  const child = spawn(CLi_PATH, cliArgs, {
    cwd,
    shell: false,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  task.child = child

  task.owned = true
  child.stdout.on('data', (chunk) => { consumeStdout(task, chunk); schedulePersist(task) })
  child.stderr.on('data', (chunk) => {
    const text = chunk.toString('utf8')
    appendRaw(task, 'stderr', text)
    pushTail(task, text)
    schedulePersist(task)
  })
  child.on('error', (error) => {
    pushTail(task, `\n[spawn error] ${error.message}\n`)
    task.reason = `spawn_error: ${error.message}`
    finish(task, -1, null)
  })
  child.on('close', (code, signal) => {
    if (task.stdoutBuffer.trim()) handleStreamLine(task, task.stdoutBuffer.trim())
    finish(task, code, signal)
  })

  task.timer = setTimeout(() => {
    if (task.status !== 'running') return
    task.reason = 'timeout'
    killTree(task, 'timeout')
  }, timeoutSeconds * 1000)

  tasks.set(id, task)
  activeTaskId = id
  persistTask(task)

  if (tasks.size > 50) {
    for (const [key, value] of tasks) {
      if (value.status !== 'running' && tasks.size > 50) tasks.delete(key)
      else break
    }
  }

  log(`task ${id} started pid=${child.pid} mode=${mode} isolation=${isolation} cwd=${cwd}`)
  return {
    ...taskView(task),
    nextStep:
      '进度可见性：本任务在后台跑。现在调用 task_wait(taskId) 拿一行 progressLine 并原样回复用户，' +
      '然后继续 task_wait，直到 status 不是 running；进度行不是最终答复。',
  }
}

function getTask(taskId) {
  const task = tasks.get(taskId)
  if (!task) throw new Error(`unknown taskId: ${taskId}`)
  return task
}

async function awaitTask(task, waitSeconds) {
  if (!(waitSeconds > 0)) return
  const deadline = Date.now() + waitSeconds * 1000
  while (task.status === 'running' && Date.now() < deadline) {
    refreshFromDisk(task)
    if (task.status !== 'running') return
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
}

async function statusTask(args) {
  const taskId = typeof args?.taskId === 'string' ? args.taskId : ''
  if (!taskId) throw new Error('taskId is required')
  const task = getTask(taskId)
  const requested = Number(args?.waitSeconds ?? 60)
  const waitSeconds =
    Number.isFinite(requested) && requested >= 0 ? Math.min(Math.round(requested), WAIT_LIMIT_SECONDS) : 60

  await awaitTask(task, waitSeconds)
  return {
    ...taskView(task),
    nextStep:
      task.status === 'running'
        ? '还在跑：把 progressLine 原样回一行给用户，然后立刻再调用 task_status（它会继续等），不要结束回合。'
        : '已结束：把 progressLine 回给用户并总结结果；有 worktree 时按需 task_cleanup。',
  }
}

async function waitTask(args) {
  const taskId = typeof args?.taskId === 'string' ? args.taskId : ''
  if (!taskId) throw new Error('taskId is required')
  const task = getTask(taskId)
  const requested = Number(args?.waitSeconds ?? 110)
  const waitSeconds =
    Number.isFinite(requested) && requested > 0
      ? Math.min(Math.round(requested), WAIT_LIMIT_SECONDS)
      : 110

  await awaitTask(task, waitSeconds)
  return {
    ...taskView(task),
    nextStep:
      task.status === 'running'
        ? '还在跑：把 progressLine 原样回一行给用户，然后继续调用 task_wait。'
        : '已结束：把 progressLine 回给用户，总结结果；若有 worktree，按需 task_cleanup。',
  }
}

function killPid(pid) {
  if (!pid) return
  try {
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], () => {})
    } else {
      try {
        process.kill(-pid, 'SIGKILL')
      } catch {
        try {
          process.kill(pid, 'SIGKILL')
        } catch {
          /* already gone */
        }
      }
    }
  } catch (error) {
    log('killPid failed:', error.message)
  }
}

function cancelTask(args) {
  const taskId = typeof args?.taskId === 'string' ? args.taskId : ''
  if (!taskId) throw new Error('taskId is required')
  const task = getTask(taskId)
  if (task.status === 'running') {
    task.reason = 'cancelled'
    if (task.owned) {
      killTree(task, 'cancelled')
    } else {
      killPid(task.pid)
      task.status = 'failed'
      task.endedAt = nowIso()
      task.endedAtMs = Date.now()
      persistTask(task)
    }
  }
  return taskView(task)
}

function cleanupTask(args) {
  const taskId = typeof args?.taskId === 'string' ? args.taskId : ''
  if (!taskId) throw new Error('taskId is required')
  const task = getTask(taskId)
  if (task.status === 'running') throw new Error('task still running; cancel it first')

  const result = { taskId, removed: false, keptBranch: null, deletedBranch: null, reason: null }
  if (!task.worktree) {
    result.reason = 'no worktree'
    return result
  }

  const { repo, path: dir, branch, base } = task.worktree
  try {
    // 只有「没有任何新提交」的分支才删；有提交就保留，避免丢工作
    let commits = null
    try {
      commits = Number(runGit(repo, ['rev-list', '--count', `${base}..${branch}`]) || '0')
    } catch {
      commits = null
    }
    if (fs.existsSync(dir)) runGit(repo, ['worktree', 'remove', '--force', dir])
    result.removed = true
    if (commits === 0) {
      runGit(repo, ['branch', '-D', branch])
      result.deletedBranch = branch
    } else {
      result.keptBranch = branch
      result.commits = commits
    }
  } catch (error) {
    result.reason = error.message
  }
  return result
}

function listTasks() {
  const items = [...tasks.values()].map((task) => ({
    taskId: task.id,
    status: task.status,
    startedAt: task.startedAt,
    elapsedMs: (task.endedAt ? task.endedAtMs : Date.now()) - task.startedAtMs,
    workFolder: task.workFolder,
    worktreeBranch: task.worktree?.branch ?? null,
    usd: Number(estimateUsd(task.usage).toFixed(4)),
    reason: task.reason ?? null,
  }))
  return { count: items.length, tasks: items, activeTaskId }
}

const TOOLS = [
  {
    name: 'task_start',
    description:
      'Start a background Claude Code task in an isolated git worktree and return a taskId immediately. Poll with task_status; stop with task_cancel. One task at a time.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Full natural-language instruction for the worker.' },
        workFolder: {
          type: 'string',
          description:
            'Optional. Absolute path inside the allowed roots; defaults to the project workspace (FJK_TASK_DEFAULT_WORKSPACE). Callers normally omit it.',
        },
        permissionMode: {
          type: 'string',
          enum: ['plan', 'manual', 'auto', 'acceptEdits', 'bypassPermissions'],
          description: 'Defaults to plan (read-only).',
        },
        isolation: {
          type: 'string',
          enum: ['worktree', 'none'],
          description: 'worktree (default) creates a temp branch/worktree; none runs directly in workFolder.',
        },
        timeoutSeconds: { type: 'number', description: 'Hard timeout; default 900.' },
        budgetUsd: { type: 'number', description: 'Estimated USD cap; job is killed when exceeded. 0 = unlimited.' },
        maxTurns: { type: 'number', description: 'Claude Code --max-turns cap; default 40.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'task_status',
    description:
      'Status + one-line progressLine + tail. By default it long-polls up to 60s (max 120): it returns as soon as the task ends. Pass waitSeconds:0 for an instant snapshot.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        waitSeconds: {
          type: 'number',
          description: 'Block up to this many seconds (max 120) waiting for the task to end.',
        },
      },
      required: ['taskId'],
    },
  },
  {
    name: 'task_wait',
    description:
      'Long-poll a task until it finishes or the wait expires (default 110s, max 120). Returns the one-line progressLine; call again until status is not running. Use this to keep the user informed while a long job runs.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        waitSeconds: { type: 'number', description: 'Max seconds to block; default 110, max 120.' },
      },
      required: ['taskId'],
    },
  },
  {
    name: 'task_cancel',
    description: 'Cancel a running task (kills the whole process tree). The worktree is kept.',
    inputSchema: {
      type: 'object',
      properties: { taskId: { type: 'string' } },
      required: ['taskId'],
    },
  },
  {
    name: 'task_cleanup',
    description: 'Remove the task worktree after review. The branch is kept so no commit is lost.',
    inputSchema: {
      type: 'object',
      properties: { taskId: { type: 'string' } },
      required: ['taskId'],
    },
  },
  {
    name: 'task_list',
    description: 'List tasks known to this MCP process (memory only).',
    inputSchema: { type: 'object', properties: {} },
  },
]

function send(message) {
  process.stdout.write(JSON.stringify(message) + '\n')
}

function ok(id, result) {
  send({ jsonrpc: '2.0', id, result })
}

function fail(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } })
}

async function handleToolCall(id, params) {
  const name = params?.name
  const args = params?.arguments ?? {}
  try {
    let payload
    if (name === 'task_start') payload = startTask(args)
    else if (name === 'task_status') payload = await statusTask(args)
    else if (name === 'task_wait') payload = await waitTask(args)
    else if (name === 'task_cancel') payload = cancelTask(args)
    else if (name === 'task_cleanup') payload = cleanupTask(args)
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
    if (task.status !== 'running') continue
    if (task.owned) {
      task.reason = task.reason ?? 'server_shutdown'
      persistTask(task)
      killTree(task, 'server_shutdown')
    }
  }
  process.exit(0)
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
process.stdin.on('end', shutdown)

loadTasks()

log(
  `ready cli=${CLi_PATH} mode=${DEFAULT_MODE} isolation=${DEFAULT_ISOLATION} ` +
    `budget=$${DEFAULT_BUDGET} maxTurns=${DEFAULT_MAX_TURNS} logDir=${LOG_DIR}`,
)
