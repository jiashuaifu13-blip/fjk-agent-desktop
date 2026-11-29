import { planSpeech, type Segment } from './document'
import {
  autoReadEnabled,
  fullReplyEnabled,
  hasTauri,
  loadSpeech,
  requestPetAction,
  speakable,
  voiceEnabled,
  voiceEngine,
  type Speech,
  type VoiceEngine,
} from './speech'

/**
 * 全局唯一的语音播放器。
 *
 * 两条路径，保证级别不同：
 * - `playNow`：点 🔊 的单段朗读，快、尽力而为（长文本只念开头也不影响使用）。
 * - `playDocument`：完整朗读，分段、顺序、不丢字；被截断或分段校验失败会直接报错。
 *
 * 为什么必须唯一：手动和自动如果各用一份 Audio，两路声音会叠在一起。
 * 手动播放优先级最高，会打断自动队列。
 */

export interface PlayerState {
  status: 'idle' | 'loading' | 'playing'
  /** 正在播放/合成的消息 id；null 表示不是某条消息触发的（自动朗读）。 */
  ownerId: string | null
  duration: number | null
  /** 完整朗读的进度：已播完段数 / 总段数。单段朗读为 null。 */
  progress: { done: number; total: number } | null
  /** 最近一次失败原因；成功开始新一次播放时清空。 */
  error: string | null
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
  private state: PlayerState = {
    status: 'idle',
    ownerId: null,
    duration: null,
    progress: null,
    error: null,
  }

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

  getState(): PlayerState {
    return this.state
  }

  subscribe(listener: (state: PlayerState) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private isCurrent(gen: number): boolean {
    return gen === this.generation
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

  /** 单段朗读（点 🔊）。会清空并打断自动队列。 */
  async playNow(item: QueueItem): Promise<void> {
    if (!hasTauri()) {
      throw new Error('只能在桌面应用里朗读')
    }

    this.queue = []
    this.cancelCurrent()
    this.markSeen(item.id)

    await this.runSingle(item, item.id, voiceEngine())
  }

  /** 完整朗读（纯语音回复 / 「完整朗读」按钮）：分段、顺序、不丢字。 */
  async playDocument(item: QueueItem): Promise<void> {
    if (!hasTauri()) {
      throw new Error('只能在桌面应用里朗读')
    }

    this.queue = []
    this.cancelCurrent()
    this.markSeen(item.id)

    await this.runDocument(item, item.id, voiceEngine())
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
    this.setState({ status: 'idle', ownerId: null, duration: null, progress: null, error: this.state.error })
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
      if (fullReplyEnabled()) {
        await this.runDocument(next, next.id, voiceEngine())
      } else {
        await this.runSingle(next, next.id, voiceEngine())
      }
    } catch (error) {
      console.warn('[fjk] 自动朗读失败', error)

      this.setState({
        status: 'idle',
        ownerId: null,
        duration: null,
        progress: null,
        error: error instanceof Error ? error.message : String(error),
      })
    } finally {
      this.busy = false
    }

    void this.drain()
  }

  /** 单段：合成一句、播一句。 */
  private async runSingle(item: QueueItem, ownerId: string | null, engine: VoiceEngine): Promise<void> {
    const gen = ++this.generation

    this.setState({ status: 'loading', ownerId, duration: null, progress: null, error: null })

    let speech: Speech

    try {
      speech = await loadSpeech(item.text, engine)
    } catch (error) {
      if (this.isCurrent(gen)) {
        this.setState({ status: 'idle', ownerId: null, duration: null, progress: null, error: this.state.error })
      }
      throw error
    }

    await this.playSpeech(speech, gen, ownerId, null)
  }

  /** 完整朗读：所有段按顺序播完；任何一段失败就停，并报出进度。 */
  private async runDocument(item: QueueItem, ownerId: string | null, engine: VoiceEngine): Promise<void> {
    const gen = ++this.generation

    // 分段 + 覆盖校验：少一个字都不往下走
    const segments = planSpeech(item.text)
    const total = segments.length

    this.setState({
      status: 'loading',
      ownerId,
      duration: null,
      progress: { done: 0, total },
    })

    let prefetched: Promise<Speech> | null = this.prefetch(segments, 0, engine)

    for (let index = 0; index < total; index += 1) {
      if (!this.isCurrent(gen)) {
        return
      }

      let speech: Speech

      try {
        speech = await (prefetched ?? this.prefetch(segments, index, engine))!
      } catch (error) {
        const message = `第 ${index + 1}/${total} 段合成失败：${
          error instanceof Error ? error.message : String(error)
        }`

        if (this.isCurrent(gen)) {
          this.setState({
            status: 'idle',
            ownerId: null,
            duration: null,
            progress: null,
            error: message,
          })
        }

        throw new Error(message)
      }

      prefetched = this.prefetch(segments, index + 1, engine)

      if (!this.isCurrent(gen)) {
        speech.release()
        return
      }

      await this.playSpeech(speech, gen, ownerId, { done: index, total })

      if (!this.isCurrent(gen)) {
        return
      }

      this.setState({ progress: { done: index + 1, total } })
    }

    // 预取的下一段（如果有）在这里释放，避免 Blob URL 泄漏
    if (prefetched) {
      void prefetched.then((speech) => speech.release()).catch(() => undefined)
    }

    if (this.isCurrent(gen)) {
      this.setState({ status: 'idle', ownerId: null, duration: null, progress: { done: total, total }, error: null })
    }
  }

  private prefetch(segments: Segment[], index: number, engine: VoiceEngine): Promise<Speech> | null {
    const segment = segments[index]

    if (!segment) {
      return null
    }

    return loadSpeech(segment.text, engine)
  }

  private async playSpeech(
    speech: Speech,
    gen: number,
    ownerId: string | null,
    progress: { done: number; total: number } | null,
  ): Promise<void> {
    if (this.stopping || !this.isCurrent(gen)) {
      speech.release()
      return
    }

    this.current = speech
    const { audio } = speech

    audio.addEventListener('loadedmetadata', () => {
      if (!Number.isFinite(audio.duration)) {
        return
      }

      if (ownerId) {
        this.durations.set(ownerId, audio.duration)
      }

      if (progress === null && this.isCurrent(gen)) {
        this.setState({ duration: audio.duration })
      }
    })

    try {
      await audio.play()
    } catch (error) {
      speech.release()
      this.current = null

      if (this.isCurrent(gen)) {
        this.setState({ status: 'idle', ownerId: null, duration: null, progress: null, error: this.state.error })
      }

      throw error
    }

    if (!this.isCurrent(gen)) {
      speech.release()
      return
    }

    this.setState({ status: 'playing', ownerId, progress })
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

    requestPetAction('voice', progress === null ? null : '碎碎念-对屏碎碎念')

    if (progress === null) {
      this.setState({ status: 'idle', ownerId: null, duration: null, progress: null, error: this.state.error })
      requestPetAction('voice', null)
    }
  }
}

export const voicePlayer = new VoicePlayer()
