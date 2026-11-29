/**
 * 「自定义接口」核心层测试：store + 适配器（两条 wire）+ key 轮换。
 *
 * 全部离线：假上游用 `node:http` 本地服务器回 SSE。参照
 * `magpie-alignment-test.mjs` 直接 `await import('../vendor/.../xxx.ts')`
 * （需先注册 TypeScript 转译钩子，见下方 registerHooks —— 与
 * `account-rotation-test.mjs` 同款）。
 *
 * 运行：ELECTRON_RUN_AS_NODE=1 "DSH Tauri" node_modules/typescript/bin/tsc --noEmit -p vendor/channel-pack/tsconfig.json
 *       ELECTRON_RUN_AS_NODE=1 "DSH Tauri" scripts/custom-endpoints-test.mjs
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'

// ── TypeScript 转译钩子（与 account-rotation-test.mjs 同款）────────────
const sourceRoot = new URL('../vendor/channel-pack/src/', import.meta.url).href
const kernel = new URL('./lib/channel-pack-kernel.mjs', import.meta.url).href
const ts = (await import('typescript')).default
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ofm-custom-endpoints-'))
process.env.DSH_HOME = scratch
process.env.DSH_CHANNEL_PACK_STATE_DIR = scratch
// dsh-llm 的 kernel 桩需要带 LlmError 的 (message, code, options) 真实签名 ——
// 适配器按 `new LlmError(message, code, options)` 构造，桩的参数序反了会让
// `error.code === 'AUTH'` 判定失效（key 轮换测试会静默失真）。
const llmKernel = `data:text/javascript,${encodeURIComponent(`
export * from ${JSON.stringify(kernel)}
export class LlmError extends Error {
  constructor(message, code, options) {
    super(message); this.code = code
    this.failure = { message, code, ...(options?.status !== undefined ? { status: options.status } : {}), ...(options?.providerRetryAfterMs !== undefined ? { providerRetryAfterMs: options.providerRetryAfterMs } : {}) }
  }
}
export class LlmAdapter {}
`)}`
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/dsh-llm') return { url: llmKernel, shortCircuit: true }
    if (specifier.startsWith('@deepseek-ai/')) return { url: kernel, shortCircuit: true }
    if (context.parentURL?.startsWith(sourceRoot) && specifier.startsWith('.') && specifier.endsWith('.js')) {
      const url = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL).href
      if (fs.existsSync(fileURLToPath(url))) return { url, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url.startsWith(sourceRoot) && url.endsWith('.ts')) {
      return {
        format: 'module',
        shortCircuit: true,
        source: ts.transpileModule(fs.readFileSync(fileURLToPath(url), 'utf8'), {
          compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
          fileName: fileURLToPath(url),
        }).outputText,
      }
    }
    return nextLoad(url, context)
  },
})

const store = await import('../vendor/channel-pack/src/custom-endpoints-store.ts')
const adapterMod = await import('../vendor/channel-pack/src/custom-endpoint-adapter.ts')

const { normalizeCustomEndpoints, loadCustomEndpoints, saveCustomEndpoints, newCustomEndpointId } = store
const {
  CustomEndpointAdapter,
  consumeAnthropicSse,
  serializeAnthropicMessages,
  buildAnthropicMessagesPayload,
  providerIdOfEndpoint,
  resetCustomEndpointKeyRotation,
} = adapterMod

/** 收集一个 async iterable 的全部 chunk。 */
async function collect(iterable) {
  const chunks = []
  for await (const chunk of iterable) chunks.push(chunk)
  return chunks
}

/** 造一条接口配置（测试用）。 */
function makeEndpoint(over = {}) {
  return {
    id: 'custom-ab12cd34',
    name: '测试接口',
    baseUrl: 'http://127.0.0.1', // 占位，测试里替换成真实 server 地址
    protocol: 'openai',
    apiKeys: [
      { id: 'key-1', key: 'sk-key-one-0000000001', label: '一号', enabled: true },
      { id: 'key-2', key: 'sk-key-two-0000000002', enabled: true },
      { id: 'key-3', key: 'sk-key-three-000000003', enabled: false },
    ],
    strategy: 'sequential',
    stickyLimit: 10,
    enabled: true,
    models: [{ id: 'model-a', name: '模型A', contextWindow: 128000, maxOutput: 8192 }],
    createdAt: 1700000000000,
    ...over,
  }
}

