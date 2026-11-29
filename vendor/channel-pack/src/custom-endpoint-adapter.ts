/**
 * 「自定义接口」适配器：用户自填的 OpenAI 兼容 / Anthropic messages 上游。
 *
 * ## 形态
 *
 * **一个适配器实例服务全部自定义接口 provider**（`custom-<endpoint.id 去前缀>`）：
 * 构造注入 provider id → 配置快照的共享 Map，`stream(options)` 按
 * `options.provider` 分发。配置变更由外层改表 + `registerAdapter` handle 的
 * `replace(providers)` 原子换路由（与本包其余渠道「dispose 旧 → 注册新」等价，
 * 少一个竞态窗口）。
 *
 * ## key 轮换（本适配器唯一的跨请求状态）
 *
 * 模块级 `Map<endpointId, rotation>`（{@link keyRotationStateOf}）承载两种策略：
 * - `sequential`：恒取第一个 enabled key，失败（401/403/429）换下一个重试，
 *   全部失败才抛错。成功后**不推进游标**（顺序降级语义：优先用第一个）。
 * - `round-robin`：按 `stickyLimit` 粘滞计数推进游标；粘滞期间失败同样换下一个
 *   key 重试（重试不消耗粘滞计数）。
 *
 * ⚠️ **错误消息绝不携带 key 本体**：只带 label 或「第 N 个」序号。上游 4xx
 * 响应体可能回显请求头（少数网关会），抛错前对响应体做一次 key 泄漏扫描，
 * 命中即替换成 `[redacted]`（{@link redactKeysInText}）。
 *
 * ## 两条 wire
 *
 * - `openai`：POST `{baseUrl}/chat/completions`，Bearer 头；SSE 用
 *   `consumeOpenAiSse`（与 opencode/qoder 同源，错误分类、retry-after 透传一致）。
 * - `reasoning`：POST `{baseUrl}/messages`，`x-api-key` + `anthropic-version`；
 *   body 按 Anthropic messages 形状（system 提顶层、工具翻 `input_schema`、
 *   工具结果翻 `tool_result` 内容块）；SSE 用本文件的 `consumeAnthropicSse`
 *  （与 `minimax-messages.ts` 的解析同型，但那是 MiniMax 私有形状 + effort
 *   语义，直接复用会把 `thinking`/`output_config` 也带上，故独立一份）。
 */

import { LlmAdapter, LlmError, ToolCallId } from '@deepseek-ai/dsh-llm'
import type {
  GenerateOptions,
  LlmModelInfo,
  LlmProviderInfo,
  LlmResolvedModelInfo,
  StreamChunk,
} from '@deepseek-ai/dsh-llm'
import { collectHarnessSystem, normalizeHarnessMessages, type HarnessMessageInput, type NormalizedHarnessMessage } from './message-shape.js'
import { DEFAULT_SSE_IDLE_TIMEOUT_MS, readWithIdleTimeout, resolveToolPairing } from './sse.js'
import {
  consumeOpenAiSse,
  errorMessage,
  httpErrorCode,
  isTransportError,
  serializeMessages,
} from './openai-compat.js'
import { directFetch } from './direct-fetch.js'
import { retryAfterMsFromResponse } from './retry-after.js'
import {
  ANTHROPIC_DEFAULT_MAX_TOKENS,
  type CustomEndpoint,
  type CustomEndpointKey,
} from './custom-endpoints-store.js'

/** SSE 超时：自定义接口面向任意上游，取仓库既有最宽档（300s/600s 同 opencode）。 */
const FIRST_TOKEN_TIMEOUT_MS = 300_000
const CHUNK_TIMEOUT_MS = 600_000

/** Anthropic 协议线固定版本头（与官方 SDK 的默认值一致）。 */
const ANTHROPIC_VERSION = '2023-06-01'

/** key 轮换的跨请求状态（按 endpointId 一份；重启即清零，可接受）。 */
interface KeyRotation {
  /** round-robin 当前游标（enabled key 数组里的下标）。 */
  cursor: number
  /** 当前 key 已连续使用的次数（粘滞计数）。 */
  used: number
}
const keyRotations = new Map<string, KeyRotation>()

/** 取（或建）一个接口的轮换状态。 */
function keyRotationStateOf(endpointId: string): KeyRotation {
  let state = keyRotations.get(endpointId)
  if (state === undefined) {
    state = { cursor: 0, used: 0 }
    keyRotations.set(endpointId, state)
  }
  return state
}

