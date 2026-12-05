/**
 * 千问办公（qwenwork）渠道的配置与协议测试（**零出网**）。
 *
 * ## 这个渠道最容易错在哪
 *
 * 它与 Qoder 共用同一套设备码协议实现，差异全在配置里 —— 于是「配错一个值」
 * 不会报类型错，只会在真实登录/请求时表现为「像非官方客户端」：
 *
 * - `cosyVersion` 写成 Qoder 的 1.1.69（应为 **1.1.59**）→ 鉴权通过但业务接口报错；
 * - 域名写成 qoder.sh / qoder.com.cn → DNS 通、接口 404；
 * - 缺 `X-QwenWork-*` 头 → 续期/账户上下文被当成非客户端调用；
 * - 昵称路径写成 `/api/v1/userinfo`（千问办公没有这个端点）→ 账号卡永远只有 id。
 *
 * 故这里把「配置值本身」和「解析口径」都钉死，不需要真实账号。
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

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ofm-qwenwork-'))
const savedEnvironment = new Map(['DSH_CHANNEL_PACK_STATE_DIR', 'DSH_HOME', 'DSH_OPENAI_GATEWAY_ENABLED', 'QODER_MACHINE_TOKEN_PATH', 'QODER_RUNTIME_INFO'].map(key => [key, process.env[key]]))
delete process.env.DSH_CHANNEL_PACK_STATE_DIR
process.env.DSH_HOME = scratch
process.env.DSH_OPENAI_GATEWAY_ENABLED = '0'
process.env.QODER_MACHINE_TOKEN_PATH = path.join(scratch, 'missing-machine-token.json')
process.env.QODER_RUNTIME_INFO = path.join(scratch, 'missing-runtime.exe')

let checks = 0
const savedFetch = globalThis.fetch
let globalCalls = 0
const check = (name, run) => { const done = run(); checks++; console.log('ok  ' + name); return done }

try {
  const fetchCalls = []
  globalThis.fetch = async (input, init) => {
    fetchCalls.push({ url: String(input), stack: new Error('caller').stack.split('\n').slice(1, 4).join(' | ') })
    throw new Error('测试期间不允许出网')
  }

  const products = await import('../vendor/channel-pack/src/qoder-product.ts')
  const cosy = await import('../vendor/channel-pack/src/qoder-cosy.ts')
  const qoder = await import('../vendor/channel-pack/src/qoder.ts')

  await check('千问办公已注册进 Qoder 同族产品表，且 id 不与他人冲突', () => {
    const ids = products.ALL_QODER_PRODUCTS.map(p => p.id)
    assert.ok(ids.includes('qwenwork'), JSON.stringify(ids))
    assert.equal(new Set(ids).size, ids.length, '产品 id 必须唯一：' + JSON.stringify(ids))
    assert.equal(products.qoderProductById('qwenwork')?.displayName, '千问办公')
  })

  await check('域名三处同 host：gateway.qwenwork.cn', () => {
    const product = products.QWENWORK
    for (const key of ['authBase', 'openApiBase', 'catalogBase', 'inferBase', 'encryptedInferBase']) {
      assert.equal(product[key], 'https://gateway.qwenwork.cn', `${key} 应为千问办公网关`)
    }
  })

  await check('cosy 版本是千问办公自己的 1.1.59（不是 Qoder 的 1.1.69）', () => {
    assert.equal(products.QWENWORK.cosyVersion, '1.1.59')
    assert.equal(cosy.QODER_COSY_VERSION, '1.1.69')
    assert.notEqual(products.QWENWORK.cosyVersion, cosy.QODER_COSY_VERSION)
  })

  await check('设备码 URL 与轮询 URL 落在千问办公网关并带对 client_id', () => {
    const session = qoder.createQoderDeviceSession('fixture-machine')
    const authUrl = new URL(qoder.buildQoderAuthUrl(session, products.QWENWORK))
    assert.equal(authUrl.host, 'gateway.qwenwork.cn')
    assert.equal(authUrl.pathname, '/device/selectAccounts')
    assert.equal(authUrl.searchParams.get('client_id'), 'e883ade2-e6e3-4d6d-adf7-f92ceff5fdcb')
    const pollUrl = new URL(qoder.buildQoderPollUrl(session, products.QWENWORK))
    assert.equal(pollUrl.host, 'gateway.qwenwork.cn')
    assert.equal(pollUrl.pathname, '/api/v1/deviceToken/poll')
    // 千问办公必须带自定义 scheme 的 redirect_uri（漏了授权页不回跳，用户实测过）
    assert.equal(authUrl.searchParams.get('redirect_uri'), 'qwenwork-cn://')
    // Qoder 两站**不能**带（magpie 同款：它们的授权页不接受）
    const qoderUrl = new URL(qoder.buildQoderAuthUrl(session, products.QODER))
    assert.equal(qoderUrl.searchParams.get('redirect_uri'), null)
  })

  await check('cosy 头按产品取版本：千问办公 1.1.59 / Qoder 1.1.69', () => {
    const identity = { userId: 'u1', authToken: 't1', name: 'n', email: '', machineId: 'm1' }
    const qw = cosy.buildCosyHeaders(undefined, 'https://gateway.qwenwork.cn/algo/api/v2/model/list', identity, 1_700_000_000_000, { cosyVersion: products.QWENWORK.cosyVersion })
    assert.equal(qw['Cosy-Version'], '1.1.59')
    // payload 是 base64 的 JSON，解出来必须也是 1.1.59（只改头不改 payload 的漏改会在这里暴露）
    const payload = JSON.parse(Buffer.from(qw.Authorization.split('.')[1], 'base64').toString('utf8'))
    assert.equal(payload.cosyVersion, '1.1.59')
    const qd = cosy.buildCosyHeaders(undefined, 'https://api3.qoder.sh/algo/api/v2/model/list', identity, 1_700_000_000_000)
    assert.equal(qd['Cosy-Version'], '1.1.69', '不传覆盖时必须仍是 Qoder 的值（回归保护）')
  })

  await check('QwenWork 客户端指纹头齐备（UA qoderwork/1.2.1 + X-QwenWork-*）', () => {
    const headers = cosy.qwenworkClientHeaders()
    assert.equal(headers['User-Agent'], 'qoderwork/1.2.1')
    for (const key of ['X-QwenWork-Version', 'X-QwenWork-Release-Version', 'X-QwenWork-Build', 'X-QwenWork-Platform', 'X-QwenWork-Arch', 'X-QwenWork-Channel', 'X-Request-Id']) {
      assert.ok(typeof headers[key] === 'string' && headers[key] !== '', `缺少头 ${key}`)
    }
  })

  await check('昵称解析兼容 {data:{user:{name}}} 与顶层 {name}（千问办公没有 userinfo 端点）', async () => {
    const product = products.QWENWORK
    assert.equal(product.userInfoPath, '/api/v1/adapter/user/account-context?include=user,plan,quota')
    const nested = async () => new Response(JSON.stringify({ data: { user: { name: ' 甲  ' } } }), { status: 200 })
    const flat = async () => new Response(JSON.stringify({ name: '乙' }), { status: 200 })
    const credential = { security_oauth_token: 't', access_token: 't', machine_id: 'm' }
    assert.equal(await qoder.fetchQoderUserNickname(credential, product, nested), '甲')
    assert.equal(await qoder.fetchQoderUserNickname(credential, product, flat), '乙')
  })

  await check('兜底模型表就是上游 3 个（标准/高级/Qwen3.8-Max）', () => {
    const fallback = products.QWENWORK.fallbackModels ?? []
    assert.deepEqual(fallback.map(m => m.id), ['flash', 'pro', 'qwen3.8-max-preview'])
    assert.equal(fallback[0].name, '标准')
    assert.equal(fallback[2].name, 'Qwen3.8-Max')
    for (const row of fallback) assert.equal(row.contextWindow, 131_072)
  })

  await check('没有签到能力（上游没有该端点，面板不该出现签到按钮）', () => {
    assert.equal(products.QWENWORK.checkinEnabled, false)
    assert.equal(products.QWENWORK.walletsPath, '/api/v1/adapter/user/wallets')
  })

  await check('目录 503 归为「上游暂不可用」：留下非致命说明，且不清空旧目录', () => {
    const src = fs.readFileSync(new URL('../vendor/channel-pack/src/qoder-adapter.ts', import.meta.url), 'utf8')
    // ① 503 必须被单独分类（否则界面把上游抖动渲染成「获取失败」）
    assert.match(src, /response\.status === 503\s*\n\s*\? '上游目录服务暂不可用/, '503 需要独立分类与文案')
    // ② 失败分支必须**保留**缓存：不能写空、不能删快照
    assert.equal(/if \(!response\.ok\)[\s\S]{0,600}?writeModelCatalogClosingNew/.test(src), false,
      '失败分支不允许写目录（那会把旧快照冲掉）')
    // ③ 首次就撞 503（无缓存）时用产品兜底表，而不是让界面 0 个模型
    assert.match(src, /fallbackModels\.length > 0\) \{\s*\n\s*this\.remoteModels = \[\.\.\.this\.product\.fallbackModels\]/, '无缓存时应有兜底')
    // ④ 成功一次要清掉旧说明，免得界面一直挂着「暂不可用」
    assert.match(src, /this\.catalogNote = ''/, '成功后必须清空说明')
    // ⑤ RPC 必须把说明透传给前端
    const rpc = fs.readFileSync(new URL('../vendor/channel-pack/src/channel-pack-rpc.ts', import.meta.url), 'utf8')
    assert.match(rpc, /catalogNote\?: string/, 'model.refresh 需要透传 note')
  })

  await check('account.create 对 qwenwork 返回设备码 loginUrl（零出网）', async () => {
    const { apply } = await import('../vendor/channel-pack/src/index.ts')
    const home = path.join(scratch, 'host')
    fs.mkdirSync(path.join(home, 'channel-pack'), { recursive: true })
    fs.writeFileSync(path.join(home, 'channel-pack/auto-checkin.json'), JSON.stringify({ enabled: false }))
    const routes = [], creds = new Map(), adapters = new Map()
    const services = {
      profileContext: { home },
      credentials: {
        resolve: async ref => creds.get(ref), describe: async () => undefined,
        set: async (ref, value) => { creds.set(ref, { value }) }, unset: async ref => { creds.delete(ref) },
      },
      llm: {
        registerAdapter(providers, adapter) { for (const p of providers) adapters.set(p, adapter) },
        listProviders: () => [...adapters.keys()].map(id => ({ id })),
        // `model.list` 会先问宿主 listModels；这里返回空，让它走 modelAdapters 的兜底目录
        listModels: () => [],
      },
      connection: { fetch: { register: route => { routes.push(route) } } },
    }
    const ctx = {
      ...services, logger: { info() {}, warn() {}, error() {} },
      get: name => services[name],
      provide(name, service) { services[name] = service; this[name] = service },
      effect(callback) { const cleanup = callback(); if (typeof cleanup === 'function') disposers.push(cleanup) },
      inject(names, callback) { if (names.every(n => services[n] !== undefined)) callback(this) },
      emit() {},
    }
    const disposers = []
    try {
      apply(ctx, { disableOpencode: true })
      await new Promise(resolve => setImmediate(resolve))
      const route = routes.find(row => row.path === '/api/channel-pack')
      assert.ok(route, '真实 RPC 端点已注册')
      const response = await route.fetch(new Request('http://localhost/api/channel-pack', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'client-request', rpcId: 'fixture', method: 'channel-pack', payload: { method: 'account.create', payload: { provider: 'qwenwork' } } }),
      }))
      const result = (await response.json()).result
      assert.equal(result.ok, true, JSON.stringify(result))
      const loginUrl = new URL(result.value.loginUrl)
      assert.equal(loginUrl.host, 'gateway.qwenwork.cn')
      assert.equal(loginUrl.pathname, '/device/selectAccounts')
      assert.deepEqual(adapters.has('qwenwork'), true, '适配器已按 provider 注册')
    } finally {
      for (const cleanup of disposers.reverse()) cleanup()
    }
  })

  // `account.create` 会**在后台起真实登录流程**（这是设计如此：先返回 loginUrl，
  // 后台轮询等授权）。所以这里允许出现 `deviceToken/poll`，但**只允许它** ——
  // 任何其它端点（模型列表、账户上下文、续期…）都不该在创建阶段被调用。
  const allowed = /^https:\/\/gateway\.qwenwork\.cn\/api\/v1\/deviceToken\/poll\?/
  const unexpected = fetchCalls.filter(call => !allowed.test(call.url))
  assert.deepEqual(unexpected.map(c => c.url), [], '创建阶段只允许设备码轮询，不允许其它上游调用')
  console.log('   （创建阶段后台轮询 ' + fetchCalls.length + ' 次，均为 deviceToken/poll）')
  console.log('qwenwork-channel: ' + checks + ' checks passed (配置/协议/解析；真实上游调用仅限登录轮询)')
} finally {
  globalThis.fetch = savedFetch
  for (const [key, value] of savedEnvironment) { if (value === undefined) delete process.env[key]; else process.env[key] = value }
  hooks.deregister()
  assert.equal(path.dirname(scratch), path.resolve(os.tmpdir()))
  fs.rmSync(scratch, { recursive: true, force: true })
}

/**
 * ⚠️ 显式退出必须放在 `try/finally` **之外**（2026-12-06 审查 P1）。
 *
 * `account.create` 起的后台登录流程带着 5 分钟轮询定时器（未 unref），不显式
 * 退出测试进程会白等几分钟 —— CI 里看起来像挂死。但它原先写在 `try` 块**内部**，
 * 于是 `finally` 里的 `fs.rmSync(scratch)` 与 `hooks.deregister()` **永远不执行**：
 * 每跑一次就泄漏一个 `/tmp/ofm-qwenwork-*`（实测跑 20 次后残留 20 个目录）。
 * 现在清理先跑完，再退出；断言失败时照旧抛栈、不掩盖。
 */
process.exit(0)
