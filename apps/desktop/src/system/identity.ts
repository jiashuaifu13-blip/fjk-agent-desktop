import { useEffect, useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'

/**
 * 称呼与头像：对话框里「Agent」显示成什么、旁边放谁的脸。
 *
 * 头像图片放在 `%APPDATA%\com.fjk.agent\avatar`，用户丢进去就能在设置里点选。
 * 这里管三件事：读状态、改状态、把选中的图片读成 Blob URL。
 */

export interface AvatarFile {
  name: string
  bytes: number
}

export interface IdentityState {
  /** 用户起的名字；空表示用默认「Agent」。 */
  name: string
  /** 选中的头像文件名；空表示不显示头像。 */
  avatar: string
  dir: string
  avatars: AvatarFile[]
  /** 选中头像的 Blob URL（已解码，可直接给 <img>）。 */
  avatarUrl: string | null
  loaded: boolean
}

export const DEFAULT_AGENT_NAME = 'Agent'
const MAX_NAME_CHARS = 24

function hasTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

const initial: IdentityState = {
  name: '',
  avatar: '',
  dir: '',
  avatars: [],
  avatarUrl: null,
  loaded: false,
}

class IdentityStore {
  private state: IdentityState = initial
  private listeners = new Set<() => void>()
  private loading: Promise<void> | null = null

  getSnapshot = (): IdentityState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(next: IdentityState): void {
    this.state = next

    for (const listener of this.listeners) {
      listener()
    }
  }

  /** 读一次就够，重复调用会复用同一个 Promise。 */
  async load(force = false): Promise<void> {
    if (!hasTauri()) {
      return
    }

    if (this.loading && !force) {
      return this.loading
    }

    this.loading = (async () => {
      try {
        const status = (await invoke('identity_status')) as Omit<IdentityState, 'avatarUrl' | 'loaded'>
        const avatarUrl = await this.readAvatarUrl(status.avatar)

        this.emit({ ...status, avatarUrl, loaded: true })
      } catch (error) {
        console.warn('[fjk] 读取称呼/头像失败', error)
        this.emit({ ...this.state, loaded: true })
      } finally {
        this.loading = null
      }
    })()

    return this.loading
  }

  async save(name: string, avatar: string): Promise<IdentityState> {
    if (!hasTauri()) {
      throw new Error('只能在桌面应用里修改')
    }

    const trimmed = name.trim().slice(0, MAX_NAME_CHARS)
    const status = (await invoke('identity_save', { name: trimmed, avatar })) as Omit<
      IdentityState,
      'avatarUrl' | 'loaded'
    >
    const avatarUrl = await this.readAvatarUrl(status.avatar)

    const next: IdentityState = { ...status, avatarUrl, loaded: true }
    this.emit(next)

    return next
  }

  get avatarUrl(): string | null {
    return this.state.avatarUrl
  }

  private async readAvatarUrl(name: string): Promise<string | null> {
    if (!name) {
      return null
    }

    try {
      const buffer = (await invoke('identity_read_avatar', { name })) as ArrayBuffer

      if (!buffer || buffer.byteLength === 0) {
        return null
      }

      const url = URL.createObjectURL(new Blob([buffer], { type: mimeOf(name) }))

      // 旧 URL 用完即弃（数量很少，切换头像才会产生）
      if (this.state.avatarUrl && this.state.avatarUrl !== url) {
        URL.revokeObjectURL(this.state.avatarUrl)
      }

      return url
    } catch (error) {
      console.warn('[fjk] 读取头像图片失败', error)
      return null
    }
  }
}

function mimeOf(name: string): string {
  const ext = name.toLowerCase().split('.').pop() ?? ''

  switch (ext) {
    case 'png':
      return 'image/png'
    case 'webp':
      return 'image/webp'
    case 'gif':
      return 'image/gif'
    case 'bmp':
      return 'image/bmp'
    case 'ico':
      return 'image/x-icon'
    default:
      return 'image/jpeg'
  }
}

export const identityStore = new IdentityStore()

/** 订阅称呼/头像状态；组件里用这个，别直接碰 store。 */
export function useIdentity(): IdentityState {
  const state = useSyncExternalStore(identityStore.subscribe, identityStore.getSnapshot)

  useEffect(() => {
    void identityStore.load()
  }, [])

  return state
}

/** 显示用名字：没设置就用默认。 */
export function displayName(state: IdentityState): string {
  return state.name.trim() || DEFAULT_AGENT_NAME
}

/** 把图片文件读成 data URL，给设置页的头像网格做预览。 */
export async function readAvatarDataUrl(name: string): Promise<string | null> {
  if (!name || !hasTauri()) {
    return null
  }

  try {
    const buffer = (await invoke('identity_read_avatar', { name })) as ArrayBuffer

    if (!buffer || buffer.byteLength === 0) {
      return null
    }

    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader()

      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(new Blob([buffer], { type: mimeOf(name) }))
    })
  } catch {
    return null
  }
}
