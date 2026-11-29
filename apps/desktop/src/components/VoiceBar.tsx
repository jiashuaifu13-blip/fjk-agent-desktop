import { useCallback, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'


/** 通知桌宠播放/停止某个动作（由 usePetRuntime 的事件监听消费）。 */
function requestPetAction(source: string, action: string | null): void {
  try {
    window.dispatchEvent(
      new CustomEvent('fjk-pet-action', {
        detail: action ? { source, action, active: true } : { source, active: false },
      }),
    )
  } catch {
    // 忽略
  }
}

type Phase = 'idle' | 'loading' | 'starting' | 'playing'

/** 朗读引擎：edge = 微软在线音色；local = 本机 GPT-SoVITS 微调音色。 */
export type VoiceEngine = 'edge' | 'local'

function hasTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

/** 去掉情绪标记与代码块，避免把标记和代码念出来。 */
function speakable(text: string): string {
  return text
    .replace(/\[\[mood:[^\]]*\]\]/gi, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`]*`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function voiceEnabled(): boolean {
  try {
    return window.localStorage.getItem('fjk-voice-enabled') !== 'off'
  } catch {
    return true
  }
}

function voiceEngine(): VoiceEngine {
  try {
    return window.localStorage.getItem('fjk-voice-engine') === 'local' ? 'local' : 'edge'
  } catch {
    return 'edge'
  }
}

function setVoiceEngine(engine: VoiceEngine): void {
  try {
    window.localStorage.setItem('fjk-voice-engine', engine)
  } catch {
    // 忽略
  }
  window.dispatchEvent(new Event('fjk-voice-changed'))
}

export function VoiceBar({ text }: { text: string }) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [duration, setDuration] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [enabled, setEnabled] = useState(() => voiceEnabled())
  const [engine, setEngine] = useState<VoiceEngine>(() => voiceEngine())

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const urlRef = useRef<string | null>(null)
  const slowTimerRef = useRef<number | null>(null)

  useEffect(() => {
    const onStorage = () => {
      setEnabled(voiceEnabled())
      setEngine(voiceEngine())
    }
    window.addEventListener('fjk-voice-changed', onStorage)
    return () => window.removeEventListener('fjk-voice-changed', onStorage)
  }, [])

  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
      audioRef.current?.pause()
      if (slowTimerRef.current) window.clearTimeout(slowTimerRef.current)
    },
    [],
  )

  const play = useCallback(async () => {
    if (!hasTauri() || phase === 'loading') return

    setError(null)

    // 已经合成过：直接重播
    if (audioRef.current && urlRef.current) {
      audioRef.current.currentTime = 0
      await audioRef.current.play().catch(() => undefined)
      setPhase('playing')
      requestPetAction('voice', '碎碎念-对屏碎碎念')
      return
    }

    const clean = speakable(text)

    if (clean.length === 0) {
      setError('这条消息没有可朗读的文本')
      return
    }

    setPhase('loading')

    // 本地引擎首次要拉起 Python，超过 2 秒就换个说法，别让用户以为卡死
    if (engine === 'local') {
      slowTimerRef.current = window.setTimeout(() => setPhase('starting'), 2000)
    }

    try {
      const buffer = (await invoke(engine === 'local' ? 'voice_local_speak' : 'voice_speak', {
        text: clean,
      })) as ArrayBuffer

      if (!buffer || buffer.byteLength === 0) {
        throw new Error('合成结果为空')
      }

      const blob = new Blob([buffer], { type: engine === 'local' ? 'audio/wav' : 'audio/mpeg' })
      const url = URL.createObjectURL(blob)
      urlRef.current = url

      const audio = new Audio(url)
      audioRef.current = audio

      audio.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(audio.duration)) {
          setDuration(audio.duration)
        }
      })

      audio.addEventListener('ended', () => {
        setPhase('idle')
        requestPetAction('voice', null)
      })
      audio.addEventListener('pause', () => setPhase((current) => (current === 'playing' ? 'idle' : current)))

      await audio.play()
      setPhase('playing')
      requestPetAction('voice', '碎碎念-对屏碎碎念')
    } catch (err) {
      setPhase('idle')
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (slowTimerRef.current) {
        window.clearTimeout(slowTimerRef.current)
        slowTimerRef.current = null
      }
    }
  }, [engine, phase, text])

  const stop = () => {
    audioRef.current?.pause()
    if (audioRef.current) audioRef.current.currentTime = 0
    setPhase('idle')
    requestPetAction('voice', null)
  }

  if (!enabled) return null

  const label =
    phase === 'loading'
      ? '…'
      : phase === 'starting'
        ? '唤醒中…'
        : phase === 'playing'
          ? '❚❚'
          : duration
            ? `▶ ${Math.max(1, Math.round(duration))}″`
            : '🔊'

  const hint = error ?? (engine === 'local' ? '朗读这条回复（本地音色 · 大肥鱼）' : '朗读这条回复（Edge TTS）')

  return (
    <div className="fjk-voice-row">
      <button
        type="button"
        className={`fjk-voice-btn${phase === 'playing' ? ' is-playing' : ''}${engine === 'local' ? ' is-local' : ''}`}
        onClick={() => (phase === 'playing' ? stop() : void play())}
        disabled={phase === 'loading' || phase === 'starting'}
        title={hint}
      >
        {label}
      </button>

      {error && <span className="fjk-voice-error">{error.slice(0, 80)}</span>}
    </div>
  )
}

