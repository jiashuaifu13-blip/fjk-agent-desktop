#!/usr/bin/env node
/**
 * FJK 远程通道探针（零依赖）
 *
 * 用途：在任何机器上验证「能不能连上 OpenClaw Gateway」，并打印握手结果、
 * 实际拿到的 operator scopes、几个基础 RPC 的往返耗时。
 *
 * 为什么不用现成 ws 库：需要能精确控制 `Origin` 请求头。OpenClaw 对
 * 「浏览器来源 + 共享 token」的连接会清空 operator scopes（本地 Rust 客户端
 * 因此刻意不带 Origin）。做远程/手机端时必须先确认这条路到底怎么走，
 * 所以这里手写最小 WebSocket 客户端（RFC 6455），头由调用方说了算。
 *
 * 用法：
 *   node tools/remote-probe.mjs                      # 连本机 ws://127.0.0.1:18789
 *   node tools/remote-probe.mjs --url wss://fjksp.cn/remote
 *   node tools/remote-probe.mjs --url ws://127.0.0.1:18789 --origin https://fjksp.cn
 *   node tools/remote-probe.mjs --token-file D:\token.txt
 *
 * token 来源优先级：--token-file > 环境变量 FJK_GATEWAY_TOKEN > ~/.openclaw/openclaw.json
 * 任何情况下都不会把 token 打印出来。
 */

import net from 'node:net'
import tls from 'node:tls'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

const DEFAULT_URL = 'ws://127.0.0.1:18789'

const SCOPES = [
  'operator.admin',
  'operator.read',
  'operator.write',
  'operator.sessions.read',
  'operator.sessions.write',
  'operator.approvals',
]

function parseArgs(argv) {
  const out = { url: DEFAULT_URL, origin: null, tokenFile: null, timeoutMs: 15000, rpc: [] }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const next = () => argv[i + 1]

    switch (arg) {
      case '--url':
        out.url = next()
        i += 1
        break
      case '--origin':
        out.origin = next()
        i += 1
        break
      case '--token-file':
        out.tokenFile = next()
        i += 1
        break
      case '--timeout':
        out.timeoutMs = Number(next())
        i += 1
        break
      case '--rpc':
        out.rpc.push(next())
        i += 1
        break
      case '--scopes':
        out.scopes = next().split(',').map((s) => s.trim()).filter(Boolean)
        i += 1
        break
      case '--dump':
        out.dump = true
        break
      case '--bearer':
        out.bearer = next()
        i += 1
        break
      case '--hold':
        out.hold = Number(next())
        i += 1
        break
      case '--wait-before':
        out.waitBefore = Number(next())
        i += 1
        break
      case '--events':
        out.events = true
        break
      case '--events-wait':
        out.eventsWait = Number(next())
        i += 1
        break
      case '--params-file':
        out.params = JSON.parse(fs.readFileSync(next(), 'utf8'))
        i += 1
        break
      case '--params':
        out.params = JSON.parse(next())
        i += 1
        break
      case '--bench':
        out.bench = Number(next())
        i += 1
        break
      case '--help':
      case '-h':
        console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0])
        process.exit(0)
        break
      default:
        break
    }
  }

  return out
}

function readToken(args) {
  if (args.tokenFile) {
    const text = fs.readFileSync(args.tokenFile, 'utf8').trim()
    if (!text) throw new Error('token 文件是空的')
    return text
  }

  if (process.env.FJK_GATEWAY_TOKEN) {
    return process.env.FJK_GATEWAY_TOKEN.trim()
  }

  const configPath = path.join(os.homedir(), '.openclaw', 'openclaw.json')
  const text = fs.readFileSync(configPath, 'utf8')

  try {
    const parsed = JSON.parse(text)
    const token = parsed?.gateway?.auth?.token
    if (typeof token === 'string' && token.length > 0) return token
  } catch {
    // 配置里可能有转义问题，退回正则
  }

  const match = text.match(/"token"\s*:\s*"([^"]{8,})"/)
  if (match) return match[1]

  throw new Error('没能从 openclaw.json 读到 gateway.auth.token')
}

// ---------- 最小 WebSocket 客户端 ----------

function encodeFrame(opcode, payload) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8')
  const mask = crypto.randomBytes(4)
  const len = data.length

  let header

  if (len < 126) {
    header = Buffer.alloc(2)
    header[1] = 0x80 | len
  } else if (len < 65536) {
    header = Buffer.alloc(4)
    header[1] = 0x80 | 126
    header.writeUInt16BE(len, 2)
  } else {
    header = Buffer.alloc(10)
    header[1] = 0x80 | 127
    header.writeBigUInt64BE(BigInt(len), 2)
  }

  header[0] = 0x80 | opcode
  header[1] |= 0x80

  const masked = Buffer.alloc(len)
  for (let i = 0; i < len; i += 1) {
    masked[i] = data[i] ^ mask[i % 4]
  }

  return Buffer.concat([header, mask, masked])
}