/** 测试隔离入口：清空全部轮换游标。 */
export function resetCustomEndpointKeyRotation(): void {
  keyRotations.clear()
}

/**
 * key 的展示名（错误消息 / 日志里**只**出现它）：label 优先，否则「第 N 个」
 * （1 起始，对用户比对设置面板的顺序）。
 */
function keyDisplayName(key: CustomEndpointKey, index: number): string {
  return key.label !== undefined && key.label !== '' ? key.label : `key#${index + 1}`
}

/**
 * 判定一个错误是否值得「换下一个 key 重试」。
 *
 * 只认**确凿**的凭据/限流语义：401 / 403（key 无效或无权）、429（该 key 限流）。
 * 5xx 与网络错误**不换 key** —— 那是上游故障，换哪把 key 都一样，重试留给
 * harness 的既有退避（SERVER / TRANSPORT 都在可重试集合里）。
 */
function isKeySwitchableFailure(error: unknown): boolean {
  if (!(error instanceof LlmError)) return false
  return error.code === 'AUTH' || error.code === 'RATE_LIMIT'
}

/**
 * 传输级错误的**扩展**判据。
 *
 * `isTransportError`（openai-compat）认的是裸 undici 错误。本适配器生产走
 * `network.fetch`（channel-fetch 出口），网络失败在那里被包成
 * `ChannelNetworkError`（「渠道网络请求失败（…；ECONNREFUSED）…」）—— 错误码
 * 与 `UND_ERR_` 名都被包装层吃掉，裸判据**认不出**它，一次连接拒绝就会以
 * 陌生 code 直接抛给用户（与 2026-11-04 审查记录的「裸 fetch TypeError 不进
 * 可重试集合」同型）。这里补认两种包装形态：
 * - `ChannelNetworkError`（channel-fetch 的包装类）；
 * - 消息里带 `ECONNREFUSED`（连接拒绝是**最常见**的「上游地址填错/未启动」，
 *   判据按小写匹配，与 openai-compat 的 econnreset 同款风格）。
 */
function isCustomTransportError(error: unknown): boolean {
  if (isTransportError(error)) return true
  if (!(error instanceof Error)) return false
  if (error.name === 'ChannelNetworkError') return true
  return error.message.toLowerCase().includes('econnrefused')
}

/**
 * 把文本里出现的任何 key 本体替换成 `[redacted]`。
 *
 * 为什么需要：少数网关把请求头回显进 4xx 响应体；哪怕只有一家，key 明文
 * 顺着 `HTTP 401 — <body>` 进错误消息就破防了。扫描在抛错前对**响应体**
 * 与 transport 错误消息各做一次，key 不落任何用户可见面。
 */
function redactKeysInText(text: string, keys: readonly CustomEndpointKey[]): string {
  let out = text
  for (const entry of keys) {
    if (entry.key.length >= 8 && out.includes(entry.key)) {
      out = out.split(entry.key).join('[redacted]')
    }
  }
  return out
}

/** 对一段用户可见文本做 key 脱敏（导出供测试与 RPC test 共用）。 */
export function redactCustomKeys(text: string, keys: readonly CustomEndpointKey[]): string {
  return redactKeysInText(text, keys)
}

/** enabled key 的顺序视图（停用 key 完全不参与选择与重试）。 */
function enabledKeys(endpoint: CustomEndpoint): Array<{ key: CustomEndpointKey; index: number }> {
  return endpoint.apiKeys
    .map((key, index) => ({ key, index }))
    .filter((entry) => entry.key.enabled !== false && entry.key.key.trim() !== '')
}

/**
 * 按策略挑出本轮请求的**起始** key。
 *
 * - sequential：恒取第一个（游标只是失败重试的推进器，不跨请求保持）。
 * - round-robin：粘滞计数走满 `stickyLimit` 次才推进游标。
 *
 * 返回 `undefined` 表示没有任何 enabled key（调用方抛 MISSING_CREDENTIAL）。
 */
