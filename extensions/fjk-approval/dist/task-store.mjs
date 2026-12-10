/** Shared disk contract. No credentials. Same-account filesystem writers are trusted. */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
export const EXTRA_FIELDS = ['prompt','parentTaskId','rootTaskId','resumeSessionId','observedSessionId','sessionId',
  'sessionState','configDir','approvalId','requestDigest','approvalExpiresAt','approvalState','approvedDeviceId',
  'approvalDeviceId','errorCode','createdAt','createdAtMs','executionStartedAt','executionStartedAtMs',
  'workerPid','recoveryFromTaskId','stdoutSessionId','resultSessionId','resultSeen','requestVersion','runnerConfig','route','requestId','requestHash','creatorDeviceId']
export function findByRequestId(dir,requestId,creatorDeviceId) {
  return allTasks(dir).find(t=>t.requestId===requestId && t.creatorDeviceId===creatorDeviceId)
}
export const LIVE = new Set(['starting','running'])
/** 进程是否还在（pid 探测，跨平台；Windows 上对活进程返回 true）。 */
export function pidAlive(pid) {
  if (!pid) return false
  try { process.kill(pid, 0); return true } catch { return false }
}
/** pid 活着但心跳超过这么久，才认为进程僵死；避免把真在跑的任务误判成中断。 */
const HEARTBEAT_STALE_MS = Math.max(60000, Number(process.env.FJK_TASK_HEARTBEAT_STALE_MS || String(5 * 60 * 1000)))
/**
 * 收敛「僵尸 running」：进程已死、或心跳严重超时。
 * 只在内存里修正，不写磁盘——写盘由 server.mjs 的 hydrateTask 负责，
 * 这样插件在网关切库里读状态时也能看到正确的 failed，而不是永远显示运行中。
 */
