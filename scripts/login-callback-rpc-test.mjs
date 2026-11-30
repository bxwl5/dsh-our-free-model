/**
 * `login.callback`（浏览器授权回调重放）的 RPC 测试。
 *
 * ## 为什么需要这个能力
 *
 * OAuth 类渠道的回调监听在**宿主**的 `127.0.0.1:<port>` 上。用户在另一台机器
 * 点授权，浏览器跳回那条地址会打不开（Connection refused）—— 但**地址栏里
 * code/state 是完整的**。`login.callback` 把那条 URL 接回来，宿主自己 GET 一次，
 * 等着的 flow 立刻收到回调，从而不必再开 SSH 隧道。
 *
 * ## 测试边界
 *
 * - 「成功重放」用**本机真实 HTTP 服务**当监听器（随机端口、只回一小段文本），
 *   不碰任何外部网络；
 * - 拒绝路径逐个断言（https / 非回环 host / 管理面前缀 / 管理面端口 / 空值 /
 *   非法 URL）—— 这些是这条缝不能被当成 SSRF 出口的全部依据，必须钉住。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'

const sourceRoot = new URL('../vendor/channel-pack/src/', import.meta.url).href
const kernel = new URL('./lib/channel-pack-kernel.mjs', import.meta.url).href
const ts = (await import('typescript')).default
const llmKernel = 'data:text/javascript,' + encodeURIComponent(
  'export * from ' + JSON.stringify(kernel) + ';' +
  'export class LlmError extends Error { constructor(message, code, options) { super(message, code, options); this.code = code; this.status = options?.status } }',
)
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@deepseek-ai/dsh-llm') return { url: llmKernel, shortCircuit: true }
    if (specifier.startsWith('@deepseek-ai/')) return { url: kernel, shortCircuit: true }
    if (context.parentURL?.startsWith(sourceRoot) && specifier.endsWith('.js')) {
      const url = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL).href
      if (fs.existsSync(fileURLToPath(url))) return { url, shortCircuit: true }
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url.startsWith(sourceRoot) && url.endsWith('.ts')) return {
      format: 'module', shortCircuit: true,
      source: ts.transpileModule(fs.readFileSync(fileURLToPath(url), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
        fileName: fileURLToPath(url),
      }).outputText,
    }
    return next(url, context)
  },
})

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ofm-login-callback-'))
const savedEnvironment = new Map(['DSH_CHANNEL_PACK_STATE_DIR', 'DSH_HOME', 'DSH_OPENAI_GATEWAY_ENABLED', 'QODER_MACHINE_TOKEN_PATH', 'QODER_RUNTIME_INFO', 'DSH_CODEARTS_CACHE_DIR'].map(key => [key, process.env[key]]))
delete process.env.DSH_CHANNEL_PACK_STATE_DIR
process.env.DSH_HOME = scratch
process.env.DSH_CODEARTS_CACHE_DIR = scratch
process.env.DSH_OPENAI_GATEWAY_ENABLED = '0'
process.env.QODER_MACHINE_TOKEN_PATH = path.join(scratch, 'missing-machine-token.json')
process.env.QODER_RUNTIME_INFO = path.join(scratch, 'missing-runtime.exe')

const hosts = [], disposers = []
let checks = 0
const savedFetch = globalThis.fetch
let globalCalls = 0

function createHost(id) {
  const home = path.join(scratch, id), routes = [], creds = new Map(), adapters = new Map()
  fs.mkdirSync(path.join(home, 'channel-pack'), { recursive: true })
  fs.writeFileSync(path.join(home, 'channel-pack/auto-checkin.json'), JSON.stringify({ enabled: false }))
  const services = {
    profileContext: { home },
    credentials: {
      resolve: async ref => creds.get(ref), describe: async () => undefined,
      set: async (ref, value) => { creds.set(ref, { value }) }, unset: async ref => { creds.delete(ref) },
    },
    llm: {
      registerAdapter(providers, adapter) { for (const provider of providers) adapters.set(provider, adapter) },
      listProviders: () => [...adapters.keys()].map(provider => ({ id: provider })),
    },
    connection: { fetch: { register: route => { routes.push(route) } } },
  }
  const ctx = {
    ...services, logger: { info() {}, warn() {}, error() {} },
    get: name => services[name],
    provide(name, service) { services[name] = service; this[name] = service },
    effect(callback) { const cleanup = callback(); if (typeof cleanup === 'function') disposers.push(cleanup) },
    inject(names, callback) { if (names.every(name => services[name] !== undefined)) callback(this) },
    emit() {},
  }
  const host = {
    id, ctx, routes, creds,
    dispose() { for (const cleanup of disposers.splice(0).reverse()) cleanup() },
    async call(method, payload = {}) {
      const route = routes.find(row => row.path === '/api/channel-pack')
      assert.ok(route, 'real RPC endpoint registered')
      const response = await route.fetch(new Request('http://localhost/api/channel-pack', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'client-request', rpcId: 'fixture-' + id, method: 'channel-pack', payload: { method, payload } }),
      }))
      assert.equal(response.status, 200)
      return (await response.json()).result
    },
  }
  hosts.push(host)
  return host
}

const check = (name, run) => { const done = run(); checks++; console.log('ok  ' + name); return done }

/** 假监听器要在 finally 里关，故声明在 try 之外。 */
let listener
try {
  globalThis.fetch = async () => { globalCalls++; throw new Error('测试期间不允许出网') }

  // 假的「登录回调监听器」：真起在本机回环上，只吐一小段文本。
  const seen = []
  listener = http.createServer((request, response) => {
    seen.push(request.url)
    response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
    response.end('callback-ok')
  })
  await new Promise((resolve, reject) => { listener.once('error', reject); listener.listen(0, '127.0.0.1', resolve) })
  const port = listener.address().port

  const { apply } = await import('../vendor/channel-pack/src/index.ts')
  const host = createHost('callback')
  apply(host.ctx, { disableOpencode: true })
  await new Promise(resolve => setImmediate(resolve))

  await check('回环回调链接被真实重放，监听器收到 code/state', async () => {
    const result = await host.call('login.callback', {
      provider: 'qoder',
      url: `http://127.0.0.1:${port}/callback?code=fixture-code&state=fixture-state`,
    })
    assert.equal(result.ok, true, JSON.stringify(result))
    assert.equal(result.value.delivered, true, JSON.stringify(result.value))
    assert.equal(result.value.status, 200)
    assert.match(result.value.body, /callback-ok/)
    assert.deepEqual(seen, ['/callback?code=fixture-code&state=fixture-state'])
  })

  await check('localhost 与 [::1] 同样视为回环', async () => {
    const localhost = await host.call('login.callback', { url: `http://localhost:${port}/cb?code=a` })
    assert.equal(localhost.value.delivered, true, JSON.stringify(localhost.value))
    // ::1 在部分 Alpine 容器里没有监听；这里只要求「不因为 host 白名单被拒」。
    const v6 = await host.call('login.callback', { url: `http://[::1]:${port}/cb?code=a` })
    assert.equal(v6.ok, true, JSON.stringify(v6))
  })

  await check('非回环 host 一律拒绝（不能变成任意 SSRF 出口）', async () => {
    for (const url of ['http://example.com/cb?code=a', 'http://192.168.2.6:5173/cb?code=a', 'http://10.0.0.1/cb']) {
      const result = await host.call('login.callback', { url })
      assert.equal(result.ok, false, url)
      assert.equal(result.error.code, 'bad-request', url)
      assert.match(result.error.message, /127\.0\.0\.1/, url)
    }
    assert.equal(seen.length, 2, '被拒绝的链接不能让宿主发出请求')
  })

  await check('https 到回环也拒绝（贴错协议的典型形态）', async () => {
    const result = await host.call('login.callback', { url: `https://127.0.0.1:${port}/cb?code=a` })
    assert.equal(result.ok, false)
    assert.match(result.error.message, /127\.0\.0\.1/)
  })

  await check('指向管理接口的链接被拒（防把重放当跳板）', async () => {
    for (const url of ['http://127.0.0.1:18900/api/management/session', `http://127.0.0.1:18900/x?code=a`, `http://127.0.0.1:${port}/api/management/channels/rpc`]) {
      const result = await host.call('login.callback', { url })
      assert.equal(result.ok, false, url)
      assert.match(result.error.message, /管理接口/, url)
    }
  })

  await check('空值 / 非法 URL 明确报错', async () => {
    assert.match((await host.call('login.callback', {})).error.message, /缺少回调链接/)
    assert.match((await host.call('login.callback', { url: '   ' })).error.message, /缺少回调链接/)
    assert.match((await host.call('login.callback', { url: 'not a url' })).error.message, /不是合法 URL/)
  })

  await check('监听器没起来时如实回报连接失败（不吞异常）', async () => {
    const result = await host.call('login.callback', { url: 'http://127.0.0.1:9/cb?code=a' })
    assert.equal(result.ok, true, JSON.stringify(result))
    assert.equal(result.value.delivered, false, JSON.stringify(result.value))
    assert.ok(typeof result.value.error === 'string' && result.value.error.length > 0)
  })

  assert.equal(globalCalls, 0, '回调重放只走宿主直连出口，不得回落到全局 fetch')
  console.log('login-callback-rpc: ' + checks + ' checks passed (real loopback listener only)')
} finally {
  for (const host of hosts.reverse()) host.dispose()
  if (listener !== undefined) await new Promise(resolve => listener.close(resolve))
  globalThis.fetch = savedFetch
  for (const [key, value] of savedEnvironment) { if (value === undefined) delete process.env[key]; else process.env[key] = value }
  hooks.deregister()
  assert.equal(path.dirname(scratch), path.resolve(os.tmpdir()))
  fs.rmSync(scratch, { recursive: true, force: true })
}