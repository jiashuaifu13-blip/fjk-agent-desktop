#!/usr/bin/env node
/**
 * FJK Task MCP —— 给「项目 Agent 调本地 Claude Code」加异步任务语义。
 *
 * 为什么要有它：
 *   @steipete/claude-code-mcp 是「一次同步调用、跑完才返回」，一个 15 分钟的活会卡住整个会话，
 *   且没有 task id / status / cancel。本 server 把同一件事拆成：
 *     task_start  → 准备并返回 taskId，等待手机批准；task_run 才启动独立 worker
 *     task_status → 看状态、耗时、token、花费、输出尾巴
 *     task_cancel → 杀进程树
 *     task_cleanup→ 清理 worktree
 *
 * 三个硬约束（与项目一致）：
 *   1) 隔离：默认每个任务新建一个 git worktree + 分支 fjk/task/<id>，worker 只在里面改，
 *      默认工作树独立（worktree 不是安全沙箱）；任务结束目录保留，供人 review 后自行 merge/清理。
 *   2) 预算：默认按 FJK_PRICE_* 配置单价实时估算 token 花费，超 FJK_TASK_BUDGET_USD 立即杀进程；
 *      另有 --max-turns 回合上限与整体超时。
 *   3) 单并发：已有任务在跑时新任务直接 TASK_BUSY。
 *
 * 环境变量：
 *   FJK_TASK_CMD                   CLI 路径（缺省 CLAUDE_CLI_NAME 或 npm 全局 claude.exe）
 *   FJK_TASK_ARGS_JSON             （测试用）参数模板 JSON 数组，"{{prompt}}" 为占位符
 *   FJK_TASK_TIMEOUT_SECONDS       默认超时，缺省 900
 *   FJK_TASK_MAX_TIMEOUT_SECONDS   单次允许的最大超时，缺省 3600
 *   FJK_TASK_BUDGET_USD            默认预算（美元），缺省 0.20；0 表示不限
 *   FJK_TASK_MAX_TURNS             默认回合上限，缺省 44
 *   FJK_TASK_ISOLATION             worktree | none，缺省 worktree
 *   FJK_TASK_LOG_DIR               任务日志目录
 *   FJK_TASK_WORKTREE_ROOT         worktree 落盘根目录
 *   FJK_TASK_ALLOWED_ROOTS         允许的 workFolder 前缀，分号分隔；为空则不限制
 *   FJK_APPROVAL_DEVICE_ID         允许批准的可信设备 ID（非凭据）；每轮模式缺省 plan
 *   FJK_PRICE_INPUT / OUTPUT / CACHE_READ / CACHE_WRITE   USD / 1M tokens，缺省 0.15 / 0.60 / 0.03 / 0.15
 */

