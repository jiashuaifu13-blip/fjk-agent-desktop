import { useCallback, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'

import {
  DEFAULT_AGENT_NAME,
  displayName,
  identityStore,
  readAvatarDataUrl,
  useIdentity,
} from '../system/identity'

function hasTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

/** 设置页：改对话里那个名字，以及给他配一张本地头像。 */
export function IdentityCard() {
  const identity = useIdentity()

  const [nameDraft, setNameDraft] = useState('')
  const [picked, setPicked] = useState('')
  const [previews, setPreviews] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  // 状态变化时同步草稿（首次加载完、保存完都会走到）
  useEffect(() => {
    setNameDraft(identity.name)
    setPicked(identity.avatar)
  }, [identity.avatar, identity.name])

  // 头像网格的缩略图：一次读一批，别在渲染里反复 invoke
  useEffect(() => {
    let cancelled = false

    if (identity.avatars.length === 0) {
      setPreviews({})
      return
    }

    void (async () => {
      const next: Record<string, string> = {}

      for (const file of identity.avatars) {
        const url = await readAvatarDataUrl(file.name)

        if (cancelled) {
          return
        }

        if (url) {
          next[file.name] = url
        }
      }

      if (!cancelled) {
        setPreviews(next)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [identity.avatars])

  const save = useCallback(async () => {
    if (!hasTauri() || busy) return

    setBusy(true)

    try {
      const next = await identityStore.save(nameDraft, picked)
      setNote(`已保存：显示名「${displayName(next)}」${next.avatar ? '，头像 ' + next.avatar : ''}`)
    } catch (error) {
      setNote('保存失败：' + (error instanceof Error ? error.message : String(error)))
    } finally {
      setBusy(false)
    }
  }, [busy, nameDraft, picked])

  const openDir = async () => {
    if (!hasTauri()) return

    try {
      await invoke('identity_open_dir')
      setNote('已打开头像目录：把图片放进去后点「刷新」')
    } catch (error) {
      setNote('打开失败：' + (error instanceof Error ? error.message : String(error)))
    }
  }

  const refresh = async () => {
    if (!hasTauri() || busy) return

    setBusy(true)

    try {
      await identityStore.load(true)
      setNote('已刷新')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="connection-state-row">
      <span className="connection-state-key">称呼与头像</span>

      <div className="connection-state-value">
        <div>
          对话里当前显示：<strong>{displayName(identity)}</strong>
          {identity.avatar ? '（带头像）' : '（无头像）'}
        </div>

        <div className="fjk-identity-name">
          <input
            value={nameDraft}
            placeholder={`留空则显示 ${DEFAULT_AGENT_NAME}`}
            maxLength={24}
            onChange={(event) => setNameDraft(event.target.value)}
          />

          <button
            type="button"
            className="fjk-persona-primary"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? '保存中…' : '保存'}
          </button>
        </div>

        <div className="fjk-identity-avatars">
          <button
            type="button"
            className={`fjk-identity-avatar${picked === '' ? ' is-active' : ''}`}
            disabled={busy}
            onClick={() => setPicked('')}
            title="不显示头像"
          >
            无
          </button>

          {identity.avatars.map((file) => (
            <button
              key={file.name}
              type="button"
              className={`fjk-identity-avatar${picked === file.name ? ' is-active' : ''}`}
              disabled={busy}
              title={file.name}
              onClick={() => setPicked(file.name)}
            >
              {previews[file.name] ? (
                <img src={previews[file.name]} alt={file.name} />
              ) : (
                <span>{file.name.slice(0, 2).toUpperCase()}</span>
              )}
            </button>
          ))}
        </div>

        <div className="fjk-persona-actions">
          <button type="button" className="fjk-persona-secondary" disabled={busy} onClick={() => void openDir()}>
            打开头像目录
          </button>

          <button type="button" className="fjk-persona-secondary" disabled={busy} onClick={() => void refresh()}>
            刷新列表
          </button>
        </div>

        <div className="fjk-persona-hint">
          头像放进 {identity.dir || '%APPDATA%\\com.fjk.agent\\avatar'}（png / jpg / webp / gif / bmp / ico，≤8 MB），
          点图片选中后记得保存。名字留空就显示「{DEFAULT_AGENT_NAME}」。
        </div>

        {note && <div className="fjk-persona-note">{note}</div>}
      </div>
    </div>
  )
}
