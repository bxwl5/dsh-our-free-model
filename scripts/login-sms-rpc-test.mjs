/**
 * `login.sms.send` / `login.sms.verify` 的 RPC 层测试（**不发短信、不出网**）。
 *
 * ## 为什么需要这个测试
 *
 * 短信登录流程的对象本来只由两条**浏览器侧 HTTP 路由**驱动
 *（`/api/channel-pack/login/loomy/send|verify`）。跨进程客户端（Docker 管理
 * 接口、聊天机器人）拿得到 `account.create` 返回的 `flowId`，却没有任何能发码
 * 的入口 —— 两个 RPC 方法补的就是这条缝。缝的位置很窄，出错形态却很安静：
 * `case` 拼错或方法名不匹配，客户端收到的就是「未知方法」，看起来像没实现。
 *
 * ## 覆盖策略
 *
 * 真正调用 `sendCode` 会**发一条短信**（真实副作用 + 花钱），所以这里不碰上游：
 *
 * 1. 用真实 `account.create` 建出真实流程，拿到真实 `flowId`；
 * 2. 用**非法手机号 / 未发码就提交验证码**触发 flow 内部的**纯校验分支**
 *    —— 这些分支在发请求之前就返回，能证明「RPC → flow」这条线真的接通了，
 *    同时一个字节都没有发出去；
 * 3. 参数/寻址类拒绝路径（provider 不支持、flowId 缺失、flowId 未知、空载荷）
 *    逐个断言错误码。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'

const sourceRoot = new URL('../vendor/channel-pack/src/', import.meta.url).href
const kernel = new URL('./lib/channel-pack-kernel.mjs', import.meta.url).href
const ts = (await import('typescript')).default
const llmKernel = 'data:text/javascript,' + encodeURIComponent(
  'export * from ' + JSON.stringify(kernel) + ';' +
  'export class LlmError extends Error { constructor(message, code, options) { super(message, options); this.code = code; this.status = options?.status } }',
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

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ofm-login-sms-rpc-'))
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

/** 最小可用的宿主上下文：只提供 `apply()` 真正会碰到的服务。 */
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

try {
  // 任何走到上游的尝试都算缺陷：短信登录的三个用例必须**一个请求都不发**。
  globalThis.fetch = async () => { globalCalls++; throw new Error('测试期间不允许出网') }
  const { apply } = await import('../vendor/channel-pack/src/index.ts')
  const host = createHost('sms')
  apply(host.ctx, { disableOpencode: true })
  await new Promise(resolve => setImmediate(resolve))

  const created = await check('account.create 为 loomy 返回短信形态与 flowId', async () => {
    const result = await host.call('account.create', { provider: 'loomy' })
    assert.equal(result.ok, true, JSON.stringify(result))
    assert.equal(result.value.loginKind, 'loomy-sms', JSON.stringify(result.value))
    assert.match(result.value.flowId, /^[0-9a-zA-Z_-]+$/)
    return result.value
  })

  await check('login.sms.send 拒绝不支持的 provider', async () => {
    const result = await host.call('login.sms.send', { provider: 'codearts', flowId: created.flowId, phone: '13800138000' })
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'bad-request')
    assert.match(result.error.message, /不支持短信登录/)
  })

  await check('login.sms.send 缺 flowId 时明确要求先发起登录', async () => {
    const result = await host.call('login.sms.send', { provider: 'loomy', phone: '13800138000' })
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'bad-request')
    assert.match(result.error.message, /flowId/)
  })

  await check('未知 flowId 不静默新建流程，而是报 flow-not-found', async () => {
    const result = await host.call('login.sms.send', { provider: 'loomy', flowId: 'loomy-not-a-real-flow', phone: '13800138000' })
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'flow-not-found')
    assert.match(result.error.message, /重新发起登录/)
  })

  await check('真实 flowId 打通 RPC→flow：非法手机号由 flow 自己拒绝（不发请求）', async () => {
    const result = await host.call('login.sms.send', { provider: 'loomy', flowId: created.flowId, phone: '12345' })
    // 信封是成功（RPC 送到了），业务结论在 value 里 —— 与浏览器路由同一形状。
    assert.equal(result.ok, true, JSON.stringify(result))
    assert.equal(result.value.ok, false, JSON.stringify(result.value))
    assert.match(result.value.message, /11 位手机号/)
  })

  await check('空手机号在 RPC 层就挡掉，不惊动 flow', async () => {
    const result = await host.call('login.sms.send', { provider: 'loomy', flowId: created.flowId, phone: '   ' })
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'bad-request')
    assert.match(result.error.message, /手机号/)
  })

  await check('login.sms.verify 未发码时由 flow 提示先获取验证码（不发请求）', async () => {
    const result = await host.call('login.sms.verify', { provider: 'loomy', flowId: created.flowId, code: '123456' })
    assert.equal(result.ok, true, JSON.stringify(result))
    assert.equal(result.value.ok, false, JSON.stringify(result.value))
    assert.match(result.value.message, /请先获取手机验证码/)
  })

  await check('login.sms.verify 缺验证码时报 bad-request', async () => {
    const result = await host.call('login.sms.verify', { provider: 'loomy', flowId: created.flowId })
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'bad-request')
    assert.match(result.error.message, /验证码/)
  })

  await check('autoclaw 同一条链路可用（形态一致，无需分派两套）', async () => {
    const flow = await host.call('account.create', { provider: 'autoclaw' })
    assert.equal(flow.ok, true, JSON.stringify(flow))
    assert.equal(flow.value.loginKind, 'autoclaw-sms', JSON.stringify(flow.value))
    const bad = await host.call('login.sms.send', { provider: 'autoclaw', flowId: flow.value.flowId, phone: '12345' })
    assert.equal(bad.ok, true, JSON.stringify(bad))
    assert.equal(bad.value.ok, false, JSON.stringify(bad.value))
  })

  assert.equal(globalCalls, 0, '短信登录测试期间不允许任何出网请求')
  console.log('login-sms-rpc: ' + checks + ' checks passed (real apply/RPC, no network, no SMS)')
} finally {
  for (const host of hosts.reverse()) host.dispose()
  globalThis.fetch = savedFetch
  for (const [key, value] of savedEnvironment) { if (value === undefined) delete process.env[key]; else process.env[key] = value }
  hooks.deregister()
  assert.equal(path.dirname(scratch), path.resolve(os.tmpdir()))
  fs.rmSync(scratch, { recursive: true, force: true })
}