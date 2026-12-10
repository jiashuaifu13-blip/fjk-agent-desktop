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
import { fileURLToPath } from 'node:url'
import { decideApproval, digestTask, atomicJson, withLock } from '../../extensions/fjk-approval/dist/task-store.mjs'
import plugin, { createTools, dispatch, trustedDevice } from '../../extensions/fjk-approval/dist/index.js'

const SERVER = fileURLToPath(new URL('./server.mjs', import.meta.url))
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

function startServer(extraEnv, autoApprove = true) {
  const child = spawn(process.execPath, [SERVER], {
    env: {
      ...process.env,
      FJK_TASK_LOG_DIR: LOGS,
      FJK_TASK_DEFAULT_WORKSPACE: ROOT,
      FJK_APPROVAL_DEVICE_ID: 'self-test-phone',
      CLAUDE_CONFIG_DIR: path.join(WORK,'claude-config'),
      FJK_TASK_WORKTREE_ROOT: WT_ROOT,
      FJK_TASK_ALLOWED_ROOTS: ROOT,
      ...extraEnv,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let stderr = ''
  child.stderr.on('data', (chunk) => { stderr += chunk.toString(); process.stderr.write('[server] ' + chunk.toString()) })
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
      waiter.resolve(message)
    }
  })
  child.on('exit',(code)=>{for(const p of pending.values())p.reject(new Error('MCP exited '+code));pending.clear()})
  function rawRequest(method,params) {
    const id=nextId++
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{pending.delete(id);reject(new Error(`RPC timeout: ${method}`))},15000)
      pending.set(id,{resolve:value=>{clearTimeout(timer);resolve(value)},reject:e=>{clearTimeout(timer);reject(e)}})
      child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n')
    })
  }
  async function request(method,params) {
    const response=await rawRequest(method,params)
    if(autoApprove && method==='tools/call' && params.name==='task_start' && !response.result?.isError) {
      const prepared=payloadOf(response)
      if(prepared.status==='awaiting_approval') {
        decideApproval(LOGS,{taskId:prepared.taskId,approvalId:prepared.approvalId,digest:prepared.requestDigest},'self-test-phone','approved')
        return rawRequest('tools/call',{name:'task_run',arguments:{taskId:prepared.taskId}})
      }
    }
    return response
  }

  return { child, request, getStderr: () => stderr }
}

const payloadOf = (response) => JSON.parse(response.result.content[0].text)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failures = 0
let passes = 0

