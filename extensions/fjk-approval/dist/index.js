/**
 * Zero-dependency OpenClaw drop-in. No credentials or approval-by-chat.
 * Agent has no tools.invoke in the stated deployment, but that alone is NOT sufficient:
 * registerTool can itself expose these named tools to a model. Require a host-supplied
 * direct-call source AND device identity; neither is read from tool arguments.
 * Same-account local processes can still write task files. This protects against
 * model/prompt injection only, not an untrusted process executing as this OS user.
 */
import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { allTasks, approvalRecord, defaultLogDir, decideApproval, fault, validId } from './task-store.mjs'
export const TOOL_NAMES=['fjk_task_approve','fjk_task_deny','fjk_task_run','fjk_task_pending','fjk_task_create']
const string={type:'string',minLength:1}
const approvalSchema={type:'object',properties:{taskId:string,approvalId:string,digest:{type:'string',pattern:'^[a-f0-9]{64}$'}},required:['taskId','approvalId','digest'],additionalProperties:false}
const runSchema={type:'object',properties:{taskId:string},required:['taskId'],additionalProperties:false}
const emptySchema={type:'object',properties:{},additionalProperties:false}
const createSchema={type:'object',properties:{prompt:{type:'string',minLength:1},requestId:{type:'string',minLength:1},workFolder:{type:'string'},permissionMode:{type:'string',enum:['plan','acceptEdits']}},required:['prompt','requestId'],additionalProperties:false}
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
    if(name==='fjk_task_approve' || name==='fjk_task_deny') {
      if(Object.keys(args).some(k=>!['taskId','approvalId','digest'].includes(k))) throw fault('INVALID_ARGUMENT')
      result=decideApproval(logDir,args,device,name==='fjk_task_approve'?'approved':'denied')
    } else if(name==='fjk_task_create') {
      if(!config.serverPath || !path.isAbsolute(config.serverPath)) throw fault('SERVER_PATH_UNCONFIGURED')
      const prompt=String(args.prompt||'').trim()
      if(!prompt) throw fault('INVALID_ARGUMENT')
      const requestId=String(args.requestId||'').trim()
      if(!requestId) throw fault('INVALID_ARGUMENT')
      const permissionMode=args.permissionMode==='acceptEdits'?'acceptEdits':'plan'
      const payload={
        prompt, requestId, creatorDeviceId: device,
        workFolder: args.workFolder || undefined,
        permissionMode,
        requestHash: crypto.createHash('sha256')
          .update(JSON.stringify({prompt, workFolder: args.workFolder||null, permissionMode}))
          .digest('hex')
      }
      const tmp=path.join(os.tmpdir(), `fjk-create-${Date.now()}-${Math.random().toString(36).slice(2)}.json`)
      fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8')
      try {
        result=await new Promise((resolve,reject)=>{
          execFile(process.execPath,[config.serverPath,'--create-task',tmp],{
            env:{...process.env,FJK_TASK_LOG_DIR:logDir,FJK_APPROVAL_DEVICE_ID:device},
            windowsHide:true,timeout:15000,maxBuffer:1024*1024
          },(error,stdout)=>{
            try {const value=JSON.parse(String(stdout).trim()); if(value.code && value.error) resolve(value); else if(error) reject(error); else resolve(value)}catch{reject(error||fault('CREATE_RESPONSE_INVALID'))}
          })
        })
      } finally { try{fs.unlinkSync(tmp)}catch{} }
    } else if(name==='fjk_task_pending') {
      if(Object.keys(args).length) throw fault('INVALID_ARGUMENT')
      const tasks=allTasks(logDir).filter(t=>t.status==='awaiting_approval').filter(t=>{try{const a=approvalRecord(logDir,t);return !a||!a.decision}catch(e){return true}})
      result={ok:true,count:tasks.length,tasks:tasks.map(t=>({taskId:t.id,approvalId:t.approvalId,digest:t.requestDigest,prompt:String(t.prompt||'').slice(0,400),workFolder:t.workFolder,permissionMode:t.permissionMode,budgetUsd:t.budgetUsd,maxTurns:t.maxTurns,expiresAt:t.approvalExpiresAt,mayModifyFiles:t.permissionMode==='acceptEdits'}))}
    } else if(name==='fjk_task_run') {
      validId(args?.taskId)
      if(Object.keys(args).some(k=>k!=='taskId')) throw fault('INVALID_ARGUMENT')
      if(!config.serverPath || !path.isAbsolute(config.serverPath)) throw fault('SERVER_PATH_UNCONFIGURED')
      result=await new Promise((resolve,reject)=>{
        execFile(process.execPath,[config.serverPath,'--run-task',args.taskId],{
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
    parameters:name==='fjk_task_run'?runSchema:name==='fjk_task_pending'?emptySchema:name==='fjk_task_create'?createSchema:approvalSchema,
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