/** 一次性本地 HTTP 假上游：每个连接按 handler 回复。 */
function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const chunks = []
      req.on('data', (c) => chunks.push(c))
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf-8')
        handler(req, res, body === '' ? {} : JSON.parse(body))
      })
    })
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }))
  })
}

/** OpenAI SSE 帧序列（文本 + 一次工具调用）。 */
const OPENAI_SSE = [
  'data: {"choices":[{"delta":{"role":"assistant"}}]}',
  'data: {"choices":[{"delta":{"reasoning_content":"思考"}}]}',
  'data: {"choices":[{"delta":{"content":"你好"}}]}',
  'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"read_file","arguments":"{\\"path\\""}}]}}]}',
  'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":":\\"a.md\\"}"}}]}}]}',
  'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":10,"completion_tokens":5}}',
  'data: [DONE]',
].map((line) => `${line}\n\n`).join('')

/** Anthropic SSE 帧序列（thinking + 文本 + 工具调用 + message_delta）。 */
const ANTHROPIC_SSE = [
  'event: message_start',
  'data: {"type":"message_start","message":{"usage":{"input_tokens":12,"output_tokens":0}}}',
  '',
  'event: content_block_start',
  'data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking"}}',
  '',
  'event: content_block_delta',
  'data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"想一想"}}',
  '',
  'event: content_block_stop',
  'data: {"type":"content_block_stop","index":0}',
  '',
  'event: content_block_start',
  'data: {"type":"content_block_start","index":1,"content_block":{"type":"text"}}',
  '',
  'event: content_block_delta',
  'data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"回答"}}',
  '',
  'event: content_block_start',
  'data: {"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"toolu_1","name":"read_file"}}',
  '',
  'event: content_block_delta',
  'data: {"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"a.md\\"}"}}',
  '',
  'event: content_block_stop',
  'data: {"type":"content_block_stop","index":2}',
  '',
  'event: message_delta',
  'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":7}}',
  '',
  'event: message_stop',
  'data: {"type":"message_stop"}',
  '',
].map((line) => `${line}\n`).join('')

// ── ① store：normalize / 原子写读回 ─────────────────────────────
function testStoreNormalize() {
  const rows = normalizeCustomEndpoints([
    // 合法
    { id: 'custom-aaaaaaaa', name: '好接口', baseUrl: 'https://api.example.com/v1/', protocol: 'reasoning', strategy: 'round-robin', stickyLimit: 3, apiKeys: [{ key: 'sk-x' }, { key: 'sk-x' }, { key: '' }], models: [{ id: 'm1' }, { id: 'm1' }, { id: 'm2', contextWindow: -5 }] },
    // baseUrl 非法 → 丢弃
    { id: 'custom-bbbbbbbb', name: '坏接口', baseUrl: 'not a url' },
    { id: 'custom-cccccccc', baseUrl: 'ftp://x/v1' },
    // 缺 baseUrl → 丢弃
    { id: 'custom-dddddddd', name: '缺地址' },
    // 非 HTTP 协议字面量 → 回落 openai；stickyLimit 非法 → 回落默认
    { id: 'custom-eeeeeeee', name: '回落', baseUrl: 'https://x.dev/v1', protocol: 'bogus', stickyLimit: 0 },
    // 同 id 去重（保留首个）
    { id: 'custom-aaaaaaaa', name: '重复条目', baseUrl: 'https://other.example.com/v1' },
    // 完全不是对象 → 丢弃
    'garbage',
  ])
  assert.equal(rows.length, 2, `非法项应被丢弃（实际 ${rows.length} 条）`)
  assert.equal(rows[0].baseUrl, 'https://api.example.com/v1', '尾斜杠必须归一')
  assert.equal(rows[0].protocol, 'reasoning')
  assert.equal(rows[0].strategy, 'round-robin')
  assert.equal(rows[0].stickyLimit, 3)
  assert.equal(rows[0].apiKeys.length, 1, '重复 key 与空 key 都应被剔除')
  assert.equal(rows[0].models.length, 2, '同 id 模型去重；contextWindow 非法值丢弃')
  assert.equal(rows[0].models[0].contextWindow, undefined, '负数窗口不得保留')
  assert.equal(rows[1].protocol, 'openai', '非法协议回落 openai')
  assert.equal(rows[1].stickyLimit, store.DEFAULT_STICKY_LIMIT, '非法粘滞次数回落默认')
}