function check(name, condition, detail) {
  if (condition) { passes += 1; console.log(`  ✓ ${name}`) }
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
  check('8 个工具（保留原 6 个，新增 run/continue）', names.length === 8 && names.includes('task_wait') && names.includes('task_cleanup'), names)

  const zombieId='p2-zombie-test'
  const zombie={v:2,id:zombieId,status:'running',pid:2147483647,workerPid:2147483647,startedAt:new Date().toISOString(),startedAtMs:Date.now()-60000,
    workFolder:WORK,worktree:null,isolation:'none',permissionMode:'plan',usage:{inputTokens:0,outputTokens:0,cacheReadTokens:0,cacheWriteTokens:0},tail:'',bytesOut:0,bytesErr:0,logFile:path.join(LOGS,zombieId+'.log')}
  fs.writeFileSync(path.join(LOGS,zombieId+'.json'),JSON.stringify(zombie))
  const zombieList=payloadOf(await request('tools/call',{name:'task_list',arguments:{}}))
  check('P2 僵尸 running 读取后收敛为 failed/INTERRUPTED',zombieList.tasks.some(t=>t.taskId===zombieId&&t.status==='failed'&&t.errorCode==='INTERRUPTED'))
  const afterZombie=payloadOf(await request('tools/call',{name:'task_start',arguments:{prompt:'after-zombie',workFolder:WORK,isolation:'none',timeoutSeconds:30}}))
  check('P2 僵尸状态不阻塞新任务',afterZombie.status==='running'&&!!afterZombie.taskId,afterZombie)
  if(afterZombie.taskId) {
    await sleep(1800)
    await request('tools/call',{name:'task_status',arguments:{taskId:afterZombie.taskId,waitSeconds:0}})
  }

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
  const cleanupAgain=payloadOf(await request('tools/call',{name:'task_cleanup',arguments:{taskId:wt.taskId}}))
  check('P2 worktree 清理重复执行幂等',cleanupAgain.removed===true&&cleanupAgain.reason===null,cleanupAgain)
  check('P2 worktree 消失后分支已不存在仍成功',!execFileSync('git',['-C',REPO,'branch','--list',wt.worktree.branch],{encoding:'utf8'}).trim())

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
    await s7.request('tools/call', { name: 'task_status', arguments: { taskId: p2.taskId, waitSeconds: 5 } }),
  )
  check('MCP 崩溃后独立 worker 仍能完成', revived.status !== 'running', { status: revived.status, reason: revived.reason })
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
  check('P3 默认工作区推导命中当前仓库根', d1.workFolder === ROOT, d1.workFolder)
  const listedConfig = payloadOf(await s9.request('tools/call',{name:'task_list',arguments:{}})).runtimeConfig
  check('P3 配置摘要包含 workspace 与 configDir', listedConfig?.workspace === ROOT && listedConfig?.configDir === path.join(WORK,'claude-config'), listedConfig)
  check('P3 启动自检完成且有效目录不报 workspace FAIL', s9.getStderr().includes('[config]') && !s9.getStderr().includes('[selfcheck] FAIL workspace'), s9.getStderr())
  // 造一个必然失败的场景：工作区指向不存在的目录，验证自检报 FAIL 但进程不退出。
  // （原断言检查 s9 的 stderr 里必须有 FAIL，但 s9 环境是正常的，永远不会有 FAIL。）
  const sBad = startServer({
    FJK_TASK_CMD: process.execPath,
    FJK_TASK_ARGS_JSON: JSON.stringify(printCwd),
    FJK_TASK_ISOLATION: 'none',
    FJK_TASK_DEFAULT_WORKSPACE: path.join(WORK, 'no-such-workspace-xyz'),
    FJK_TASK_ALLOWED_ROOTS: path.join(WORK, 'no-such-workspace-xyz'),
  })
  await sleep(2000)
  const badErr = sBad.getStderr()
  check('P3 工作区不存在时自检报 FAIL 且进程不退出',
    badErr.includes('[selfcheck] FAIL') && sBad.child.exitCode === null,
    badErr.slice(-400))
  sBad.child.kill()
  await sleep(2500)
  const d2 = payloadOf(
    await s9.request('tools/call', { name: 'task_status', arguments: { taskId: d1.taskId, waitSeconds: 0 } }),
  )
  check('默认工作区任务能跑完', d2.status === 'completed', d2.status)
  s9.child.kill()

  await sprintTests()

  console.log('== P2 保留策略与审计 ==')
  const retentionDir=path.join(ROOT,'.tmp','p2-retention-logs')
  fs.rmSync(retentionDir,{recursive:true,force:true});fs.mkdirSync(retentionDir,{recursive:true})
  const old=Date.now()-40*86400000
  const seed=(id,status,when)=>fs.writeFileSync(path.join(retentionDir,id+'.json'),JSON.stringify({v:2,id,status,pid:status==='running'?process.pid:null,workerPid:status==='running'?process.pid:null,heartbeatAt:new Date().toISOString(),approvalId:status==='awaiting_approval'?'approval_'+id:null,approvalExpiresAt:new Date(Date.now()+300000).toISOString(),startedAt:new Date(when).toISOString(),startedAtMs:when,endedAt:status==='running'||status==='awaiting_approval'?null:new Date(when).toISOString(),endedAtMs:status==='running'||status==='awaiting_approval'?0:when,workFolder:WORK,worktree:null,isolation:'none',permissionMode:'plan',usage:{inputTokens:0,outputTokens:0,cacheReadTokens:0,cacheWriteTokens:0},tail:'',bytesOut:0,bytesErr:0,logFile:path.join(retentionDir,id+'.log')}))
  seed('p2-old-done','completed',old);seed('p2-new-done','failed',Date.now());seed('p2-running','running',Date.now());seed('p2-pending','awaiting_approval',Date.now())
  const retention=startServer({FJK_TASK_LOG_DIR:retentionDir,FJK_TASK_RETENTION_DAYS:'30',FJK_TASK_RETENTION_MAX:'1'})
  const retained=payloadOf(await retention.request('tools/call',{name:'task_list',arguments:{}}))
  check('P2 保留策略清除超过天数的终态',!fs.existsSync(path.join(retentionDir,'p2-old-done.json')),retained)
  check('P2 保留策略按数量保留最新终态',fs.existsSync(path.join(retentionDir,'p2-new-done.json')))
  check('P2 保留策略不触碰 running/awaiting_approval',fs.existsSync(path.join(retentionDir,'p2-running.json'))&&fs.existsSync(path.join(retentionDir,'p2-pending.json')))
  check('P2 清理状态文件后 task_list 保留历史且含审计字段',(retained.tasks||[]).length===3&&Object.hasOwn(retained.tasks.find(t=>t.taskId==='p2-new-done')||{},'approvedBy')&&Object.hasOwn(retained.tasks.find(t=>t.taskId==='p2-new-done')||{},'changes'),retained)
  check('P2 task_list 审计记录成本字段',Object.hasOwn(retained.tasks.find(t=>t.taskId==='p2-new-done')||{},'usd'))
  check('P2 task_list 保留批准人字段',retained.tasks.find(t=>t.taskId==='p2-new-done')?.approvedBy===null)
  retention.child.kill();await sleep(150)
  const patchFixture=path.join(ROOT,'.tmp','claude-code-mcp-server.js')
  const patchScript=path.join(ROOT,'tools','patch-claude-code-mcp.mjs')
  fs.writeFileSync(patchFixture,"const claudeProcessArgs = ['--dangerously-skip-permissions', '-p', prompt];\n")
  execFileSync(process.execPath,[patchScript,'--server',patchFixture],{encoding:'utf8'})
  check('P2 补丁重装命令可对指定安装文件重打',fs.readFileSync(patchFixture,'utf8').includes("'--permission-mode', permissionMode"))
  execFileSync(process.execPath,[patchScript,'--check','--server',patchFixture],{encoding:'utf8'})
  check('P2 补丁重打入口可检查已应用状态',true)

  console.log('')
  console.log(failures === 0 ? 'ALL PASS' : `${failures} CHECK(S) FAILED`)
  console.log(`PASS=${passes} FAIL=${failures}`)
  process.exit(failures === 0 ? 0 : 1)
}

