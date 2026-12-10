#!/usr/bin/env node
/**
 * 插件契约一致性自检。
 *
 * 背景：新增一个插件工具要同时改四处，任何一处漏掉都会在运行时才暴露：
 *   1. extensions/fjk-approval/dist/index.js 的 TOOL_NAMES
 *   2. extensions/fjk-approval/openclaw.plugin.json 的 contracts.tools
 *   3. ~/.openclaw/openclaw.json 的 tools.alsoAllow
 *   4. ~/.openclaw/extensions/fjk-approval 下的安装副本（index.js / task-store.mjs）
 *
 * 漏第 2 处 → 网关不登记工具，调用返回 UNKNOWN_TOOL（P3 部署时踩过）；
 * 漏第 3 处 → 工具被策略拒绝；
 * 漏第 4 处 → 运行的是旧代码，行为与新代码不一致。
 *
 * 用法：node tools/check-plugin-contract.mjs
 * 退出码：0 全部一致；1 有不一致（打印具体差异）。
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'

const ROOT = path.resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const REPO_PLUGIN = path.join(ROOT, 'extensions', 'fjk-approval')
const HOME = process.env.USERPROFILE || os.homedir()
const INSTALLED = path.join(HOME, '.openclaw', 'extensions', 'fjk-approval')
const CONFIG = path.join(HOME, '.openclaw', 'openclaw.json')

const problems = []
const notes = []

function read(p) {
  return fs.readFileSync(p, 'utf8')
}

function listToolsFromIndex(file) {
  const src = read(file)
  const m = src.match(/export const TOOL_NAMES=\[([^\]]+)\]/)
  if (!m) throw new Error(`在 ${file} 找不到 TOOL_NAMES 导出`)
  return m[1].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean)
}

function listToolsFromManifest(file) {
  const json = JSON.parse(read(file))
  return { tools: json.contracts?.tools ?? [], version: json.version }
}

function listFromConfig(file) {
  const json = JSON.parse(read(file))
  return json.tools?.alsoAllow ?? []
}

// --- 1. 仓库 index.js ---
let repoTools = []
try {
  repoTools = listToolsFromIndex(path.join(REPO_PLUGIN, 'dist', 'index.js'))
} catch (e) {
  problems.push(`仓库 index.js 解析失败：${e.message}`)
}

// --- 2. 仓库 manifest ---
let manifestTools = []
try {
  const m = listToolsFromManifest(path.join(REPO_PLUGIN, 'openclaw.plugin.json'))
  manifestTools = m.tools
  notes.push(`manifest 版本 ${m.version}`)
} catch (e) {
  problems.push(`仓库 openclaw.plugin.json 解析失败：${e.message}`)
}

// --- 3. 网关配置 alsoAllow ---
let configured = []
try {
  configured = listFromConfig(CONFIG)
} catch (e) {
  notes.push(`跳过 ~/.openclaw/openclaw.json（${e.code || e.message}）`)
}

// --- 4. 安装副本 ---
const installedIndex = path.join(INSTALLED, 'dist', 'index.js')
const installedStore = path.join(INSTALLED, 'dist', 'task-store.mjs')
let installedTools = null
if (fs.existsSync(installedIndex)) {
  try { installedTools = listToolsFromIndex(installedIndex) } catch (e) { problems.push(`安装副本解析失败：${e.message}`) }
} else {
  notes.push('安装副本不存在（尚未部署到本机）')
}

// --- 比对 ---
function diff(a, b, labelA, labelB) {
  const onlyA = a.filter((x) => !b.includes(x))
  const onlyB = b.filter((x) => !a.includes(x))
  if (onlyA.length) problems.push(`${labelA} 有但 ${labelB} 没有：${onlyA.join(', ')}`)
  if (onlyB.length) problems.push(`${labelB} 有但 ${labelA} 没有：${onlyB.join(', ')}`)
}

if (repoTools.length && manifestTools.length) diff(repoTools, manifestTools, 'TOOL_NAMES', 'contracts.tools')
if (repoTools.length && configured.length) diff(repoTools, configured, 'TOOL_NAMES', 'alsoAllow')
if (repoTools.length && installedTools) diff(repoTools, installedTools, 'TOOL_NAMES', '安装副本 TOOL_NAMES')

// --- 文件级一致性（安装副本必须与仓库字节一致）---
for (const [label, rel] of [['index.js', 'dist/index.js'], ['task-store.mjs', 'dist/task-store.mjs'], ['openclaw.plugin.json', 'openclaw.plugin.json']]) {
  const a = path.join(REPO_PLUGIN, rel)
  const b = path.join(INSTALLED, rel)
  if (!fs.existsSync(b)) { notes.push(`安装副本缺 ${label}（未部署）`); continue }
  const ha = crypto.createHash('sha256').update(fs.readFileSync(a)).digest('hex')
  const hb = crypto.createHash('sha256').update(fs.readFileSync(b)).digest('hex')
  if (ha !== hb) problems.push(`${label} 仓库与安装副本不一致（仓库 ${ha.slice(0, 8)}… vs 安装 ${hb.slice(0, 8)}…），需重新同步并重启网关`)
}

// --- 输出 ---
console.log(`工具数：仓库 ${repoTools.length} · manifest ${manifestTools.length} · alsoAllow ${configured.length}` + (installedTools ? ` · 安装副本 ${installedTools.length}` : ''))
for (const n of notes) console.log(`  提示：${n}`)

if (problems.length) {
  console.log('')
  console.log(`FAIL 发现 ${problems.length} 处不一致：`)
  for (const p of problems) console.log(`  - ${p}`)
  console.log('')
  console.log('修复：补齐缺失项后同步安装副本，并重启网关（插件代码不会热重载）。')
  process.exit(1)
}

console.log('')
console.log('PASS 插件契约四处一致')
