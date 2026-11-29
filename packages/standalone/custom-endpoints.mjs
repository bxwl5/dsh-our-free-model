/**
 * 独立端「自定义接口」持久化（`$OFM_HOME/channel-pack/custom-endpoints.json`）。
 *
 * ## 与插件端（vendor/channel-pack/src/custom-endpoints-store.ts）的形状对齐
 *
 * 独立端跑的是纯 JS（`.mjs` 打包清单不收 TS），无法 import 那份 TS 源；这里
 * 逐字段复刻同一条 normalize 语义 —— 非法项**丢弃**而不是猜默认值（baseUrl
 * 不能解析的条目无法发请求）；同 id 去重（保留首个）；同 key 去重；protocol /
 * strategy 之外的值一律回落默认（`openai` / `sequential`）。两份实现漂移时以
 * 插件端为准，改动请同步两处。
 *
 * ## 密钥存储
 *
 * key 明文只进本文档（文件 0600，原子写）；管理路由 `customEndpoints.list`
 * 永不回传 key 本身，只回 label + 尾 4 位（与插件端 RPC 同一契约）。保存时
 * 「已有条目不带明文则继承原值」的合并做在管理路由层（本文件的 normalize
 * 与插件端保持一致：无明文条目按非法丢弃）。
 */

import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'

export const CUSTOM_ENDPOINTS_FILE = 'custom-endpoints.json'

const SCHEMA = 'dsh-codearts-auth/custom-endpoints/v1'

export const DEFAULT_STICKY_LIMIT = 10

/** 归一化 baseUrl：http(s) 可解析、去尾斜杠。 */
export function normalizeBaseUrl(raw) {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (trimmed === '') return undefined
  let url
  try { url = new URL(trimmed) } catch { return undefined }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined
  return trimmed.replace(/\/+$/, '')
}

/** key 表归一化（去重、补 id、丢弃空 key；与插件端 normalizeKeys 同语义）。 */
function normalizeKeys(raw) {
  if (!Array.isArray(raw)) return []
  const out = []
  const seen = new Set()
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue
    const rec = item
    if (typeof rec.key !== 'string' || rec.key.trim() === '') continue
    const key = rec.key.trim()
    if (seen.has(key)) continue
    seen.add(key)
    const entry = {
      id: typeof rec.id === 'string' && rec.id.trim() !== '' ? rec.id.trim() : `key-${randomBytes(4).toString('hex')}`,
      key,
      enabled: rec.enabled !== false,
    }
    if (typeof rec.label === 'string' && rec.label.trim() !== '') entry.label = rec.label.trim()
    out.push(entry)
  }
  return out
}

/** 模型表归一化（id 去重；能力字段非法即丢弃，不编造）。 */
function normalizeModels(raw) {
  if (!Array.isArray(raw)) return []
  const out = []
  const seen = new Set()
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue
    const rec = item
    if (typeof rec.id !== 'string' || rec.id.trim() === '') continue
    const id = rec.id.trim()
    if (seen.has(id)) continue
    seen.add(id)
    const model = { id }
    if (typeof rec.name === 'string' && rec.name.trim() !== '') model.name = rec.name.trim()
    if (typeof rec.contextWindow === 'number' && Number.isSafeInteger(rec.contextWindow) && rec.contextWindow > 0) {
      model.contextWindow = rec.contextWindow
    }
    if (typeof rec.maxOutput === 'number' && Number.isSafeInteger(rec.maxOutput) && rec.maxOutput > 0) {
      model.maxOutput = rec.maxOutput
    }
    if (Array.isArray(rec.inputModalities)) {
      const mods = [...new Set(rec.inputModalities.filter(m => m === 'text' || m === 'image'))]
      if (mods.length > 0) model.inputModalities = mods
    }
    out.push(model)
  }
  return out
}

/** 整表归一化（非法项丢弃、同 id 去重；缺省回落 openai/sequential）。 */
export function normalizeCustomEndpoints(raw) {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'object' && raw !== null && Array.isArray(raw.endpoints)
      ? raw.endpoints
      : []
  const seen = new Set()
  const out = []
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue
    const rec = item
    // 同 id 去重**必须先做**再看 baseUrl（先到先得；与插件端同一注释语义）。
    const id = typeof rec.id === 'string' && rec.id.trim() !== '' ? rec.id.trim() : `custom-${randomBytes(4).toString('hex')}`
    if (seen.has(id)) continue
    seen.add(id)
    const baseUrl = normalizeBaseUrl(rec.baseUrl)
    if (baseUrl === undefined) continue
    const stickyRaw = typeof rec.stickyLimit === 'number' ? rec.stickyLimit : Number(rec.stickyLimit)
    out.push({
      id,
      name: typeof rec.name === 'string' && rec.name.trim() !== '' ? rec.name.trim() : '未命名接口',
      baseUrl,
      protocol: rec.protocol === 'reasoning' ? 'reasoning' : 'openai',
      apiKeys: normalizeKeys(rec.apiKeys),
      strategy: rec.strategy === 'round-robin' ? 'round-robin' : 'sequential',
      stickyLimit: Number.isFinite(stickyRaw) && stickyRaw >= 1 ? Math.min(1000, Math.trunc(stickyRaw)) : DEFAULT_STICKY_LIMIT,
      enabled: rec.enabled !== false,
      models: normalizeModels(rec.models),
      createdAt: typeof rec.createdAt === 'number' && Number.isFinite(rec.createdAt) ? rec.createdAt : Date.now(),
    })
  }
  return out
}