import { spawn, execFile, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { StringDecoder } from 'node:string_decoder'
import { EXTRA_FIELDS, LIVE, fault, validId, atomicJson, withLock, allTasks, digestTask,
  readTask, consumeApproval, approvalRecord, findByRequestId } from '../../extensions/fjk-approval/dist/task-store.mjs'

const SERVER_NAME = 'fjk-task'
const SERVER_VERSION = '0.3.0'

const APP_DATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
const LOG_DIR = process.env.FJK_TASK_LOG_DIR || path.join(APP_DATA, 'com.fjk.agent', 'tasks')
const WORKTREE_ROOT =
  process.env.FJK_TASK_WORKTREE_ROOT || path.join(APP_DATA, 'com.fjk.agent', 'worktrees')
const DEFAULT_TIMEOUT = Number(process.env.FJK_TASK_TIMEOUT_SECONDS || '900')
const MAX_TIMEOUT = Number(process.env.FJK_TASK_MAX_TIMEOUT_SECONDS || '3600')
const DEFAULT_BUDGET = Number(process.env.FJK_TASK_BUDGET_USD || '0.20')
const DEFAULT_MAX_TURNS = Number(process.env.FJK_TASK_MAX_TURNS || '44')
const RETENTION_DAYS = Math.max(0, Number(process.env.FJK_TASK_RETENTION_DAYS || '30'))
const RETENTION_MAX = Math.max(1, Number(process.env.FJK_TASK_RETENTION_MAX || '200'))
const HEARTBEAT_STALE_MS = Math.max(60000, Number(process.env.FJK_TASK_HEARTBEAT_STALE_MS || String(5 * 60 * 1000)))
const DEFAULT_ISOLATION = (process.env.FJK_TASK_ISOLATION || 'worktree').toLowerCase()
function deriveWorkspace() {
  if (process.env.FJK_TASK_DEFAULT_WORKSPACE) return process.env.FJK_TASK_DEFAULT_WORKSPACE
  let dir = process.cwd()
  for (let i = 0; i <= 8; i++) {
    if (fs.existsSync(path.join(dir, '.git')) || fs.existsSync(path.join(dir, 'package.json'))) return dir
    const parent = path.dirname(dir); if (parent === dir) break; dir = parent
  }
  // 找不到仓库时**不能**回退到用户主目录：那等于让 Claude 的默认读取范围覆盖
  // .ssh / Documents / AppData 等整个家目录。改用专属兜底目录，并自动创建。
  return path.join(os.homedir(), 'fjk-workspace')
}
/** 兜底目录是否被启用（用于自检提示：说明当前工作区不是项目仓库）。 */
function isFallbackWorkspace(dir) {
  return dir === path.join(os.homedir(), 'fjk-workspace')
}
const DEFAULT_WORKSPACE = deriveWorkspace()
const CLAUDE_CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')
const DEFAULT_MODE = 'plan' // Every invocation defaults to plan, regardless of historical permissions.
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
const RUNTIME_CONFIG = Object.freeze({ workspace: DEFAULT_WORKSPACE, configDir: CLAUDE_CONFIG_DIR, cliPath: CLi_PATH })

const ARGS_TEMPLATE = process.env.FJK_TASK_ARGS_JSON
  ? JSON.parse(process.env.FJK_TASK_ARGS_JSON)
  : null

const TAIL_LIMIT = 8000
const WAIT_LIMIT_SECONDS = 120
const STATE_VERSION = 2
const tasks = new Map()
const waiters = new Map()
let activeTaskId = null

function stateFile(taskId) {
  return path.join(LOG_DIR, `${validId(taskId)}.json`)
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
    ...Object.fromEntries(EXTRA_FIELDS.map(k => [k, task[k] ?? null])),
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
    heartbeatAt: task.heartbeatAt ?? null,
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
  atomicJson(stateFile(task.id), serializeTask(task))
}

function schedulePersist(task) {
  if (task.persistTimer) return
  task.persistTimer = setTimeout(() => {
    task.persistTimer = null
    task.heartbeatAt = nowIso()
    persistTask(task)
  }, 1000)
  if (typeof task.persistTimer.unref === 'function') task.persistTimer.unref()
}

function hydrateTask(raw) {
  const task = {
    ...Object.fromEntries(EXTRA_FIELDS.map(k => [k, raw[k] ?? null])),
    sessionState: raw.v >= 2 ? (raw.sessionState || 'unknown') : 'unknown',
    rootTaskId: raw.rootTaskId || raw.id,
    decoder: new StringDecoder('utf8'),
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
    heartbeatTimer: null,
    owned: false,
    pid: raw.pid ?? null,
  }
  // 进程已不在却还标 running：说明上次实例是崩掉/被重启的，记为中断，而不是假装还在跑
  // 判定原则：pid 死了立刻判中断；pid 还活着只有心跳严重超时（5 分钟）才判中断，
  // 避免把「真在跑但心跳写失败」的正常任务误杀（心跳每 30 秒一次，5 分钟足够宽松）。
  const heartbeatAt = Date.parse(raw.heartbeatAt || raw.updatedAt || raw.executionStartedAt || raw.startedAt || '')
  const pidGone = !pidAlive(task.pid) && !pidAlive(task.workerPid)
  const heartbeatStale = Number.isFinite(heartbeatAt) && Date.now() - heartbeatAt > HEARTBEAT_STALE_MS
  if (task.status === 'running' && (pidGone || heartbeatStale)) {
    task.status = 'failed'
    task.errorCode = 'INTERRUPTED'
    task.reason = 'interrupted'
    if (!task.endedAt) {
      task.endedAt = nowIso()
      task.endedAtMs = Date.now()
    }
    try { atomicJson(stateFile(task.id), serializeTask(task)) } catch {}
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
  const raw = readTask(LOG_DIR, task.id)
  Object.assign(task, hydrateTask(raw))
  if (task.status === 'failed' && task.errorCode === 'INTERRUPTED' && raw.status === 'running') persistTask(task)
  if (task.status === 'awaiting_approval') {
    try {
      const approval = approvalRecord(LOG_DIR,task)
      task.approvalState = approval.decision
      if (approval.decision === 'denied') task.status = 'denied'
    } catch (e) { if (e.code !== 'APPROVAL_REQUIRED') throw e }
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

function estimateUsd(usage, prices = PRICE) {
  return (
    (usage.inputTokens / 1e6) * prices.input +
    (usage.outputTokens / 1e6) * prices.output +
    (usage.cacheReadTokens / 1e6) * prices.cacheRead +
    (usage.cacheWriteTokens / 1e6) * prices.cacheWrite
  )
}

function formatDuration(ms) {
  const total = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return minutes > 0 ? `${minutes}m${String(seconds).padStart(2, '0')}s` : `${seconds}s`
}

function progressLine(task) {
  if (task.status === 'awaiting_approval') return '⏸ 等待手机确认（本轮授权，5 分钟有效）'
  if (task.status === 'starting') return '⏳ 正在启动已批准任务'
  const elapsed = formatDuration((task.endedAt ? task.endedAtMs : Date.now()) - task.startedAtMs)
  const usd = estimateUsd(task.usage, task.runnerConfig?.price || PRICE).toFixed(4)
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
  // 用户主动取消不是失败，用中性记号，避免进度行把「我取消的」说成「出错了」。
  if (task.status === 'cancelled') return `⏹ 已取消 ${elapsed}${turns} · ≈$${usd}${branch}`
  if (task.status === 'denied') return `⏹ 已拒绝 ${elapsed} · ${branch}`
  return `❌ 失败(${task.reason ?? 'unknown'}) ${elapsed}${turns} · ≈$${usd}${branch}`
}

function taskView(task) {
  const estimated = estimateUsd(task.usage, task.runnerConfig?.price || PRICE)
  return {
    taskId: task.id,
    ...Object.fromEntries(EXTRA_FIELDS.map(k => [k, task[k] ?? null])),
    mayModifyFiles: task.permissionMode === 'acceptEdits',
    actualCwd: task.worktree?.path || task.workFolder,
    allowedTools: [],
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
  const text = task.decoder.write(chunk)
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

  if (task.errorCode === 'SESSION_ID_MISMATCH') return
  if ((event.type === 'system' && event.subtype === 'init') || event.type === 'result') {
    if (typeof event.session_id === 'string' && event.session_id) {
      task.observedSessionId = event.session_id
      if (event.type === 'result') task.resultSessionId = event.session_id
      else task.stdoutSessionId = event.session_id
      const expected = task.resumeSessionId || task.sessionId
      if (expected && expected !== event.session_id) {
        task.errorCode = 'SESSION_ID_MISMATCH'
        task.reason = 'SESSION_ID_MISMATCH'
        task.sessionState = 'blocked'
        persistTask(task) // Keep original binding; never replace it with a mismatching event.
        killTree(task, task.reason)
        return
      }
      task.sessionId = expected || event.session_id
      task.sessionState = 'resumable'
      persistTask(task) // Synchronous init persistence, even when budget termination yields no result.
    }
    if (event.type === 'system' && event.permissionMode && event.permissionMode !== task.permissionMode) {
      task.errorCode = 'PERMISSION_MODE_MISMATCH'
      task.reason = task.errorCode
      persistTask(task)
      killTree(task,task.reason)
      return
    }
  }
  if (event.type === 'result') task.resultSeen = true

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
  const estimated = estimateUsd(task.usage, task.runnerConfig?.price || PRICE)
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
      execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], {windowsHide:true}, (error) => {
        task.killError=error ? `taskkill exit ${error.code}` : null
        if(error && pidAlive(child.pid)) {
          task.errorCode='CANCEL_FAILED'
          pushTail(task,`\n[control] ${task.killError}\n`)
          persistTask(task)
        }
      })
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
  // 取消是用户主动终止，不是失败：reason='cancelled' 时状态必须落 cancelled，
  // 否则手机上会把「我取消的」显示成「它失败了」，让人误以为出错。
  task.status = task.reason === 'cancelled'
    ? 'cancelled'
    : (code === 0 && !task.reason ? 'completed' : 'failed')
  task.exitCode = code
  task.signal = signal ?? null
  task.endedAt = nowIso()
  task.endedAtMs = Date.now()
  if (task.timer) clearTimeout(task.timer)
  if (task.controlTimer) clearInterval(task.controlTimer)
  if (task.heartbeatTimer) clearInterval(task.heartbeatTimer)
  if (activeTaskId === task.id) activeTaskId = null
  if (task.persistTimer) {
    clearTimeout(task.persistTimer)
    task.persistTimer = null
  }
  if (task.resumeSessionId && task.status === 'failed' && !task.errorCode &&
      /(?:no (?:conversation|session) found|(?:session|conversation).*(?:not found|does not exist|expired|deleted))/i.test(task.tail)) {
    task.errorCode = 'SESSION_UNAVAILABLE'
    task.reason = task.errorCode
  }
  if (task.status==='failed' && !task.errorCode) task.errorCode=({budget_exceeded:'BUDGET_EXCEEDED',timeout:'TIMEOUT',cancelled:'CANCELLED',max_turns:'MAX_TURNS'})[task.reason] || 'CLI_ERROR'
  persistTask(task)
  notifyWaiters(task)
  log(
    `task ${task.id} ${task.status} code=${code} turns=${task.numTurns ?? '?'} ` +
      `usd≈${estimateUsd(task.usage, task.runnerConfig?.price || PRICE).toFixed(4)}`,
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

/** Prepare only. All calls, including plan, require a fresh phone approval. */
function startTask(args, metadata={}) {
  const prompt = typeof args?.prompt === 'string' ? args.prompt.trim() : ''
  if (!prompt) throw fault('INVALID_ARGUMENT','prompt is required')
  if ('sessionId' in args || 'approved' in args || 'allowedTools' in args) throw fault('INVALID_ARGUMENT')
  if (['route','requestId','requestHash','creatorDeviceId'].some(k=>k in args)) throw fault('INVALID_ARGUMENT')
  const prior = args.recoveryFromTaskId ? getTask(args.recoveryFromTaskId) : null
  if (prior && (LIVE.has(prior.status) || prior.status === 'awaiting_approval')) throw fault('TASK_BUSY')
  const workFolder = prior?.workFolder || args.workFolder?.trim() || DEFAULT_WORKSPACE
  let resolved
  try { resolved = fs.realpathSync(workFolder) } catch { throw fault('WORKSPACE_MISSING',`Missing workspace: ${workFolder}`) }
  if (ALLOWED_ROOTS.length && !ALLOWED_ROOTS.some(root => {
    const relative=path.relative(path.resolve(root),resolved)
    return relative === '' || (!relative.startsWith('..'+path.sep) && relative !== '..' && !path.isAbsolute(relative))
  })) throw fault('WORKSPACE_NOT_ALLOWED')
  const mode = args.permissionMode || DEFAULT_MODE
  if (!['plan','acceptEdits'].includes(mode)) throw fault('INVALID_PERMISSION_MODE')
  const isolation = prior?.isolation || args.isolation || DEFAULT_ISOLATION
  if (!['worktree','none'].includes(isolation)) throw fault('INVALID_ARGUMENT','invalid isolation')
  for (const field of ['budgetUsd','maxTurns','timeoutSeconds']) {
    if (args[field] !== undefined && (!Number.isFinite(args[field]) || args[field] < (field === 'budgetUsd' ? 0 : 1))) throw fault('INVALID_ARGUMENT',field)
  }
  if (!process.env.FJK_APPROVAL_DEVICE_ID) throw fault('APPROVAL_DEVICE_UNCONFIGURED','Set FJK_APPROVAL_DEVICE_ID to the trusted phone device identity (not a credential).')
  assertIdle()
  const id = `task_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`
  const task = hydrateTask({v:2,id,...metadata,status:'awaiting_approval',prompt,permissionMode:mode,isolation,
    workFolder:resolved,worktree: prior?.worktree || (isolation === 'worktree' ? createWorktree(id,resolved) : null),
    startedAt:nowIso(),startedAtMs:Date.now(),createdAt:nowIso(),createdAtMs:Date.now(),
    timeoutSeconds:Math.min(Math.round(args.timeoutSeconds ?? DEFAULT_TIMEOUT),MAX_TIMEOUT),
    budgetUsd:args.budgetUsd ?? DEFAULT_BUDGET,maxTurns:Math.round(args.maxTurns ?? DEFAULT_MAX_TURNS),
    configDir: prior?.configDir || CLAUDE_CONFIG_DIR,
    runtimeConfig: RUNTIME_CONFIG,
    rootTaskId:prior?.rootTaskId || id,parentTaskId:prior?.id || null,recoveryFromTaskId:prior?.id || null,
    sessionState:'unknown',approvalState:'pending',approvalId:crypto.randomUUID(),
    approvalDeviceId:process.env.FJK_APPROVAL_DEVICE_ID || null,
    approvalExpiresAt:new Date(Date.now()+300000).toISOString(),requestVersion:1,
    runnerConfig:{cliPath:CLi_PATH,argsTemplate:ARGS_TEMPLATE,price:PRICE},
    logFile:path.join(LOG_DIR,`${id}.log`)})
  if (prior && task.worktree && !fs.existsSync(task.worktree.path)) throw fault('WORKSPACE_MISSING')
  task.requestDigest=digestTask(task)
  persistTask(task); tasks.set(id,task)
  return {...taskView(task),nextStep:'等待手机确认，然后调用 task_run(taskId)；批准不是聊天文字。'}
}

function createHardTask(payload) {
  const {requestId,requestHash,creatorDeviceId,...args}=payload
  validId(requestId)
  if(creatorDeviceId!==process.env.FJK_APPROVAL_DEVICE_ID || !creatorDeviceId) throw fault('DEVICE_MISMATCH')
  const expected=crypto.createHash('sha256').update(JSON.stringify({prompt:args.prompt,workFolder:args.workFolder??null,permissionMode:args.permissionMode||'plan'})).digest('hex')
  if(requestHash!==expected) throw fault('INVALID_ARGUMENT')
  return withLock(LOG_DIR,()=>{
    const prior=findByRequestId(LOG_DIR,requestId,creatorDeviceId)
    if(prior) {
      if(prior.requestHash!==requestHash) throw fault('REQUEST_CONFLICT')
      return taskView(hydrateTask(prior))
    }
    return startTask(args,{route:'hard',requestId,requestHash,creatorDeviceId})
  })
}
function assertIdle(exceptId) {
  const live=allTasks(LOG_DIR).find(t=>t.id!==exceptId && (
    (t.route==='hard' && t.status==='awaiting_approval' && Date.parse(t.approvalExpiresAt)>Date.now()) ||
    (LIVE.has(t.status) && (t.status==='starting' || pidAlive(t.pid) || pidAlive(t.workerPid)))))
  if(live) throw fault('TASK_BUSY',`TASK_BUSY: ${live.id}`)
}
function assertLatest(task) {
  const descendants=allTasks(LOG_DIR).filter(t=>t.parentTaskId===task.id && !['cancelled','denied'].includes(t.status))
  if(descendants.length) throw fault('STALE_TASK','Continue the latest task, or cancel the pending successor first.')
}
function continueTask(args, metadata={}) {
  const parent=getTask(args.taskId)
  if (parent.sessionState==='unknown' || !parent.sessionId) throw fault('SESSION_UNKNOWN')
  if (parent.sessionState==='closed') throw fault('SESSION_CLOSED')
  if (parent.sessionState==='blocked') throw fault('SESSION_ID_MISMATCH')
  if (LIVE.has(parent.status) || parent.status==='awaiting_approval') throw fault('TASK_BUSY')
  assertLatest(parent)
  const cwd=parent.worktree?.path || parent.workFolder
  if(!fs.existsSync(cwd)) throw fault('WORKSPACE_MISSING')
  // startTask's recovery path shares the original directory and resets all per-run permissions/budget.
  const prepared=startTask({...args,recoveryFromTaskId:parent.id},metadata)
  const task=getTask(prepared.taskId)
  task.recoveryFromTaskId=null
  task.resumeSessionId=parent.sessionId
  task.sessionId=parent.sessionId
  task.sessionState='resumable'
  task.configDir=parent.configDir
  task.requestDigest=digestTask(task)
  persistTask(task)
  return {...taskView(task),nextStep:prepared.nextStep}
}
function buildCliArgs(task) {
  const base=['--permission-mode',task.permissionMode,'-p',task.prompt,'--output-format','stream-json','--verbose','--max-turns',String(task.maxTurns)]
  if(task.resumeSessionId) base.push(`--resume=${task.resumeSessionId}`)
  // Templates are test-only and can embed the exact production args via {{cliArgs}}.
  const template=task.runnerConfig?.argsTemplate ?? ARGS_TEMPLATE
  return template ? template.flatMap(part => part==='{{cliArgs}}' ? base : [part==='{{prompt}}'?task.prompt:part]) : base
}
async function runTask(args, origin='mcp') {
  let task
  withLock(LOG_DIR,()=>{
    task=getTask(args.taskId)
    if(task.route==='hard' && origin!=='phone-control-plane') throw fault('CONTROL_PLANE_REQUIRED')
    if(task.approvalState==='consumed' || LIVE.has(task.status) || ['completed','failed'].includes(task.status)) return
    if(task.status!=='awaiting_approval') throw fault('APPROVAL_NOT_PENDING')
    assertIdle(task.id)
    if(task.parentTaskId) {
      const parent=getTask(task.parentTaskId)
      const other=allTasks(LOG_DIR).find(t=>t.parentTaskId===parent.id && t.id!==task.id && !['cancelled','denied'].includes(t.status))
      if(other || parent.sessionState==='closed') throw fault('STALE_TASK')
    }
    if(!fs.existsSync(task.worktree?.path || task.workFolder)) throw fault('WORKSPACE_MISSING')
    const approval=consumeApproval(LOG_DIR,task)
    task.approvalState='consumed';task.approvedDeviceId=approval.deviceId
    task.status='starting'
    persistTask(task) // Consumed before launch; a crash in this window never auto-replays.
    const worker=spawn(process.execPath,[fileURLToPath(import.meta.url),'--worker-task',task.id],{
      env:process.env,stdio:'ignore',detached:true,windowsHide:true})
    task.workerPid=worker.pid || null
    worker.on('error',e=>{
      const raw=readTask(LOG_DIR,task.id)
      if(raw.status==='starting') {raw.status='failed';raw.errorCode='SPAWN_FAILED';raw.reason=e.message;atomicJson(stateFile(task.id),raw)}
    })
    persistTask(task)
    worker.unref()
  })
  const deadline=Date.now()+3000
  while(task.status==='starting' && Date.now()<deadline) {
    await new Promise(r=>setTimeout(r,25));refreshFromDisk(task)
  }
  return {...taskView(task),nextStep:'调用 task_wait(taskId) 获取进度；进度行不是最终答复。'}
}
function spawnTask(task) {
  const {id,prompt,permissionMode:mode,isolation,timeoutSeconds,budgetUsd,maxTurns}=task
  const cwd=task.worktree?.path || task.workFolder
  if(!fs.existsSync(cwd)) throw fault('WORKSPACE_MISSING')
  const cliArgs=buildCliArgs(task)
  task.executionStartedAt=nowIso();task.executionStartedAtMs=Date.now()
  task.startedAt=task.executionStartedAt;task.startedAtMs=task.executionStartedAtMs
  task.status='running';task.owned=true;task.decoder=new StringDecoder('utf8')
  task.heartbeatAt=nowIso()
  fs.writeFileSync(task.logFile,`# task ${id}\n# cwd ${cwd}\n# mode ${mode}\n# budget $${budgetUsd}\n# prompt:\n${prompt}\n`)
  const child=spawn(task.runnerConfig?.cliPath || CLi_PATH,cliArgs,{cwd,shell:false,detached:process.platform!=='win32',windowsHide:true,
    env:{...process.env,CLAUDE_CONFIG_DIR:task.configDir},stdio:['ignore','pipe','pipe']})
  task.child=child;task.pid=child.pid;activeTaskId=id
  persistTask(task)
  task.heartbeatTimer=setInterval(()=>{if(task.status==='running'){task.heartbeatAt=nowIso();persistTask(task)}},30000)
  if(typeof task.heartbeatTimer.unref==='function') task.heartbeatTimer.unref()
  child.stdout.on('data',chunk=>{consumeStdout(task,chunk);schedulePersist(task)})
  child.stderr.on('data',chunk=>{const text=chunk.toString('utf8');appendRaw(task,'stderr',text);pushTail(task,text);schedulePersist(task)})
  child.on('error',error=>{pushTail(task,error.message);task.errorCode='SPAWN_FAILED';task.reason='spawn_error';finish(task,-1,null)})
  child.on('close',(code,signal)=>{
    task.stdoutBuffer+=task.decoder.end()
    if(task.stdoutBuffer.trim()) handleStreamLine(task,task.stdoutBuffer.trim())
    task.stdoutBuffer=''
    finish(task,code,signal)
  })
  task.controlTimer=setInterval(()=>{
    try {
      const control=JSON.parse(fs.readFileSync(path.join(LOG_DIR,'controls',task.id+'.cancel.json'),'utf8'))
      if(control.workerPid===process.pid && task.status==='running') {task.reason='cancelled';killTree(task,'cancelled')}
    } catch(e) {if(e.code!=='ENOENT') log('control read failed',e.message)}
  },200)
  task.timer=setTimeout(()=>{if(task.status==='running'){task.reason='timeout';killTree(task,'timeout')}},timeoutSeconds*1000)
  return taskView(task)
}

function getTask(taskId) {
  validId(taskId)
  let task=tasks.get(taskId)
  if(!task) {task=hydrateTask(readTask(LOG_DIR,taskId));tasks.set(taskId,task)}
  refreshFromDisk(task)
  return task
}

async function awaitTask(task, waitSeconds) {
  if (!(waitSeconds > 0)) return
  const deadline = Date.now() + waitSeconds * 1000
  while (LIVE.has(task.status) && Date.now() < deadline) {
    refreshFromDisk(task)
    if (!LIVE.has(task.status)) return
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

  refreshFromDisk(task)
  await awaitTask(task, waitSeconds)
  return {
    ...taskView(task),
    nextStep:
      task.status === 'awaiting_approval' ? '等待手机批准；批准落盘后调用 task_run。' :
      task.status === 'denied' ? '手机已拒绝，本请求不会执行。' :
      LIVE.has(task.status)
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

  refreshFromDisk(task)
  await awaitTask(task, waitSeconds)
  return {
    ...taskView(task),
    nextStep:
      task.status === 'awaiting_approval' ? '等待手机批准；批准落盘后调用 task_run。' :
      task.status === 'denied' ? '手机已拒绝，本请求不会执行。' :
      LIVE.has(task.status)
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
  const task=getTask(args.taskId)
  if (task.status==='awaiting_approval' || task.status==='denied' || task.status==='starting') {
    if(task.workerPid && pidAlive(task.workerPid)) throw fault('TASK_STARTING','Retry cancellation after worker starts.')
    task.status='cancelled';task.reason='cancelled';task.approvalState='cancelled'
    task.endedAt=nowIso();task.endedAtMs=Date.now();persistTask(task)
  } else if(task.status==='running') {
    if(task.owned) {task.reason='cancelled';killTree(task,'cancelled')}
    else if(pidAlive(task.workerPid)) {
      atomicJson(path.join(LOG_DIR,'controls',task.id+'.cancel.json'),{taskId:task.id,workerPid:task.workerPid,requestedAt:nowIso()})
      task.reason='cancelled' // Do not overwrite the worker-owned task snapshot.
    }
    else {throw fault('PROCESS_IDENTITY_UNVERIFIED','Worker is gone; inspect the CLI process before any manual termination. PID alone is insufficient.')} 
  }
  return taskView(task)
}

async function cancelAndVerify(args) {
  withLock(LOG_DIR,()=>cancelTask(args))
  const deadline=Date.now()+10000
  while(Date.now()<deadline) {
    const task=getTask(args.taskId)
    if(!LIVE.has(task.status) && !pidAlive(task.pid)) return {...taskView(task),processExited:true}
    if(task.errorCode==='CANCEL_FAILED') throw fault('CANCEL_FAILED')
    await new Promise(r=>setTimeout(r,100))
  }
  throw fault('CANCEL_NOT_CONFIRMED','Task process exit could not be confirmed; retry status.')
}

function cleanupTask(args) {
  const taskId = typeof args?.taskId === 'string' ? args.taskId : ''
  if (!taskId) throw new Error('taskId is required')
  const task = getTask(taskId)
  const family=allTasks(LOG_DIR).filter(t=>(t.rootTaskId || t.id)===(task.rootTaskId || task.id))
  if(family.some(t=>LIVE.has(hydrateTask(t).status) || t.status==='awaiting_approval')) throw fault('TASK_BUSY')
  if(args.endSession===true) {
    for(const raw of family) {const closed=hydrateTask(raw);closed.sessionState='closed';persistTask(closed)}
    task.sessionState='closed'
  }
  if(family.some(t=>t.sessionId && t.sessionState!=='closed') && !args.endSession) throw fault('SESSION_ACTIVE','Use task_cleanup(taskId,endSession:true) to explicitly close this session family.')

  const result = { taskId, removed: false, keptBranch: null, deletedBranch: null, reason: null }
  if (!task.worktree) {
    result.reason = 'no worktree'
    return result
  }

  const { repo, path: dir, branch, base } = task.worktree
  try {
    // 只有「没有任何新提交」的分支才删；有提交就保留，避免丢工作
    const branchExists = !!runGit(repo, ['branch', '--list', branch]).trim()
    let commits = branchExists ? null : 0
    if (branchExists) try { commits = Number(runGit(repo, ['rev-list', '--count', `${base}..${branch}`]) || '0') } catch { commits = null }
    if (fs.existsSync(dir)) {
      try { runGit(repo, ['worktree', 'remove', '--force', dir]) }
      catch (error) { if (fs.existsSync(dir)) throw error }
    }
    result.removed = true
    if (commits === 0) {
      if (!branchExists) result.deletedBranch = branch
      else try { runGit(repo, ['branch', '-D', branch]); result.deletedBranch = branch }
      catch (error) { if (runGit(repo, ['branch', '--list', branch]).trim()) throw error; result.deletedBranch = branch }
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
  loadTasks()
  // 单个状态文件被外部删除（手工清理、disk error）不应该让整个列表失败：跳过并摘掉缓存项。
  for(const task of [...tasks.values()]) {
    try { refreshFromDisk(task) }
    catch(e) { if(e.code === 'TASK_UNKNOWN') { tasks.delete(task.id); continue } throw e }
  }
  pruneTasks()
  const items = [...tasks.values()].map((task) => ({
    taskId: task.id,
    status: task.status,
    startedAt: task.startedAt,
    elapsedMs: (task.endedAt ? task.endedAtMs : Date.now()) - task.startedAtMs,
    workFolder: task.workFolder,
    worktreeBranch: task.worktree?.branch ?? null,
    usd: Number(estimateUsd(task.usage, task.runnerConfig?.price || PRICE).toFixed(4)),
    reason: task.reason ?? null,
    errorCode: task.errorCode ?? null,
    approvedBy: task.approvedDeviceId ?? null,
    reportedCostUsd: task.reportedCostUsd ?? null,
    changes: task.worktree?.branch ? { branch: task.worktree.branch, worktree: task.worktree.path } : null,
  }))
  return { count: items.length, tasks: items, activeTaskId, runtimeConfig: RUNTIME_CONFIG }
}

function selfCheck() {
  const fail = (item, value, action) => log(`[selfcheck] FAIL ${item} ${value} ${action}`)
  // 兜底目录不存在时自动创建，保证新机器开箱能跑（不指向家目录，避免读取范围过大）。
  if (isFallbackWorkspace(DEFAULT_WORKSPACE)) {
    try { fs.mkdirSync(DEFAULT_WORKSPACE, { recursive: true }) } catch {}
    log(`[selfcheck] WARN workspace 未找到项目仓库，已回退到专属目录 ${DEFAULT_WORKSPACE}；如需使用自己的项目请设置 FJK_TASK_DEFAULT_WORKSPACE`)
  }
  try { if (!fs.statSync(DEFAULT_WORKSPACE).isDirectory()) throw new Error('not-directory'); fs.accessSync(DEFAULT_WORKSPACE, fs.constants.R_OK) } catch { fail('workspace', DEFAULT_WORKSPACE, '设置 FJK_TASK_DEFAULT_WORKSPACE 为可读目录') }
  try { runGit(DEFAULT_WORKSPACE, ['rev-parse', '--is-inside-work-tree']) } catch { log(`[selfcheck] WARN git ${DEFAULT_WORKSPACE} 不是 git 仓库；worktree 隔离不可用`) }
  if (!fs.existsSync(CLi_PATH)) fail('cliPath', CLi_PATH, '设置 FJK_TASK_CMD 或安装 Claude CLI')
  try { fs.mkdirSync(LOG_DIR, {recursive:true}); const p=path.join(LOG_DIR, `.selfcheck-${process.pid}`); fs.writeFileSync(p, 'ok'); fs.unlinkSync(p) } catch { fail('logDir', LOG_DIR, '设置 FJK_TASK_LOG_DIR 为可写目录') }
  log(`[config] workspace=${DEFAULT_WORKSPACE} configDir=${CLAUDE_CONFIG_DIR} cliPath=${CLi_PATH}`)
}

function pruneTasks() {
  const files = [...tasks.values()].filter(t => !LIVE.has(t.status) && t.status !== 'awaiting_approval')
    .sort((a,b) => (b.endedAtMs || b.startedAtMs) - (a.endedAtMs || a.startedAtMs))
  const cutoff = Date.now() - RETENTION_DAYS * 86400000
  for (const task of files) {
    const stale = (task.endedAtMs || task.startedAtMs) < cutoff
    const overLimit = files.indexOf(task) >= RETENTION_MAX
    if (stale || overLimit) {
      try { fs.unlinkSync(stateFile(task.id)); tasks.delete(task.id) } catch (e) { if (e.code !== 'ENOENT') log('retention cleanup failed:', e.message) }
    }
  }
}


const TOOLS = [
  {
    name: 'task_start',
    description:
      'Prepare a Claude Code task. Returns awaiting_approval without spawning. Phone approves, then call task_run. Every run has a fresh approval.',
    inputSchema: {
      type: 'object',
      properties: {
        recoveryFromTaskId: {type:'string',description:'Explicit fresh-session recovery in the retained workspace; history is not restored.'},
        prompt: { type: 'string', description: 'Full natural-language instruction for the worker.' },
        workFolder: {
          type: 'string',
          description:
            'Optional. Absolute path inside the allowed roots; defaults to the project workspace (FJK_TASK_DEFAULT_WORKSPACE). Callers normally omit it.',
        },
        permissionMode: {
          type: 'string',
          enum: ['plan', 'acceptEdits'],
          description: 'Defaults to plan; every run requires phone approval.',
        },
        isolation: {
          type: 'string',
          enum: ['worktree', 'none'],
          description: 'worktree (default) creates a temp branch/worktree; none runs directly in workFolder.',
        },
        timeoutSeconds: { type: 'number', description: 'Hard timeout; default 900.' },
        budgetUsd: { type: 'number', description: 'Estimated USD cap; job is killed when exceeded. 0 = unlimited.' },
        maxTurns: { type: 'number', description: 'Claude Code --max-turns cap; default 44.' },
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
    description: 'After review, explicitly end the session with endSession:true before cleanup. Removes the worktree forcibly; retains branches that contain new commits.',
    inputSchema: {
      type: 'object',
      properties: { taskId: { type: 'string' }, endSession: {type:'boolean',description:'Explicitly close session family before deleting its worktree.'} },
      required: ['taskId'],
    },
  },
  {
    name: 'task_list',
    description: 'List persisted tasks, including previous MCP instances.',
    inputSchema: { type: 'object', properties: {} },
  },
]

TOOLS.push({name:'task_run',description:'Run a task only after a trusted phone approval is persisted. Idempotent; never approves.',inputSchema:{type:'object',properties:{taskId:{type:'string'}},required:['taskId'],additionalProperties:false}})
TOOLS.push({name:'task_continue',description:'Prepare next turn in the latest task session and original workspace. Requires fresh phone approval; defaults plan.',inputSchema:{type:'object',properties:{taskId:{type:'string'},prompt:{type:'string'},permissionMode:{type:'string',enum:['plan','acceptEdits']},budgetUsd:{type:'number',minimum:0},maxTurns:{type:'integer',minimum:1},timeoutSeconds:{type:'number',minimum:1}},required:['taskId','prompt'],additionalProperties:false}})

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
    if (name === 'task_start') payload = withLock(LOG_DIR,()=>startTask(args))
    else if (name === 'task_continue') payload = withLock(LOG_DIR,()=>continueTask(args))
    else if (name === 'task_run') payload = await runTask(args)
    else if (name === 'task_status') payload = await statusTask(args)
    else if (name === 'task_wait') payload = await waitTask(args)
    else if (name === 'task_cancel') payload = withLock(LOG_DIR,()=>cancelTask(args))
    else if (name === 'task_cleanup') payload = withLock(LOG_DIR,()=>cleanupTask(args))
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

const workerIndex=process.argv.indexOf('--worker-task')
const runIndex=process.argv.indexOf('--run-task')
const createIndex=process.argv.indexOf('--create-task')
const cancelIndex=process.argv.indexOf('--cancel-task')
const continueIndex=process.argv.indexOf('--continue-task')
const cleanupIndex=process.argv.indexOf('--cleanup-task')
if(cancelIndex>=0) {
  try {console.log(JSON.stringify(await cancelAndVerify({taskId:process.argv[cancelIndex+1]})))}
  catch(e) {console.log(JSON.stringify({code:e.code||'ERROR',error:e.message}));process.exitCode=1}
} else if(createIndex>=0) {
  try {console.log(JSON.stringify(createHardTask(JSON.parse(fs.readFileSync(process.argv[createIndex+1],'utf8')))))}
  catch(e) {console.log(JSON.stringify({code:e.code||'ERROR',error:e.message}));process.exitCode=1}
} else if(cleanupIndex>=0) {
  try {
    const endSession=process.argv.includes('--end-session')
    console.log(JSON.stringify(withLock(LOG_DIR,()=>cleanupTask({taskId:process.argv[cleanupIndex+1],endSession}))))
  }
  catch(e) {console.log(JSON.stringify({code:e.code||'ERROR',error:e.message}));process.exitCode=1}
} else if(continueIndex>=0) {
  try {
    const prompt=fs.readFileSync(process.argv[continueIndex+2],'utf8')
    const permissionMode=process.env.FJK_TASK_PERMISSION_MODE||'plan'
    console.log(JSON.stringify(withLock(LOG_DIR,()=>continueTask({taskId:process.argv[continueIndex+1],prompt,permissionMode},{route:'hard'}))))
  } catch(e) {console.log(JSON.stringify({code:e.code||'ERROR',error:e.message}));process.exitCode=1}
} else if(workerIndex>=0) {
  try {
    const workerTaskId=process.argv[workerIndex+1]
    let raw=readTask(LOG_DIR,workerTaskId)
    const deadline=Date.now()+5000
    while(!raw.workerPid && Date.now()<deadline) {await new Promise(r=>setTimeout(r,20));raw=readTask(LOG_DIR,workerTaskId)}
    const task=hydrateTask(raw)
    if(task.status!=='starting' || task.approvalState!=='consumed' || task.workerPid!==process.pid) throw fault('WORKER_NOT_ADMITTED')
    tasks.set(task.id,task)
    process.on('SIGTERM',()=>{task.reason='cancelled';killTree(task,'cancelled')})
    process.on('SIGINT',()=>{task.reason='cancelled';killTree(task,'cancelled')})
    spawnTask(task)
  } catch(e) {
    try { const task=hydrateTask(readTask(LOG_DIR,process.argv[workerIndex+1]));task.status='failed';task.errorCode=e.code||'WORKER_FAILED';task.reason=e.message;persistTask(task) } catch {}
    log(e);process.exitCode=1
  }
} else if(runIndex>=0) {
  try {console.log(JSON.stringify(await runTask({taskId:process.argv[runIndex+1]},'phone-control-plane')))}
  catch(e) {console.log(JSON.stringify({code:e.code||'ERROR',error:e.message}));process.exitCode=1}
} else {
  const rl=readline.createInterface({input:process.stdin})
  rl.on('line',line=>{try {const value=line.trim();if(value) handle(JSON.parse(value))}catch(e){log('bad json line',e.message)}})
  function shutdown() {
    // Workers own execution/timeouts/budget and survive MCP restarts. Never kill them here.
    rl.close();process.exit(0)
  }
  process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);process.stdin.on('end',shutdown)
  loadTasks()
  selfCheck()
  log(`ready v=${SERVER_VERSION} cli=${CLi_PATH} logDir=${LOG_DIR}`)
}
