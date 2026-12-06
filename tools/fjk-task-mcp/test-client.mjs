#!/usr/bin/env node
/**
 * fjk-task MCP 自测（不花钱）：用 node 当假 CLI，验证 start/status/cancel/busy/timeout。
 * 用法：node tools/fjk-task-mcp/test-client.mjs
 */

import { spawn } from 'node:child_process'
import readline from 'node:readline'
import path from 'node:path'
import fs from 'node:fs'

const SERVER = new URL('./server.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const WORK = path.resolve('.tmp', 'task-self-test')
fs.mkdirSync(WORK, { recursive: true })

const STUB_FAST = ['-e', "console.log('stub-start');setTimeout(()=>{console.log('stub-done')},3000)"]
const STUB_SLOW = ['-e', "console.log('slow-start');setTimeout(()=>{console.log('slow-done')},60000)"]

function startServer(extraEnv) {
  const child = spawn(process.execPath, [SERVER], {
    env: {
      ...process.env,
      FJK_TASK_LOG_DIR: path.resolve('.tmp', 'task-self-test-logs'),
      FJK_TASK_ALLOWED_ROOTS: path.resolve('.'),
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

function payloadOf(response) {
  return JSON.parse(response.result.content[0].text)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failures = 0

function check(name, condition, detail) {
  if (condition) console.log(`  ✓ ${name}`)
  else {
    failures += 1
    console.log(`  ✗ ${name}${detail ? ' → ' + JSON.stringify(detail) : ''}`)
  }
}

async function main() {
  console.log('== 1. 协议与工具清单 ==')
  const { child, request } = startServer({
    FJK_TASK_CMD: process.execPath,
    FJK_TASK_ARGS_JSON: JSON.stringify(STUB_FAST),
    FJK_TASK_TIMEOUT_SECONDS: '30',
  })

  const init = await request('initialize', { protocolVersion: '2024-11-05' })
  check('initialize 返回 serverInfo', init.result?.serverInfo?.name === 'fjk-task', init.result)

  const list = await request('tools/list', {})
  const names = (list.result?.tools ?? []).map((t) => t.name)
  check('暴露 4 个工具', names.length === 4 && names.includes('task_start'), names)

  console.log('== 2. start 立即返回 ==')
  const started = await request('tools/call', {
    name: 'task_start',
    arguments: { prompt: 'self-test', workFolder: WORK, timeoutSeconds: 30 },
  })
  const startedAt = Date.now()
  const startPayload = payloadOf(started)
  check('taskId 存在且 running', startPayload.status === 'running' && !!startPayload.taskId, startPayload)
  check('start 不阻塞（<1500ms）', Date.now() - startedAt < 1500, Date.now() - startedAt)
  check('plan 是默认权限模式', startPayload.permissionMode === 'plan', startPayload.permissionMode)

  console.log('== 3. 单并发 ==')
  const busy = await request('tools/call', {
    name: 'task_start',
    arguments: { prompt: 'second', workFolder: WORK },
  })
  check('第二个任务被 TASK_BUSY 拒绝', busy.result?.isError === true && payloadOf(busy).code === 'TASK_BUSY', payloadOf(busy))

  console.log('== 4. 运行中看状态 ==')
  await sleep(1200)
  const mid = payloadOf(await request('tools/call', { name: 'task_status', arguments: { taskId: startPayload.taskId } }))
  check('运行中状态为 running', mid.status === 'running', mid.status)
  check('可见输出尾巴', mid.tail.includes('stub-start'), mid.tail)

  console.log('== 5. 跑完变 completed ==')
  await sleep(3000)
  const done = payloadOf(await request('tools/call', { name: 'task_status', arguments: { taskId: startPayload.taskId } }))
  check('状态 completed 且 exitCode 0', done.status === 'completed' && done.exitCode === 0, done)
  check('输出尾巴含 stub-done', done.tail.includes('stub-done'), done.tail.slice(-200))
  check('日志文件存在', fs.existsSync(done.logFile), done.logFile)

  console.log('== 6. workFolder 白名单 ==')
  const outside = await request('tools/call', {
    name: 'task_start',
    arguments: { prompt: 'x', workFolder: 'C:\\Windows' },
  })
  check('越界目录被拒', outside.result?.isError === true, payloadOf(outside))

  console.log('== 7. cancel 杀进程树 ==')
  const slow = payloadOf(
    await request('tools/call', {
      name: 'task_start',
      arguments: { prompt: 'slow', workFolder: WORK, timeoutSeconds: 120 },
    }),
  )
  await sleep(800)
  const cancelled = payloadOf(await request('tools/call', { name: 'task_cancel', arguments: { taskId: slow.taskId } }))
  await sleep(1500)
  const afterCancel = payloadOf(await request('tools/call', { name: 'task_status', arguments: { taskId: slow.taskId } }))
  check('cancel 后不再是 running', afterCancel.status !== 'running', afterCancel.status)
  check('cancel 记录原因', cancelled.reason === 'cancelled', cancelled.reason)

  child.kill()

  console.log('== 8. 超时自动杀 ==')
  const second = startServer({
    FJK_TASK_CMD: process.execPath,
    FJK_TASK_ARGS_JSON: JSON.stringify(STUB_SLOW),
    FJK_TASK_ALLOWED_ROOTS: path.resolve('.'),
  })
  const t = payloadOf(
    await second.request('tools/call', {
      name: 'task_start',
      arguments: { prompt: 'timeout', workFolder: WORK, timeoutSeconds: 1 },
    }),
  )
  await sleep(3000)
  const timedOut = payloadOf(
    await second.request('tools/call', { name: 'task_status', arguments: { taskId: t.taskId } }),
  )
  check('超时后状态 failed', timedOut.status === 'failed', timedOut.status)
  check('超时原因记录为 timeout', timedOut.reason === 'timeout', timedOut.reason)
  second.child.kill()

  console.log('')
  console.log(failures === 0 ? 'ALL PASS' : `${failures} CHECK(S) FAILED`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((error) => {
  console.error('test crashed:', error)
  process.exit(2)
})
