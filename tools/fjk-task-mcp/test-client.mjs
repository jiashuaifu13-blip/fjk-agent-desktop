#!/usr/bin/env node
/**
 * fjk-task MCP 自测（不花钱）：用 node 当假 CLI，验证协议、异步、单并发、取消、超时、
 * worktree 隔离、预算上限、cleanup。
 * 用法：node tools/fjk-task-mcp/test-client.mjs
 */

import { spawn, execFileSync } from 'node:child_process'
import readline from 'node:readline'
import path from 'node:path'
import fs from 'node:fs'

const SERVER = new URL('./server.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const ROOT = path.resolve('.')
const WORK = path.join(ROOT, '.tmp', 'task-self-test')
const WT_ROOT = path.join(ROOT, '.tmp', 'task-self-test-worktrees')
const REPO = path.join(ROOT, '.tmp', 'task-self-test-repo')
const LOGS = path.join(ROOT, '.tmp', 'task-self-test-logs')

for (const dir of [WORK, WT_ROOT, LOGS]) {
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
}

// 建一个一次性 git 仓库，供 worktree 隔离测试
fs.rmSync(REPO, { recursive: true, force: true })
fs.mkdirSync(REPO, { recursive: true })
const git = (args, cwd = REPO) =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], {
    cwd,
    encoding: 'utf8',
  })
git(['init', '-q'])
fs.writeFileSync(path.join(REPO, 'README.md'), 'self-test repo\n')
git(['add', '.'])
git(['commit', '-q', '-m', 'init'])

const printCwd = ['-e', "console.log(process.cwd());setTimeout(()=>console.log('stub-done'),1500)"]
const sleepStub = ['-e', "console.log('slow-start');setTimeout(()=>console.log('slow-done'),60000)"]
const budgetStub = [
  '-e',
  [
    "const emit=(o)=>console.log(JSON.stringify(o));",
    "emit({type:'assistant',message:{usage:{input_tokens:2000000,output_tokens:0},content:[{type:'text',text:'burning budget'}]}});",
    'setTimeout(()=>{},60000);',
  ].join(''),
]

