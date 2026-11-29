import { autoReadEnabled, hasTauri, loadSpeech, requestPetAction, speakable, voiceEnabled, voiceEngine, type Speech, type VoiceEngine } from './speech'

/**
 * 全局唯一的语音播放器。
 *
 * 为什么必须唯一：手点 🔊 和「自动朗读」如果各用一份 Audio，就会两路声音
 * 叠在一起。这里统一排队——手动播放优先级最高，会打断自动队列。
 */

export interface PlayerState {
  status: 'idle' | 'loading' | 'playing'
  /** 正在播放/合成的消息 id；null 表示不是某条消息触发的（例如自动朗读）。 */
  ownerId: string | null
  duration: number | null
}

export interface QueueItem {
  id: string
  text: string
}

/** 自动朗读最多排 2 条：连发多条回复时，宁可少念也不要念到天黑。 */
const MAX_QUEUE = 2
/** 已处理过的消息 id，避免同一条重复念。 */
const SEEN_LIMIT = 200

class VoicePlayer {
  private state: PlayerState = { status: 'idle', ownerId: null, duration: null }
  private listeners = new Set<(state: PlayerState) => void>()
  private queue: QueueItem[] = []
  private seen: string[] = []
  private current: Speech | null = null
  private busy = false
  private stopping = false
  /** 每条消息上次播放的时长（秒），重播时按钮直接显示时长。 */
  private durations = new Map<string, number>()
  /** 每次播放自增：旧的一次播放结束时不许再改状态，否则会把新的覆盖掉。 */
  private generation = 0

  durationFor(id: string): number | null {
    return this.durations.get(id) ?? null
  }

  private isCurrent(gen: number): boolean {
    return gen === this.generation
  }

  getState(): PlayerState {
    return this.state
  }

  subscribe(listener: (state: PlayerState) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private setState(patch: Partial<PlayerState>): void {
    this.state = { ...this.state, ...patch }

    for (const listener of this.listeners) {
      listener(this.state)
    }
  }

  private markSeen(id: string): void {
    this.seen.push(id)

    if (this.seen.length > SEEN_LIMIT) {
      this.seen.splice(0, this.seen.length - SEEN_LIMIT)
    }
  }

  private hasSeen(id: string): boolean {
    return this.seen.includes(id)
  }

  /** 手动播放一条（点 🔊）。会清空并打断自动队列。 */
  async playNow(item: QueueItem): Promise<void> {
    if (!hasTauri()) {
      throw new Error('只能在桌面应用里朗读')
    }

    this.queue = []
    this.cancelCurrent()
    this.markSeen(item.id)

    await this.run(item, item.id, voiceEngine())
  }

  /** 自动朗读入队（生成结束后调用）。 */
  enqueue(item: QueueItem): void {
    if (!autoReadEnabled() || !voiceEnabled() || !hasTauri()) {
      return
    }

    if (item.id && this.hasSeen(item.id)) {
      return
    }

    if (speakable(item.text).length === 0) {
      return
    }

    if (item.id) {
      this.markSeen(item.id)
    }

    this.queue.push(item)

    if (this.queue.length > MAX_QUEUE) {
      this.queue.splice(0, this.queue.length - MAX_QUEUE)
    }

    void this.drain()
  }

  stop(): void {
    this.queue = []
    this.stopping = true
    this.generation += 1
    this.cancelCurrent()
    this.busy = false
    this.setState({ status: 'idle', ownerId: null, duration: null })
    requestPetAction('voice', null)
  }

  private cancelCurrent(): void {
    if (this.current) {
      this.current.release()
      this.current = null
    }
  }

  private async drain(): Promise<void> {
    if (this.busy) {
      return
    }

    const next = this.queue.shift()

    if (!next) {
      return
    }

    this.busy = true
    this.stopping = false

    try {
      await this.run(next, null, voiceEngine())
    } catch (error) {
      console.warn('[fjk] 自动朗读失败', error)
    } finally {
      this.busy = false
    }

    void this.drain()
  }

  private async run(item: QueueItem, ownerId: string | null, engine: VoiceEngine): Promise<void> {
    const gen = ++this.generation

    this.setState({ status: 'loading', ownerId, duration: null })

    let speech: Speech

    try {
      speech = await loadSpeech(item.text, engine)
    } catch (error) {
      if (this.isCurrent(gen)) {
        this.setState({ status: 'idle', ownerId: null, duration: null })
      }
      throw error
    }

    if (this.stopping || !this.isCurrent(gen)) {
      speech.release()
      return
    }

    this.current = speech
    const { audio } = speech

    audio.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(audio.duration)) {
        if (ownerId) {
          this.durations.set(ownerId, audio.duration)
        }

        if (this.isCurrent(gen)) {
          this.setState({ duration: audio.duration })
        }
      }
    })

    try {
      await audio.play()
    } catch (error) {
      speech.release()
      this.current = null

      if (this.isCurrent(gen)) {
        this.setState({ status: 'idle', ownerId: null, duration: null })
      }

      throw error
    }

    if (!this.isCurrent(gen)) {
      // 播放期间被新的播放顶掉了：状态归新的那次管
      speech.release()
      return
    }

    this.setState({ status: 'playing', ownerId })
    requestPetAction('voice', '碎碎念-对屏碎碎念')

    await new Promise<void>((resolve) => {
      const finish = () => {
        audio.removeEventListener('ended', finish)
        audio.removeEventListener('pause', finish)
        resolve()
      }

      audio.addEventListener('ended', finish)
      audio.addEventListener('pause', finish)
    })

    if (this.current === speech) {
      speech.release()
      this.current = null
    }

    if (!this.isCurrent(gen)) {
      return
    }

    this.setState({ status: 'idle', ownerId: null, duration: null })
    requestPetAction('voice', null)
  }
}

export const voicePlayer = new VoicePlayer()