function pickStartKey(
  endpoint: CustomEndpoint,
): { key: CustomEndpointKey; index: number; order: Array<{ key: CustomEndpointKey; index: number }> } | undefined {
  const order = enabledKeys(endpoint)
  if (order.length === 0) return undefined
  if (endpoint.strategy === 'sequential') {
    return { key: order[0].key, index: order[0].index, order }
  }
  const state = keyRotationStateOf(endpoint.id)
  const cursor = Math.min(state.cursor, order.length - 1)
  return { key: order[cursor].key, index: order[cursor].index, order }
}

/** 成功请求后推进 round-robin 的粘滞计数（sequential 恒不推进）。 */
function advanceRotation(endpoint: CustomEndpoint): void {
  if (endpoint.strategy !== 'round-robin') return
  const order = enabledKeys(endpoint)
  if (order.length <= 1) return
  const state = keyRotationStateOf(endpoint.id)
  state.used += 1
  if (state.used >= Math.max(1, endpoint.stickyLimit)) {
    state.used = 0
    state.cursor = (state.cursor + 1) % order.length
  }
}

export interface CustomEndpointAdapterOptions {
  /**
   * provider 路由 id（`custom-<id>`）→ 接口配置快照。
   *
   * **一个适配器实例服务全部自定义接口路由**：dsh-llm 按 provider 数组路由，
   * 本适配器按 `options.provider` 在这张表里分发。外层（index.ts）在配置变更
   * 时改这张表 + `replace()` 路由数组 —— 表对象是共享引用，改表即刻生效，
   * replace 只负责「路由集合」本身的增删。
   */
  endpoints: ReadonlyMap<string, CustomEndpoint>
  /** 注入的 fetch（生产必须传 network.fetch，理由同其余渠道：出口层指纹清洗兜底）。 */
  fetchImpl?: typeof fetch
  /** 诊断日志。 */
  warn?: (message: string) => void
}

/** provider id：`custom-<endpoint.id 去前缀>`。 */
export function providerIdOfEndpoint(endpointId: string): string {
  const bare = endpointId.startsWith('custom-') ? endpointId.slice('custom-'.length) : endpointId
  return `custom-${bare}`
}

/** 面板展示名：用户起的名字优先，未命名时回落「自定义接口」。 */
export function providerDisplayNameOf(endpoint: CustomEndpoint): string {
  return endpoint.name.trim() !== '' ? endpoint.name : `自定义接口 ${endpoint.id}`
}

/**
 * 把 harness 消息序列化成 Anthropic messages 形状（纯函数，供单测锁形状）。
 *
 * 与 `minimax-messages.ts` 的 `serializeMinimaxMessages` 同一套配对纪律
 * （孤儿 tool_use / tool_result 都会被服务端 400），但**不含** MiniMax 私有的
 * thinking/effort 语义，且图片走 OpenAI 形态的调用方路径（本适配器首版不接
 * 图片 —— `inputModalities` 只在用户声明了 image 时透传，无图直接报
 * UNSUPPORTED_CONTENT，见 `stream()`）。
 *
 * ⚠️ assistant 历史里的 reasoning 块**不回传**（Anthropic 要求 thinking 块带
 * 签名，回传无签名的会被拒；丢弃思考历史是安全的，与 minimax 同策）。
 */
