import { invoke } from '@tauri-apps/api/core'

/** 朗读引擎：edge = 微软在线音色；local = 本机 GPT-SoVITS 音色。 */
export type VoiceEngine = 'edge' | 'local'

/** 是否跑在 Tauri 里（浏览器里没有朗读命令）。 */
export function hasTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

/** 去掉情绪标记与代码块，避免把标记和代码念出来。 */
export function speakable(text: string): string {
  return text
    .replace(/\[\[mood:[^\]]*\]\]/gi, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`]*`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const value = window.localStorage.getItem(key)
    if (value === null) return fallback
    return value !== 'off'
  } catch {
    return fallback
  }
}

function writeFlag(key: string, enabled: boolean): void {
  try {
    window.localStorage.setItem(key, enabled ? 'on' : 'off')
  } catch {
    // 忽略
  }
  window.dispatchEvent(new Event('fjk-voice-changed'))
}

export function voiceEnabled(): boolean {
  return readFlag('fjk-voice-enabled', true)
}

export function voiceEngine(): VoiceEngine {
  try {
    return window.localStorage.getItem('fjk-voice-engine') === 'local' ? 'local' : 'edge'
  } catch {
    return 'edge'
  }
}

export function setVoiceEngine(engine: VoiceEngine): void {
  try {
    window.localStorage.setItem('fjk-voice-engine', engine)
  } catch {
    // 忽略
  }
  window.dispatchEvent(new Event('fjk-voice-changed'))
}

/** 新回复自动朗读（默认关：怕半夜自己念起来）。 */
export function autoReadEnabled(): boolean {
  return readFlag('fjk-voice-auto', false)
}

export function setAutoReadEnabled(enabled: boolean): void {
  writeFlag('fjk-voice-auto', enabled)
}

/**
 * 纯语音回复：自动朗读时走「完整朗读」路径（分段、顺序、不丢字）。
 * 关掉时是轻量路径——只念单段，长文本可能念不全，但快。
 */
export function fullReplyEnabled(): boolean {
  return readFlag('fjk-voice-full-reply', false)
}

export function setFullReplyEnabled(enabled: boolean): void {
  writeFlag('fjk-voice-full-reply', enabled)
}

export function setVoiceEnabled(enabled: boolean): void {
  writeFlag('fjk-voice-enabled', enabled)
}

/** 通知桌宠播放/停止某个动作（由 usePetRuntime 的事件监听消费）。 */
export function requestPetAction(source: string, action: string | null): void {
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

export interface Speech {
  audio: HTMLAudioElement
  url: string
  release(): void
}

/**
 * 合成一段语音并准备好播放器。
 * 调用方负责 `audio.play()` 和 `release()`（释放 Blob URL）。
 */
export async function loadSpeech(text: string, engine: VoiceEngine): Promise<Speech> {
  if (!hasTauri()) {
    throw new Error('只能在桌面应用里朗读')
  }

  const clean = speakable(text)

  if (clean.length === 0) {
    throw new Error('这段内容没有可朗读的文本')
  }

  const buffer = (await invoke(engine === 'local' ? 'voice_local_speak' : 'voice_speak', {
    text: clean,
  })) as ArrayBuffer

  if (!buffer || buffer.byteLength === 0) {
    throw new Error('合成结果为空')
  }

  const blob = new Blob([buffer], { type: engine === 'local' ? 'audio/wav' : 'audio/mpeg' })
  const url = URL.createObjectURL(blob)
  const audio = new Audio(url)

  return {
    audio,
    url,
    release() {
      try {
        audio.pause()
      } catch {
        // 忽略
      }
      URL.revokeObjectURL(url)
    },
  }
}
