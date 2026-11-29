import { useEffect, useRef } from 'react'

import type { ChatMessage } from '../runtime/usePetRuntime'
import { voicePlayer } from './player'

/**
 * 生成刚结束时，把最后一条助手回复排进朗读队列。
 *
 * 只在 `sending` 由 true → false 的那一次触发：
 * 翻历史、切会话、重新加载都不会自己念出来。
 */
export function useAutoRead(messages: ChatMessage[], sending: boolean): void {
  const wasSending = useRef(sending)

  useEffect(() => {
    const finished = wasSending.current && !sending
    wasSending.current = sending

    if (!finished) {
      return
    }

    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index]

      if (message.role !== 'assistant' || message.content.trim().length === 0) {
        continue
      }

      voicePlayer.enqueue({ id: message.id, text: message.content })
      break
    }
  }, [messages, sending])
}