export function serializeAnthropicMessages(
  messages: readonly HarnessMessageInput[],
  options?: { system?: string },
): { system: string | undefined; messages: Array<Record<string, unknown>> } {
  const normalized = normalizeHarnessMessages(
    messages as unknown as readonly { role: string; content?: unknown }[],
  ) as unknown as readonly NormalizedHarnessMessage[]
  const { keepCallIds, keepResultIds } = resolveToolPairing(normalized)
  const systemText = [...new Set([options?.system, collectHarnessSystem(normalized)]
    .filter((text): text is string => typeof text === 'string' && text !== ''))].join('\n\n')

  const out: Array<Record<string, unknown>> = []
  /**
   * 待发的 assistant 消息（等它的工具结果到齐后**成对**提交）——
   * 与 `serializeMinimaxMessages` 同因：Anthropic 要求 tool_result 紧跟产生它的
   * assistant(tool_use)，且同批结果合并进同一条 user 消息；跨 assistant 边界
   * 累积会产出 `assistant A / assistant B / user(A+B 结果)` 的 400 形态。
   */
  let pendingAssistant: Record<string, unknown> | undefined
  let pendingToolResults: Array<Record<string, unknown>> = []
  const commitPending = (): void => {
    if (pendingAssistant === undefined && pendingToolResults.length === 0) return
    if (pendingAssistant !== undefined) out.push(pendingAssistant)
    if (pendingToolResults.length > 0) {
      out.push({ role: 'user', content: pendingToolResults })
      pendingToolResults = []
    }
    pendingAssistant = undefined
  }

  const blockTextOf = (block: { type: string; text?: unknown }): string => {
    if (block.type === 'text' || block.type === 'reasoning') return typeof block.text === 'string' ? block.text : ''
    return ''
  }

  for (const message of normalized) {
    if (message.role === 'system') continue
    const content: Array<Record<string, unknown>> = []
    let blocks = 0
    for (const block of message.content) {
      blocks += 1
      if (block.type === 'tool-call') {
        if (!keepCallIds.has(String(block.id))) continue
        content.push({
          type: 'tool_use',
          id: String(block.id),
          name: String(block.name),
          input: parseAnthropicToolArguments(String(block.arguments)),
        })
        continue
      }
      if (block.type === 'tool-result') {
        if (!keepResultIds.has(String(block.toolCallId))) continue
        pendingToolResults.push({
          type: 'tool_result',
          tool_use_id: String(block.toolCallId),
          content: anthropicToolResultText(block.content),
          ...(block.isError === true ? { is_error: true } : {}),
        })
        continue
      }
      const text = blockTextOf(block)
      if (text === '') continue
      if (message.role === 'assistant' && block.type === 'reasoning') continue
      content.push({ type: 'text', text })
    }
    const isPureToolMessage = message.role !== 'assistant' && content.length === 0 && blocks > 0
    if (isPureToolMessage) continue
    if (message.role === 'assistant') {
      commitPending()
      if (content.length === 0) continue
      pendingAssistant = { role: 'assistant', content }
      continue
    }
    commitPending()
    if (content.length > 0) out.push({ role: 'user', content })
  }
  commitPending()
  return { system: systemText !== '' ? systemText : undefined, messages: out }
}

/** 工具参数 JSON 解析；失败退化为 `{}`（不编造参数，也不丢块）。 */
function parseAnthropicToolArguments(raw: string): Record<string, unknown> {
  if (raw.trim() === '') return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {}
  } catch {
    return {}
  }
}

/** 工具结果的文本投影（Anthropic tool_result.content 收字符串或块数组）。 */
function anthropicToolResultText(content: unknown): string {
  if (typeof content === 'string') return content === '' ? '(no output)' : content
  if (!Array.isArray(content)) return '(no output)'
  const text = content
    .filter((block): block is { type: string; text: unknown } =>
      typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'text')
    .map((block) => String(block.text))
    .join('')
  return text === '' ? '(no output)' : text
}

/**
 * 构造 Anthropic messages 请求体（纯函数，供单测锁形状）。
 *
 * ⚠️ `max_tokens` 是 Anthropic 协议的**必填**字段：调用方未给时用协议层兜底
 * （4096），而不是让整轮对话被上游 400。
 */
export function buildAnthropicMessagesPayload(options: {
  model: string
  system?: string
  messages: readonly HarnessMessageInput[]
  tools?: ReadonlyArray<{ name: unknown; description: unknown; parameters: unknown }>
  temperature?: number
  maxTokens?: number
  stop?: readonly string[]
}): Record<string, unknown> {
  const { system, messages } = serializeAnthropicMessages(options.messages, { system: options.system })
  const payload: Record<string, unknown> = {
    model: options.model,
    stream: true,
    max_tokens: options.maxTokens !== undefined && options.maxTokens > 0 ? options.maxTokens : ANTHROPIC_DEFAULT_MAX_TOKENS,
    messages,
  }
  if (system !== undefined) payload.system = system
  if (options.temperature !== undefined) payload.temperature = options.temperature
  if (options.stop !== undefined && options.stop.length > 0) payload.stop_sequences = [...options.stop]
  if (options.tools !== undefined && options.tools.length > 0) {
    payload.tools = options.tools.map((tool) => ({
      name: String(tool.name),
      description: String(tool.description ?? ''),
      input_schema: (tool.parameters ?? {}) as unknown,
    }))
  }
  return payload
}

