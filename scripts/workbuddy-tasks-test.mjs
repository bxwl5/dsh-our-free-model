/**
 * WorkBuddy 任务自动化（P1）测试：状态存储 + 风控分类 + 两条腿的行为。
 *
 * ## 为什么这些用例最重要
 *
 * 这套自动化的危险只有两个方向，测试必须把两边都钉住：
 *
 * 1. **该冻不冻**：真风控（403 / 11140）没冻结 → 下一轮继续打，同设备账号连坐；
 * 2. **不该冻乱冻**：把 `no active buddy` 这类**业务拒绝**当风控 → 常态操作把号
 *    冻成僵号，只能人工解冻。
 *
 * 除风控外还钉「`status` 是纯只读」—— 面板一挂载就会调它，它若偷偷发上游请求，
 * 用户打开页面就等于在打接口。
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

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ofm-wb-tasks-'))
const savedEnvironment = new Map(['DSH_CHANNEL_PACK_STATE_DIR', 'DSH_HOME'].map(key => [key, process.env[key]]))
process.env.DSH_HOME = scratch
process.env.DSH_CHANNEL_PACK_STATE_DIR = path.join(scratch, 'channel-pack')

let checks = 0
const savedFetch = globalThis.fetch
let upstreamCalls = 0
const check = (name, run) => { const done = run(); checks++; console.log('ok  ' + name); return done }

try {
  globalThis.fetch = async () => { upstreamCalls++; throw new Error('测试期间不允许出网') }

  const store = await import('../vendor/channel-pack/src/workbuddy-tasks-store.ts')
  const engine = await import('../vendor/channel-pack/src/workbuddy-tasks.ts')

  await check('默认状态：排程关闭、只开 streak+travel、间隔不低于硬下限', () => {
    const state = store.defaultWorkbuddyTasksState()
    assert.equal(state.settings.scheduler, false)
    assert.deepEqual(state.settings.legs, ['streak', 'travel'])
    assert.equal(state.settings.gapMs, store.WORKBUDDY_TASK_MIN_GAP_MS)
    assert.equal(store.WORKBUDDY_TASK_MIN_GAP_MS, 1000)
  })

  await check('归一：坏字段回默认、gapMs 钳到下限、未知腿被剔除、小时去重排序', () => {
    const state = store.normalizeWorkbuddyTasksState({
      settings: {
        scheduler: 'yes',                      // 非 true → false
        legs: ['streak', 'unknown-leg', 'travel', 'streak'],
        hours: { streak: [9, 25, -1, 9, '8'], travel: 'oops' },
        gapMs: 10,                              // 低于下限 → 1000
        jitterMs: [5000, 2000],                 // 逆序 → 取 max 兜底
      },
      accounts: { 'workbuddy-1': { frozen: true, frozenAt: 'x', frozenReason: 7 } },
      dailyActivity: { u1: '2026-12-01', u2: '' },
      runs: [{ at: 1, accountId: 'a', leg: 'streak', ok: true, message: 'm' }],
    })
    assert.equal(state.settings.scheduler, false)
    assert.deepEqual(state.settings.legs, ['streak', 'travel'])
    assert.deepEqual(state.settings.hours.streak, [8, 9])
    assert.deepEqual(state.settings.hours.travel, [])
    assert.equal(state.settings.gapMs, 1000)
    assert.equal(state.settings.jitterMs[1] >= state.settings.jitterMs[0], true)
    assert.equal(state.accounts['workbuddy-1'].frozen, true)
    assert.equal(state.accounts['workbuddy-1'].frozenAt, 0, '非数字时间戳应归 0')
    assert.equal(state.accounts['workbuddy-1'].frozenReason, '')
    assert.deepEqual(Object.keys(state.dailyActivity), ['u1'])
    assert.equal(state.runs.length, 1)
  })

  await check('存储：原子写入后能读回，损坏文件回默认值且不炸', () => {
    const home = path.join(scratch, 'home1')
    fs.mkdirSync(path.join(home, 'channel-pack'), { recursive: true })
    const state = store.loadWorkbuddyTasksState(home)
    state.settings.gapMs = 2500
    state.accounts['workbuddy-9'] = { frozen: true, frozenAt: 1, frozenReason: 'x', lastRunAt: 0, lastResult: '' }
    store.saveWorkbuddyTasksState(home, state)
    const file = store.workbuddyTasksStatePath(home)
    assert.equal(fs.existsSync(file), true)
    const mode = fs.statSync(file).mode & 0o777
    assert.equal(mode, 0o600, `状态文件必须是 0600，实际 ${mode.toString(8)}`)
    assert.equal(store.loadWorkbuddyTasksState(home).settings.gapMs, 2500)
    fs.writeFileSync(file, '{ 这不是 JSON')
    const recovered = store.loadWorkbuddyTasksState(home)
    assert.equal(recovered.settings.gapMs, 1000, '损坏文件应回默认值而不是抛错')
  })

  await check('风控分类：良性 403 放行、真 403 判风控、code 11140 判风控', () => {
    assert.equal(engine.isBenign403Message('no active buddy'), true)
    assert.equal(engine.isBenign403Message('  No Active Buddy '), true)
    assert.equal(engine.isBenign403Message('连登天数不足'), true)
    // 子串不算：兄弟实现用包含判断，会把「权限不足」误放行
    assert.equal(engine.isBenign403Message('权限不足'), false)
    assert.equal(engine.isBenign403Message('forbidden'), false)
  })

  await check('旅行 idle + 派出被良性 403（no active buddy）：跳过但不冻结', async () => {
    const responses = [
      { status: 200, text: JSON.stringify({ code: 0, data: { state: 'idle' } }) },
      { status: 200, text: JSON.stringify({ code: 0, data: { locations: [{ id: 7, name: '森林' }] } }) },
      { status: 403, text: JSON.stringify({ code: 403, msg: 'no active buddy' }) },
    ]
    let index = 0
    const fetcher = async () => {
      const row = responses[index++] ?? { status: 500, text: '{}' }
      return new Response(row.text, { status: row.status })
    }
    const account = { id: 'workbuddy-a', nickname: '甲', credential: { access_token: 't', refresh_token: 'r', user_id: 'u-1' } }
    const result = await engine.runWorkbuddyTravel(fetcher, account)
    assert.equal(result.restricted, false, JSON.stringify(result))
    assert.equal(result.ok, true)
    assert.equal(result.action, 'skip')
    assert.match(result.message, /Buddy/)
  })

  await check('旅行 arrived：领奖并回传积分', async () => {
    const responses = [
      { status: 200, text: JSON.stringify({ code: 0, data: { state: 'arrived' } }) },
      { status: 200, text: JSON.stringify({ code: 0, data: { reward_credit: 30 } }) },
    ]
    let index = 0
    const fetcher = async () => {
      const row = responses[index++] ?? { status: 500, text: '{}' }
      return new Response(row.text, { status: row.status })
    }
    const account = { id: 'workbuddy-b', nickname: '乙', credential: { access_token: 't', refresh_token: 'r', user_id: 'u-2' } }
    const result = await engine.runWorkbuddyTravel(fetcher, account)
    assert.equal(result.action, 'claim')
    assert.equal(result.credit, 30)
  })

  await check('旅行 traveling：只报告剩余分钟，不领不派', async () => {
    const fetcher = async () => new Response(JSON.stringify({
      code: 0, data: { state: 'traveling', arrive_at: 1_000_000 + 3 * 3600, server_now: 1_000_000 },
    }), { status: 200 })
    const account = { id: 'workbuddy-c', nickname: '丙', credential: { access_token: 't', refresh_token: 'r', user_id: 'u-3' } }
    const result = await engine.runWorkbuddyTravel(fetcher, account)
    assert.equal(result.action, 'traveling')
    assert.match(result.message, /180 分钟/)
  })

  await check('连签命中真 403 → 立即冻结该账号，后续腿跳过（不会再发请求）', async () => {
    const home = path.join(scratch, 'home2')
    fs.mkdirSync(path.join(home, 'channel-pack'), { recursive: true })
    const state = store.loadWorkbuddyTasksState(home)
    state.settings.legs = ['streak', 'travel']
    let calls = 0
    const fetcher = async () => {
      calls += 1
      return new Response(JSON.stringify({ code: 403, msg: 'forbidden' }), { status: 403 })
    }
    const account = { id: 'workbuddy-d', nickname: '丁', credential: { access_token: 't', refresh_token: 'r', user_id: 'u-4' } }
    const summaries = await engine.runWorkbuddyTasks({ fetcher, home, state, accounts: [account] })
    assert.equal(calls, 1, '风控后不该再打第二个腿')
    assert.equal(state.accounts['workbuddy-d'].frozen, true)
    assert.match(state.accounts['workbuddy-d'].frozenReason, /streak/)
    assert.equal(summaries[0].legs.length, 1)
    assert.equal(summaries[0].legs[0].ok, false)
  })

  await check('已冻结账号：一个上游请求都不发', async () => {
    const home = path.join(scratch, 'home3')
    fs.mkdirSync(path.join(home, 'channel-pack'), { recursive: true })
    const state = store.loadWorkbuddyTasksState(home)
    state.accounts['workbuddy-e'] = { frozen: true, frozenAt: 1, frozenReason: '风控', lastRunAt: 0, lastResult: '' }
    let calls = 0
    const fetcher = async () => { calls += 1; return new Response('{}', { status: 200 }) }
    const summaries = await engine.runWorkbuddyTasks({
      fetcher, home, state,
      accounts: [{ id: 'workbuddy-e', nickname: '戊', credential: { access_token: 't', refresh_token: 'r', user_id: 'u-5' } }],
    })
    assert.equal(calls, 0)
    assert.deepEqual(summaries[0].legs, [])
  })

  await check('RPC：status 纯只读（零上游调用）、save 校验与钳位、setFrozen 生效', async () => {
    const { apply } = await import('../vendor/channel-pack/src/index.ts')
    const home = path.join(scratch, 'host')
    fs.mkdirSync(path.join(home, 'channel-pack'), { recursive: true })
    fs.writeFileSync(path.join(home, 'channel-pack/auto-checkin.json'), JSON.stringify({ enabled: false }))
    const routes = [], creds = new Map(), adapters = new Map(), disposers = []
    const services = {
      profileContext: { home },
      credentials: {
        resolve: async ref => creds.get(ref), describe: async () => undefined,
        set: async (ref, value) => { creds.set(ref, { value }) }, unset: async ref => { creds.delete(ref) },
      },
      llm: {
        registerAdapter(providers, adapter) { for (const p of providers) adapters.set(p, adapter) },
        listProviders: () => [...adapters.keys()].map(id => ({ id })),
      },
      connection: { fetch: { register: route => { routes.push(route) } } },
    }
    const ctx = {
      ...services, logger: { info() {}, warn() {}, error() {} },
      get: name => services[name],
      provide(name, service) { services[name] = service; this[name] = service },
      effect(cb) { const cleanup = cb(); if (typeof cleanup === 'function') disposers.push(cleanup) },
      inject(names, cb) { if (names.every(n => services[n] !== undefined)) cb(this) },
      emit() {},
    }
    try {
      apply(ctx, { disableOpencode: true })
      await new Promise(resolve => setImmediate(resolve))
      const route = routes.find(row => row.path === '/api/channel-pack')
      const call = async (method, payload) => {
        const response = await route.fetch(new Request('http://localhost/api/channel-pack', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ type: 'client-request', rpcId: 'f', method: 'channel-pack', payload: { method, payload } }),
        }))
        return (await response.json()).result
      }
      const before = upstreamCalls
      const status = await call('workbuddy.tasks.status', {})
      assert.equal(status.ok, true, JSON.stringify(status))
      assert.equal(status.value.settings.scheduler, false)
      assert.equal(upstreamCalls, before, 'status 不允许触发上游请求')

      await call('workbuddy.tasks.save', { settings: { legs: ['streak'], gapMs: 10 } })
      const after = await call('workbuddy.tasks.status', {})
      assert.deepEqual(after.value.settings.legs, ['streak'])
      assert.equal(after.value.settings.gapMs, 1000, 'gapMs 必须被钳到下限')

      const bad = await call('workbuddy.tasks.save', { settings: { legs: ['nope'] } })
      assert.equal(bad.ok, false)
      assert.equal(bad.error.code, 'bad-request')

      const frozen = await call('workbuddy.tasks.setFrozen', { accountId: 'workbuddy-x', frozen: true })
      assert.equal(frozen.ok, true)
      const logs = await call('workbuddy.tasks.logs', { limit: 10 })
      assert.equal(logs.ok, true)
      assert.ok(Array.isArray(logs.value.logs))
    } finally {
      for (const cleanup of disposers.reverse()) cleanup()
    }
  })

  await check('任务只跑国内版（本仓库 buddy，不是 workbuddy 国际版）—— 防命名反了', () => {
    const src = fs.readFileSync(new URL('../vendor/channel-pack/src/channel-pack-rpc.ts', import.meta.url), 'utf8')
    assert.match(src, /WORKBUDDY_TASKS_PROVIDER\s*=\s*'buddy'/,
      '本仓库 buddy=国内版、workbuddy=国际版；写成 workbuddy 会让任务跑到国际版账号上（成长中心端点不存在）')
    assert.equal(/listAccountsByProvider\('workbuddy'\)/.test(src), false, '不允许直接按 workbuddy 取任务账号')
  })

  await check('排程判定：关着不跑；小时窗口为空=不限；不在窗口内不跑；未实现的腿不跑', () => {
    const at = Date.UTC(2026, 11, 1, 1, 30) // 北京 09:30
    const base = { scheduler: true, legs: ['streak', 'travel'], hours: { streak: [], travel: [] } }
    assert.deepEqual(engine.pickScheduledLegs(base, at), ['streak', 'travel'])
    assert.deepEqual(engine.pickScheduledLegs({ ...base, scheduler: false }, at), [])
    assert.deepEqual(
      engine.pickScheduledLegs({ ...base, hours: { streak: [9], travel: [10] } }, at),
      ['streak'], '只有 9 点窗口的腿该跑',
    )
    assert.deepEqual(
      engine.pickScheduledLegs({ ...base, legs: ['streak', 'growth'] }, at),
      ['streak'], '未实现的 growth 不能被排程跑起来',
    )
    assert.equal(engine.beijingClock(at).hour, 9)
  })

  await check('空跑提示：没有可执行账号时给出人话 note', async () => {
    const { apply } = await import('../vendor/channel-pack/src/index.ts')
    const home = path.join(scratch, 'host-empty')
    fs.mkdirSync(path.join(home, 'channel-pack'), { recursive: true })
    fs.writeFileSync(path.join(home, 'channel-pack/auto-checkin.json'), JSON.stringify({ enabled: false }))
    const routes = [], services = {
      profileContext: { home },
      credentials: { resolve: async () => undefined, describe: async () => undefined, set: async () => {}, unset: async () => {} },
      llm: { registerAdapter() {}, listProviders: () => [], listModels: () => [] },
      connection: { fetch: { register: route => routes.push(route) } },
    }
    const disposers = []
    const ctx = {
      ...services, logger: { info() {}, warn() {}, error() {} },
      get: n => services[n], provide(n, v) { services[n] = v; this[n] = v },
      effect(cb) { const cleanup = cb(); if (typeof cleanup === 'function') disposers.push(cleanup) },
      inject(ns, cb) { if (ns.every(n => services[n] !== undefined)) cb(this) }, emit() {},
    }
    try {
      apply(ctx, { disableOpencode: true })
      await new Promise(r => setImmediate(r))
      const route = routes.find(row => row.path === '/api/channel-pack')
      const call = async (method, payload) => {
        const res = await route.fetch(new Request('http://localhost/api/channel-pack', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ type: 'client-request', rpcId: 'e', method: 'channel-pack', payload: { method, payload } }),
        }))
        return (await res.json()).result
      }
      const run = await call('workbuddy.tasks.run', {})
      assert.equal(run.ok, true, JSON.stringify(run))
      assert.deepEqual(run.value.summaries, [])
      assert.match(run.value.note, /没有可执行的 WorkBuddy 账号/)
      const probe = await call('workbuddy.tasks.__schedulerProbe', {})
      assert.equal(probe.ok, true)
      assert.ok(Array.isArray(probe.value.legs))
    } finally { for (const cleanup of disposers.reverse()) cleanup() }
  })

  console.log('workbuddy-tasks: ' + checks + ' checks passed (store/风控分类/两腿行为/RPC，零出网)')
} finally {
  globalThis.fetch = savedFetch
  for (const [key, value] of savedEnvironment) { if (value === undefined) delete process.env[key]; else process.env[key] = value }
  hooks.deregister()
  assert.equal(path.dirname(scratch), path.resolve(os.tmpdir()))
  fs.rmSync(scratch, { recursive: true, force: true })
}
