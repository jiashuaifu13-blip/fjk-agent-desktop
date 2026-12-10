/**
 * Zero-dependency OpenClaw drop-in. No credentials or approval-by-chat.
 * Agent has no tools.invoke in the stated deployment, but that alone is NOT sufficient:
 * registerTool can itself expose these named tools to a model. Require a host-supplied
 * direct-call source AND device identity; neither is read from tool arguments.
 * Same-account local processes can still write task files. This protects against
 * model/prompt injection only, not an untrusted process executing as this OS user.
 */
import { execFile } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { allTasks, approvalRecord, defaultLogDir, decideApproval, fault, validId } from './task-store.mjs'
export const TOOL_NAMES=['fjk_task_approve','fjk_task_deny','fjk_task_run','fjk_task_pending','fjk_task_create','fjk_task_cancel','fjk_task_list','fjk_task_continue','fjk_task_cleanup']
const createSchema={type:'object',properties:{prompt:{type:'string',minLength:1},requestId:{type:'string',minLength:1},workFolder:{type:'string'},permissionMode:{type:'string',enum:['plan','acceptEdits']}},required:['prompt','requestId'],additionalProperties:false}
const string={type:'string',minLength:1}
const approvalSchema={type:'object',properties:{taskId:string,approvalId:string,digest:{type:'string',pattern:'^[a-f0-9]{64}$'}},required:['taskId','approvalId','digest'],additionalProperties:false}
const runSchema={type:'object',properties:{taskId:string},required:['taskId'],additionalProperties:false}
const emptySchema={type:'object',properties:{taskId:string},additionalProperties:false}
const listSchema={type:'object',properties:{limit:{type:'integer',minimum:1,maximum:50}},additionalProperties:false}
const continueSchema={type:'object',properties:{taskId:string,prompt:{type:'string',minLength:1},permissionMode:{type:'string',enum:['plan','acceptEdits']}},required:['taskId','prompt'],additionalProperties:false}
export const configSchema={type:'object',additionalProperties:false,properties:{
  logDir:{type:'string'},serverPath:{type:'string'},deviceId:{type:'string'},
  deviceContextPath:{type:'string'},sourceContextPath:{type:'string'},
  directInvocationSources:{type:'array',items:{type:'string'},minItems:1}
}}
function hostField(context,key) {
  if(typeof key!=='string' || !/^[A-Za-z0-9_.]+$/.test(key)) return undefined
  return key.split('.').reduce((o,k)=>o && Object.hasOwn(o,k) ? o[k] : undefined,context)
}
export function trustedDevice(context,config={}) {
  // Host-adapted for OpenClaw 2026.11.6 (verified locally 2026-12-08):
  //  - a direct RPC/HTTP invocation carries NO agent runId; agent turns always do;
  //  - the signed connect.device identity is surfaced as approvalReviewerDeviceIds
  //    (gateway: tools.invoke -> approvalReviewerDeviceId -> [ids]).
  const runId=context?.runId
  if(typeof runId==='string' && runId) throw fault('AUTH_CONTEXT_UNAVAILABLE','Invocation came from an agent turn (runId present); approval requires a direct RPC/HTTP call.')
  const ids=Array.isArray(context?.approvalReviewerDeviceIds)
    ? context.approvalReviewerDeviceIds
    : (typeof context?.approvalReviewerDeviceId==='string' ? [context.approvalReviewerDeviceId] : [])
  if(ids.length!==1) throw fault('AUTH_CONTEXT_UNAVAILABLE',`Host-verified device identity unavailable (count=${ids.length}); the client must send a signed connect.device.`)
  const expected=config.deviceId || process.env.FJK_APPROVAL_DEVICE_ID
  if(!expected) throw fault('APPROVAL_DEVICE_UNCONFIGURED')
  if(ids[0]!==expected) throw fault('DEVICE_MISMATCH')
  return ids[0]
}
export async function dispatch(name,args,context,config={}) {
  try {
    context?.signal?.throwIfAborted?.()
    context?.assertInvocationCurrent?.()
    const device=trustedDevice(context,config)
    const logDir=config.logDir || defaultLogDir()
    let result
    if(name==='fjk_task_continue') {
      if(Object.keys(args).some(k=>!['taskId','prompt','permissionMode'].includes(k)) || typeof args.prompt!=='string' || !args.prompt.trim()) throw fault('INVALID_ARGUMENT')
      validId(args.taskId)
      if(args.permissionMode!==undefined&&!['plan','acceptEdits'].includes(args.permissionMode)) throw fault('INVALID_PERMISSION_MODE')
      if(!config.serverPath||!path.isAbsolute(config.serverPath)) throw fault('SERVER_PATH_UNCONFIGURED')
      fs.mkdirSync(logDir,{recursive:true})
      const promptFile=path.join(logDir,`continue-${crypto.randomUUID()}.tmp`)
      try {
        fs.writeFileSync(promptFile,args.prompt,{flag:'wx',mode:0o600})
        result=await new Promise((resolve,reject)=>execFile(process.execPath,[config.serverPath,'--continue-task',args.taskId,promptFile],{
          env:{...process.env,FJK_TASK_LOG_DIR:logDir,FJK_APPROVAL_DEVICE_ID:device,FJK_TASK_PERMISSION_MODE:args.permissionMode||'plan'},windowsHide:true,timeout:15000,maxBuffer:1024*1024
        },(error,stdout)=>{try {const value=JSON.parse(stdout.trim());if(value.code&&value.error)resolve(value);else if(error)reject(error);else resolve(value)}catch{reject(error||fault('CONTINUE_RESPONSE_INVALID'))}}))
        if(!result.code&&result.status!=='awaiting_approval') throw fault('CONTINUE_NOT_PENDING')
      } finally {fs.unlinkSync(promptFile)}
} else if(name==='fjk_task_cleanup') {
      if(Object.keys(args).some(k=>!['taskId','endSession'].includes(k))) throw fault('INVALID_ARGUMENT')
      validId(args.taskId)
      if(!config.serverPath||!path.isAbsolute(config.serverPath)) throw fault('SERVER_PATH_UNCONFIGURED')
      result=await new Promise((resolve,reject)=>execFile(process.execPath,[config.serverPath,'--cleanup-task',args.taskId,...(args.endSession===false?[]:['--end-session'])],{
        env:{...process.env,FJK_TASK_LOG_DIR:logDir,FJK_APPROVAL_DEVICE_ID:device},windowsHide:true,timeout:30000,maxBuffer:1024*1024
      },(error,stdout)=>{try{const value=JSON.parse(stdout.trim());if(value.code&&value.error)resolve(value);else if(error)reject(error);else resolve(value)}catch{reject(error||fault('CLEANUP_RESPONSE_INVALID'))}}))
    } else if(name==='fjk_task_list') {
      if(Object.keys(args).some(k=>k!=='limit')) throw fault('INVALID_ARGUMENT')
      const limit=args.limit===undefined?20:args.limit
      if(!Number.isInteger(limit)||limit<1||limit>50) throw fault('INVALID_ARGUMENT')
      const all=allTasks(logDir).sort((a,b)=>(Date.parse(b.createdAt)||b.createdAtMs||b.startedAtMs||0)-(Date.parse(a.createdAt)||a.createdAtMs||a.startedAtMs||0)).slice(0,limit)
      const tasks=all.map(task=>{
        const usage=task.usage||{}
        const price=task.runnerConfig?.price||{input:0.15,output:0.60,cacheRead:0.03,cacheWrite:0.15}
        const cost=task.reportedCostUsd??((usage.inputTokens||0)*price.input+(usage.outputTokens||0)*price.output+(usage.cacheReadTokens||0)*price.cacheRead+(usage.cacheWriteTokens||0)*price.cacheWrite)/1e6
        const createdAt=task.createdAt||task.startedAt||new Date(task.startedAtMs||0).toISOString()
        const createdMs=Date.parse(createdAt)||task.createdAtMs||task.startedAtMs||Date.now()
        const endedAt=task.endedAt||null
        const endedMs=endedAt?(Date.parse(endedAt)||task.endedAtMs||createdMs):Date.now()
        let tail=String(task.tail||'')
        if(!tail&&task.logFile) {try {const fd=fs.openSync(task.logFile,'r');try {const size=fs.fstatSync(fd).size;const buffer=Buffer.alloc(Math.min(size,4096));fs.readSync(fd,buffer,0,buffer.length,Math.max(0,size-buffer.length));tail=buffer.toString('utf8')}finally{fs.closeSync(fd)}}catch{}}
        return {taskId:task.id,status:task.status,prompt:String(task.prompt||'').slice(0,120),fullPrompt:String(task.prompt||''),createdAt,endedAt,elapsedMs:Math.max(0,endedMs-createdMs),cost:Number(cost)||0,approvedBy:task.approvedDeviceId||null,changes:task.worktree?{branch:task.worktree.branch||null,worktree:task.worktree.path||null}:null,branch:task.worktree?.branch||null,workFolder:task.workFolder,permissionMode:task.permissionMode,tail:tail.slice(-400)}
      })
      result={ok:true,count:tasks.length,tasks}
    } else if(name==='fjk_task_approve' || name==='fjk_task_deny') {
      if(Object.keys(args).some(k=>!['taskId','approvalId','digest'].includes(k))) throw fault('INVALID_ARGUMENT')
      result=decideApproval(logDir,args,device,name==='fjk_task_approve'?'approved':'denied')
    } else if(name==='fjk_task_pending') {
      if(Object.keys(args).some(k=>k!=='taskId')) throw fault('INVALID_ARGUMENT')
      if(args.taskId) {
        validId(args.taskId)
        const task=allTasks(logDir).find(t=>t.id===args.taskId)
        if(!task) throw fault('TASK_UNKNOWN')
        if(task.approvalDeviceId!==device) throw fault('DEVICE_MISMATCH')
        const usage=task.usage||{}
        const price=task.runnerConfig?.price||{input:0.15,output:0.60,cacheRead:0.03,cacheWrite:0.15}
        const cost=task.reportedCostUsd??((usage.inputTokens||0)*price.input+(usage.outputTokens||0)*price.output+(usage.cacheReadTokens||0)*price.cacheRead+(usage.cacheWriteTokens||0)*price.cacheWrite)/1e6
        return {taskId:task.id,status:task.status,summary:String(task.tail||task.reason||'').split('\n').filter(x=>x.trim()&&!x.startsWith('[tool]')&&!x.startsWith('[budget]')).join('\n').slice(-400),costUsd:cost,elapsedMs:Math.max(0,(task.endedAtMs||Date.now())-(task.executionStartedAtMs||task.startedAtMs)),branch:task.worktree?.branch||'',reason:task.reason||null}
      }
      const tasks=allTasks(logDir).filter(t=>t.status==='awaiting_approval' && Date.parse(t.approvalExpiresAt)>Date.now()).filter(t=>{try{const a=approvalRecord(logDir,t);return !a||!a.decision}catch(e){return true}})
      result={ok:true,count:tasks.length,tasks:tasks.map(t=>({taskId:t.id,approvalId:t.approvalId,digest:t.requestDigest,prompt:String(t.prompt||'').slice(0,400),workFolder:t.workFolder,permissionMode:t.permissionMode,budgetUsd:t.budgetUsd,maxTurns:t.maxTurns,expiresAt:t.approvalExpiresAt,mayModifyFiles:t.permissionMode==='acceptEdits'}))}
    } else if(name==='fjk_task_create') {
      if(Object.keys(args).some(k=>!['prompt','requestId','workFolder','permissionMode'].includes(k)) || typeof args.prompt!=='string' || !args.prompt.trim()) throw fault('INVALID_ARGUMENT')
      validId(args.requestId)
      if(args.permissionMode && !['plan','acceptEdits'].includes(args.permissionMode)) throw fault('INVALID_PERMISSION_MODE')
      if(args.workFolder!==undefined && typeof args.workFolder!=='string') throw fault('INVALID_ARGUMENT')
      if(!config.serverPath || !path.isAbsolute(config.serverPath)) throw fault('SERVER_PATH_UNCONFIGURED')
      const requestHash=crypto.createHash('sha256').update(JSON.stringify({prompt:args.prompt,workFolder:args.workFolder??null,permissionMode:args.permissionMode||'plan'})).digest('hex')
      fs.mkdirSync(logDir,{recursive:true})
      const tmp=path.join(logDir,`create-${crypto.randomUUID()}.tmp`)
      try {
        fs.writeFileSync(tmp,JSON.stringify({...args,creatorDeviceId:device,requestHash}),{flag:'wx',mode:0o600})
        result=await new Promise((resolve,reject)=>execFile(process.execPath,[config.serverPath,'--create-task',tmp],{
          env:{...process.env,FJK_TASK_LOG_DIR:logDir,FJK_APPROVAL_DEVICE_ID:device},windowsHide:true,timeout:15000,maxBuffer:1024*1024
        },(error,stdout)=>{try {const value=JSON.parse(stdout.trim());if(value.code&&value.error)resolve(value);else if(error)reject(error);else resolve(value)}catch{reject(error||fault('CREATE_RESPONSE_INVALID'))}}))
      } finally {fs.unlinkSync(tmp)}
    } else if(name==='fjk_task_run' || name==='fjk_task_cancel') {
      validId(args?.taskId)
      if(Object.keys(args).some(k=>k!=='taskId')) throw fault('INVALID_ARGUMENT')
      if(!config.serverPath || !path.isAbsolute(config.serverPath)) throw fault('SERVER_PATH_UNCONFIGURED')
      result=await new Promise((resolve,reject)=>{
        execFile(process.execPath,[config.serverPath,name==='fjk_task_cancel'?'--cancel-task':'--run-task',args.taskId],{
          env:{...process.env,FJK_TASK_LOG_DIR:logDir,FJK_APPROVAL_DEVICE_ID:device},
          windowsHide:true,timeout:15000,maxBuffer:1024*1024
        },(error,stdout)=>{
          try {const value=JSON.parse(stdout.trim()); if(value.code && value.error) resolve(value);else if(error) reject(error);else resolve(value)}catch{reject(error || fault('RUN_RESPONSE_INVALID'))}
        })
      })
    } else throw fault('UNKNOWN_TOOL')
    return result
  } catch(error) {return {code:error.code || 'ERROR',error:error.message}}
}
export function createTools(context,config={}) {
  return TOOL_NAMES.map(name=>({
    name,label:name,description:name==='fjk_task_run'?'Run an already approved FJK task.':'Phone-only FJK approval decision. Never callable from an Agent turn.',
    parameters:name==='fjk_task_create'?createSchema:name==='fjk_task_continue'?continueSchema:name==='fjk_task_list'?listSchema:['fjk_task_run','fjk_task_cancel'].includes(name)?runSchema:name==='fjk_task_pending'?emptySchema:approvalSchema,
    async execute(_id,args) {
      const result=await dispatch(name,args,context,config)
      return {content:[{type:'text',text:JSON.stringify(result)}],details:result,isError:!!result.error}
    }
  }))
}
export default {
  id:'fjk-approval',name:'FJK Task Approval',description:'Disk-backed, per-run phone approval',
  register(api) {
    const config=api.pluginConfig || {}
    // Factory context must come from OpenClaw. Fail closed when this host lacks direct-call provenance.
    for(const name of TOOL_NAMES) api.registerTool(context=>createTools(context,config).find(t=>t.name===name),{name,optional:name!=='fjk_task_pending'})
  }
}