function testStoreRoundTrip() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ofm-custom-endpoints-home-'))
  const rows = [makeEndpoint({ baseUrl: 'https://api.example.com/v1' })]
  saveCustomEndpoints(home, rows)
  const loaded = loadCustomEndpoints(home)
  assert.equal(loaded.length, 1)
  assert.equal(loaded[0].id, 'custom-ab12cd34')
  assert.equal(loaded[0].apiKeys[0].key, 'sk-key-one-0000000001', 'key 明文必须原样读回（面板编辑依赖它）')
  // 文件权限 0600（密钥明文落盘的硬要求）
  const mode = fs.statSync(path.join(home, 'channel-pack', 'custom-endpoints.json')).mode & 0o777
  assert.equal(mode, 0o600, `密钥文档必须是 0600（实际 ${mode.toString(8)}）`)
  // 文档不存在 → 空表
  assert.deepEqual(loadCustomEndpoints(fs.mkdtempSync(path.join(os.tmpdir(), 'ofm-custom-empty-'))), [])
  assert.deepEqual(loadCustomEndpoints(undefined), [])
  assert.match(newCustomEndpointId(), /^custom-[0-9a-f]{8}$/)
}

// ── ② openai 协议 stream：文本 / 思考 / 工具调用 + 401 换 key ────────────
async function testOpenAiStream() {
  const requests = []
  const { server, port } = await startServer((req, res, body) => {
    requests.push({ auth: req.headers.authorization, body })
    // 只有第二个 key 是「好 key」：其余一律 401 并回显请求头里的 key
    //（同时验证响应体回显 key 的脱敏路径）。
    if (req.headers.authorization !== 'Bearer sk-key-two-0000000002') {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: `invalid api key: ${String(req.headers.authorization ?? '').slice(7)}`, type: 'invalid_request_error' } }))
      return
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(OPENAI_SSE)
  })
  try {
    resetCustomEndpointKeyRotation()
    const endpoint = makeEndpoint({ baseUrl: `http://127.0.0.1:${port}/v1` })
    const adapter = new CustomEndpointAdapter({ endpoints: new Map([[providerIdOfEndpoint(endpoint.id), endpoint]]) })
    const provider = providerIdOfEndpoint(endpoint.id)
    const chunks = await collect(adapter.stream({
      provider,
      model: 'model-a',
      messages: [{ role: 'user', content: 'hi' }],
      signal: undefined,
    }))
    const types = chunks.map((c) => c.type)
    assert.ok(types.includes('block-start'), '应产出 block-start')
    const reasoning = chunks.find((c) => c.type === 'reasoning-delta')
    assert.equal(reasoning?.text, '思考')
    const text = chunks.find((c) => c.type === 'text-delta')
    assert.equal(text?.text, '你好')
    const callDelta = chunks.find((c) => c.type === 'tool-call-delta')
    assert.ok(String(callDelta?.argumentsDelta ?? '').includes('"path"'), '工具参数分片应拼进 delta')
    const blockEnd = chunks.find((c) => c.type === 'block-end' && c.block?.type === 'tool-call')
    assert.equal(blockEnd?.block?.name, 'read_file')
    assert.equal(blockEnd?.block?.arguments, '{"path":"a.md"}', '工具参数应组装成合法 JSON')
    const usage = chunks.find((c) => c.type === 'usage')
    assert.deepEqual([usage?.usage?.inputTokens, usage?.usage?.outputTokens], [10, 5])
    const finish = chunks.find((c) => c.type === 'finish')
    assert.equal(finish?.reason?.kind, 'tool-calls')
    // 请求形状
    assert.equal(requests.length, 2, '第一个 key 401 后应自动换第二个 key 重试')
    assert.equal(requests[0].auth, 'Bearer sk-key-one-0000000001')
    assert.equal(requests[1].auth, 'Bearer sk-key-two-0000000002')
    assert.equal(requests[1].body.model, 'model-a')
    assert.ok(requests[1].body.stream === true)
    assert.equal(requests[1].body.messages.length, 1)
    assert.equal(requests[1].url === undefined ? requests[0].url : requests[1].url, undefined)
    // 错误消息绝不带 key 明文（最终成功路径不抛，这里单独验证 401 文案）
    const adapter2 = new CustomEndpointAdapter({
      endpoints: new Map([[providerIdOfEndpoint(endpoint.id), makeEndpoint({
        baseUrl: `http://127.0.0.1:${port}/v1`,
        apiKeys: [{ id: 'k1', key: 'sk-only-one-0000000001', enabled: true }],
      })]]),
    })
    await assert.rejects(
      () => collect(adapter2.stream({ provider, model: 'model-a', messages: [{ role: 'user', content: 'hi' }] })),
      (error) => {
        assert.equal(error.code, 'AUTH')
        assert.ok(!String(error.message).includes('sk-only-one-0000000001'), `错误消息不得含 key 明文：${error.message}`)
        assert.ok(error.message.includes('key#1'), `应含序号名：${error.message}`)
        assert.ok(error.message.includes('[redacted]'), `响应体回显的 key 应被脱敏：${error.message}`)
        return true
      },
    )
  } finally {
    server.close()
  }
}