export function reconcileRunning(t) {
  if (!t || t.status !== 'running') return t
  const pidGone = !pidAlive(t.pid) && !pidAlive(t.workerPid)
  const hb = Date.parse(t.heartbeatAt || t.startedAt || t.executionStartedAt || '')
  const heartbeatStale = Number.isFinite(hb) && Date.now() - hb > HEARTBEAT_STALE_MS
  if (!pidGone && !heartbeatStale) return t
  t.status = 'failed'
  t.errorCode = 'INTERRUPTED'
  t.reason = 'interrupted'
  if (!t.endedAt) { t.endedAt = new Date().toISOString(); t.endedAtMs = Date.now() }
  return t
}
export function fault(code, message = code) { return Object.assign(new Error(message), { code }) }
export function defaultLogDir() { return process.env.FJK_TASK_LOG_DIR || path.join(process.env.APPDATA || path.join(os.homedir(),'AppData','Roaming'),'com.fjk.agent','tasks') }
export function validId(id) { if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(id)) throw fault('INVALID_ID'); return id }
export function statePath(dir,id) { return path.join(dir,validId(id)+'.json') }
export function readTask(dir,id) { try { return JSON.parse(fs.readFileSync(statePath(dir,id),'utf8')) } catch(e) { if(e.code==='ENOENT') throw fault('TASK_UNKNOWN'); throw e } }
export function atomicJson(file, value) {
  fs.mkdirSync(path.dirname(file),{recursive:true})
  const tmp = file+'.'+process.pid+'.'+crypto.randomBytes(6).toString('hex')+'.tmp'
  let fd
  try { fd=fs.openSync(tmp,'wx',0o600); fs.writeFileSync(fd,JSON.stringify(value)); fs.fsyncSync(fd); fs.closeSync(fd); fd=null; fs.renameSync(tmp,file) }
  finally { if(fd!==null && fd!==undefined) fs.closeSync(fd); try{fs.unlinkSync(tmp)}catch{} }
}
/** Synchronous, short critical sections only. Never guess that an unreadable lock is stale. */
export function withLock(dir, fn) {
  fs.mkdirSync(dir,{recursive:true})
  const file=path.join(dir,'.mutation.lock'); let fd
  try { fd=fs.openSync(file,'wx',0o600) } catch(e) { if(e.code==='EEXIST') throw fault('STORAGE_LOCKED','Storage mutation in progress; retry. A crash-stale lock requires operator inspection.'); throw e }
  try { fs.writeFileSync(fd,JSON.stringify({pid:process.pid,createdAt:new Date().toISOString()})); return fn() }
  finally { fs.closeSync(fd); fs.unlinkSync(file) }
}
export function allTasks(dir) {
  if(!fs.existsSync(dir)) return []
  const result=[]
  for(const name of fs.readdirSync(dir).filter(x=>x.endsWith('.json'))) {
    // A corrupt task must not hide a possible live execution and defeat single concurrency.
    try { const t=JSON.parse(fs.readFileSync(path.join(dir,name),'utf8')); if(t?.id) {
      if(t.status==='awaiting_approval' && t.approvalId) {
        try { const approval=approvalRecord(dir,t);if(approval.decision==='denied')t.status='denied' } catch(e) { if(e.code!=='APPROVAL_REQUIRED')throw e }
      }
      reconcileRunning(t)
      result.push(t)
    } }
    catch { throw fault('STATE_CORRUPT',`Unreadable task state: ${name}`) }
  }
  return result
}
export function digestTask(t) {
  const bound={requestVersion:t.requestVersion??1,id:t.id,prompt:t.prompt,rootTaskId:t.rootTaskId,
    parentTaskId:t.parentTaskId??null,resumeSessionId:t.resumeSessionId??null,recoveryFromTaskId:t.recoveryFromTaskId??null,
    workFolder:t.workFolder,worktree:t.worktree??null,configDir:t.configDir,permissionMode:t.permissionMode,
    isolation:t.isolation,budgetUsd:t.budgetUsd,maxTurns:t.maxTurns,timeoutSeconds:t.timeoutSeconds,
    approvalId:t.approvalId,approvalExpiresAt:t.approvalExpiresAt,approvalDeviceId:t.approvalDeviceId,
    allowedTools:[],runnerConfig:t.runnerConfig??null}
  return crypto.createHash('sha256').update(JSON.stringify(bound)).digest('hex')
}
export function checkRequest(t,args,deviceId) {
  if(t.status!=='awaiting_approval') throw fault('APPROVAL_NOT_PENDING')
  if(!deviceId || deviceId!==t.approvalDeviceId) throw fault('DEVICE_MISMATCH')
  if(t.approvalId!==args.approvalId) throw fault('APPROVAL_ID_MISMATCH')
  if(t.requestDigest!==args.digest || t.requestDigest!==digestTask(t)) throw fault('DIGEST_MISMATCH')
  if(!Number.isFinite(Date.parse(t.approvalExpiresAt)) || Date.now()>=Date.parse(t.approvalExpiresAt)) throw fault('APPROVAL_EXPIRED')
}
export function decideApproval(dir,args,deviceId,decision) {
  return withLock(dir,()=>{
    const t=readTask(dir,args.taskId); checkRequest(t,args,deviceId)
    const file=path.join(dir,'approvals',validId(t.approvalId)+'.json')
    if(fs.existsSync(file)) throw fault('APPROVAL_ALREADY_DECIDED')
    const a={v:2,taskId:t.id,approvalId:t.approvalId,digest:t.requestDigest,deviceId,
      decision,expiresAt:t.approvalExpiresAt,decidedAt:new Date().toISOString(),consumedAt:null}
    atomicJson(file,a)
    // Task JSON belongs to the runner; approval decisions live in a separate file to avoid lost progress writes.
    return {taskId:t.id,approvalId:t.approvalId,approvalState:decision,status:decision==='denied'?'denied':'awaiting_approval'}
  })
}
export function approvalRecord(dir,t) {
  try {return JSON.parse(fs.readFileSync(path.join(dir,'approvals',validId(t.approvalId)+'.json'),'utf8'))}
  catch(e){if(e.code==='ENOENT') throw fault('APPROVAL_REQUIRED'); throw e}
}
/** Must be called inside withLock and before any worker spawn. */
export function consumeApproval(dir,t) {
  const a=approvalRecord(dir,t)
  if(a.taskId!==t.id || a.approvalId!==t.approvalId) throw fault('APPROVAL_ID_MISMATCH')
  if(a.deviceId!==t.approvalDeviceId) throw fault('DEVICE_MISMATCH')
  if(a.digest!==t.requestDigest || digestTask(t)!==t.requestDigest) throw fault('DIGEST_MISMATCH')
  if(a.decision!=='approved') throw fault('APPROVAL_DENIED')
  if(a.consumedAt) throw fault('APPROVAL_CONSUMED')
  if(a.expiresAt!==t.approvalExpiresAt || !Number.isFinite(Date.parse(a.expiresAt)) || Date.now()>=Date.parse(a.expiresAt)) throw fault('APPROVAL_EXPIRED')
  a.consumedAt=new Date().toISOString()
  atomicJson(path.join(dir,'approvals',validId(t.approvalId)+'.json'),a)
  return a
}
