/**
 * 「自定义接口」渠道的独立持久化文档（`$DSH_HOME/channel-pack/custom-endpoints.json`）。
 *
 * ## 为什么不与账号池同放一份 state.json（与 `permanent-lock-store.ts` 同因）
 *
 * `state.json` 是**整体替换语义**的 dsh home 级共享文档：同机多 profile 之间，
 * 旧版本代码全量重写时会抹掉它不认识的键（见 `channel-pack-store.ts` 头注的
 * `loomyPermanentLocked` 教训）。自定义接口是一张**全新形状**的表，塞进去等于
 * 把它暴露在同型风险下；独立文档让旧代码从不读写它，真正互不干扰。
 *
 * ## 密钥存储（设计定案，2026-11-29）
 *
 * key **明文**存进本文档的 `apiKeys[].key`（不走 `ctx.credentials`）：自定义
 * 接口的 key 是用户手填的字符串、按接口逐条增删改，走凭据引用反而多一层
 * 间接。文件 0600（写后显式 chmod，防 umask 放宽）；RPC `customEndpoints.list`
 * 永不回传 key 本身（只回 label + 尾 4 位）。
 *
 * ## 归一化（{@link normalizeCustomEndpoints}）
 *
 * 非法项**丢弃**而不是猜默认值（baseUrl 不能解析的条目无法发请求，留着只会
 * 在选路时报一个莫名的错）；同 id 去重（保留首个）；同 key 去重（同一接口
 * 配两条一样的 key 没有意义，只会让轮换空转）。
 */

import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'

/** 独立文档的文件名（与 state.json 同目录）。 */
export const CUSTOM_ENDPOINTS_FILE = 'custom-endpoints.json'

/** 文档 schema 标记（与本仓库其它状态文档同惯例）。 */
const SCHEMA = 'dsh-codearts-auth/custom-endpoints/v1'

/** 接口协议：openai = `/chat/completions`；reasoning = Anthropic `/messages`。 */
export type CustomEndpointProtocol = 'openai' | 'reasoning'

/** key 选择策略：sequential = 恒用首个；round-robin = 按粘滞次数轮换。 */
export type CustomKeyStrategy = 'sequential' | 'round-robin'

/** 一条 API Key（明文只住本文档；对外一律脱敏）。 */
export interface CustomEndpointKey {
  /** 条目内部键（`key-<8位hex>`），用户不可改。 */
  id: string
  /** key 本体（明文，仅落盘，绝不进错误消息 / RPC 响应 / 日志）。 */
  key: string
  /** 用户可改的显示名（错误消息里只出现它，绝不出现 key 本体）。 */
  label?: string
  /** 停用的 key 不参与选择。 */
  enabled: boolean
}

/** 一条模型声明（目录是用户手填的；缺省能力**不编造**）。 */
export interface CustomEndpointModel {
  id: string
  name?: string
  contextWindow?: number
  maxOutput?: number
  inputModalities?: readonly ('text' | 'image')[]
}

/** 一条自定义接口的完整配置。 */
export interface CustomEndpoint {
  /** `custom-<8位hex>`，内部路由键，用户不可改。 */
  id: string
  /** 用户可改的显示名（唯一性不强制）。 */
  name: string
  /** 形如 `https://api.example.com/v1`（不带尾斜杠，存前归一）。 */
  baseUrl: string
  protocol: CustomEndpointProtocol
  apiKeys: CustomEndpointKey[]
  strategy: CustomKeyStrategy
  /** round-robin 的粘滞次数（连续用满 N 次换下一个 key），默认 10。 */
  stickyLimit: number
  enabled: boolean
  models: CustomEndpointModel[]
  createdAt: number
}

/** 粘滞次数缺省值：与 `channel-pack-store.ts` 的账号轮询默认同档（10）。 */
export const DEFAULT_STICKY_LIMIT = 10

/** Anthropic messages 协议 max_tokens 必填，调用方未给时的协议层兜底。 */
export const ANTHROPIC_DEFAULT_MAX_TOKENS = 4096

/** 生成一条接口 id（`custom-<8位hex>`）。 */
export function newCustomEndpointId(): string {
  return `custom-${randomBytes(4).toString('hex')}`
}

/**
 * 归一化 baseUrl：必须是可解析的 http(s) URL，**去尾斜杠**后返回。
 *
 * `/v1` 是否保留由用户决定（openai 协议在其后拼 `/chat/completions`、
 * reasoning 协议拼 `/messages`），这里只做形状校验与尾斜杠归一。
 */
export function normalizeBaseUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (trimmed === '') return undefined
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return undefined
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined
  return trimmed.replace(/\/+$/, '')
}