async function sprintTests() {
  console.log('== Sprint 1: sessions / approvals / plugin / cross-instance ==')
  const recordFile=path.join(WORK,'spawn-record.json')
  const stub=path.join(WORK,'session-cli.mjs')
  fs.writeFileSync(stub,String.raw`
import fs from 'node:fs';
const argv=process.argv.slice(3);
const prompt=argv[argv.indexOf('-p')+1];
const resume=argv.find(x=>x.startsWith('--resume='))?.slice(9);
const file=process.argv[2];
const old=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{spawnCount:0,runs:[]};
old.spawnCount++;old.runs.push({argv,cwd:process.cwd(),env:{CLAUDE_CONFIG_DIR:process.env.CLAUDE_CONFIG_DIR}});
fs.writeFileSync(file,JSON.stringify(old));
const emit=o=>console.log(JSON.stringify(o));
if(prompt==='missing-session'){console.error('No conversation found with session id');process.exit(1)}
const sid=resume || 'fake-session-42';
const init={type:'system',subtype:'init',session_id:prompt==='mismatch-init'?'alien':sid,permissionMode:argv[argv.indexOf('--permission-mode')+1]};
const line=JSON.stringify(init)+'\n';
process.stdout.write(line.slice(0,12));
setTimeout(()=>{
 process.stdout.write(line.slice(12));
 if(prompt==='budget-init') {emit({type:'assistant',message:{usage:{input_tokens:2000000},content:[]}});setTimeout(()=>{},60000);return}
 if(prompt==='hold-init'){setTimeout(()=>{},60000);return}
 const result=JSON.stringify({type:'result',session_id:prompt==='mismatch-result'?'alien':sid,result:'42',num_turns:1});
 setTimeout(()=>{process.stdout.write(result);},50);
},20);
`)
  const env={FJK_TASK_CMD:process.execPath,FJK_TASK_ARGS_JSON:JSON.stringify([stub,recordFile,'{{cliArgs}}']),FJK_TASK_ISOLATION:'none',FJK_TEST_RECORD:recordFile}
  const until=async predicate=>{const deadline=Date.now()+5000;while(!predicate() && Date.now()<deadline)await sleep(25)}
  const count=()=>fs.existsSync(recordFile)?JSON.parse(fs.readFileSync(recordFile,'utf8')).spawnCount:0
  const disk=id=>JSON.parse(fs.readFileSync(path.join(LOGS,id+'.json'),'utf8'))
  const write=t=>atomicJson(path.join(LOGS,t.id+'.json'),t)
  const call=async(s,name,args={})=>payloadOf(await s.request('tools/call',{name,arguments:args}))
  const approve=t=>decideApproval(LOGS,{taskId:t.taskId,approvalId:t.approvalId,digest:t.requestDigest},'self-test-phone','approved')
  const waitDone=async(s,id)=>call(s,'task_status',{taskId:id,waitSeconds:5})
  const stop=async s=>{s.child.kill();await sleep(150)}
  const expectCode=(name,fn,code)=>{try{fn();check(name,false,'did not throw')}catch(e){check(name,e.code===code,e.code)}}
  const prepared=async(s,prompt='normal',rest={})=>call(s,'task_start',{prompt,workFolder:WORK,...rest})
  const a=startServer(env,false)
  const p=await prepared(a,'hold-init',{isolation:'worktree',workFolder:REPO})
  check('准备状态 awaiting_approval',p.status==='awaiting_approval',p)
  check('批准前 CLI spawnCount=0',count()===0)
  const hard=disk(p.taskId);hard.route='hard';write(hard)
  const blocked=await prepared(a)
  check('硬路由待批准任务占用槽位（第二个返回 TASK_BUSY）',blocked.code==='TASK_BUSY',blocked)
  const hardRun=await call(a,'task_run',{taskId:p.taskId})
  check('硬路由任务经 MCP task_run 返回 CONTROL_PLANE_REQUIRED',hardRun.code==='CONTROL_PLANE_REQUIRED' && count()===0,hardRun)
  hard.route=null;write(hard)
  check('v2 JSON + 5 分钟过期',disk(p.taskId).v===2 && Math.abs(Date.parse(p.approvalExpiresAt)-Date.now()-300000)<5000)
  const unapproved=await call(a,'task_run',{taskId:p.taskId})
  check('无批准不能启动',unapproved.code==='APPROVAL_REQUIRED' && count()===0,unapproved)
  const args={taskId:p.taskId,approvalId:p.approvalId,digest:p.requestDigest}
  expectCode('他设备拒绝',()=>decideApproval(LOGS,args,'other-phone','approved'),'DEVICE_MISMATCH')
  expectCode('摘要篡改拒绝',()=>decideApproval(LOGS,{...args,digest:'0'.repeat(64)},'self-test-phone','approved'),'DIGEST_MISMATCH')
  expectCode('approvalId 篡改拒绝',()=>decideApproval(LOGS,{...args,approvalId:'other'},'self-test-phone','approved'),'APPROVAL_ID_MISMATCH')
  check('拒绝请求均未 spawn',count()===0)
  approve(p)
  expectCode('批准重放拒绝',()=>approve(p),'APPROVAL_ALREADY_DECIDED')
  const run=await call(a,'task_run',{taskId:p.taskId})
  await until(()=>disk(p.taskId).sessionId)
  const persisted=disk(p.taskId)
  check('init 立即落盘且未等 result',persisted.sessionId==='fake-session-42' && !persisted.resultSeen && persisted.status==='running',persisted)
  check('批准后只 spawn 一次',count()===1 && run.status==='running',run)
  const replay=await call(a,'task_run',{taskId:p.taskId})
  check('重复 run 幂等且不 spawn',replay.taskId===p.taskId && count()===1)
  await call(a,'task_cancel',{taskId:p.taskId});await waitDone(a,p.taskId)
  check('外部取消无 result 仍保留 session',disk(p.taskId).sessionId==='fake-session-42' && !disk(p.taskId).resultSeen)
  await stop(a)
  const b=startServer(env,false)
  const next=await call(b,'task_continue',{taskId:p.taskId,prompt:'normal',permissionMode:'acceptEdits'})
  check('实例 B 从落盘续跑，新 taskId/parentTaskId',next.taskId!==p.taskId && next.parentTaskId===p.taskId,next)
  check('续跑沿用 worktree 与 configDir',next.worktree.path===p.worktree.path && next.configDir===p.configDir)
  check('续跑也等待新批准',next.status==='awaiting_approval' && count()===1)
  const stale=await call(b,'task_continue',{taskId:p.taskId,prompt:'stale'})
  check('旧轮次不能分叉续跑',stale.code==='STALE_TASK',stale)
  approve(next);await call(b,'task_run',{taskId:next.taskId});const completed=await waitDone(b,next.taskId)
  const records=JSON.parse(fs.readFileSync(recordFile,'utf8'))
  check('argv 含精确 --resume=<首轮id>',records.runs[1].argv.includes('--resume=fake-session-42'),records.runs[1])
  check('CLI 实际 cwd/env 与首轮相同',records.runs[1].cwd===records.runs[0].cwd && records.runs[1].env.CLAUDE_CONFIG_DIR===records.runs[0].env.CLAUDE_CONFIG_DIR)
  check('无末尾换行 result 正确核对',completed.status==='completed' && completed.resultSessionId==='fake-session-42',completed)
  const mismatch=await call(b,'task_continue',{taskId:next.taskId,prompt:'mismatch-result'})
  check('上轮 acceptEdits 不继承，续跑默认 plan',mismatch.permissionMode==='plan')
  approve(mismatch);await call(b,'task_run',{taskId:mismatch.taskId});const mm=await waitDone(b,mismatch.taskId)
  check('result ID 不一致返回 SESSION_ID_MISMATCH',mm.errorCode==='SESSION_ID_MISMATCH' && mm.status==='failed',mm)
  check('ID 不一致仍保持原绑定',mm.sessionId==='fake-session-42' && mm.observedSessionId==='alien')
  const cleanup=await call(b,'task_cleanup',{taskId:p.taskId})
  check('可续跑会话拒绝 cleanup',cleanup.code==='SESSION_ACTIVE',cleanup)
  const closed=await call(b,'task_cleanup',{taskId:p.taskId,endSession:true})
  check('显式结束会话后可清理',closed.removed===true && !fs.existsSync(p.worktree.path),closed)
  const afterClosed=await call(b,'task_continue',{taskId:next.taskId,prompt:'no'})
  check('已结束会话不续跑',afterClosed.code==='SESSION_CLOSED',afterClosed)

  const expiry=await prepared(b)
  const expired=disk(expiry.taskId);expired.approvalExpiresAt=new Date(Date.now()-100).toISOString();expired.requestDigest=digestTask(expired);write(expired)
  const n=count()
  expectCode('过期批准拒绝',()=>decideApproval(LOGS,{taskId:expired.id,approvalId:expired.approvalId,digest:expired.requestDigest},'self-test-phone','approved'),'APPROVAL_EXPIRED')
  check('过期不 spawn',count()===n)
  await call(b,'task_cancel',{taskId:expiry.taskId})
  const denied=await prepared(b)
  decideApproval(LOGS,{taskId:denied.taskId,approvalId:denied.approvalId,digest:denied.requestDigest},'self-test-phone','denied')
  check('deny 落盘且运行拒绝',(await call(b,'task_run',{taskId:denied.taskId})).code==='APPROVAL_NOT_PENDING' && count()===n)
  const cancelled=await prepared(b);await call(b,'task_cancel',{taskId:cancelled.taskId})
  expectCode('取消后旧批准失效',()=>approve(cancelled),'APPROVAL_NOT_PENDING')
  const changed=await prepared(b);approve(changed)
  const changedRaw=disk(changed.taskId);changedRaw.prompt='tampered';write(changedRaw)
  check('批准后改提示词也拒绝',(await call(b,'task_run',{taskId:changed.taskId})).code==='DIGEST_MISMATCH' && count()===n)
  await call(b,'task_cancel',{taskId:changed.taskId})
  const changedDevice=await prepared(b);approve(changedDevice)
  const ap=path.join(LOGS,'approvals',changedDevice.approvalId+'.json');const ar=JSON.parse(fs.readFileSync(ap,'utf8'));ar.deviceId='other';atomicJson(ap,ar)
  check('运行时再次核对设备',(await call(b,'task_run',{taskId:changedDevice.taskId})).code==='DEVICE_MISMATCH' && count()===n)
  await call(b,'task_cancel',{taskId:changedDevice.taskId})
  const late=await prepared(b);approve(late)
  const lr=disk(late.taskId);lr.approvalExpiresAt=new Date(Date.now()-1).toISOString();lr.requestDigest=digestTask(lr);write(lr)
  const la=JSON.parse(fs.readFileSync(path.join(LOGS,'approvals',late.approvalId+'.json'),'utf8'));la.digest=lr.requestDigest;la.expiresAt=lr.approvalExpiresAt;atomicJson(path.join(LOGS,'approvals',late.approvalId+'.json'),la)
  check('批准后过期、执行前也拒绝',(await call(b,'task_run',{taskId:late.taskId})).code==='APPROVAL_EXPIRED')
  await call(b,'task_cancel',{taskId:late.taskId})

  const v1={v:1,id:'task_legacy_v1',status:'completed',startedAt:new Date().toISOString(),startedAtMs:Date.now(),workFolder:WORK,isolation:'none',permissionMode:'plan',usage:{inputTokens:0,outputTokens:0,cacheReadTokens:0,cacheWriteTokens:0}}
  write(v1)
  check('旧 v1 JSON 可查',(await call(b,'task_status',{taskId:v1.id,waitSeconds:0})).status==='completed')
  check('旧 v1 续跑 SESSION_UNKNOWN',(await call(b,'task_continue',{taskId:v1.id,prompt:'x'})).code==='SESSION_UNKNOWN')
  const absent={...disk(next.taskId),id:'task_missing_workspace',rootTaskId:'task_missing_workspace',parentTaskId:null,sessionState:'resumable',worktree:{...next.worktree,path:path.join(WORK,'absent')}};write(absent)
  check('缺失 worktree 返回 WORKSPACE_MISSING',(await call(b,'task_continue',{taskId:absent.id,prompt:'x'})).code==='WORKSPACE_MISSING')
  check('失败没有静默新开会话',count()===n)
  const dead={...disk(next.taskId),id:'task_dead_worker',rootTaskId:'task_dead_worker',parentTaskId:null,status:'running',pid:null,workerPid:null,worktree:null,sessionState:'resumable'};write(dead)
  check('死亡 worker 的残留 running 状态不阻止显式结束',!(await call(b,'task_cleanup',{taskId:dead.id,endSession:true})).error && disk(dead.id).sessionState==='closed' && disk(dead.id).status==='failed')
  const budget=await prepared(b,'budget-init',{budgetUsd:0.01});approve(budget);await call(b,'task_run',{taskId:budget.taskId});const bd=await waitDone(b,budget.taskId)
  check('预算杀进程无 result 仍有 init session',bd.reason==='budget_exceeded' && bd.sessionId==='fake-session-42' && !bd.resultSeen,bd)
  const missing=await call(b,'task_continue',{taskId:budget.taskId,prompt:'missing-session'});approve(missing);const beforeMissing=count();await call(b,'task_run',{taskId:missing.taskId});const ms=await waitDone(b,missing.taskId)
  check('session 不存在返回 SESSION_UNAVAILABLE',ms.errorCode==='SESSION_UNAVAILABLE',ms)
  check('resume 失败仅一次 spawn，没有自动新开',count()===beforeMissing+1)
  const recover=await call(b,'task_start',{prompt:'normal',recoveryFromTaskId:missing.taskId})
  check('显式恢复是新会话且要重新批准',recover.status==='awaiting_approval' && !recover.resumeSessionId && recover.recoveryFromTaskId===missing.taskId)
  approve(recover);await call(b,'task_run',{taskId:recover.taskId});await waitDone(b,recover.taskId)

  const concurrent1=await prepared(b,'hold-init');const concurrent2=await prepared(b,'hold-init');approve(concurrent1);approve(concurrent2)
  const c=startServer(env,false);const startCount=count()
  const two=await Promise.all([call(b,'task_run',{taskId:concurrent1.taskId}),call(c,'task_run',{taskId:concurrent2.taskId})])
  await until(()=>count()>startCount)
  check('跨 MCP 实例竞争至多一个 CLI 启动',count()===startCount+1,two)
  check('竞争失败返回 TASK_BUSY 或 STORAGE_LOCKED',two.some(x=>['TASK_BUSY','STORAGE_LOCKED'].includes(x.code)),two)
  for(const t of [concurrent1,concurrent2]) {await call(b,'task_cancel',{taskId:t.taskId});await waitDone(b,t.taskId)}
  await stop(c)
  const cancelledPending=await prepared(b);approve(cancelledPending)
  const consumedFile=path.join(LOGS,'approvals',cancelledPending.approvalId+'.json');const consumed=JSON.parse(fs.readFileSync(consumedFile,'utf8'));consumed.consumedAt=new Date().toISOString();atomicJson(consumedFile,consumed)
  const consumedCount=count()
  check('模拟消费后崩溃不能重放',(await call(b,'task_run',{taskId:cancelledPending.taskId})).code==='APPROVAL_CONSUMED' && count()===consumedCount)
  await call(b,'task_cancel',{taskId:cancelledPending.taskId})
  const initMismatch=await prepared(b);approve(initMismatch);await call(b,'task_run',{taskId:initMismatch.taskId});await waitDone(b,initMismatch.taskId)
  const wrongInit=await call(b,'task_continue',{taskId:initMismatch.taskId,prompt:'mismatch-init'});approve(wrongInit);await call(b,'task_run',{taskId:wrongInit.taskId});const wi=await waitDone(b,wrongInit.taskId)
  check('init ID 不一致保持原绑定',wi.errorCode==='SESSION_ID_MISMATCH' && wi.sessionId==='fake-session-42',wi)
  const lockHeld=withLock(LOGS,()=>{
    try{withLock(LOGS,()=>{});return false}catch(e){return e.code==='STORAGE_LOCKED'}
  })
  check('互斥锁不会重入',lockHeld)
  const forbidden=await prepared(b,'x',{permissionMode:'bypassPermissions'})
  check('拒绝绕过权限模式',forbidden.code==='INVALID_PERMISSION_MODE')
  check('taskId 路径穿越拒绝',(await call(b,'task_status',{taskId:'../outside',waitSeconds:0})).code==='INVALID_ID')

  const config={logDir:LOGS,deviceId:'self-test-phone',serverPath:SERVER}
  // 宿主实测契约（OpenClaw 2026.11.6）：直接调用无 runId，设备身份在 approvalReviewerDeviceIds
  const direct={approvalReviewerDeviceIds:['self-test-phone']}
  const plugTask=await prepared(b)
  const plugArgs={taskId:plugTask.taskId,approvalId:plugTask.approvalId,digest:plugTask.requestDigest}
  check('插件拒绝没有宿主身份的调用',(await dispatch('fjk_task_approve',plugArgs,{},config)).code==='AUTH_CONTEXT_UNAVAILABLE')
  check('Agent 直接调用批准工具也拒绝',(await dispatch('fjk_task_approve',plugArgs,{...direct,runId:'run-agent-1'},config)).code==='AUTH_CONTEXT_UNAVAILABLE')
  check('插件他设备拒绝',(await dispatch('fjk_task_approve',plugArgs,{...direct,approvalReviewerDeviceIds:['other']},config)).code==='DEVICE_MISMATCH')
  check('参数无法冒充设备',(await dispatch('fjk_task_approve',{...plugArgs,deviceId:'self-test-phone'},direct,config)).code==='INVALID_ARGUMENT')
  const registry=[];plugin.register({pluginConfig:config,registerTool:(factory,opts)=>registry.push({factory,opts})})
  const originalTools=registry.filter(x=>!['fjk_task_list','fjk_task_continue','fjk_task_cleanup'].includes(x.opts.name))
  const optionalTools=originalTools.filter(x=>x.opts.name!=='fjk_task_pending')
  // pending 必须是常驻（非 optional），否则 tools.invoke 调不到；其余保持 optional。
  check('原有 6 个插件工具保持注册且 pending 常驻',originalTools.length===6 && optionalTools.length===5 && optionalTools.every(x=>x.opts.optional===true))
  check('P1 续跑与任务列表工具已注册',registry.length===9&&registry.some(x=>x.opts.name==='fjk_task_continue')&&registry.some(x=>x.opts.name==='fjk_task_list')&&registry.some(x=>x.opts.name==='fjk_task_cleanup'))
  const phoneApprove=registry.find(x=>x.opts.name==='fjk_task_approve').factory(direct)
  const phoneResponse=await phoneApprove.execute('test-rpc',plugArgs)
  check('宿主契约替身：tools.invoke 对应执行签名可批准',phoneResponse.details.approvalState==='approved',phoneResponse)
  const phoneRun=await dispatch('fjk_task_run',{taskId:plugTask.taskId},direct,config)
  check('插件可选 fjk_task_run 真正启动批准任务',!phoneRun.error && ['running','completed'].includes(phoneRun.status),phoneRun)
  await waitDone(b,plugTask.taskId)
  const denyTask=await prepared(b)
  const phoneDeny=await dispatch('fjk_task_deny',{taskId:denyTask.taskId,approvalId:denyTask.approvalId,digest:denyTask.requestDigest},direct,config)
  check('插件 deny 可调用',phoneDeny.approvalState==='denied')
  const outcome=await dispatch('fjk_task_pending',{taskId:plugTask.taskId},direct,config)
  check('插件可查终态结果、花费、耗时和分支',outcome.status==='completed' && outcome.summary.length<=400 && typeof outcome.costUsd==='number' && outcome.elapsedMs>=0 && typeof outcome.branch==='string',outcome)
  for(const [id,at,prompt] of [['p1_list_old','2099-01-01T00:00:00.000Z','old'],['p1_list_mid','2100-01-01T00:00:00.000Z','middle'],['p1_list_new','2101-01-01T00:00:00.000Z','x'.repeat(140)]]) {
    atomicJson(path.join(LOGS,id+'.json'),{v:2,id,status:'completed',createdAt:at,startedAt:at,startedAtMs:Date.parse(at),endedAt:at,endedAtMs:Date.parse(at)+1000,prompt,workFolder:WORK,permissionMode:'plan',usage:{inputTokens:0,outputTokens:0,cacheReadTokens:0,cacheWriteTokens:0},tail:'test tail',runnerConfig:{secret:'must not escape'},configDir:'internal'})
  }
  const listed=await dispatch('fjk_task_list',{limit:2},direct,config)
  check('P1 任务列表按创建时间倒序且限制条数',listed.ok && listed.tasks.length===2 && listed.tasks[0].taskId==='p1_list_new' && listed.tasks[1].taskId==='p1_list_mid',listed)
  check('P1 任务列表不泄漏内部字段',listed.tasks.every(t=>!('runnerConfig' in t)&&!('configDir' in t)&&!('approvalDeviceId' in t)))
  const fullList=await dispatch('fjk_task_list',{limit:50},direct,config)
  check('P1 终态任务保留在历史列表',fullList.tasks.some(t=>t.taskId===plugTask.taskId&&t.status==='completed'))
  const audited=fullList.tasks.find(t=>t.taskId===plugTask.taskId)
  check('P2 插件 task_list 可导出批准人/费用/改动',Object.hasOwn(audited||{},'approvedBy')&&Object.hasOwn(audited||{},'cost')&&Object.hasOwn(audited||{},'changes'))
  check('P1 任务列表提示词和日志尾按规格截断',listed.tasks[0].prompt.length===120&&listed.tasks[0].tail.length<=400)
  check('P1 任务详情保留完整提示词',listed.tasks[0].fullPrompt.length===140)
  const createConfig={...config}
  const savedEnv={}
  for(const [k,v] of Object.entries({...env,FJK_TASK_DEFAULT_WORKSPACE:WORK,FJK_TASK_WORKTREE_ROOT:WT_ROOT,CLAUDE_CONFIG_DIR:path.join(WORK,'claude-config')})) {savedEnv[k]=process.env[k];process.env[k]=v}
  try {
    const continueParent=await prepared(b,'normal')
    approve(continueParent);await call(b,'task_run',{taskId:continueParent.taskId});const continueParentDone=await waitDone(b,continueParent.taskId)
    const beforeContinue=count()
    const continued=await dispatch('fjk_task_continue',{taskId:continueParent.taskId,prompt:'continue from phone',permissionMode:'acceptEdits'},direct,createConfig)
    check('P1 续跑返回硬路由待批准且不 spawn',continued.status==='awaiting_approval'&&continued.route==='hard'&&count()===beforeContinue,continued)
    check('P1 续跑沿用会话和工作区并按显式选择提权',continued.parentTaskId===continueParent.taskId&&continued.resumeSessionId===continueParentDone.sessionId&&continued.workFolder===continueParent.workFolder&&continued.permissionMode==='acceptEdits')
    check('P1 续跑任务经 MCP task_run 被拒', (await call(b,'task_run',{taskId:continued.taskId})).code==='CONTROL_PLANE_REQUIRED'&&count()===beforeContinue)
    approve(continued)
    const continuedRun=await dispatch('fjk_task_run',{taskId:continued.taskId},direct,createConfig)
    const continuedDone=await waitDone(b,continued.taskId)
    check('P1 续跑任务经手机 task_run 启动',!continuedRun.error&&['starting','running','completed'].includes(continuedRun.status)&&continuedDone.status==='completed'&&count()===beforeContinue+1,continuedRun)
    const createArgs={prompt:'hard-create',requestId:'create-test-1',workFolder:WORK}
    const beforeCreate=count()
    const created=await dispatch('fjk_task_create',createArgs,direct,createConfig)
    check('硬路由 create 准备任务且不 spawn',created.status==='awaiting_approval' && created.route==='hard' && count()===beforeCreate,created)
    const again=await dispatch('fjk_task_create',createArgs,direct,createConfig)
    check('同 requestId 重试返回同任务',again.taskId===created.taskId,again)
    check('同 requestId 内容不同返回 REQUEST_CONFLICT',(await dispatch('fjk_task_create',{...createArgs,prompt:'different'},direct,createConfig)).code==='REQUEST_CONFLICT')
    check('硬路由 create 透传 TASK_BUSY',(await dispatch('fjk_task_create',{...createArgs,requestId:'create-test-2'},direct,createConfig)).code==='TASK_BUSY')
    check('Agent 不能调用 create',(await dispatch('fjk_task_create',createArgs,{...direct,runId:'agent'},createConfig)).code==='AUTH_CONTEXT_UNAVAILABLE')
    check('MCP 禁止伪造 route',(await call(b,'task_start',{prompt:'fake',route:'hard'})).code==='INVALID_ARGUMENT')
    const expiredHard=disk(created.taskId);expiredHard.approvalExpiresAt=new Date(Date.now()-1000).toISOString();write(expiredHard)
    const pendingExpired=await dispatch('fjk_task_pending',{},direct,createConfig)
    check('过期硬路由任务从 pending 消失',!pendingExpired.tasks.some(t=>t.taskId===created.taskId),pendingExpired)
    const replacement=await dispatch('fjk_task_create',{...createArgs,requestId:'create-after-expiry'},direct,createConfig)
    check('过期硬路由任务不阻塞新任务',replacement.status==='awaiting_approval',replacement)
    const cancelledHard=await dispatch('fjk_task_cancel',{taskId:replacement.taskId},direct,createConfig)
    check('插件取消待批准任务并确认未运行',cancelledHard.status==='cancelled' && cancelledHard.processExited===true,cancelledHard)
    await call(b,'task_cancel',{taskId:created.taskId})
    const runningCancel=await prepared(b,'hold-init');approve(runningCancel)
    await call(b,'task_run',{taskId:runningCancel.taskId})
    const cancelledRunning=await dispatch('fjk_task_cancel',{taskId:runningCancel.taskId},direct,createConfig)
    // 修正断言：取消是用户主动终止，status 落 cancelled（旧断言检查 'failed' 是当时的误报行为）
  check('插件取消运行任务并确认进程退出',cancelledRunning.processExited===true && cancelledRunning.reason==='cancelled' && cancelledRunning.status==='cancelled',cancelledRunning)
  } finally {for(const [k,v] of Object.entries(savedEnv)) {if(v===undefined)delete process.env[k];else process.env[k]=v}}
  await stop(b)
}

main().catch((error) => {
  console.error('test crashed:', error)
  process.exit(2)
})