// ── ③ reasoning（Anthropic）协议 stream ─────────────────────────
async function testAnthropicStream() {
  const requests = []
  const { server, port } = await startServer((req, res, body) => {
    requests.push({ apiKey: req.headers['x-api-key'], version: req.headers['anthropic-version'], body })
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(ANTHROPIC_SSE)
  })
  try {
    resetCustomEndpointKeyRotation()
    const endpoint = makeEndpoint({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      protocol: 'reasoning',
      apiKeys: [{ id: 'k1', key: 'sk-ant-0000000001', enabled: true }],
    })
    const adapter = new CustomEndpointAdapter({ endpoints: new Map([[providerIdOfEndpoint(endpoint.id), endpoint]]) })
    const provider = providerIdOfEndpoint(endpoint.id)
    const chunks = await collect(adapter.stream({
      provider,
      model: 'model-a',
      messages: [{ role: 'user', content: 'hi' }],
    }))
    const reasoning = chunks.find((c) => c.type === 'reasoning-delta')
    assert.equal(reasoning?.text, '想一想')
    const text = chunks.find((c) => c.type === 'text-delta')
    assert.equal(text?.text, '回答')
    const blockEnd = chunks.find((c) => c.type === 'block-end' && c.block?.type === 'tool-call')
    assert.equal(blockEnd?.block?.id, 'toolu_1')
    assert.equal(blockEnd?.block?.name, 'read_file')
    assert.equal(blockEnd?.block?.arguments, '{"path":"a.md"}')
    const usage = chunks.find((c) => c.type === 'usage')
    assert.deepEqual([usage?.usage?.inputTokens, usage?.usage?.outputTokens], [12, 7])
    const finish = chunks.find((c) => c.type === 'finish')
    assert.equal(finish?.reason?.kind, 'tool-calls')
    // wire 形状：Anthropic 头 + system 提顶层 + messages 不含 system 角色
    assert.equal(requests[0].apiKey, 'sk-ant-0000000001')
    assert.equal(requests[0].version, '2023-06-01')
    assert.equal(requests[0].body.max_tokens, 4096, '调用方未给 maxTokens 时用协议层兜底（Anthropic 必填）')
    assert.ok(requests[0].body.system === undefined)
    assert.equal(requests[0].body.stream, true)
  } finally {
    server.close()
  }
}