/** 读取接口表（同步）；文档不存在返回空表，损坏时抛错交调用方告警。 */
export function loadCustomEndpoints(dataDir) {
  if (typeof dataDir !== 'string' || dataDir === '') return []
  const file = join(dataDir, 'channel-pack', CUSTOM_ENDPOINTS_FILE)
  if (!existsSync(file)) return []
  return normalizeCustomEndpoints(JSON.parse(readFileSync(file, 'utf-8')))
}

/** 整表写入（原子写：pid tmp + rename；写时 0600 与写后 chmod 双保险）。 */
export function saveCustomEndpoints(dataDir, rows) {
  const dir = join(dataDir, 'channel-pack')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, CUSTOM_ENDPOINTS_FILE)
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify({ schema: SCHEMA, endpoints: rows }, null, 2), { encoding: 'utf-8', mode: 0o600 })
  renameSync(tmp, file)
  try { chmodSync(file, 0o600) } catch { /* 个别文件系统不支持：写时 mode 已尽力 */ }
}

/**
 * 对一条接口发**最小请求**验证连通性（与插件端 probeCustomEndpoint 同构）：
 * 统一一次 1-token completion（两条 wire 都有该端点，同时验证 URL 拼接、
 * 鉴权头、协议形状），max_tokens 压到 1，上游开销最小。
 *
 * @returns 可读结果文本；失败抛 Error（消息已按 key 脱敏）。
 */
export async function probeCustomEndpoint(endpoint, fetchImpl = fetch) {
  const key = endpoint.apiKeys[0]
  const label = endpoint.protocol === 'openai' ? 'openai 兼容' : 'anthropic messages'
  const url = endpoint.protocol === 'openai'
    ? `${endpoint.baseUrl}/chat/completions`
    : `${endpoint.baseUrl}/messages`
  const headers = { 'content-type': 'application/json' }
  const body = {
    model: endpoint.models[0]?.id ?? (endpoint.protocol === 'openai' ? 'gpt-4o-mini' : 'claude-haiku-4-5'),
    messages: [{ role: 'user', content: 'ping' }],
    max_tokens: 1,
    stream: false,
  }
  if (endpoint.protocol === 'openai') headers.authorization = `Bearer ${key.key}`
  else {
    headers['x-api-key'] = key.key
    headers['anthropic-version'] = '2023-06-01'
  }
  let response
  try {
    response = await fetchImpl(url, {
      method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
    })
  } catch (error) {
    throw new Error(`无法连接 ${url}（15 秒超时）：${error instanceof Error ? error.message : String(error)}`)
  }
  const text = await response.text().catch(() => '')
  if (!response.ok) {
    throw new Error(`${label} 上游返回 HTTP ${response.status} — ${redactKeysInText(text.slice(0, 300) || '（无响应体）', endpoint.apiKeys)}`)
  }
  try { JSON.parse(text) } catch {
    throw new Error(`${label} 上游返回 2xx 但响应不是 JSON：${redactKeysInText(text.slice(0, 120) || '（空响应体）', endpoint.apiKeys)}`)
  }
  return `${label} 连通正常（HTTP ${response.status}）`
}

/** 对用户可见文本做 key 脱敏（≥8 位 key 才替换，与插件端 redactCustomKeys 同门槛）。 */
export function redactKeysInText(text, keys) {
  let out = text
  for (const entry of keys) {
    if (entry.key.length >= 8 && out.includes(entry.key)) out = out.split(entry.key).join('[redacted]')
  }
  return out
}

/** RPC 形状的序列化：key 只回 tail 尾 4 位（明文永不回传）。 */
export function serializeCustomEndpointForRpc(endpoint) {
  return {
    id: endpoint.id,
    name: endpoint.name,
    baseUrl: endpoint.baseUrl,
    protocol: endpoint.protocol,
    strategy: endpoint.strategy,
    stickyLimit: endpoint.stickyLimit,
    enabled: endpoint.enabled,
    createdAt: endpoint.createdAt,
    models: endpoint.models.map(model => ({ ...model })),
    apiKeys: endpoint.apiKeys.map(entry => ({
      id: entry.id,
      label: entry.label,
      enabled: entry.enabled,
      tail: entry.key.length >= 4 ? entry.key.slice(-4) : '****',
    })),
  }
}
