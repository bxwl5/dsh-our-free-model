/**
 * 把本仓库的 WorkBuddy 账号导出成 magpie 的 `plugin-auth.json`。
 *
 * ## 为什么需要这一层
 *
 * vendored 的 WorkBuddy 任务引擎（`vendor/workbuddy-tasks`，magpie 原版）认的是
 * magpie 的凭据文档 `plugin-auth.json`，键形如 `workbuddy#<后缀>`，字段是
 * `access` / `refresh` / `expires` / `domain` / `tokenType`（见
 * `engine/store.mjs` 的 `TOKEN_FIELDS`）。而本仓库的账号在
 * `channel-credentials.json`（凭据）+ `channel-pack/state.json`（账号池）里。
 *
 * 所以这里单向导出：**本仓库是凭据的唯一真相源**，每次容器启动（以及账号变动后）
 * 重新生成一份给引擎用。引擎刷新后回写的是**它自己那份文件**，不回灌本仓库 ——
 * 避免两边互相覆盖（本项目已经吃过「两份文档互相整体重写」的亏）。
 *
 * 用法：`node wb-auth-export.mjs [数据目录]`（缺省 `/data`）。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dataDir = process.argv[2] ?? process.env.OFM_HOME ?? '/data'
const credFile = join(dataDir, 'channel-credentials.json')
const stateFile = join(dataDir, 'channel-pack', 'state.json')
const outDir = join(dataDir, 'wb-cfg')
const outFile = join(outDir, 'plugin-auth.json')

/** magpie 的 expires 是**毫秒**时间戳（引擎注释：真实 plugin-auth.json 全为 13 位）。 */
function toMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? Math.round(value * 1000) : Math.round(value)
  const text = String(value ?? '').trim()
  if (text === '') return 0
  const numeric = Number(text)
  if (Number.isFinite(numeric) && numeric > 0) return numeric < 1e12 ? Math.round(numeric * 1000) : Math.round(numeric)
  const parsed = Date.parse(text)
  return Number.isFinite(parsed) ? parsed : 0
}

function readJson(file) {
  if (!existsSync(file)) return undefined
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return undefined }
}

const credentials = readJson(credFile) ?? {}
const records = credentials.records ?? credentials ?? {}
const state = readJson(stateFile) ?? {}
const accounts = Array.isArray(state.accounts) ? state.accounts : []

const doc = {}
let exported = 0
for (const entry of accounts) {
  // 只导出**国内版**：本仓库的 provider 叫 buddy（国际版是 workbuddy）。
  if (entry?.provider !== 'buddy') continue
  const raw = records[entry.credentialRef]
  const value = raw !== undefined && typeof raw === 'object' && 'value' in raw ? raw.value : raw
  if (typeof value !== 'string' || value === '') continue
  let credential
  try { credential = JSON.parse(value) } catch { continue }
  const access = String(credential.access_token ?? '')
  if (access === '') continue
  // magpie 的多账号键：`workbuddy#<后缀>`；后缀用账号池 id 的后 8 位，稳定且可读。
  const suffix = String(entry.id ?? '').replace(/^buddy-/, '').slice(-8)
  doc[`workbuddy#${suffix}`] = {
    access,
    refresh: String(credential.refresh_token ?? ''),
    expires: toMs(credential.expires_at),
    domain: String(credential.domain ?? '').trim() || 'copilot.tencent.com',
    tokenType: 'Bearer',
    nickname: String(entry.nickname ?? entry.id ?? ''),
    disabled: entry.enabled === false,
  }
  exported += 1
}

mkdirSync(outDir, { recursive: true })
const tmp = `${outFile}.${process.pid}.tmp`
writeFileSync(tmp, JSON.stringify(doc, null, 2), { encoding: 'utf8', mode: 0o600 })
renameSync(tmp, outFile)
console.log(`[wb-auth-export] 已导出 ${exported} 个 WorkBuddy 国内版账号 → ${outFile}`)