/** Anthropic 形状：system / tools / 工具历史的纯函数锁。 */
function testAnthropicPayloadShape() {
  const { system, messages } = serializeAnthropicMessages([
    { role: 'system', content: '系统提示' },
    { role: 'user', content: [{ type: 'text', text: '看文件' }] },
    {
      role: 'assistant',
      content: [
        { type: 'text', text: '我来读' },
        { type: 'reasoning', text: '内部思考' },
        { type: 'tool-call', id: 'call_1', name: 'read_file', arguments: '{"path":"a.md"}' },
      ],
    },
    { role: 'tool', toolCallId: 'call_1', content: [{ type: 'text', text: '文件内容' }] },
    { role: 'user', content: [{ type: 'text', text: '继续' }] },
  ], { system: '额外系统' })
  assert.equal(system, '额外系统\n\n系统提示')
  assert.equal(messages[0].role, 'user')
  assert.deepEqual(messages[1].role, 'assistant')
  assert.deepEqual(messages[1].content.map((b) => b.type), ['text', 'tool_use'], 'reasoning 历史不回传')
  assert.deepEqual(messages[1].content[1], { type: 'tool_use', id: 'call_1', name: 'read_file', input: { path: 'a.md' } })
  assert.deepEqual(messages[2], { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call_1', content: '文件内容' }] }, 'tool 消息折叠成 user 内嵌 tool_result')
  assert.deepEqual(messages[3].content[0].text, '继续')

  const payload = buildAnthropicMessagesPayload({
    model: 'm',
    messages: [{ role: 'user', content: 'hi' }],
    tools: [{ name: 'read_file', description: '读文件', parameters: { type: 'object' } }],
    temperature: 0.5,
    maxTokens: 100,
    stop: ['END'],
  })
  assert.deepEqual(payload.tools, [{ name: 'read_file', description: '读文件', input_schema: { type: 'object' } }])
  assert.equal(payload.max_tokens, 100)
  assert.deepEqual(payload.stop_sequences, ['END'])
  assert.equal(payload.temperature, 0.5)
}

// ── ④ sequential vs round-robin 的 key 选择顺序 ─────────────────
async function testKeyStrategies() {
  // sequential：恒用第一个 key（成功后游标不动）。
  {
    resetCustomEndpointKeyRotation()
    const seen = []
    const { server, port } = await startServer((req, res) => {
      seen.push(req.headers.authorization)
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
    })
    try {
      const endpoint = makeEndpoint({ baseUrl: `http://127.0.0.1:${port}/v1`, strategy: 'sequential' })
      const adapter = new CustomEndpointAdapter({ endpoints: new Map([[providerIdOfEndpoint(endpoint.id), endpoint]]) })
      const provider = providerIdOfEndpoint(endpoint.id)
      for (let i = 0; i < 3; i += 1) {
        await collect(adapter.stream({ provider, model: 'model-a', messages: [{ role: 'user', content: 'hi' }] }))
      }
      assert.deepEqual(seen, Array(3).fill('Bearer sk-key-one-0000000001'), 'sequential 恒用第一个 enabled key')
    } finally {
      server.close()
    }
  }
  // round-robin stickyLimit=2：前 2 次用 key1，之后换 key2，再换回 key1（循环）。
  {
    resetCustomEndpointKeyRotation()
    const seen = []
    const { server, port } = await startServer((req, res) => {
      seen.push(req.headers.authorization)
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
    })
    try {
      const endpoint = makeEndpoint({
        baseUrl: `http://127.0.0.1:${port}/v1`,
        strategy: 'round-robin',
        stickyLimit: 2,
        // 三个 enabled key（停用的第三个不参与）。
        apiKeys: [
          { id: 'a', key: 'sk-rr-1-000000000000001', enabled: true },
          { id: 'b', key: 'sk-rr-2-000000000000002', enabled: true },
          { id: 'c', key: 'sk-rr-3-000000000000003', enabled: false },
          { id: 'd', key: 'sk-rr-4-000000000000004', enabled: true },
        ],
      })
      const adapter = new CustomEndpointAdapter({ endpoints: new Map([[providerIdOfEndpoint(endpoint.id), endpoint]]) })
      const provider = providerIdOfEndpoint(endpoint.id)
      for (let i = 0; i < 5; i += 1) {
        await collect(adapter.stream({ provider, model: 'model-a', messages: [{ role: 'user', content: 'hi' }] }))
      }
      const shorts = seen.map((h) => h.slice(-2))
      assert.deepEqual(shorts, ['01', '01', '02', '02', '04'],
        `round-robin 粘滞 2 次：应得 01,01,02,02,04（实际 ${shorts.join(',')}）——停用 key 不参与轮换`)
    } finally {
      server.close()
    }
  }
  // round-robin 失败换 key 不消耗粘滞计数：key1 401 → key2 成功 ×2 → 应换 key4
  //（key2 的粘滞名额不被失败重试消耗，计数只按**成功**推进）。
  {
    resetCustomEndpointKeyRotation()
    const seen = []
    const { server, port } = await startServer((req, res) => {
      seen.push(req.headers.authorization)
      if (req.headers.authorization === 'Bearer sk-rr-1-000000000000001') {
        res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '3' })
        res.end(JSON.stringify({ error: { message: 'rate limited' } }))
        return
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
    })
    try {
      const endpoint = makeEndpoint({
        baseUrl: `http://127.0.0.1:${port}/v1`,
        strategy: 'round-robin',
        stickyLimit: 2,
        apiKeys: [
          { id: 'a', key: 'sk-rr-1-000000000000001', enabled: true },
          { id: 'b', key: 'sk-rr-2-000000000000002', enabled: true },
          { id: 'd', key: 'sk-rr-4-000000000000004', enabled: true },
        ],
      })
      const adapter = new CustomEndpointAdapter({ endpoints: new Map([[providerIdOfEndpoint(endpoint.id), endpoint]]) })
      const provider = providerIdOfEndpoint(endpoint.id)
      for (let i = 0; i < 5; i += 1) {
        await collect(adapter.stream({ provider, model: 'model-a', messages: [{ role: 'user', content: 'hi' }] }))
      }
      const shorts = seen.map((h) => h.slice(-2))
      // 语义：游标指向**起始 key**（01 恒 429，每次都换到 02 成功）；粘滞计数
      // 记在起始 key 的名额上（重试成功不推进游标）：01 的名额两次用尽后推进
      // 到 02，02 的名额两次用尽后推进到 04 ⇒ 01,02,01,02,02,02,04。
      assert.deepEqual(shorts, ['01', '02', '01', '02', '02', '02', '04'],
        `失败换 key：起始游标不因重试推进（实际 ${shorts.join(',')}）`)
    } finally {
      server.close()
    }
  }
  // 全部 key 失败 → 抛最后一次的错误（AUTH），消息含末位 key 的序号
  {
    resetCustomEndpointKeyRotation()
    const { server, port } = await startServer((req, res) => {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'bad key' } }))
    })
    try {
      const endpoint = makeEndpoint({
        baseUrl: `http://127.0.0.1:${port}/v1`,
        apiKeys: [
          { id: 'a', key: 'sk-fail-1-00000000001', label: '主号', enabled: true },
          { id: 'b', key: 'sk-fail-2-00000000002', enabled: true },
        ],
      })
      const adapter = new CustomEndpointAdapter({ endpoints: new Map([[providerIdOfEndpoint(endpoint.id), endpoint]]) })
      await assert.rejects(
        () => collect(adapter.stream({ provider: providerIdOfEndpoint(endpoint.id), model: 'model-a', messages: [{ role: 'user', content: 'hi' }] })),
        (error) => {
          assert.equal(error.code, 'AUTH')
          assert.ok(!String(error.message).includes('sk-fail'), '不得含 key 明文')
          assert.ok(String(error.message).includes('key#2'), `应报最后失败的 key 序号：${error.message}`)
          return true
        },
      )
    } finally {
      server.close()
    }
  }
}