interface StyleInfo {
  id: string
  name: string
}

interface LocalTtsStatus {
  configured: boolean
  ready: boolean
  running: boolean
  root: string
  python: string
  api: string
  port: number
  style: string
  style_name: string
  styles: StyleInfo[]
  missing: string[]
  detail: string
}

/** 设置页里的语音卡片：开关 + 引擎选择 + 本地引擎管理。 */
export function VoiceCard() {
  const [enabled, setEnabled] = useState(() => voiceEnabled())
  const [engine, setEngine] = useState<VoiceEngine>(() => voiceEngine())
  const [status, setStatus] = useState<LocalTtsStatus | null>(null)
  const [rootDraft, setRootDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!hasTauri()) return

    try {
      const next = (await invoke('voice_local_status')) as LocalTtsStatus
      setStatus(next)
      setRootDraft(next.root)
    } catch (error) {
      setNote('读取本地引擎状态失败：' + (error instanceof Error ? error.message : String(error)))
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const flip = () => {
    const next = !enabled
    try {
      window.localStorage.setItem('fjk-voice-enabled', next ? 'on' : 'off')
    } catch {
      // 忽略
    }
    setEnabled(next)
    window.dispatchEvent(new Event('fjk-voice-changed'))
  }

  const pick = (next: VoiceEngine) => {
    setVoiceEngine(next)
    setEngine(next)
    setNote(null)
  }

  const runLocal = async (action: 'voice_local_start' | 'voice_local_stop') => {
    if (!hasTauri() || busy) return

    setBusy(true)

    try {
      const next = (await invoke(action)) as LocalTtsStatus
      setStatus(next)
      setNote(action === 'voice_local_start' ? '本地引擎已启动' : '本地引擎已停止')
    } catch (error) {
      setNote('操作失败：' + (error instanceof Error ? error.message : String(error)))
    } finally {
      setBusy(false)
    }
  }

  const saveRoot = async () => {
    if (!hasTauri() || busy || !rootDraft.trim()) return

    setBusy(true)

    try {
      const next = (await invoke('voice_local_set_root', { root: rootDraft.trim() })) as LocalTtsStatus
      setStatus(next)
      setNote(next.ready ? '引擎路径已保存' : '引擎路径已保存，但目录里缺少文件')
    } catch (error) {
      setNote('保存失败：' + (error instanceof Error ? error.message : String(error)))
    } finally {
      setBusy(false)
    }
  }

  const openDir = async () => {
    if (!hasTauri()) return
    try {
      await invoke('voice_local_open_dir')
    } catch (error) {
      setNote('打开失败：' + (error instanceof Error ? error.message : String(error)))
    }
  }

  const pickStyle = async (id: string) => {
    if (!hasTauri() || busy || id === status?.style) return

    setBusy(true)

    try {
      const next = (await invoke('voice_local_set_style', { style: id })) as LocalTtsStatus
      setStatus(next)
      setNote('音色已切换：' + next.style_name)
    } catch (error) {
      setNote('切换失败：' + (error instanceof Error ? error.message : String(error)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="connection-state-row">
      <span className="connection-state-key">语音朗读</span>

      <div className="connection-state-value">
        <div>{enabled ? '已开启（助手回复下方出现 🔊 按钮，点击朗读）' : '已关闭'}</div>

        <div className="fjk-persona-actions">
          <button type="button" className="fjk-persona-secondary" onClick={flip}>
            {enabled ? '关闭语音' : '开启语音'}
          </button>
        </div>

        <div className="fjk-voice-engine">
          <button
            type="button"
            className={`fjk-voice-engine-btn${engine === 'edge' ? ' is-active' : ''}`}
            onClick={() => pick('edge')}
          >
            在线音色 · Edge
          </button>

          <button
            type="button"
            className={`fjk-voice-engine-btn${engine === 'local' ? ' is-active' : ''}`}
            onClick={() => pick('local')}
          >
            本地音色 · 大肥鱼
          </button>
        </div>

        <div className="fjk-persona-hint">
          {engine === 'edge'
            ? 'Edge TTS（微软在线神经网络语音），免费、需要联网；音频缓存在本机，重复内容不再请求。'
            : '本机 GPT-SoVITS v2 微调音色：离线、需要显卡；首次朗读时自动启动引擎（约 20–60 秒），空闲 15 分钟自动退出。'}
        </div>

        {engine === 'local' && (
          <>
            <div className="fjk-persona-hint">
              {status ? status.detail : '正在检测引擎…'}
            </div>

            {status && status.styles.length > 0 && (
              <div className="fjk-voice-engine">
                {status.styles.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`fjk-voice-engine-btn${status.style === item.id ? ' is-active' : ''}`}
                    disabled={busy}
                    onClick={() => void pickStyle(item.id)}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
            )}

            {status && !status.ready && status.missing.length > 0 && (
              <div className="fjk-persona-note">缺少：{status.missing.join('；')}</div>
            )}

            <div className="fjk-voice-root">
              <input
                value={rootDraft}
                placeholder="引擎目录，例如 D:\\fjk-voice"
                onChange={(event) => setRootDraft(event.target.value)}
              />

              <button
                type="button"
                className="fjk-persona-secondary"
                disabled={busy || !rootDraft.trim()}
                onClick={() => void saveRoot()}
              >
                保存路径
              </button>
            </div>

            <div className="fjk-persona-actions">
              <button
                type="button"
                className="fjk-persona-primary"
                disabled={busy || !status?.ready}
                onClick={() => void runLocal('voice_local_start')}
              >
                {busy ? '处理中…' : status?.running ? '重启引擎' : '启动引擎'}
              </button>

              <button
                type="button"
                className="fjk-persona-secondary"
                disabled={busy || !status?.running}
                onClick={() => void runLocal('voice_local_stop')}
              >
                停止引擎
              </button>

              <button type="button" className="fjk-persona-secondary" disabled={busy} onClick={() => void refresh()}>
                重新检测
              </button>

              <button type="button" className="fjk-persona-secondary" disabled={busy} onClick={() => void openDir()}>
                打开引擎目录
              </button>
            </div>

            <div className="fjk-persona-hint">
              版权提示：大肥鱼 ssr / 人是猫音色素材来自 B站 UP 主 星落落_oi（发布方声明已获训练授权），仅供个人自用，不得随软件分发或商用。
            </div>
          </>
        )}

        {note && <div className="fjk-persona-note">{note}</div>}
      </div>
    </div>
  )
}
