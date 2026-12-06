/**
 * 把网关/模型的原始错误翻译成用户能看懂的一句话。
 *
 * 背景：余额不足（402）会让网关强制冷却该 auth profile，之后每条消息都在
 * 200ms 内失败，原始文案是 "Auth profile ... is temporarily unavailable"。
 * 直接显示会被误读成"网关连接失败"，所以这里按特征归类，给出准确原因。
 */
export type ChatErrorKind =
  | 'balance'
  | 'cooling'
  | 'auth'
  | 'rate_limit'
  | 'quota'
  | 'context'
  | 'network'
  | 'other'

export interface ClassifiedChatError {
  kind: ChatErrorKind
  title: string
  detail: string
}

const RULES: Array<{
  kind: ChatErrorKind
  test: RegExp
  title: string
  detail: string
}> = [
  {
    kind: 'balance',
    test: /insufficient[_ ]?balance|insufficient_quota.*billing|"status"\s*:\s*402|\b402\b|billing/i,
    title: '模型账户余额不足',
    detail: '请先给对应 provider 充值。冷却会自动解除，无需重启网关。',
  },
  {
    kind: 'cooling',
    test: /auth profile .{0,80}(temporarily )?unavailable|credential.{0,20}cooldown|profile is cooling/i,
    title: '模型凭证冷却中',
    detail: '上一次调用失败（常见原因是余额不足或鉴权失败）触发了冷却，稍等几分钟会自动恢复。',
  },
  {
    kind: 'auth',
    test: /invalid api key|unauthorized|\b401\b|authentication failed|no credentials/i,
    title: '模型凭证无效',
    detail: '请到设置里重新填写该 provider 的 API Key。',
  },
  {
    kind: 'rate_limit',
    test: /rate limit|too many requests|\b429\b|throttl|concurrency limit/i,
    title: '请求被限流',
    detail: '稍等几秒再发；持续出现说明当前模型配额紧张，可换模型。',
  },
  {
    kind: 'quota',
    test: /quota (exceeded|limit)|subscription.{0,20}block|usage limit/i,
    title: '账户配额用尽',
    detail: '当前账号的用量配额已到上限，请调整套餐或换一个 provider。',
  },
  {
    kind: 'context',
    test: /context (window|length)|too many tokens|maximum context/i,
    title: '上下文超出模型上限',
    detail: '当前会话太长，请新建会话或减少附件后重试。',
  },
  {
    kind: 'network',
    test: /gateway is not connected|socket not open|econnrefused|etimedout|network|fetch failed/i,
    title: '与网关的连接异常',
    detail: '这是真正的连接问题：检查网关是否在运行，稍后会自动重连。',
  },
]

export function classifyChatError(raw: unknown): ClassifiedChatError {
  const message = raw instanceof Error ? raw.message : String(raw ?? '')

  for (const rule of RULES) {
    if (rule.test.test(message)) {
      return { kind: rule.kind, title: rule.title, detail: rule.detail }
    }
  }

  return {
    kind: 'other',
    title: '对话请求失败',
    detail: message.trim() || '未知错误，请查看运行日志。',
  }
}
