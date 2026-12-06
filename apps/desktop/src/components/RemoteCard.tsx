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

type Tone = 'idle' | 'pending' | 'ok' | 'warn'

function dot(tone: Tone): string {
  if (tone === 'ok') return '#2e7d32'
  if (tone === 'pending') return '#f9a825'
  if (tone === 'warn') return '#c62828'
  return '#9e9e9e'
}

export function RemoteCard() {
  const [status, setStatus] = useState<RemoteAgentStatus | null>(null)
  const [health, setHealth] = useState<RelayHealth | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [checkedAt, setCheckedAt] = useState<number | null>(null)
  const mounted = useRef(true)

  const refresh = useCallback(async () => {
    if (hasTauri()) {
      try {
        setStatus((await invoke('remote_agent_status')) as RemoteAgentStatus)
      } catch {
        // 忽略：状态面板不应影响主流程
      }
    }

    try {
      const response = await fetch(`${RELAY_HEALTH_URL}?t=${Date.now()}`, {
        cache: 'no-store',
      })
      if (response.ok) {
        if (mounted.current) setHealth((await response.json()) as RelayHealth)
      } else if (mounted.current) {
        setHealth(null)
      }
    } catch {
      if (mounted.current) setHealth(null)
    }

    if (mounted.current) setCheckedAt(Date.now())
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
  const agentOnline = health?.agentOnline === true
  const phoneOnline = health?.clientState === 'active'

  const localTone: Tone = running ? 'ok' : 'idle'
  const pcTone: Tone = agentOnline ? 'ok' : running ? 'pending' : 'idle'
  const phoneTone: Tone = phoneOnline ? 'ok' : 'idle'

  return (
    <section className="remote-card" style={{ padding: 16 }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <strong>远程连接</strong>
        <span style={{ fontSize: 12, opacity: 0.7 }}>
          {checkedAt ? `更新于 ${new Date(checkedAt).toLocaleTimeString()}` : '检查中…'}
        </span>
      </header>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginBottom: 12 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <i style={{ width: 10, height: 10, borderRadius: 5, background: dot(localTone), display: 'inline-block' }} />
          连接器{running ? '已启动' : '未启动'}
          {status?.pid ? `（PID ${status.pid}）` : ''}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <i style={{ width: 10, height: 10, borderRadius: 5, background: dot(pcTone), display: 'inline-block' }} />
          电脑{agentOnline ? '在线' : running ? '连接中' : '离线'}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <i style={{ width: 10, height: 10, borderRadius: 5, background: dot(phoneTone), display: 'inline-block' }} />
          手机{phoneOnline ? '已连接' : '未连接'}
        </span>
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={start} disabled={busy || running}>
          {running ? '已开启' : '开启远程连接'}
        </button>
        <button type="button" onClick={stop} disabled={busy || !running}>
          关闭
        </button>
        <button type="button" onClick={() => void refresh()} disabled={busy}>
          刷新
        </button>
      </div>

      {status && !status.exe_exists && (
        <p style={{ color: dot('warn'), marginTop: 8 }}>
          未找到连接器文件：{status.exe_path}
        </p>
      )}
      {status && !status.config_exists && (
        <p style={{ color: dot('warn'), marginTop: 8 }}>
          未找到配置：{status.config_path}
        </p>
      )}
      {!agentOnline && running && (
        <p style={{ marginTop: 8, fontSize: 12, opacity: 0.75 }}>
          连接器已启动但中继未确认在线，通常是网络问题，几秒后会自动重试。
        </p>
      )}
      {note && <p style={{ marginTop: 8, fontSize: 12 }}>{note}</p>}

      <p style={{ marginTop: 12, fontSize: 12, opacity: 0.7 }}>
        电脑重启后需要在这里点一次「开启远程连接」；手机端连不上时先看这一栏。
      </p>
    </section>
  )
}