/** 归一化一条接口的 key 表（去重、补 id、丢弃空 key）。 */
function normalizeKeys(raw: unknown): CustomEndpointKey[] {
  if (!Array.isArray(raw)) return []
  const out: CustomEndpointKey[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue
    const rec = item as Record<string, unknown>
    if (typeof rec.key !== 'string' || rec.key.trim() === '') continue
    const key = rec.key.trim()
    if (seen.has(key)) continue
    seen.add(key)
    const entry: CustomEndpointKey = {
      id: typeof rec.id === 'string' && rec.id.trim() !== '' ? rec.id.trim() : `key-${randomBytes(4).toString('hex')}`,
      key,
      enabled: rec.enabled !== false,
    }
    if (typeof rec.label === 'string' && rec.label.trim() !== '') entry.label = rec.label.trim()
    out.push(entry)
  }
  return out
}

/** 归一化一条接口的模型表（id 去重；能力字段非法即丢弃，不编造）。 */
function normalizeModels(raw: unknown): CustomEndpointModel[] {
  if (!Array.isArray(raw)) return []
  const out: CustomEndpointModel[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue
    const rec = item as Record<string, unknown>
    if (typeof rec.id !== 'string' || rec.id.trim() === '') continue
    const id = rec.id.trim()
    if (seen.has(id)) continue
    seen.add(id)
    const model: CustomEndpointModel = { id }
    if (typeof rec.name === 'string' && rec.name.trim() !== '') model.name = rec.name.trim()
    if (typeof rec.contextWindow === 'number' && Number.isSafeInteger(rec.contextWindow) && rec.contextWindow > 0) {
      model.contextWindow = rec.contextWindow
    }
    if (typeof rec.maxOutput === 'number' && Number.isSafeInteger(rec.maxOutput) && rec.maxOutput > 0) {
      model.maxOutput = rec.maxOutput
    }
    if (Array.isArray(rec.inputModalities)) {
      const mods = [...new Set(rec.inputModalities.filter((m): m is 'text' | 'image' => m === 'text' || m === 'image'))]
      if (mods.length > 0) model.inputModalities = mods
    }
    out.push(model)
  }
  return out
}

/**
 * 把原始 JSON（整份文档或裸数组）归一化为接口表。
 *
 * 非法项丢弃、同 id 去重；protocol / strategy 之外的值一律回落默认
 * （`openai` / `sequential`）—— 默认必须与升级前行为一致（老文档没有这些
 * 字段时不能变成「协议错乱」）。
 */
export function normalizeCustomEndpoints(raw: unknown): CustomEndpoint[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'object' && raw !== null && Array.isArray((raw as { endpoints?: unknown }).endpoints)
      ? (raw as { endpoints: unknown[] }).endpoints
      : []
  const seen = new Set<string>()
  const out: CustomEndpoint[] = []
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue
    const rec = item as Record<string, unknown>
    // ⚠️ 同 id 去重**必须先做**，再看 baseUrl：判据是「id 重复」而不是
    // 「id 重复且 baseUrl 合法」—— 否则一条合法 + 一条非法的同 id 输入会
    // 意外保留非法那条（合法条目先到，却因非法条目占住了 id 集合之外的
    // 顺序问题被反超）。先占位再校验，保证「先到先得」语义稳定。
    const id = typeof rec.id === 'string' && rec.id.trim() !== '' ? rec.id.trim() : newCustomEndpointId()
    if (seen.has(id)) continue
    seen.add(id)
    // baseUrl 解析不了的条目无法发请求，直接丢弃（见模块头）。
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

/**
 * 读取接口表（同步）；文档不存在返回空表，损坏时**抛错**（由调用方决定
 * 如何告警 —— 与 permanent-lock-store 的「损坏按空表 + warn」是同一处境，
 * 但这里调用方是启动装配与 RPC 两条路径，统一让他们 catch）。
 */
export function loadCustomEndpoints(home: string | undefined): CustomEndpoint[] {
  if (home === undefined || home === '') return []
  const path = join(home, 'channel-pack', CUSTOM_ENDPOINTS_FILE)
  if (!existsSync(path)) return []
  return normalizeCustomEndpoints(JSON.parse(readFileSync(path, 'utf-8')) as unknown)
}

/**
 * 整表写入（原子写：pid 后缀 tmp + rename；0600 —— 写时 mode 与写后 chmod
 * 双保险，防 umask 放宽导致密钥文件可被同机其他用户读）。
 */
export function saveCustomEndpoints(home: string, rows: readonly CustomEndpoint[]): void {
  const dir = join(home, 'channel-pack')
  mkdirSync(dir, { recursive: true })
  const path = join(dir, CUSTOM_ENDPOINTS_FILE)
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify({ schema: SCHEMA, endpoints: rows }, null, 2), { encoding: 'utf-8', mode: 0o600 })
  renameSync(tmp, path)
  try {
    chmodSync(path, 0o600)
  } catch {
    // 个别平台/文件系统不支持 chmod：写时 mode 已尽力，忽略。
  }
}