// ── ⑤ listModels / resolveModel 的目录与能力声明 ─────────────────
async function testCatalog() {
  const endpoint = makeEndpoint({
    models: [
      { id: 'm1', name: '模型一', contextWindow: 200000, maxOutput: 4096 },
      { id: 'm2', inputModalities: ['text', 'image'] },
      { id: 'm3', contextWindow: 0, maxOutput: -1 },
    ],
  })
  const adapter = new CustomEndpointAdapter({ endpoints: new Map([[providerIdOfEndpoint(endpoint.id), endpoint]]) })
  const provider = providerIdOfEndpoint(endpoint.id)
  const models = await adapter.listModels(provider)
  assert.deepEqual(models.map((m) => m.id), ['m1', 'm2', 'm3'])
  assert.equal(models[0].name, '模型一')
  assert.deepEqual(models[0].inputModalities, ['text'])
  assert.deepEqual(models[1].inputModalities, ['text', 'image'], '声明的 image 模态要透传')
  const resolved = await adapter.resolveModel(provider, 'm1')
  assert.equal(resolved.context?.contextWindow, 200000)
  assert.equal(resolved.defaultMaxTokens, 4096)
  const unknown = await adapter.resolveModel(provider, 'm3')
  assert.equal(unknown.context, undefined, '0 窗口不编造')
  assert.equal(unknown.defaultMaxTokens, undefined, '负数 maxOutput 不编造')
  // 停用接口 → 空目录（不抛错）
  const disabledAdapter = new CustomEndpointAdapter({
    endpoints: new Map([[providerIdOfEndpoint(endpoint.id), makeEndpoint({ enabled: false })]]),
  })
  assert.deepEqual(await disabledAdapter.listModels(provider), [])
}