function startServer(extraEnv) {
  const child = spawn(process.execPath, [SERVER], {
    env: {
      ...process.env,
      FJK_TASK_LOG_DIR: LOGS,
      FJK_TASK_WORKTREE_ROOT: WT_ROOT,
      FJK_TASK_ALLOWED_ROOTS: ROOT,
      ...extraEnv,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  child.stderr.on('data', (chunk) => process.stderr.write('[server] ' + chunk.toString()))
  const rl = readline.createInterface({ input: child.stdout })
  const pending = new Map()
  let nextId = 1
  rl.on('line', (line) => {
    const text = line.trim()
    if (!text) return
    const message = JSON.parse(text)
    const waiter = pending.get(message.id)
    if (waiter) {
      pending.delete(message.id)
      waiter(message)
    }
  })
  function request(method, params) {
    const id = nextId++
    return new Promise((resolve) => {
      pending.set(id, resolve)
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  }
  return { child, request }
}

const payloadOf = (response) => JSON.parse(response.result.content[0].text)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failures = 0

function check(name, condition, detail) {
  if (condition) console.log(`  ✓ ${name}`)
  else {
    failures += 1
    console.log(`  ✗ ${name}${detail !== undefined ? ' → ' + JSON.stringify(detail) : ''}`)
  }
}

async function main() {
  console.log('== 1. 协议与工具清单 ==')
  const { child, request } = startServer({
    FJK_TASK_CMD: process.execPath,
    FJK_TASK_ARGS_JSON: JSON.stringify(printCwd),
    FJK_TASK_TIMEOUT_SECONDS: '30',
    FJK_TASK_ISOLATION: 'none',
  })
  const init = await request('initialize', { protocolVersion: '2024-11-05' })
  check('initialize 返回 serverInfo', init.result?.serverInfo?.name === 'fjk-task', init.result)
  const tools = await request('tools/list', {})
  const names = (tools.result?.tools ?? []).map((t) => t.name)
  check('6 个工具（含 task_wait / task_cleanup）', names.length === 6 && names.includes('task_wait') && names.includes('task_cleanup'), names)

  console.log('== 2. isolation=none：start 立即返回 ==')
  const t0 = Date.now()
  const started = payloadOf(
    await request('tools/call', {
      name: 'task_start',
      arguments: { prompt: 'self-test', workFolder: WORK, timeoutSeconds: 30 },
    }),
  )
  check('running + taskId', started.status === 'running' && !!started.taskId, started.status)
  check('start 不阻塞（<1500ms）', Date.now() - t0 < 1500, Date.now() - t0)
  check('默认 plan 模式', started.permissionMode === 'plan', started.permissionMode)
  check('isolation=none 且无 worktree', started.isolation === 'none' && started.worktree === null, started.isolation)

  console.log('== 3. 单并发 ==')
  const busy = payloadOf(
    await request('tools/call', { name: 'task_start', arguments: { prompt: 'x', workFolder: WORK } }),
  )
  check('第二个任务被 TASK_BUSY 拒绝', busy.code === 'TASK_BUSY', busy)

  console.log('== 4. 跑完 completed ==')
  await sleep(2600)
  const done = payloadOf(await request('tools/call', { name: 'task_status', arguments: { taskId: started.taskId } }))
  check('completed + exit 0', done.status === 'completed' && done.exitCode === 0, done.status)
  check('尾巴里有 cwd', done.tail.includes(WORK), done.tail.slice(-160))
  check('日志文件存在', fs.existsSync(done.logFile), done.logFile)

  console.log('== 5. workFolder 白名单 ==')
  const outside = payloadOf(
    await request('tools/call', { name: 'task_start', arguments: { prompt: 'x', workFolder: 'C:\\Windows' } }),
  )
  check('越界目录被拒', outside.error !== undefined, outside)

  console.log('== 6. worktree 隔离 ==')
  const wt = payloadOf(
    await request('tools/call', {
      name: 'task_start',
      arguments: { prompt: 'wt', workFolder: REPO, isolation: 'worktree', timeoutSeconds: 30 },
    }),
  )
  check('worktree 信息齐全', !!wt.worktree?.path && !!wt.worktree?.branch, wt.worktree)
  check('worktree 目录已创建', fs.existsSync(wt.worktree.path), wt.worktree.path)
  check('分支名带任务号', String(wt.worktree.branch).startsWith('fjk/task/'), wt.worktree.branch)
  await sleep(2200)
  const wtDone = payloadOf(await request('tools/call', { name: 'task_status', arguments: { taskId: wt.taskId } }))
  check('worker 在 worktree 里跑', wtDone.tail.includes(WT_ROOT), wtDone.tail.slice(-160))
  const branches = execFileSync('git', ['-C', REPO, 'branch', '--list'], { encoding: 'utf8' })
  check('主仓库出现隔离分支', branches.includes(wt.worktree.branch), branches.trim())
  const statusClean = execFileSync('git', ['-C', REPO, 'status', '--porcelain'], { encoding: 'utf8' })
  check('主工作树仍干净', statusClean.trim() === '', statusClean)

  console.log('== 7. cleanup：无提交删分支，有提交留分支 ==')
  const cleaned = payloadOf(
    await request('tools/call', { name: 'task_cleanup', arguments: { taskId: wt.taskId } }),
  )
  check('已删除 worktree', cleaned.removed === true && !fs.existsSync(wt.worktree.path), cleaned)
  const branchesAfter = execFileSync('git', ['-C', REPO, 'branch', '--list'], { encoding: 'utf8' })
  check('无提交 → 分支被删', !branchesAfter.includes(wt.worktree.branch), branchesAfter.trim())

  const wt2 = payloadOf(
    await request('tools/call', {
      name: 'task_start',
      arguments: { prompt: 'wt2', workFolder: REPO, isolation: 'worktree', timeoutSeconds: 30 },
    }),
  )
  await sleep(2200)
  fs.writeFileSync(path.join(wt2.worktree.path, 'worker.txt'), 'work\n')
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '.'], {
    cwd: wt2.worktree.path,
  })
  execFileSync(
    'git',
    ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'worker commit'],
    { cwd: wt2.worktree.path },
  )
  const cleaned2 = payloadOf(
    await request('tools/call', { name: 'task_cleanup', arguments: { taskId: wt2.taskId } }),
  )
  const branchesAfter2 = execFileSync('git', ['-C', REPO, 'branch', '--list'], { encoding: 'utf8' })
  check('有提交 → 分支保留', cleaned2.commits === 1 && branchesAfter2.includes(wt2.worktree.branch), cleaned2)
  check('主工作树仍干净', execFileSync('git', ['-C', REPO, 'status', '--porcelain'], { encoding: 'utf8' }).trim() === '')

  console.log('== 8. cancel 杀进程树 ==')
  const slow = payloadOf(
    await request('tools/call', {
      name: 'task_start',
      arguments: { prompt: 'slow', workFolder: WORK, timeoutSeconds: 120 },
    }),
  )
  await sleep(700)
  const cancelled = payloadOf(await request('tools/call', { name: 'task_cancel', arguments: { taskId: slow.taskId } }))
  await sleep(1500)
  const afterCancel = payloadOf(
    await request('tools/call', { name: 'task_status', arguments: { taskId: slow.taskId } }),
  )
  check('cancel 后不再 running', afterCancel.status !== 'running', afterCancel.status)
  check('cancel 记录原因', cancelled.reason === 'cancelled', cancelled.reason)

  child.kill()
  await sleep(300)

  console.log('== 9. 超时自动杀 ==')
  const s2 = startServer({
    FJK_TASK_CMD: process.execPath,
    FJK_TASK_ARGS_JSON: JSON.stringify(sleepStub),
    FJK_TASK_ISOLATION: 'none',
  })
  const t1 = payloadOf(
    await s2.request('tools/call', {
      name: 'task_start',
      arguments: { prompt: 'timeout', workFolder: WORK, timeoutSeconds: 1 },
    }),
  )
  await sleep(3000)
  const timedOut = payloadOf(await s2.request('tools/call', { name: 'task_status', arguments: { taskId: t1.taskId } }))
  check('超时后 failed', timedOut.status === 'failed', timedOut.status)
  check('原因 timeout', timedOut.reason === 'timeout', timedOut.reason)
  s2.child.kill()
  await sleep(300)

  console.log('== 10. 预算上限（实时估算）==')
  const s3 = startServer({
    FJK_TASK_CMD: process.execPath,
    FJK_TASK_ARGS_JSON: JSON.stringify(budgetStub),
    FJK_TASK_ISOLATION: 'none',
  })
  const b1 = payloadOf(
    await s3.request('tools/call', {
      name: 'task_start',
      arguments: { prompt: 'budget', workFolder: WORK, budgetUsd: 0.01, timeoutSeconds: 60 },
    }),
  )
  await sleep(2500)
  const over = payloadOf(await s3.request('tools/call', { name: 'task_status', arguments: { taskId: b1.taskId } }))
  check('超预算被杀', over.status === 'failed', over.status)
  check('原因 budget_exceeded', over.reason === 'budget_exceeded', over.reason)
  check('估算金额已记录', over.usage.estimatedUsd > 0.01, over.usage)
  s3.child.kill()

  console.log('== 11. 长轮询 + progressLine ==')
  const s4 = startServer({
    FJK_TASK_CMD: process.execPath,
    FJK_TASK_ARGS_JSON: JSON.stringify(['-e', "console.log('lp-start');setTimeout(()=>console.log('lp-done'),4000)"]),
    FJK_TASK_ISOLATION: 'none',
  })
  const lp = payloadOf(
    await s4.request('tools/call', {
      name: 'task_start',
      arguments: { prompt: 'longpoll', workFolder: WORK, timeoutSeconds: 60 },
    }),
  )
  check('running 的 progressLine 带 ⏳', String(lp.progressLine).startsWith('⏳'), lp.progressLine)
  const waitStart = Date.now()
  const waited = payloadOf(
    await s4.request('tools/call', {
      name: 'task_status',
      arguments: { taskId: lp.taskId, waitSeconds: 30 },
    }),
  )
  const waitedMs = Date.now() - waitStart
  check('长轮询在任务结束时立即返回', waited.status === 'completed' && waitedMs < 9000, {
    status: waited.status,
    waitedMs,
  })
  check('completed 的 progressLine 带 ✅', String(waited.progressLine).startsWith('✅'), waited.progressLine)

  const started2 = payloadOf(
    await s4.request('tools/call', {
      name: 'task_start',
      arguments: { prompt: 'wait-tool', workFolder: WORK, timeoutSeconds: 60 },
    }),
  )
  check('task_start 返回 nextStep 提示', String(started2.nextStep).includes('task_wait'), started2.nextStep)
  const waitStart2 = Date.now()
  const w = payloadOf(
    await s4.request('tools/call', { name: 'task_wait', arguments: { taskId: started2.taskId } }),
  )
  check('task_wait 阻塞到结束', w.status === 'completed' && Date.now() - waitStart2 < 9000, {
    status: w.status,
    ms: Date.now() - waitStart2,
  })
  check('task_wait 返回 nextStep=已结束', String(w.nextStep).includes('已结束'), w.nextStep)
  s4.child.kill()

  console.log('== 12. 状态落盘：实例重启后仍可查 ==')
  const s5 = startServer({
    FJK_TASK_CMD: process.execPath,
    FJK_TASK_ARGS_JSON: JSON.stringify(printCwd),
    FJK_TASK_ISOLATION: 'none',
  })
  const p1 = payloadOf(
    await s5.request('tools/call', {
      name: 'task_start',
      arguments: { prompt: 'persist-1', workFolder: WORK, timeoutSeconds: 30 },
    }),
  )
  await sleep(2600)
  const before = payloadOf(
    await s5.request('tools/call', { name: 'task_status', arguments: { taskId: p1.taskId, waitSeconds: 0 } }),
  )
  const statePath = path.join(LOGS, `${p1.taskId}.json`)
  check('状态文件已落盘', fs.existsSync(statePath), statePath)
  check('落盘状态与内存一致', JSON.parse(fs.readFileSync(statePath, 'utf8')).status === before.status, before.status)

  s5.child.kill('SIGKILL')
  await sleep(700)
  const s6 = startServer({
    FJK_TASK_CMD: process.execPath,
    FJK_TASK_ARGS_JSON: JSON.stringify(printCwd),
    FJK_TASK_ISOLATION: 'none',
  })
  const after = payloadOf(
    await s6.request('tools/call', { name: 'task_status', arguments: { taskId: p1.taskId, waitSeconds: 0 } }),
  )
  check('新实例能查到旧任务（不再 unknown taskId）', after.status === before.status, {
    before: before.status,
    after: after.status,
  })

  const p2 = payloadOf(
    await s6.request('tools/call', {
      name: 'task_start',
      arguments: { prompt: 'persist-crash', workFolder: WORK, timeoutSeconds: 120, isolation: 'none' },
    }),
  )
  await sleep(800)
  const crashJson = JSON.parse(fs.readFileSync(path.join(LOGS, `${p2.taskId}.json`), 'utf8'))
  check('运行中任务带 pid', Number(crashJson.pid) > 0, crashJson.pid)
  s6.child.kill('SIGKILL')
  await sleep(700)
  const s7 = startServer({
    FJK_TASK_CMD: process.execPath,
    FJK_TASK_ARGS_JSON: JSON.stringify(printCwd),
    FJK_TASK_ISOLATION: 'none',
  })
  const revived = payloadOf(
    await s7.request('tools/call', { name: 'task_status', arguments: { taskId: p2.taskId, waitSeconds: 0 } }),
  )
  check('崩溃后不再假装 running', revived.status !== 'running', { status: revived.status, reason: revived.reason })
  try {
    execFileSync('taskkill', ['/PID', String(crashJson.pid), '/T', '/F'], { stdio: 'ignore' })
  } catch {
    /* 可能已退出 */
  }
  s7.child.kill()

  console.log('== 13. 省略 workFolder 时用默认工程目录 ==')
  const s9 = startServer({
    FJK_TASK_CMD: process.execPath,
    FJK_TASK_ARGS_JSON: JSON.stringify(printCwd),
    FJK_TASK_ISOLATION: 'none',
  })
  const d1 = payloadOf(
    await s9.request('tools/call', {
      name: 'task_start',
      arguments: { prompt: '默认工作区', timeoutSeconds: 30 },
    }),
  )
  check('默认 workFolder = 仓库根', d1.workFolder === ROOT, d1.workFolder)
  await sleep(2500)
  const d2 = payloadOf(
    await s9.request('tools/call', { name: 'task_status', arguments: { taskId: d1.taskId, waitSeconds: 0 } }),
  )
  check('默认工作区任务能跑完', d2.status === 'completed', d2.status)
  s9.child.kill()

  console.log('')
  console.log(failures === 0 ? 'ALL PASS' : `${failures} CHECK(S) FAILED`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((error) => {
  console.error('test crashed:', error)
  process.exit(2)
})
