import { parentPort, workerData } from 'node:worker_threads'
import { createCredentials } from './credentials.mjs'
import { attachments } from './images.mjs'
import { toChatMessages, toToolDefs } from '../../../src/messages.js'
import { installMemoryTrim } from '../../../src/core/memory-trim.js'
import {
  apply, toGenerateOptions, toResponsesGenerateOptions, normalizeReasoningEffort,
  responsesReasoningEffort, normalizeMaxTokens, responsesMaxOutputTokens, markGatewayChannel,
  collectGatewayModels, collectGatewayEffortViews, toOpenAiModels,
  generateLoomyImage, editLoomyImage, LOOMY,
} from './business.mjs'

const cleanups = []
const adapters = new Map()
const routes = new Map()
const controllers = new Map()
let closed = false
const send = message => parentPort.postMessage(message)
const logger = Object.fromEntries(['info', 'warn', 'error'].map(level => [level, message => send({ type: 'log', level, message: String(message) })]))
/**
 * 渠道包自己的 isolate：模型目录、凭据、上游响应都在这里进进出出，V8 同样
 * 攒页不还内核。随进程启动装一次（`--expose-gc` 存在时才真 GC）。
 */
const memoryTrim = installMemoryTrim({ logger, label: 'channel-worker' })
const credentials = createCredentials(workerData.dataDir)
const ctx = {
  platform: { channelHome: workerData.dataDir }, credentials, logger, attachments,
  connection: { fetch: { register(route) { routes.set(route.path, route) } } },
  get(name) { return this[name] },
  provide(name, value) {
    if (Object.hasOwn(this, name)) throw new Error(`服务重复注册：${name}`)
    this[name] = value
  },
  effect(body) {
    const cleanup = body()
    if (typeof cleanup === 'function') {
      if (closed) void cleanup()
      else cleanups.push(cleanup)
    }
    return cleanup
  },
  inject(names, body) { if (names.every(name => this[name] !== undefined)) return body(this) },
  emit() { send({ type: 'changed' }) },
  llm: {
    registerAdapter(providers, adapter) {
      for (const provider of providers) {
        if (adapters.has(provider)) throw new Error(`渠道重复注册：${provider}`)
        adapters.set(provider, adapter)
      }
    },
    listProviders() { return [...adapters.keys()].map(id => ({ id })) },
    async listModels(provider) { return await adapters.get(provider)?.listModels(provider) ?? [] },
    async resolveModel(provider, model, signal) {
      const adapter = adapters.get(provider)
      if (!adapter) throw Object.assign(new Error('渠道不存在'), { statusCode: 404 })
      return adapter.resolveModel(provider, model, signal)
    },
    async resolveModelInfo(provider, model, signal) { return this.resolveModel(provider, model, signal) },
    async *stream(options) {
      const adapter = adapters.get(options.provider)
      if (!adapter) throw Object.assign(new Error('渠道不存在'), { statusCode: 404 })
      const call = await adapter.prepareCall(options.provider, options.model, options.signal)
      yield* call.stream(options)
    },
  },
}

async function models() {
  const onError = (provider, error) => logger.warn(`${provider} 模型目录读取失败：${error.message}`)
  const groups = (await Promise.all([...adapters.keys()].map(provider => collectGatewayModels({
    listProviders: () => [{ id: provider }],
    listModels: id => ctx.llm.listModels(id),
  }, onError)))).flat()
  const infos = new Map()
  const views = await collectGatewayEffortViews({
    async resolveModelInfo(provider, model) {
      const info = await ctx.llm.resolveModel(provider, model)
      infos.set(`${provider}/${model}`, info)
      return info
    },
  }, groups, onError)
  return toOpenAiModels(groups, views).map(row => ({
    ...row, channel: row.owned_by, vision: row.input?.includes('image') === true,
    context_window: row.context_window ?? infos.get(row.id)?.context?.contextWindow,
    // 2026-11-29：未知时的兜底统一到 FALLBACK_MAX_OUTPUT（128000）——
    // 与 src/channel-catalog.js 的渠道行兜底同值，消费端不再看到「无上限」。
    max_tokens: row.max_tokens ?? infos.get(row.id)?.defaultMaxTokens ?? 128_000,
  }))
}

async function rpc(call, signal) {
  const route = routes.get('/api/channel-pack')
  if (!route) throw new Error('渠道管理接口未注册')
  const response = await route.fetch(new Request('http://localhost/api/channel-pack', {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal,
    body: JSON.stringify({ type: 'client-request', rpcId: 'standalone', method: 'channel-pack', payload: call }),
  }))
  const reply = await response.json()
  return reply.result
}

/**
 * Project the Anthropic/harness request shape onto the OpenAI body the channel
 * adapters parse. `/v1/messages` hands over harness messages and flat tools,
 * not an `openAi` body; without this the adapter rejects the turn for having no
 * messages and silently loses tools, max_tokens and temperature.
 */
function harnessBody(request) {
  const body = { messages: toChatMessages(Array.isArray(request.messages) ? request.messages : []) }
  if (Array.isArray(request.tools) && request.tools.length > 0) body.tools = toToolDefs(request.tools)
  if (typeof request.maxTokens === 'number') body.max_tokens = request.maxTokens
  if (typeof request.temperature === 'number') body.temperature = request.temperature
  if (typeof request.reasoningEffort === 'string' && request.reasoningEffort !== '') body.reasoning_effort = request.reasoningEffort
  return body
}

