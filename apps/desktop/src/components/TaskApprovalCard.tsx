import { useCallback, useEffect, useRef, useState } from 'react'
import { usePetRuntimeContext } from '../runtime/PetRuntimeContext'
import type { TaskApprovalSummary } from '../runtime/usePetRuntime'

export function TaskApprovalCard() {
  const { fetchPendingTaskApprovals, gatewayStatus, mode } = usePetRuntimeContext()
  const [tasks, setTasks] = useState<TaskApprovalSummary[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const mounted = useRef(true)

  const refresh = useCallback(async () => {
    if (mode !== 'gateway' || gatewayStatus.state !== 'connected') {
      if (mounted.current) setTasks([])
      return
    }
    setBusy(true)
    try {
      const result = await fetchPendingTaskApprovals()
      if (mounted.current) { setTasks(result); setError(null) }
    } catch (cause) {
      if (mounted.current) setError(String(cause))
    } finally {
      if (mounted.current) setBusy(false)
    }
  }, [fetchPendingTaskApprovals, gatewayStatus.state, mode])

  useEffect(() => {
    mounted.current = true
    void refresh()
    const timer = window.setInterval(() => void refresh(), 5000)
    return () => { mounted.current = false; window.clearInterval(timer) }
  }, [refresh])

  return (
    <div className="connection-state-row">
      <span className="connection-state-key">手机任务审批</span>
      <div className="connection-state-value" style={{ whiteSpace: 'normal' }}>
        <div className="fjk-persona-actions">
          <button type="button" className="fjk-persona-secondary" disabled={busy} onClick={() => void refresh()}>
            {busy ? '刷新中…' : '刷新'}
          </button>
        </div>
        {error && <div className="fjk-persona-note">读取待批准任务失败：{error}</div>}
        {!error && tasks.length === 0 && <div className="fjk-persona-hint">{mode !== 'gateway' || gatewayStatus.state !== 'connected' ? 'Gateway 未连接' : busy ? '正在读取待批准任务…' : '当前没有待批准任务'}</div>}
        {tasks.map((task) => (
          <div key={task.taskId} style={{ marginTop: 8, padding: 10, borderRadius: 12, background: 'var(--color-surface, rgba(128, 100, 119, 0.08))' }}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>{task.prompt || '（无提示词）'}</div>
            <div className="fjk-persona-hint">{task.workFolder} · 预算 ${task.budgetUsd.toFixed(2)} · {task.permissionMode}</div>
            <div className="fjk-persona-note">请在手机上批准</div>
          </div>
        ))}
      </div>
    </div>
  )
}
