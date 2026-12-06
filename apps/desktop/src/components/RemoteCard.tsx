import { useCallback, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'

interface RemoteAgentStatus {
  running: boolean
  exe_path: string
  exe_exists: boolean
  config_exists: boolean
  config_path: string
  pid: number | null
}

interface RelayHealth {
  ok?: boolean
  agentOnline?: boolean
  clientOnline?: boolean
  clientState?: string
}

const RELAY_HEALTH_URL = 'https://fjksp.cn/remote/health'

function hasTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

type BadgeTone = 'ok' | 'pending' | 'error' | 'neutral'

function badgeClass(tone: BadgeTone): string {
  return `connection-state-badge connection-state-badge-${tone}`
}

export function RemoteCard() {
  const [status, setStatus] = useState<RemoteAgentStatus | null>(null)
  const [health, setHealth] = useState<RelayHealth | null>(null)
  const [healthError, setHealthError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const mounted = useRef(true)

  const refresh = useCallback(async () => {
    if (hasTauri()) {
      try {
        setStatus((await invoke('remote_agent_status')) as RemoteAgentStatus)
      } catch {
        // 状态面板不影响主流程
      }
    }

    try {
      const response = await fetch(`${RELAY_HEALTH_URL}?t=${Date.now()}`, {
        cache: 'no-store',
      })
      if (response.ok) {
        const payload = (await response.json()) as RelayHealth
        if (mounted.current) {
          setHealth(payload)
          setHealthError(null)
        }
      } else if (mounted.current) {
        setHealth(null)
        setHealthError(`HTTP ${response.status}`)
      }
    } catch (cause) {
      // 跨域被拦、断网、中继不可达都会走到这里：
      // 不能把"读不到状态"显示成"手机未连接"，否则会误导排查方向。
      if (mounted.current) {
        setHealth(null)
        setHealthError(String(cause))
      }
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    void refresh()
    const timer = window.setInterval(() => {
      void refresh()
    }, 5000)
    return () => {
      mounted.current = false
      window.clearInterval(timer)
    }
  }, [refresh])

  const start = async () => {
    if (!hasTauri()) {
      setNote('当前不在桌面端内运行，无法启动连接器')
      return
    }
    setBusy(true)
    setNote(null)
    try {
      setStatus((await invoke('remote_agent_start')) as RemoteAgentStatus)
      await refresh()
      setNote('已启动，正在连接中继…')
    } catch (error) {
      setNote(String(error))
    } finally {
      setBusy(false)
    }
  }

  const stop = async () => {
    if (!hasTauri()) return
    setBusy(true)
    setNote(null)
    try {
      setStatus((await invoke('remote_agent_stop')) as RemoteAgentStatus)
      await refresh()
      setNote('已停止远程连接')
    } catch (error) {
      setNote(String(error))
    } finally {
      setBusy(false)
    }
  }

  const running = status?.running === true
  const healthUnknown = health === null && healthError !== null
  const agentOnline = health?.agentOnline === true
  const phoneOnline = health?.clientState === 'active'

  const connectorTone: BadgeTone = running ? 'ok' : 'neutral'
  const pcTone: BadgeTone = agentOnline ? 'ok' : healthUnknown ? 'neutral' : running ? 'pending' : 'neutral'
  const phoneTone: BadgeTone = phoneOnline ? 'ok' : 'neutral'

  return (
    <div className="connection-state-row">
      <span className="connection-state-key">远程连接</span>

      <div className="connection-state-value" style={{ whiteSpace: 'normal' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <span className={badgeClass(connectorTone)}>
            连接器{running ? '已启动' : '未启动'}
            {status?.pid ? ` · PID ${status.pid}` : ''}
          </span>
          <span className={badgeClass(pcTone)}>
            电脑{agentOnline ? '在线' : healthUnknown ? '状态未知' : running ? '连接中' : '离线'}
          </span>
          <span className={badgeClass(phoneTone)}>
            手机{phoneOnline ? '已连接' : healthUnknown ? '状态未知' : '未连接'}
          </span>
        </div>

        <div className="fjk-persona-actions">
          <button
            type="button"
            className="fjk-persona-primary"
            disabled={busy || running}
            onClick={() => void start()}
          >
            {running ? '已开启' : '开启远程连接'}
          </button>
          <button
            type="button"
            className="fjk-persona-secondary"
            disabled={busy || !running}
            onClick={() => void stop()}
          >
            关闭
          </button>
          <button
            type="button"
            className="fjk-persona-secondary"
            disabled={busy}
            onClick={() => void refresh()}
          >
            刷新
          </button>
        </div>

        <div className="fjk-persona-hint">
          电脑重启后在这里点一次「开启远程连接」；手机连不上时先看上面三个状态。
        </div>

        {status && !status.exe_exists && (
          <div className="fjk-persona-note">未找到连接器：{status.exe_path}</div>
        )}
        {status && !status.config_exists && (
          <div className="fjk-persona-note">未找到配置：{status.config_path}</div>
        )}
        {!agentOnline && running && (
          <div className="fjk-persona-note">连接器已启动但中继未确认在线，通常几秒后自动恢复。</div>
        )}
        {healthUnknown && (
          <div className="fjk-persona-note">
            无法读取中继状态（{healthError}）。这不等于手机未连接，请检查网络或稍后刷新。
          </div>
        )}
        {note && <div className="fjk-persona-note">{note}</div>}
      </div>
    </div>
  )
}
