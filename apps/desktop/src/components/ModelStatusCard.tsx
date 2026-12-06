import { useCallback, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'

interface AuthProfile {
  profileId?: string
  type?: string
  status?: string
  source?: string
  logoutSupported?: boolean
}

interface UsageWindow {
  label?: string
  used?: number
  limit?: number
  remaining?: number
  resetAt?: string
}

interface AuthProvider {
  provider?: string
  displayName?: string
  status?: string
  profiles?: AuthProfile[]
  usage?: { windows?: UsageWindow[] }
}

interface AuthStatus {
  ts?: number
  providers?: AuthProvider[]
}

function hasTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

function toneOf(status: string | undefined): 'ok' | 'pending' | 'error' | 'neutral' {
  const value = (status ?? '').toLowerCase()
  if (value === 'ok' || value === 'active' || value === 'ready' || value === 'static') return 'ok'
  if (value === 'cooling' || value === 'cooldown' || value === 'unavailable') return 'pending'
  if (value === 'error' || value === 'invalid' || value === 'blocked') return 'error'
  return 'neutral'
}

function badge(tone: 'ok' | 'pending' | 'error' | 'neutral'): string {
  return `connection-state-badge connection-state-badge-${tone}`
}

export function ModelStatusCard() {
  const [data, setData] = useState<AuthStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const mounted = useRef(true)

  const refresh = useCallback(async () => {
    if (!hasTauri()) return
    setBusy(true)
    try {
      const result = (await invoke('gateway_request', {
        method: 'models.authStatus',
        params: {},
      })) as AuthStatus
      if (mounted.current) {
        setData(result)
        setError(null)
      }
    } catch (cause) {
      if (mounted.current) setError(String(cause))
    } finally {
      if (mounted.current) setBusy(false)
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    void refresh()
    const timer = window.setInterval(() => {
      void refresh()
    }, 30000)
    return () => {
      mounted.current = false
      window.clearInterval(timer)
    }
  }, [refresh])

  const providers = (data?.providers ?? []).filter((item) => (item.profiles?.length ?? 0) > 0)

  return (
    <div className="connection-state-row">
      <span className="connection-state-key">模型凭证</span>

      <div className="connection-state-value" style={{ whiteSpace: 'normal' }}>
        {error && <div className="fjk-persona-note">读取失败：{error}</div>}

        {!error && providers.length === 0 && (
          <div>尚未配置模型凭证，请到设置里添加 API Key。</div>
        )}

        {providers.map((provider) => {
          const name = provider.displayName || provider.provider || '未知'
          const profiles = provider.profiles ?? []
          const windows = provider.usage?.windows ?? []
          return (
            <div key={name} style={{ marginTop: 6 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <strong>{name}</strong>
                <span className={badge(toneOf(provider.status))}>
                  {profiles.length} 个凭证
                </span>
                {windows.map((window, index) => (
                  <span key={`${name}-${index}`} className={badge('neutral')}>
                    {window.label ?? '用量'}
                    {typeof window.remaining === 'number' ? ` 余 ${window.remaining}` : ''}
                  </span>
                ))}
              </div>
              <div className="fjk-persona-hint">
                {profiles
                  .map((profile) => {
                    const id = profile.profileId ?? '未知凭证'
                    const source = profile.source ? `（${profile.source}）` : ''
                    return `${id}${source}`
                  })
                  .join(' · ')}
              </div>
            </div>
          )
        })}

        <div className="fjk-persona-actions">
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
          冷却由网关内部管理且不可配置；余额不足、限流、密钥失效都会触发冷却，
          失败时运行日志会显示具体原因。
        </div>
      </div>
    </div>
  )
}