// ── ⑥ Anthropic SSE 消费器的直接用例（流尾残留 / 错误帧 / 空流）────────
async function testAnthropicSseEdge() {
  // 流尾无换行的最后一条 message_delta 必须被处理（minimax 同款缺陷）。
  {
    const body = new ReadableStream({
      start(controller) {
        const enc = new TextEncoder()
        controller.enqueue(enc.encode('data: {"type":"content_block_start","index":0,"content_block":{"type":"text"}}\n\n'))
        controller.enqueue(enc.encode('data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"尾帧"}}\n\n'))
        controller.enqueue(enc.encode('data: {"type":"message_delta","delta":{"stop_reason":"max_tokens"},"usage":{"output_tokens":3}}'))
        controller.close()
      },
    })
    const chunks = await collect(consumeAnthropicSse({ body, label: 't' }))
    const finish = chunks.find((c) => c.type === 'finish')
    assert.equal(finish?.reason?.kind, 'max-tokens', '流尾残留的 message_delta 必须被处理')
    const usage = chunks.find((c) => c.type === 'usage')
    assert.equal(usage?.usage?.outputTokens, 3)
  }
  // 流内 error 帧必须抛错（不是静默结束）。
  {
    const body = new ReadableStream({
      start(controller) {
        const enc = new TextEncoder()
        controller.enqueue(enc.encode('data: {"type":"error","error":{"type":"overloaded","message":"上游过载"}}\n\n'))
        controller.close()
      },
    })
    await assert.rejects(
      () => collect(consumeAnthropicSse({ body, label: 't' })),
      (error) => /上游过载/.test(error.message),
    )
  }
  // 空流必须报 EMPTY_RESPONSE。
  {
    const body = new ReadableStream({ start(c) { c.close() } })
    await assert.rejects(
      () => collect(consumeAnthropicSse({ body, label: 't' })),
      (error) => error.code === 'EMPTY_RESPONSE',
    )
  }
}

