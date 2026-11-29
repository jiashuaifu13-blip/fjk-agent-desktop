import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'

import { splitSpeechSegments } from '../voice/document'
import { voicePlayer, type PlayerState } from '../voice/player'
import {
  autoReadEnabled,
  fullReplyEnabled,
  hasTauri,
  setAutoReadEnabled,
  setFullReplyEnabled,
  setVoiceEnabled,
  setVoiceEngine,
  voiceEnabled,
  voiceEngine,
  type VoiceEngine,
} from '../voice/speech'

export function VoiceBar({ text, messageId }: { text: string; messageId?: string }) {
  const [enabled, setEnabledState] = useState(() => voiceEnabled())
  const [engine, setEngineState] = useState<VoiceEngine>(() => voiceEngine())
  const [playerState, setPlayerState] = useState<PlayerState>(() => voicePlayer.getState())
  const [error, setError] = useState<string | null>(null)
  const [slow, setSlow] = useState(false)

  const idRef = useRef(messageId ?? `msg-${Math.random().toString(36).slice(2)}`)

  const id = messageId ?? idRef.current

  // 只有多段文本才值得提供「完整朗读」；单段时那个按钮等价于 🔊
  const segmentCount = useMemo(() => splitSpeechSegments(text).length, [text])

  useEffect(() => {
    const unsubscribe = voicePlayer.subscribe(setPlayerState)

    const onStorage = () => {
      setEnabledState(voiceEnabled())
      setEngineState(voiceEngine())
    }

    window.addEventListener('fjk-voice-changed', onStorage)

    return () => {
      unsubscribe()
      window.removeEventListener('fjk-voice-changed', onStorage)
    }
  }, [])

  // 本地引擎首次要拉起 Python：超过 2 秒就换个说法，别让人以为卡死
  useEffect(() => {
    if (playerState.status !== 'loading' || playerState.ownerId !== id || engine !== 'local') {
      setSlow(false)
      return
    }

    const timer = window.setTimeout(() => setSlow(true), 2000)

    return () => {
      window.clearTimeout(timer)
      setSlow(false)
    }
  }, [engine, id, playerState.ownerId, playerState.status])

  const mine = playerState.ownerId === id
  const phase = mine ? playerState.status : 'idle'

  const play = useCallback(async () => {
    if (!hasTauri() || phase === 'loading') return

    setError(null)

    try {
      await voicePlayer.playNow({ id, text })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [id, phase, text])

  const playFull = useCallback(async () => {
    if (!hasTauri() || phase === 'loading') return

    setError(null)

    try {
      await voicePlayer.playDocument({ id, text })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [id, phase, text])

  const stop = () => voicePlayer.stop()

  if (!enabled) return null

  const knownDuration = mine ? playerState.duration : voicePlayer.durationFor(id)
  const progress = mine ? playerState.progress : null

  const label =
    phase === 'loading'
      ? slow
        ? '唤醒中…'
        : '…'
      : phase === 'playing'
        ? progress
          ? `❚❚ ${progress.done}/${progress.total}`
          : '❚❚'
        : knownDuration
          ? `▶ ${Math.max(1, Math.round(knownDuration))}″`
          : '🔊'

  const hint =
    error ?? (engine === 'local' ? '朗读这条回复（本地音色 · 大肥鱼）' : '朗读这条回复（Edge TTS）')

  const shownError = error ?? (mine ? playerState.error : null)

  return (
    <div className="fjk-voice-row">
      <button
        type="button"
        className={`fjk-voice-btn${phase === 'playing' ? ' is-playing' : ''}${engine === 'local' ? ' is-local' : ''}`}
        onClick={() => (phase === 'playing' ? stop() : void play())}
        disabled={phase === 'loading'}
        title={hint}
      >
        {label}
      </button>

      {segmentCount > 1 && (
        <button
          type="button"
          className="fjk-voice-btn fjk-voice-btn-full"
          onClick={() => (phase === 'playing' && progress ? stop() : void playFull())}
          title={`完整朗读全文（${segmentCount} 段，一个字都不少）`}
        >
          {phase === 'playing' && progress ? '❚❚ 全文' : `全文 ${segmentCount} 段`}
        </button>
      )}

      {shownError && <span className="fjk-voice-error">{shownError.slice(0, 80)}</span>}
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
  speed: number
  missing: string[]
  detail: string
}

/** 语速预设：原速、默认、偏快。 */
const SPEED_PRESETS = [
  { value: 1.0, label: '原速' },
  { value: 1.12, label: '正常' },
  { value: 1.25, label: '偏快' },
]

/** 设置页里的语音卡片：开关 + 引擎选择 + 本地引擎管理。 */
export function VoiceCard() {
  const [enabled, setEnabled] = useState(() => voiceEnabled())
  const [autoRead, setAutoRead] = useState(() => autoReadEnabled())
  const [fullReply, setFullReply] = useState(() => fullReplyEnabled())
  const [engine, setEngine] = useState<VoiceEngine>(() => voiceEngine())
  const [status, setStatus] = useState<LocalTtsStatus | null>(null)
  const [rootDraft, setRootDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [playerError, setPlayerError] = useState<string | null>(null)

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

  // 自动朗读失败时（ownerId 是 null，消息上不会显示），卡片里要能看到原因
  useEffect(() => {
    const unsubscribe = voicePlayer.subscribe((state) => {
      setPlayerError(state.error)
    })

    return unsubscribe
  }, [])

  const flip = () => {
    const next = !enabled
    setVoiceEnabled(next)
    setEnabled(next)
  }

  const flipAuto = () => {
    const next = !autoRead
    setAutoReadEnabled(next)
    setAutoRead(next)

    if (!next) {
      voicePlayer.stop()
    }
  }

  const flipFullReply = () => {
    const next = !fullReply
    setFullReplyEnabled(next)
    setFullReply(next)
  }

  const pickSpeed = async (speed: number) => {
    if (!hasTauri() || busy || speed === status?.speed) return

    setBusy(true)

    try {
      const next = (await invoke('voice_local_set_speed', { speed })) as LocalTtsStatus
      setStatus(next)
      setNote(`语速已设为 ${next.speed.toFixed(2)}×`)
    } catch (error) {
      setNote('设置失败：' + (error instanceof Error ? error.message : String(error)))
    } finally {
      setBusy(false)
    }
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

          <button
            type="button"
            className={`fjk-persona-secondary${autoRead ? ' is-on' : ''}`}
            disabled={!enabled}
            onClick={flipAuto}
          >
            {autoRead ? '自动朗读：开' : '自动朗读：关'}
          </button>

          <button
            type="button"
            className={`fjk-persona-secondary${fullReply ? ' is-on' : ''}`}
            onClick={flipFullReply}
          >
            {fullReply ? '纯语音回复：开' : '纯语音回复：关'}
          </button>
        </div>

        {autoRead && (
          <div className="fjk-persona-hint">
            每次回复生成完会自动念出来（最多排队 2 条）；点任意 🔊 或再点一次开关即可停下。
          </div>
        )}

        <div className="fjk-persona-hint">
          {fullReply
            ? '纯语音回复：长内容按段完整朗读，逐段合成、顺序播放，不丢字；分段校验不过会直接报错而不是少念。'
            : '纯语音回复关闭时，自动朗读走轻量路径（只念一段，长文本可能念不全）；单条消息仍可用「全文 N 段」按钮完整朗读。'}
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

            {status && (
              <div className="fjk-voice-engine">
                <span className="fjk-voice-speed-label">语速</span>

                {SPEED_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    className={`fjk-voice-engine-btn${
                      Math.abs((status.speed ?? 1.12) - preset.value) < 0.01 ? ' is-active' : ''
                    }`}
                    disabled={busy}
                    onClick={() => void pickSpeed(preset.value)}
                  >
                    {preset.label} {preset.value.toFixed(2)}×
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
        {playerError && <div className="fjk-persona-note">朗读失败：{playerError.slice(0, 120)}</div>}
      </div>
    </div>
  )
}
