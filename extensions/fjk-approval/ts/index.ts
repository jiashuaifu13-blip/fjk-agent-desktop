/** Alternative entry: use only SDK + typebox already supplied by the installed host.
 * No npm install. Host module availability and plugins build behavior remain unverified.
 * Copy this entry to src/index.ts if the host builder requires that conventional path.
 */
import { defineToolPlugin } from 'openclaw/plugin-sdk/tool-plugin'
import { Type } from 'typebox'
// @ts-ignore -- sibling zero-dependency JS runtime is shipped with this package.
import { dispatch } from '../dist/index.js'
const configSchema=Type.Object({
  logDir:Type.Optional(Type.String()),serverPath:Type.Optional(Type.String()),deviceId:Type.Optional(Type.String()),
  deviceContextPath:Type.Optional(Type.String()),sourceContextPath:Type.Optional(Type.String()),
  directInvocationSources:Type.Optional(Type.Array(Type.String(),{minItems:1}))
},{additionalProperties:false})
const approval=Type.Object({taskId:Type.String(),approvalId:Type.String(),digest:Type.String({pattern:'^[a-f0-9]{64}$'})},{additionalProperties:false})
export default defineToolPlugin({
  id:'fjk-approval',name:'FJK Task Approval',description:'Per-run phone approval',configSchema,
  tools:(tool)=>['fjk_task_approve','fjk_task_deny','fjk_task_run'].map(name=>tool({
    name,label:name,description:'Requires host-verified direct-call provenance and phone device identity.',
    parameters:name==='fjk_task_run'?Type.Object({taskId:Type.String()},{additionalProperties:false}):approval,
    execute:async (args,config,context)=>dispatch(name,args,context,config)
  }))
})