async function complete(request, id, signal) {
  const slash = request.model.indexOf('/')
  const provider = request.model.slice(0, slash)
  const model = request.model.slice(slash + 1)
  // 禁用模型和供应商必须同时影响统一 API，不能只隐藏页面。
  if (!(await ctx.llm.listModels(provider)).some(row => row.id === model)) throw Object.assign(new Error('模型不存在或已停用'), { statusCode: 404 })
  const body = { ...(request.responsesBody ?? request.openAi ?? harnessBody(request)), model: request.model }
  const resolved = await ctx.llm.resolveModel(provider, model, signal)
  const effort = normalizeReasoningEffort(request.responses ? responsesReasoningEffort(body) : body.reasoning_effort, resolved, provider, model,
    notice => logger.info(`${request.model}：思考档位 ${notice.requested} ${notice.applied ? `映射为 ${notice.applied}` : '使用模型默认'}`))
  const requested = request.responses ? responsesMaxOutputTokens(body) : body.max_completion_tokens ?? body.max_tokens
  const maxTokens = typeof requested === 'number' ? normalizeMaxTokens(requested, provider, model) : undefined
  const convert = request.responses ? toResponsesGenerateOptions : toGenerateOptions
  const options = await convert(body, signal, effort, maxTokens, { bridge: attachments }, dropped => logger.warn(`忽略无法表达的工具类型：${dropped.type}`))
  options.sessionId = `standalone:${String(body.user ?? body.conversation ?? 'shared')}`
  for await (const chunk of ctx.llm.stream(markGatewayChannel(options))) {
    if (signal.aborted) throw new Error('请求已取消')
    send({ type: 'chunk', id, chunk })
  }
}

/**
 * 画图 / 改图（2026-12-02 方案 A）。
 *
 * 凭据来自账号池：按 `enabled` 顺序挑 loomy 账号，逐个试。上游对**没有生图
 * 权益**的账号回 406，此时继续换下一个账号；全部失败才抛最后一个错误，
 * 文案保留厂商原话（端点据此如实回 406，不伪装成功）。
 *
 * `credentials.resolve()` 的值可能是**多层 JSON 字符串**（历史落盘既有一层
 * 也有两层），最多解三层。
 */
async function image(call_, signal) {
  const provider = String(call_?.provider ?? '')
  if (provider !== LOOMY.id) throw Object.assign(new Error(`图片端点目前只支持 ${LOOMY.id}`), { statusCode: 400 })
  const pool = ctx.accountPool
  if (!pool || typeof pool.listAllAccounts !== 'function') throw Object.assign(new Error('账号池不可用'), { statusCode: 503 })
  const accounts = (await pool.listAllAccounts())
    .filter(account => account.provider === LOOMY.id && account.enabled !== false)
  if (accounts.length === 0) throw Object.assign(new Error('没有可用的 Loomy 账号'), { statusCode: 503 })

  let last
  for (const account of accounts) {
    const resolved = await ctx.credentials.resolve(account.credentialRef)
    let credential = resolved?.value
    for (let i = 0; i < 3 && typeof credential === 'string'; i++) {
      try { credential = JSON.parse(credential) } catch { break }
    }
    if (!credential || typeof credential.access_token !== 'string' || credential.access_token.length === 0) {
      last = Object.assign(new Error('账号凭据缺失'), { statusCode: 401 })
      continue
    }
    const options = {
      credential, product: LOOMY,
      model: String(call_.model ?? ''),
      prompt: String(call_.prompt ?? ''),
      ...typeof call_.n === 'number' ? { n: call_.n } : {},
      ...typeof call_.size === 'string' && call_.size.length > 0 ? { size: call_.size } : {},
      signal,
    }
    try {
      if (call_.kind === 'edit') {
        return await editLoomyImage({
          ...options,
          image: Buffer.from(String(call_.imageBase64 ?? ''), 'base64'),
          ...typeof call_.imageName === 'string' ? { imageName: call_.imageName } : {},
          ...typeof call_.mimeType === 'string' ? { mimeType: call_.mimeType } : {},
        })
      }
      return await generateLoomyImage(options)
    } catch (error) {
      last = error
      // 406（无生图权益）/401/403（凭据失效）都值得换号再试；其它错误直接抛。
      if (error?.status === 406 || error?.status === 401 || error?.status === 403) continue
      throw error
    }
  }
  throw last ?? Object.assign(new Error('画图失败'), { statusCode: 502 })
}

parentPort.on('message', async message => {
  if (message.type === 'cancel') { controllers.get(message.id)?.abort(); return }
  if (message.type === 'close') {
    closed = true
    memoryTrim.stop()
    for (const controller of controllers.values()) controller.abort()
    credentials.dispose()
    for (const cleanup of cleanups.reverse()) { try { await cleanup() } catch {} }
    send({ type: 'closed' })
    return
  }
  const { id, type } = message
  const controller = new AbortController()
  controllers.set(id, controller)
  try {
    if (closed) throw new Error('渠道已停止')
    if (type === 'models') send({ type: 'result', id, value: await models() })
    else if (type === 'rpc') send({ type: 'result', id, value: await rpc(message.call, controller.signal) })
    else if (type === 'complete') { await complete(message.request, id, controller.signal); send({ type: 'result', id }) }
    else if (type === 'image') send({ type: 'result', id, value: await image(message.call, controller.signal) })
    else throw new Error('未知渠道操作')
  } catch (error) {
    send({ type: 'error', id, message: error.message, statusCode: error.statusCode ?? error.status })
  } finally { controllers.delete(id) }
})

apply(ctx, { disableOpencode: true })
send({ type: 'ready', providers: [...adapters.keys()] })
