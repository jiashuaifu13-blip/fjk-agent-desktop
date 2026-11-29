/**
 * 「纯语音回复」的分段与覆盖校验。
 *
 * 目标不是朗读得好听，而是**每个字都落到实处**：分段时不允许丢字，
 * 分完之后还要核对字数，核对不上直接报错，而不是悄悄少念一段。
 */

/** 句末标点攒够这么多字就断段：太短会碎，太长首字等得久。 */
const FLUSH_AT_SENTENCE_CHARS = 12
/** 单段硬上限：必须远小于后端 800 字上限，也保证一段合成不超过几秒。 */
const MAX_SEGMENT_CHARS = 120
/** 句末标点：优先在这里断开。 */
const SENTENCE_END = /[。！？!?；;…\n]/
/** 句中标点：实在找不到句末时在这里断。 */
const CLAUSE_END = /[，,、：:—]/

export interface Segment {
  index: number
  text: string
}

/**
 * 把文本切成若干段，保证**拼接后与原文完全一致**（不增删任何非空白字符）。
 *
 * 先按句末标点断，句子仍过长时按句中标点断，还没有就按字数硬切。
 */
export function splitSpeechSegments(text: string): Segment[] {
  const normalized = text.replace(/\r\n/g, '\n').trim()

  if (normalized.length === 0) {
    return []
  }

  const segments: string[] = []
  let buffer = ''

  const flush = () => {
    const piece = buffer.trim()

    if (piece.length > 0) {
      segments.push(piece)
    }

    buffer = ''
  }

  for (const char of normalized) {
    buffer += char

    const length = buffer.trim().length

    if (length === 0) {
      continue
    }

    if (SENTENCE_END.test(char) && length >= FLUSH_AT_SENTENCE_CHARS) {
      flush()
      continue
    }

    if (length >= MAX_SEGMENT_CHARS) {
      // 一个超长句：退到最后一个句中标点处断开，找不到就硬切
      const cut = findLastClause(buffer)

      if (cut > 0) {
        const head = buffer.slice(0, cut + 1)
        const tail = buffer.slice(cut + 1)
        buffer = head
        flush()
        buffer = tail
      } else {
        flush()
      }
    }
  }

  flush()

  return segments.map((piece, index) => ({ index, text: piece }))
}

function findLastClause(text: string): number {
  for (let index = text.length - 1; index > 0; index -= 1) {
    if (CLAUSE_END.test(text[index])) {
      return index
    }
  }

  return -1
}

/** 去掉所有空白，用于核对字数：空白念不念都无所谓。 */
function compact(text: string): string {
  return text.replace(/\s+/g, '')
}

export interface CoverageReport {
  ok: boolean
  originalChars: number
  segmentChars: number
  missing: number
}

/** 核对分段是否覆盖了全部原文（不丢字）。 */
export function checkCoverage(text: string, segments: Segment[]): CoverageReport {
  const original = compact(text)
  const joined = compact(segments.map((segment) => segment.text).join(''))

  return {
    ok: original === joined,
    originalChars: original.length,
    segmentChars: joined.length,
    missing: original.length - joined.length,
  }
}

/** 分段 + 校验，一步到位；校验失败就抛出，绝不在少字的情况下继续播。 */
export function planSpeech(text: string): Segment[] {
  const segments = splitSpeechSegments(text)

  if (segments.length === 0) {
    throw new Error('这段内容没有可朗读的文本')
  }

  const report = checkCoverage(text, segments)

  if (!report.ok) {
    throw new Error(
      `分段校验失败：原文 ${report.originalChars} 字，分段后 ${report.segmentChars} 字，差 ${report.missing} 字`,
    )
  }

  return segments
}