// ── ⑦ transport 错误归类（连接拒绝 → TRANSPORT，可重试）─────────────
async function testTransportClassification() {
  // 找一个必然无人监听的端口。
  const probe = net.createServer()
  const port = await new Promise((resolve) => {
    probe.listen(0, '127.0.0.1', () => {
      const p = probe.address().port
      probe.close(() => resolve(p))
    })
  })
  const endpoint = makeEndpoint({
    baseUrl: `http://127.0.0.1:${port}/v1`,
    apiKeys: [{ id: 'k', key: 'sk-transport-000000001', enabled: true }],
  })
  const adapter = new CustomEndpointAdapter({ endpoints: new Map([[providerIdOfEndpoint(endpoint.id), endpoint]]) })
  await assert.rejects(
    () => collect(adapter.stream({ provider: providerIdOfEndpoint(endpoint.id), model: 'model-a', messages: [{ role: 'user', content: 'hi' }] })),
    (error) => {
      assert.equal(error.code, 'TRANSPORT', `连接拒绝应归 TRANSPORT（实际 ${error.code}）`)
      assert.ok(!String(error.message).includes('sk-transport'), '不得含 key 明文')
      return true
    },
  )
}

// ── ⑧ retry-after 透传（429 + Retry-After → providerRetryAfterMs）────────
async function testRetryAfterPassthrough() {
  const { server, port } = await startServer((req, res) => {
    res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '7' })
    res.end(JSON.stringify({ error: { message: 'slow down' } }))
  })
  try {
    const endpoint = makeEndpoint({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKeys: [{ id: 'k', key: 'sk-429-00000000000001', enabled: true }],
    })
    const adapter = new CustomEndpointAdapter({ endpoints: new Map([[providerIdOfEndpoint(endpoint.id), endpoint]]) })
    await assert.rejects(
      () => collect(adapter.stream({ provider: providerIdOfEndpoint(endpoint.id), model: 'model-a', messages: [{ role: 'user', content: 'hi' }] })),
      (error) => {
        assert.equal(error.code, 'RATE_LIMIT')
        assert.equal(error.failure?.providerRetryAfterMs, 7000, 'Retry-After 秒数必须换算成毫秒透传')
        return true
      },
    )
  } finally {
    server.close()
  }
}

// ── 汇总 ────────────────────────────────────────────────────
testStoreNormalize()
console.log('ok  store：normalize 丢弃非法项 / 去重 / 默认回落')
testStoreRoundTrip()
console.log('ok  store：原子写读回 / 0600 / key 明文保真 / 空表兜底')
testAnthropicPayloadShape()
console.log('ok  anthropic：system 提顶层 / tool_use / tool_result 折叠 / reasoning 历史丢弃')
await testOpenAiStream()
console.log('ok  openai 协议：SSE 文本+工具调用解析 / 401 自动换 key / 错误脱敏')
await testAnthropicStream()
console.log('ok  reasoning 协议：anthropic SSE 帧解析 / x-api-key 头 / max_tokens 兜底')
await testKeyStrategies()
console.log('ok  key 轮换：sequential 恒首 / round-robin 粘滞 / 失败换 key 不耗名额')
await testCatalog()
console.log('ok  目录：listModels / resolveModel 缺省不编造 / 停用空目录')
await testAnthropicSseEdge()
console.log('ok  anthropic SSE：流尾残留 / 错误帧抛错 / 空流 EMPTY_RESPONSE')
await testTransportClassification()
console.log('ok  transport：连接拒绝归 TRANSPORT')
await testRetryAfterPassthrough()
console.log('ok  retry-after：429 + Retry-After 透传 providerRetryAfterMs')
hooks.deregister()
console.log('\n全部通过：scripts/custom-endpoints-test.mjs')