/** 解析服务端帧（不加掩码）。返回 {opcode, payload, rest}，数据不足返回 null。 */
function decodeFrame(buffer) {
  if (buffer.length < 2) return null

  const fin = (buffer[0] & 0x80) !== 0
  const opcode = buffer[0] & 0x0f
  const masked = (buffer[1] & 0x80) !== 0
  let len = buffer[1] & 0x7f
  let offset = 2

  if (len === 126) {
    if (buffer.length < 4) return null
    len = buffer.readUInt16BE(2)
    offset = 4
  } else if (len === 127) {
    if (buffer.length < 10) return null
    len = Number(buffer.readBigUInt64BE(2))
    offset = 10
  }

  if (masked) offset += 4
  if (buffer.length < offset + len) return null

  let payload = buffer.subarray(offset, offset + len)
  if (masked) {
    const mask = buffer.subarray(offset - 4, offset)
    payload = Buffer.from(payload.map((byte, index) => byte ^ mask[index % 4]))
  }

  return { fin, opcode, payload, rest: buffer.subarray(offset + len), frames: 1 }
}

function connect(url, origin, timeoutMs, bearer) {
  const parsed = new URL(url)
  const secure = parsed.protocol === 'wss:'
  const host = parsed.hostname
  const port = Number(parsed.port || (secure ? 443 : 80))
  const pathWithQuery = `${parsed.pathname || '/'}${parsed.search || ''}`
  const key = crypto.randomBytes(16).toString('base64')

  return new Promise((resolve, reject) => {
    const socket = secure
      ? tls.connect({ host, port, servername: host }, onConnect)
      : net.connect({ host, port }, onConnect)

    let handshakeBuffer = Buffer.alloc(0)
    let upgraded = false
    const listeners = { message: [], close: [] }

    const timer = setTimeout(() => {
      socket.destroy()
      reject(new Error(`连接超时（${timeoutMs} ms）：${url}`))
    }, timeoutMs)

    function onConnect() {
      const lines = [
        `GET ${pathWithQuery} HTTP/1.1`,
        `Host: ${parsed.host}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${key}`,
        'Sec-WebSocket-Version: 13',
      ]

      if (origin) lines.push(`Origin: ${origin}`)
      if (bearer) lines.push(`Authorization: Bearer ${bearer}`)
      socket.write(`${lines.join('\r\n')}\r\n\r\n`)
    }

    socket.on('data', (chunk) => {
      if (!upgraded) {
        handshakeBuffer = Buffer.concat([handshakeBuffer, chunk])
        const end = handshakeBuffer.indexOf('\r\n\r\n')

        if (end === -1) return

        const head = handshakeBuffer.subarray(0, end).toString('latin1')
        const rest = handshakeBuffer.subarray(end + 4)
        const status = Number(head.split('\r\n')[0].split(' ')[1])

        if (status !== 101) {
          clearTimeout(timer)
          socket.destroy()
          reject(new Error(`握手失败：HTTP ${status}\n${head.split('\r\n').slice(0, 4).join('\n')}`))
          return
        }

        const accept = /sec-websocket-accept:\s*(\S+)/i.exec(head)?.[1]
        const expected = crypto
          .createHash('sha1')
          .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
          .digest('base64')

        if (accept !== expected) {
          clearTimeout(timer)
          socket.destroy()
          reject(new Error('Sec-WebSocket-Accept 校验失败'))
          return
        }

        upgraded = true
        clearTimeout(timer)
        resolve({ socket, listeners })

        if (rest.length > 0) consume(rest)
        return
      }

      consume(chunk)
    })

    socket.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })

    socket.on('close', () => {
      for (const listener of listeners.close) listener()
    })

    let pending = Buffer.alloc(0)

    function consume(chunk) {
      pending = Buffer.concat([pending, chunk])

      while (true) {
        const frame = decodeFrame(pending)
        if (!frame) return

        pending = frame.rest

        if (frame.opcode === 0x9) {
          socket.write(encodeFrame(0xa, frame.payload))
          continue
        }

        if (frame.opcode === 0x8) {
          socket.end()
          return
        }

        if (frame.opcode === 0x1 || frame.opcode === 0x2) {
          for (const listener of listeners.message) listener(frame.payload.toString('utf8'))
        }
      }
    }
  })
}

// ---------- 协议层 ----------