/** 把 Anthropic 的 `stop_reason` 映射为 DSH 的 FinishReason（同 minimax 口径）。 */
function mapAnthropicStopReason(reason: unknown): { kind: 'stop' } | { kind: 'tool-calls' } | { kind: 'max-tokens' } {
  const text = typeof reason === 'string' ? reason : ''
  if (text === 'tool_use') return { kind: 'tool-calls' }
  if (text === 'max_tokens') return { kind: 'max-tokens' }
  return { kind: 'stop' }
}

function nonNegativeInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : undefined
}

/** {@link consumeAnthropicSse} 的入参。 */
export interface ConsumeAnthropicSseOptions {
  body: ReadableStream<Uint8Array>
  signal?: AbortSignal
  /** provider 标签，仅用于错误消息前缀。 */
  label: string
}

/**
 * 消费 Anthropic messages SSE，产出 DSH 的 {@link StreamChunk}。
 *
 * 与 `minimax-messages.ts` 的 `consumeMinimaxSse` 同型（`content_block_delta`
 * 的 `text_delta` / `thinking_delta` / `input_json_delta`、`message_delta` 的
 * `stop_reason`、`signature_delta` 刻意忽略、流尾残留整行重放、空流报错），
 * 独立成一份的原因见模块头。
 */
export async function* consumeAnthropicSse(
  options: ConsumeAnthropicSseOptions,
): AsyncGenerator<StreamChunk> {
  const reader = options.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let eventName = ''
  const blocks = new Map<number, {
    type: 'text' | 'reasoning' | 'tool-call'
    text: string
    toolId?: string
    toolName?: string
    toolArgs: string
  }>()
  let stopReason: unknown
  let usage: { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number } = {}
  let sawAnyChunk = false

  const processLine = async function* (rawLine: string): AsyncGenerator<StreamChunk> {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    if (line === '') {
      eventName = ''
      return
    }
    if (line.startsWith('event:')) {
      eventName = line.slice(6).trim()
      return
    }
    if (!line.startsWith('data:')) return
    const data = line.slice(5).trim()
    if (data === '') return
    let parsed: unknown
    try {
      parsed = JSON.parse(data)
    } catch {
      return
    }
    if (typeof parsed !== 'object' || parsed === null) return
    const frame = parsed as Record<string, unknown>
    // 帧自带 `type`，优先用它（`event:` 行可能被代理吞掉）。
    const type = typeof frame.type === 'string' ? frame.type : eventName

    if (type === 'error') {
      const error = frame.error
      const message = typeof error === 'object' && error !== null
        ? String((error as Record<string, unknown>).message ?? '未知错误')
        : '未知错误'
      throw new LlmError(`${options.label}: 流内错误：${message}`, 'SERVER')
    }
    if (type === 'message_start') {
      const message = frame.message
      if (typeof message === 'object' && message !== null) {
        usage = { ...usage, ...readAnthropicUsage((message as Record<string, unknown>).usage) }
      }
      return
    }
    if (type === 'content_block_start') {
      const index = nonNegativeInt(frame.index) ?? 0
      const block = frame.content_block
      if (typeof block !== 'object' || block === null) return
      const b = block as Record<string, unknown>
      const kind = b.type
      if (kind === 'thinking') {
        blocks.set(index, { type: 'reasoning', text: '', toolArgs: '' })
        sawAnyChunk = true
        yield { type: 'block-start', index, blockType: 'reasoning' }
      } else if (kind === 'text') {
        blocks.set(index, { type: 'text', text: '', toolArgs: '' })
        sawAnyChunk = true
        yield { type: 'block-start', index, blockType: 'text' }
      } else if (kind === 'tool_use') {
        const id = typeof b.id === 'string' ? b.id : ''
        const name = typeof b.name === 'string' ? b.name : ''
        blocks.set(index, { type: 'tool-call', text: '', toolId: id, toolName: name, toolArgs: '' })
        sawAnyChunk = true
        yield { type: 'block-start', index, blockType: 'tool-call' }
      }
      return
    }
    if (type === 'content_block_delta') {
      const index = nonNegativeInt(frame.index) ?? 0
      const delta = frame.delta
      if (typeof delta !== 'object' || delta === null) return
      const d = delta as Record<string, unknown>
      const state = blocks.get(index)
      if (d.type === 'text_delta' && typeof d.text === 'string') {
        if (state !== undefined) state.text += d.text
        sawAnyChunk = true
        yield { type: 'text-delta', index, text: d.text }
      } else if (d.type === 'thinking_delta' && typeof d.thinking === 'string') {
        if (state !== undefined) state.text += d.thinking
        sawAnyChunk = true
        yield { type: 'reasoning-delta', index, text: d.thinking }
      } else if (d.type === 'input_json_delta' && typeof d.partial_json === 'string') {
        if (state !== undefined) state.toolArgs += d.partial_json
        sawAnyChunk = true
        yield {
          type: 'tool-call-delta',
          index,
          id: ToolCallId(state?.toolId ?? ''),
          argumentsDelta: d.partial_json,
        }
      }
      // `signature_delta` 刻意不处理（thinking 块签名，不是正文）。
      return
    }
    if (type === 'content_block_stop') {
      const index = nonNegativeInt(frame.index) ?? 0
      const state = blocks.get(index)
      if (state === undefined) return
      let block: { type: 'text'; text: string } | { type: 'reasoning'; text: string } | { type: 'tool-call'; id: ToolCallId; name: string; arguments: string }
      if (state.type === 'text') {
        block = { type: 'text', text: state.text }
      } else if (state.type === 'reasoning') {
        block = { type: 'reasoning', text: state.text }
      } else {
        block = {
          type: 'tool-call',
          id: ToolCallId(state.toolId ?? ''),
          name: state.toolName ?? '',
          arguments: state.toolArgs,
        }
      }
      blocks.delete(index)
      yield { type: 'block-end', index, block }
      return
    }
    if (type === 'message_delta') {
      const delta = frame.delta
      if (typeof delta === 'object' && delta !== null) {
        stopReason = (delta as Record<string, unknown>).stop_reason
      }
      usage = { ...usage, ...readAnthropicUsage(frame.usage) }
      return
    }
    // `message_stop` / `ping` / 未知帧：忽略。
  }

  try {
    for (;;) {
      // 与 minimax 同因：半开连接下裸 reader.read() 会永久挂起。
      const { done, value } = await readWithIdleTimeout(
        reader, DEFAULT_SSE_IDLE_TIMEOUT_MS, options.label, options.signal,
      )
      if (done) {
        buffer += decoder.decode()
        if (buffer !== '') {
          const tail = buffer.split('\n')
          buffer = ''
          for (const rawLine of tail) yield* processLine(rawLine)
        }
        break
      }
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const rawLine of lines) yield* processLine(rawLine)
    }
  } finally {
    reader.releaseLock?.()
  }

  if (!sawAnyChunk) {
    throw new LlmError(`${options.label}: 模型未返回任何内容块`, 'EMPTY_RESPONSE')
  }
  const usageChunk: { type: 'usage'; usage: { inputTokens: number; outputTokens: number } } = {
    type: 'usage',
    usage: {
      inputTokens: usage.inputTokens ?? 0,
      outputTokens: usage.outputTokens ?? 0,
      ...(usage.cacheReadTokens !== undefined ? { cacheReadTokens: usage.cacheReadTokens } : {}),
      ...(usage.cacheWriteTokens !== undefined ? { cacheWriteTokens: usage.cacheWriteTokens } : {}),
    } as { inputTokens: number; outputTokens: number } & Record<string, number>,
  }
  yield usageChunk
  yield { type: 'finish', reason: mapAnthropicStopReason(stopReason) }
}

/** 解析 Anthropic `usage` 字段（`message_start` 与 `message_delta` 各带一半）。 */
function readAnthropicUsage(raw: unknown): { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number } {
  if (typeof raw !== 'object' || raw === null) return {}
  const u = raw as Record<string, unknown>
  const out: { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number } = {}
  const input = nonNegativeInt(u.input_tokens)
  if (input !== undefined) out.inputTokens = input
  const output = nonNegativeInt(u.output_tokens)
  if (output !== undefined) out.outputTokens = output
  const cacheRead = nonNegativeInt(u.cache_read_input_tokens)
  if (cacheRead !== undefined) out.cacheReadTokens = cacheRead
  const cacheWrite = nonNegativeInt(u.cache_creation_input_tokens)
  if (cacheWrite !== undefined) out.cacheWriteTokens = cacheWrite
  return out
}

/**
 * 「自定义接口」适配器。一个实例服务全部自定义接口路由（见 options.endpoints）。
 */