function nowMs() {
  return Number(process.hrtime.bigint() / 1000n) / 1000
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const token = readToken(args)

  console.log(`目标        ${args.url}`)
  console.log(`Origin      ${args.origin ?? '（不发送）'}`)
  console.log(`token       ${token.length} 字符（不打印内容）`)
  console.log('')

  const { socket, listeners } = await connect(args.url, args.origin, args.timeoutMs, args.bearer)

  const pending = new Map()
  let nextId = 1
  let challengeResolve
  const challenge = new Promise((resolve) => {
    challengeResolve = resolve
  })

  listeners.message.push((text) => {
    let frame
    try {
      frame = JSON.parse(text)
    } catch {
      return
    }

    if (frame?.type === 'event' && frame?.event === 'connect.challenge') {
      challengeResolve(frame)
      return
    }

    if (frame?.type === 'res' || frame?.type === 'response') {
      const waiter = pending.get(String(frame.id))
      if (waiter) {
        pending.delete(String(frame.id))
        waiter(frame)
      }
    }
  })

  const challengeFrame = await Promise.race([
    challenge,
    new Promise((_, reject) => setTimeout(() => reject(new Error('10 秒内没收到 connect.challenge')), 10000)),
  ])

  console.log(`✓ 收到握手挑战 ${JSON.stringify(challengeFrame?.payload ?? {}).slice(0, 120)}`)

  function request(method, params) {
    return new Promise((resolve, reject) => {
      const id = String(nextId++)
      const started = nowMs()

      pending.set(id, (frame) => {
        const elapsed = nowMs() - started
        const failed = frame.ok === false || (frame.error !== undefined && frame.error !== null)

        if (failed) {
          reject(Object.assign(new Error(`${method} 失败`), { detail: frame.error ?? frame, elapsed }))
        } else {
          // gateway 把结果放在 result 或 payload 里，两者都认
          const result = frame.result ?? frame.payload ?? frame
          resolve({ result, elapsed })
        }
      })

      socket.write(
        encodeFrame(0x1, JSON.stringify({ type: 'req', id, method, params: params ?? {} })),
      )

      setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id)
          reject(new Error(`${method} 超时`))
        }
      }, 20000)
    })
  }

  const connectStarted = nowMs()

  let hello
  try {
    const response = await request('connect', {
      minProtocol: 4,
      maxProtocol: 4,
      caps: ['approvals', 'exec-approvals'],
      client: {
        id: 'gateway-client',
        displayName: 'FJK Remote Probe',
        version: '0.0.1',
        mode: 'backend',
        platform: process.platform,
      },
      auth: { token },
      role: 'operator',
      scopes: args.scopes ?? SCOPES,
    })

    hello = response.result
    console.log(`✓ connect 成功，用时 ${response.elapsed.toFixed(0)} ms`)
  } catch (error) {
    console.log(`✗ connect 失败：${JSON.stringify(error.detail ?? error.message)}`)
    socket.end()
    process.exit(1)
  }

  console.log('')
  console.log('--- hello-ok ---')
  console.log(JSON.stringify(hello ?? null, null, 2).slice(0, 1600))
  console.log('')

  const granted = hello?.scopes ?? hello?.operator?.scopes ?? null
  console.log(`授予的 scopes：${granted ? JSON.stringify(granted) : '（hello 里没给，需要调 RPC 才知道）'}`)

  if (args.waitBefore > 0) { console.log(`  idle s before RPC `); await new Promise((r) => setTimeout(r, args.waitBefore * 1000)) }

  const rpcs = args.rpc.length > 0 ? args.rpc : ['sessions.list', 'status', 'models.list']

  // 延迟基准：同一 RPC 连打 N 次，输出 p50/p90/p99，用于区分"网关自身"与"经中继"的开销
  if (args.bench > 0) {
    const method = rpcs[0]
    const samples = []
    for (let i = 0; i < args.bench; i += 1) {
      const { elapsed } = await request(method, args.params ?? {})
      samples.push(elapsed)
    }
    samples.sort((a, b) => a - b)
    const pct = (p) => samples[Math.min(samples.length - 1, Math.max(0, Math.ceil((p / 100) * samples.length) - 1))]
    console.log(`bench ${method} n=${samples.length} p50=${pct(50).toFixed(0)} p90=${pct(90).toFixed(0)} p99=${pct(99).toFixed(0)} max=${samples[samples.length - 1].toFixed(0)} ms`)
    socket.end()
    return
  }

  console.log('')
  console.log('--- 基础 RPC ---')

  for (const method of rpcs) {
    try {
      const { elapsed, result } = await request(method, args.params ?? {})
      if (args.dump) console.log(`--- ${method} result ---\n${JSON.stringify(result, null, 2).slice(0, 8000)}\n--- end ---`)
      console.log(`  ${method.padEnd(20)} ✓ ${elapsed.toFixed(0)} ms`)
    } catch (error) {
      const detail = error.detail ? JSON.stringify(error.detail).slice(0, 160) : error.message
      console.log(`  ${method.padEnd(20)} ✗ ${detail}`)
    }
  }

  if (args.events) {
    const wait = (args.eventsWait ?? 20) * 1000
    console.log(`  listening events for ${wait / 1000}s `)
    listeners.message.push((text) => {
      try {
        const f = JSON.parse(text)
        if (f.type === 'event') console.log('EVENT ' + f.event + ' ' + JSON.stringify(f.payload ?? {}).slice(0, 2500))
      } catch (e) {}
    })
    await new Promise((r) => setTimeout(r, wait))
  }

  if (args.hold > 0) { console.log(`  holding s `); await new Promise((r) => setTimeout(r, args.hold * 1000)) }
  socket.end()
  console.log('')
  console.log('探针结束')
}

main().catch((error) => {
  console.error(`探针失败：${error.message}`)
  process.exit(1)
})