export class CustomEndpointAdapter extends LlmAdapter {
  /** 请求出口（RPC 测连复用同一出口层，避免探测绕过指纹清洗）。 */
  readonly fetchImpl: typeof fetch

  constructor(private readonly options: CustomEndpointAdapterOptions) {
    super()
    this.fetchImpl = options.fetchImpl ?? directFetch
  }

  /** 路由表（RPC / 测试路径复用）。 */
  get endpoints(): ReadonlyMap<string, CustomEndpoint> {
    return this.options.endpoints
  }

  private endpointOf(provider: string): CustomEndpoint | undefined {
    return this.options.endpoints.get(provider)
  }

  providerInfo(provider: string): LlmProviderInfo {
    const id = typeof provider === 'string' && provider.length > 0 ? provider : 'custom'
    const endpoint = this.endpointOf(id)
    return { id, name: endpoint !== undefined ? providerDisplayNameOf(endpoint) : id }
  }

  async listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    const endpoint = this.endpointOf(provider)
    // 路由不在表里（停用/已删）返回空数组 → 宿主隐藏该 provider 分组
    //（**不抛错**，抛错会多一条 provider 级报错，与其余渠道同策）。
    if (endpoint === undefined || !endpoint.enabled) return []
    return endpoint.models.map((model) => ({
      provider,
      id: model.id,
      name: model.name ?? model.id,
      // 用户没声明 image 就只给 text：声明支持就必须真支持（仓库硬约定）。
      inputModalities: (model.inputModalities?.includes('image') ? ['text', 'image'] : ['text']) as readonly ('text' | 'image')[],
    }))
  }

  async resolveModel(provider: string, model: string, _signal?: AbortSignal): Promise<LlmResolvedModelInfo> {
    const endpoint = this.endpointOf(provider)
    const entry = endpoint?.models.find((m) => m.id === model)
    const resolved: LlmResolvedModelInfo = {
      provider,
      id: model,
      name: entry?.name ?? model,
      inputModalities: (entry?.inputModalities?.includes('image') ? ['text', 'image'] : ['text']) as readonly ('text' | 'image')[],
    }
    // 缺省不编造：窗口/输出上限都是用户手填的声明，0/负数/NaN 一律不下发
    //（非法值会让 DSH 抛 INVALID_MODEL_MAX_TOKENS，整轮对话起不来）。
    if (entry?.contextWindow !== undefined && entry.contextWindow > 0) {
      resolved.context = { contextWindow: entry.contextWindow }
    }
    if (entry?.maxOutput !== undefined && Number.isSafeInteger(entry.maxOutput) && entry.maxOutput > 0) {
      resolved.defaultMaxTokens = entry.maxOutput
    }
    return resolved
  }

  async prepareCall(provider: string, model: string, signal?: AbortSignal): Promise<{
    model: LlmResolvedModelInfo
    stream: (options: GenerateOptions) => AsyncIterable<StreamChunk>
  }> {
    return { model: await this.resolveModel(provider, model, signal), stream: (o) => this.stream(o) }
  }

  /**
   * 发一次流式请求（key 轮换 + 失败换 key 重试的外层循环）。
   *
   * ⚠️ **已交付内容的流不重放**（换 key 只发生在「还没有任何 chunk 产出」时，
   * 与 opencode 的 `delivered` 守卫同因：重放会让用户看到重复输出）。
   */
  async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const endpoint = this.endpointOf(options.provider)
    if (endpoint === undefined) {
      throw new LlmError(`custom: 路由 "${options.provider}" 不存在（接口已删除或停用）`, 'MISSING_CREDENTIAL')
    }
    if (!endpoint.enabled) {
      throw new LlmError(`${providerDisplayNameOf(endpoint)}: 接口已停用`, 'MISSING_CREDENTIAL')
    }
    const start = pickStartKey(endpoint)
    if (start === undefined) {
      throw new LlmError(
        `${providerDisplayNameOf(endpoint)}: 没有 API Key，请先在面板添加`,
        'MISSING_CREDENTIAL',
      )
    }

    let cursor = start.order.findIndex((entry) => entry.key.id === start.key.id)
    for (;;) {
      const entry = start.order[cursor]
      let delivered = false
      try {
        for await (const chunk of this.streamVia(endpoint, entry.key, entry.index, options)) {
          delivered = true
          yield chunk
        }
        // 成功：推进 round-robin 的粘滞计数（sequential 恒不推进）。
        advanceRotation(endpoint)
        return
      } catch (error) {
        if (delivered) throw error
        if (!isKeySwitchableFailure(error) || cursor + 1 >= start.order.length) throw error
        // 换下一个 key 重试：错误只进日志，不透传（全部失败后抛最后一次的）。
        this.options.warn?.(
          `${providerDisplayNameOf(endpoint)}: key「${keyDisplayName(entry.key, entry.index)}」失败`
          + `（${error instanceof Error ? error.message : String(error)}），换下一个 key 重试`,
        )
        cursor += 1
      }
    }
  }

  /** 用指定的 key 发一次请求（轮换循环的复用单元）。 */
  private async *streamVia(
    endpoint: CustomEndpoint,
    key: CustomEndpointKey,
    keyIndex: number,
    options: GenerateOptions,
  ): AsyncIterable<StreamChunk> {
    const label = providerDisplayNameOf(endpoint)
    const url = endpoint.protocol === 'openai'
      ? `${endpoint.baseUrl}/chat/completions`
      : `${endpoint.baseUrl}/messages`
    const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'text/event-stream' }
    let body: string
    if (endpoint.protocol === 'openai') {
      headers.authorization = `Bearer ${key.key}`
      body = JSON.stringify({
        model: options.model,
        messages: serializeMessages(options.messages),
        ...(options.system !== undefined && options.system.length > 0 ? { system: options.system } : {}),
        ...(options.tools !== undefined && options.tools.length > 0 ? { tools: options.tools } : {}),
        ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
        ...(options.maxTokens !== undefined ? { max_tokens: options.maxTokens } : {}),
        ...(options.stop !== undefined && options.stop.length > 0 ? { stop: options.stop } : {}),
        stream: true,
      })
    } else {
      headers['x-api-key'] = key.key
      headers['anthropic-version'] = ANTHROPIC_VERSION
      body = JSON.stringify(buildAnthropicMessagesPayload({
        model: options.model,
        messages: options.messages,
        ...(options.system !== undefined && options.system.length > 0 ? { system: options.system } : {}),
        ...(options.tools !== undefined ? { tools: options.tools } : {}),
        ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
        ...(options.maxTokens !== undefined ? { maxTokens: options.maxTokens } : {}),
        ...(options.stop !== undefined ? { stop: options.stop } : {}),
      }))
    }

    let response: Response
    try {
      response = await this.fetchImpl(url, {
        method: 'POST',
        headers,
        body,
        ...(options.signal !== undefined ? { signal: options.signal } : {}),
      })
    } catch (error) {
      if (options.signal?.aborted === true) throw error
      if (isCustomTransportError(error)) {
        throw new LlmError(
          `${label}: transport error: ${errorMessage(error)}`,
          'TRANSPORT',
          { cause: error as Error },
        )
      }
      throw error
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '')
      // ⚠️ 先读体再抛：限流语义可能带在体里；retry-after 只解析一次（头是
      // HTTP 日期时两次调用会算出毫秒级不同的值）。
      const retryAfterMs = retryAfterMsFromResponse(response.headers)
      const detail = redactKeysInText(`${label}: HTTP ${response.status} — ${text.slice(0, 300)}`, endpoint.apiKeys)
      throw new LlmError(
        `${detail}（${keyDisplayName(key, keyIndex)}）`,
        httpErrorCode(response.status),
        {
          status: response.status,
          ...(retryAfterMs === undefined ? {} : { providerRetryAfterMs: retryAfterMs }),
        },
      )
    }
    if (response.body === null) {
      throw new LlmError(`${label}: 响应缺少 body`, 'EMPTY_RESPONSE')
    }
    if (endpoint.protocol === 'openai') {
      yield* consumeOpenAiSse(response, options.signal !== undefined ? { signal: options.signal } : {}, {
        label,
        firstTokenTimeoutMs: FIRST_TOKEN_TIMEOUT_MS,
        chunkTimeoutMs: CHUNK_TIMEOUT_MS,
        ...(options.maxTokens !== undefined ? { maxTokens: options.maxTokens } : {}),
      })
    } else {
      yield* consumeAnthropicSse({ body: response.body, signal: options.signal, label })
    }
  }
}
