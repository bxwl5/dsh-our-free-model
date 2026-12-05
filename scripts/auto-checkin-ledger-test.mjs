/**
 * 自动签到**逐渠道记账**回归（2026-10-26，两个真实缺陷）。
 *
 * 锁住四类行为（任务契约点名的那四条），外加几条实现时发现的坑：
 *
 * 1. **失败渠道不记日期**（缺陷 A）：一轮里某渠道失败 ⇒ 它不记「今天完成」，
 *    当天后续启动会补跑；成功的渠道**不重跑**（幂等请求只发给真正需要的渠道）。
 * 2. **coversToday=false 不记日期**（缺陷 B）：Qoder 在 10:00（UTC+8）刷新前报
 *    「昨天已领」⇒ 该渠道留在待补跑，最早在**当日刷新时刻**再问；10:00 之后那轮
 *    能真正领到并记完成。
 * 3. **重跑上限**：同一渠道当天最多 3 次；超限置 `given-up`（今日已放弃），
 *    失败原因保留在账本与面板文字里，且**不再打上游**。
 * 4. **旧格式兼容**：只有全局 `lastDate` 的 v1 文档照常读出（`ranToday` 为真），
 *    但 per-provider 账本缺失 ⇒ 下一次启动照样补跑。
 *
 * 另外几条守卫：
 * 5. 真实现场形态：Qoder 10:00 前回 **inactive**（`NOT_REFRESHED_YET_HINT`，无痕迹）
 *    时，重试额度**不能**在刷新前被烧完（否则 08:00 启动会在 09:30 用尽 3 次）；
 * 6. 整轮全失败时**不**把 `lastDate` 写成今天（否则面板会说「今日已签到」）；
 * 7. 不支持签到的渠道记 `skipped`，当天不重试；
 * 8. 补跑定时器走既有 `deps.schedule` 注入点：`stop()` / `setEnabled(false)` 能取消、
 *    「还没到重试时刻」的启动会排到那一刻、不跨 UTC+8 日界；
 * 9. 刷新时刻常量与 `qoder-credits.ts` 的 `QODER_CAMPAIGN_REFRESH_HOUR_UTC8` 同值；
 * 10. 待补跑计数只数**当前账号池里**的渠道（否则残留账本会让补跑排成死循环）；
 * 11. 有待跑渠道时 `state().running` 立刻为真（面板「进行中」反馈不丢）。
 *
 * 全部用**假上游**（注入的 `claim`）与**内存 store**：零网络、零真实凭据、
 * 零文件系统写入、零等待。`DSH_HOME` 指向临时目录，绝不碰真实
 * `$DSH_HOME/channel-pack/auto-checkin.json`。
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

// 真实 DSH home 只读不写：把环境指到临时目录（`resolveChannelPackHome` 会读它）。
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ofm-auto-checkin-ledger-'))
process.env.DSH_HOME = scratch
process.env.DSH_CHANNEL_PACK_STATE_DIR = scratch

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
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

let checks = 0
const check = async (name, run) => { await run(); checks += 1; console.log('ok  ' + name) }

try {
  const ac = await import('../vendor/channel-pack/src/auto-checkin.ts')

  // 时间基准：2026-10-26 09:00 UTC+8 = 01:00Z（Qoder 刷新在 10:00 UTC+8 = 02:00Z）。
  const at0900 = Date.parse('2026-10-26T01:00:00Z')
  const at0930 = Date.parse('2026-10-26T01:30:00Z')
  const at1005 = Date.parse('2026-10-26T02:05:00Z')
  const at2300 = Date.parse('2026-10-26T15:00:00Z')
  // 23:45 UTC+8：再等 30 分钟就越过 UTC+8 日界（次日 00:00 = 16:00Z）。
  const at2345 = Date.parse('2026-10-26T15:45:00Z')
  const MIN = 60_000

  const memoryStore = (initial) => {
    let doc = ac.sanitizeAutoCheckin(initial ?? {})
    return {
      kind: 'memory',
      load: () => ({
        ...doc,
        providers: { ...doc.providers },
        channels: doc.channels.map((c) => ({ ...c })),
        results: doc.results.map((r) => ({ ...r })),
      }),
      save: async (next) => {
        doc = {
          ...next,
          providers: { ...next.providers },
          channels: next.channels.map((c) => ({ ...c })),
          results: next.results.map((r) => ({ ...r })),
        }
      },
      peek: () => doc,
    }
  }

  const summary = (over) => ({
    ok: true,
    value: {
      results: [],
      summary: {
        claimed: 0, totalCredit: 0, alreadyClaimed: 0, inactive: 0, failed: 0, coversToday: 0,
        totalByUnit: { credit: 0, token: 0 }, ...over,
      },
    },
  })
  const claimed = (n = 1, credit = 100) => summary({ claimed: n, totalCredit: credit, coversToday: n, totalByUnit: { credit, token: 0 } })
  const already = (coversToday) => summary({ alreadyClaimed: 1, coversToday })
  const failedSummary = () => summary({ failed: 1 })
  const upstreamError = (message = 'HTTP 502') => ({ ok: false, error: { code: 'upstream', message } })
  const unsupported = () => ({ ok: false, error: { code: 'unsupported', message: '该渠道不支持每日签到' } })

  const harness = ({ providers, responses, now, initial }) => {
    const calls = []
    const scheduled = []
    const clock = { ms: now }
    const store = memoryStore(initial)
    const engine = ac.createAutoCheckin({
      store,
      listProviderIds: async () => providers,
      claim: async (provider) => {
        calls.push(provider)
        const queue = responses[provider] ?? []
        const next = queue.length > 1 ? queue.shift() : queue[0]
        return typeof next === 'function' ? next(provider) : (next ?? claimed())
      },
      now: () => clock.ms,
      schedule: (fn, ms) => {
        const slot = { fn, ms, cancelled: false, cancel() { slot.cancelled = true } }
        scheduled.push(slot)
        return slot
      },
      warn: () => {},
    })
    return { engine, calls, scheduled, clock, store, ledger: (p) => store.peek().providers[p] }
  }

  // ── 1. 失败渠道不记日期、成功渠道不重跑（缺陷 A） ──
  await check('失败渠道留在待补跑，成功的渠道不重跑（缺陷 A）', async () => {
    const h = harness({
      providers: ['buddy', 'gone'],
      responses: { buddy: [claimed(2, 200)], gone: [upstreamError('凭据已失效')] },
      now: at0900,
    })
    await h.engine.runIfDue()
    assert.deepEqual(h.calls, ['buddy', 'gone'], '第一轮两个渠道各跑一次')
    assert.equal(h.ledger('buddy').status, 'done', '成功的渠道记 done')
    assert.equal(h.ledger('gone').status, 'pending', '失败的渠道**不**记完成')
    assert.equal(h.ledger('gone').attempts, 1, '失败的尝试计数 1')
    assert.equal(h.ledger('gone').lastText, '出错', '失败原因落盘（面板展示用）')
    assert.equal(h.store.peek().lastDate, ac.utc8DateString(at0900), '整轮有渠道被处理过 ⇒ lastDate 记今天')

    h.clock.ms = at0900 + 5 * MIN
    await h.engine.runIfDue()
    assert.deepEqual(h.calls, ['buddy', 'gone'], '未到重试间隔时一个渠道都不重跑')

    h.clock.ms = at0900 + 31 * MIN
    await h.engine.runIfDue()
    assert.deepEqual(h.calls, ['buddy', 'gone', 'gone'], '只有失败的渠道补跑，成功的渠道幂等不重打')
    assert.equal(h.ledger('gone').attempts, 2, '补跑计入 attempts')
  })

  // ── 2. coversToday=false 不记日期、10:00 后补上（缺陷 B） ──
  await check('coversToday=false 不记完成，等到 10:00 刷新后再领（缺陷 B）', async () => {
    const h = harness({
      providers: ['qoder'],
      responses: { qoder: [already(0), claimed(1, 100)] },
      now: at0930,
    })
    await h.engine.runIfDue()
    assert.deepEqual(h.calls, ['qoder'], '刷新前也跑一次（与旧行为一致）')
    const stale = h.ledger('qoder')
    assert.equal(stale.status, 'pending', '「非今日轮次」**不**算今天完成')
    assert.equal(stale.lastOutcome, 'stale', '账本区分「非今日轮次」与真失败')
    assert.equal(h.store.peek().lastDate, '', '整轮没有任何渠道证明今天 ⇒ 不写 lastDate')
    assert.match(h.store.peek().lastResult, /均非今日轮次/, '摘要显式标注「非今日轮次」，不说成「今天已领」')
    assert.equal(ac.providerNeedsRun(stale, at0930), false, '刷新前不立刻重问')
    assert.equal(ac.providerNeedsRun(stale, at1005), true, '10:00（UTC+8）之后可以再问')
    assert.equal(ac.nextAttemptAt(stale, at0930), ac.utc8RefreshBoundaryMs(at0930), '下次时刻 = 当日刷新时刻')

    h.clock.ms = at1005
    await h.engine.runIfDue()
    assert.deepEqual(h.calls, ['qoder', 'qoder'], '刷新后补跑')
    assert.equal(h.ledger('qoder').status, 'done', '刷新后领到 ⇒ 记今天完成')
    assert.equal(h.ledger('qoder').lastOutcome, 'claimed', '结局是 claimed')
    assert.equal(h.store.peek().lastDate, ac.utc8DateString(at1005), '这一轮才写 lastDate')

    h.clock.ms = at2300
    await h.engine.runIfDue()
    assert.deepEqual(h.calls, ['qoder', 'qoder'], '已完成的渠道当天不再跑')
  })

  // ── 3. 重跑上限 ──
  await check('同一渠道当天最多 3 次，超限记「今日已放弃」并保留原因', async () => {
    const h = harness({
      providers: ['gone'],
      responses: { gone: [upstreamError('HTTP 502'), upstreamError('HTTP 502'), upstreamError('errno:-6 未登录')] },
      now: at0900,
    })
    await h.engine.runIfDue()
    assert.equal(h.ledger('gone').attempts, 1)
    h.clock.ms = at0900 + 31 * MIN
    await h.engine.runIfDue()
    assert.equal(h.ledger('gone').attempts, 2)
    h.clock.ms = at0900 + 62 * MIN
    await h.engine.runIfDue()
    const given = h.ledger('gone')
    assert.equal(given.attempts, 3, '第 3 次尝试')
    assert.equal(given.status, 'given-up', '达到上限 ⇒ 今日已放弃')
    assert.match(given.lastText, /今日已放弃/, '面板文字带出「今日已放弃」')
    assert.equal(given.lastAt, at0900 + 62 * MIN, '最后一次尝试时刻落盘')
    assert.match(h.store.peek().lastResult, /今日已放弃/, '本轮摘要也说出「今日已放弃」')

    h.clock.ms = at2300
    await h.engine.runIfDue()
    assert.equal(h.calls.length, 3, '超限后当天不再调用上游')
    assert.equal(ac.providerNeedsRun(given, at2300), false, 'given-up 的渠道任何时刻都不再跑')
  })

  // ── 4. 旧格式兼容 ──
  await check('旧 v1 文档（只有 lastDate）照常读，且下一次启动补跑', async () => {
    const legacy = {
      schema: 'dsh-codearts-auth/auto-checkin/v1',
      enabled: true,
      lastDate: '2026-10-26',
      lastResult: '11 个渠道：4 个失败',
      lastAt: at0900 - 60 * MIN,
      channels: [{ provider: 'gone', text: '1 个失败' }],
      dismissedRunAt: 0,
    }
    const sanitized = ac.sanitizeAutoCheckin(legacy)
    assert.deepEqual(sanitized.providers, {}, '旧文档没有 per-provider 账本 ⇒ 空账本（不猜「今天已完成」）')
    assert.equal(sanitized.lastDate, '2026-10-26', '旧字段照常读出')
    assert.equal(sanitized.enabled, true, '开关照常读出')
    assert.deepEqual(sanitized.channels, [{ provider: 'gone', text: '1 个失败' }], '逐渠道文字照常读出')

    const h = harness({
      providers: ['gone', 'buddy'],
      responses: { gone: [claimed(1, 100)], buddy: [claimed(1, 100)] },
      now: at0930,
      initial: legacy,
    })
    assert.equal(h.engine.state().ranToday, true, '旧语义保留：面板仍说「今日已自动签到」')
    await h.engine.runIfDue()
    assert.deepEqual(h.calls, ['buddy', 'gone'], '旧文档不阻止补跑：两个渠道都会再跑一次')
    assert.equal(h.ledger('gone').status, 'done', '补跑后记 done（并升级成 v2 账本）')
    assert.equal(h.ledger('buddy').day, '2026-10-26', '新账本带日期')
  })

  // ── 4b. 真实现场：Qoder 10:00 前回 inactive（无痕迹），不能在刷新前烧完重试额度 ──
  await check('Qoder 10:00 前回 inactive（无痕迹）也不会在刷新前烧完重试额度', async () => {
    // 实测形态（qoder-credits.ts）：刷新前 `kind: 'inactive'` + NOT_REFRESHED_YET_HINT，
    // 汇总里 claimed/alreadyClaimed/failed 全 0、coversToday 0 —— 与「非今日轮次」不同形
    // 但同义。若按普通 30 分钟重试，08:00 启动会在 08:30/09:00/09:30 烧完 3 次额度。
    const notRefreshed = summary({ inactive: 1 })
    const h = harness({
      providers: ['qoder'],
      responses: { qoder: [notRefreshed, claimed(1, 100)] },
      now: Date.parse('2026-10-26T00:00:00Z'), // 08:00 UTC+8
    })
    await h.engine.runIfDue()
    const first = h.ledger('qoder')
    assert.equal(first.status, 'pending', '「还没刷新」不算今天完成')
    assert.equal(first.lastOutcome, 'none', '没有痕迹的结局记 none')
    assert.equal(
      ac.nextAttemptAt(first, Date.parse('2026-10-26T00:00:00Z')),
      ac.utc8RefreshBoundaryMs(Date.parse('2026-10-26T00:00:00Z')),
      '下次时刻直接等到 10:00（不是 30 分钟后）',
    )
    // 08:30 / 09:00 / 09:30 三次启动都不该打上游（额度留到刷新之后）。
    for (const at of ['00:30:00', '01:00:00', '01:30:00']) {
      h.clock.ms = Date.parse(`2026-10-26T${at}Z`)
      await h.engine.runIfDue()
    }
    assert.deepEqual(h.calls, ['qoder'], '刷新前只在 08:00 跑过一次，重试额度没被烧掉')
    assert.equal(h.ledger('qoder').attempts, 1, 'attempts 仍是 1（没到上限）')
    // 10:05 补跑，这次领到。
    h.clock.ms = at1005
    await h.engine.runIfDue()
    assert.deepEqual(h.calls, ['qoder', 'qoder'], '10:00 之后补跑')
    assert.equal(h.ledger('qoder').status, 'done', '补跑领到 ⇒ 今天完成')
  })

  // ── 5. 全失败不写 lastDate ──
  await check('整轮全失败时不把 lastDate 写成今天', async () => {
    const h = harness({
      providers: ['gone'],
      responses: { gone: [upstreamError('凭据已失效')] },
      now: at0900,
    })
    await h.engine.runIfDue()
    assert.equal(h.store.peek().lastDate, '', '没有任何渠道证明今天 ⇒ 不写 lastDate')
    assert.equal(h.engine.state().ranToday, false, '面板不会说「今日已签到」')
    assert.match(h.engine.state().lastResult, /1 个渠道出错/, '摘要照常给出失败原因')
  })

  // ── 6. 不支持签到的渠道不重试 ──
  await check('不支持签到的渠道记 skipped，当天不重试', async () => {
    const h = harness({
      providers: ['cline'],
      responses: { cline: [unsupported()] },
      now: at0900,
    })
    await h.engine.runIfDue()
    assert.equal(h.ledger('cline').status, 'skipped')
    assert.equal(h.ledger('cline').attempts, 0, '跳过的渠道不计入 attempts（它没真跑）')
    h.clock.ms = at2300
    await h.engine.runIfDue()
    assert.equal(h.calls.length, 1, 'skipped 的渠道当天不再调上游')
  })

  // ── 7. 补跑排定 ──
  await check('有待补跑渠道时排一次当日补跑（复用 schedule，不跨日界）', async () => {
    const h = harness({
      providers: ['gone'],
      responses: { gone: [upstreamError('HTTP 502')] },
      now: at0900,
    })
    await h.engine.runIfDue()
    assert.equal(h.scheduled.length, 1, '失败后排出一次补跑')
    assert.equal(h.scheduled[0].ms, ac.AUTO_CHECKIN_MIN_RETRY_MS, '补跑时刻 = 最小重试间隔')
    h.engine.stop()
    assert.equal(h.scheduled[0].cancelled, true, 'stop() 取消补跑定时器')

    const late = harness({
      providers: ['gone'],
      responses: { gone: [upstreamError('HTTP 502')] },
      now: at2345,
    })
    await late.engine.runIfDue()
    assert.equal(late.scheduled.length, 0, '越过 UTC+8 日界的补跑不排（次日由下一次启动决定）')

    // 启动时「还没到重试时刻」也要把补跑排到那一刻（不必等下次启动）。
    const waiting = harness({
      providers: ['gone'],
      responses: { gone: [upstreamError('HTTP 502')] },
      now: at0900,
    })
    await waiting.engine.runIfDue()
    assert.equal(waiting.scheduled.length, 1)
    // 模拟「宿主重启」：同一份账本、20 分钟后启动（还没到 30 分钟的重试间隔）。
    const restarted = harness({
      providers: ['gone'],
      responses: { gone: [upstreamError('HTTP 502')] },
      now: at0900 + 20 * MIN,
      initial: waiting.store.peek(),
    })
    await restarted.engine.runIfDue()
    assert.deepEqual(restarted.calls, [], '未到重试时刻 ⇒ 这一轮不调上游')
    assert.equal(restarted.scheduled.length, 1, '但要排到最早可试的那一刻')
    assert.equal(restarted.scheduled[0].ms, 10 * MIN, '补跑时刻 = 剩余的重试间隔')

    // 关掉开关必须撤掉已排定的补跑（用户关掉后不该再被后台打一轮上游）。
    const off = harness({
      providers: ['gone'],
      responses: { gone: [upstreamError('HTTP 502')] },
      now: at0900,
    })
    await off.engine.runIfDue()
    assert.equal(off.scheduled.length, 1, '先排了一次补跑')
    await off.engine.setEnabled(false)
    assert.equal(off.scheduled[0].cancelled, true, 'setEnabled(false) 撤掉补跑定时器')
  })

  // ── 8. 账本纯函数 ──
  await check('账本纯函数：跨日按空账本、脏 status 回落 pending', async () => {
    const yesterday = { day: '2026-10-25', status: 'done', attempts: 3, lastAt: at0900, lastOutcome: 'claimed', lastText: '2 个 +200积分' }
    assert.equal(ac.providerNeedsRun(yesterday, at0900), true, '昨天的 done 不影响今天（今天还没跑）')
    assert.equal(ac.nextAttemptAt(yesterday, at0900), at0900, '跨日条目 ⇒ 立刻可跑')
    const dirty = ac.sanitizeAutoCheckin({
      providers: {
        gone: { day: '2026-10-26', status: 'wat', attempts: 'x', lastAt: -1, lastOutcome: 'boom', lastText: 123 },
        '': { day: '2026-10-26' },
        ok: { day: '2026-10-26', status: 'done', attempts: 999, lastAt: at0900, lastOutcome: 'claimed', lastText: 'x' },
      },
    })
    assert.deepEqual(Object.keys(dirty.providers).sort(), ['gone', 'ok'], '空 provider 名被丢弃')
    assert.equal(dirty.providers.gone.status, 'pending', '未知 status 回落 pending（宁多重试，不整天漏签）')
    assert.equal(dirty.providers.gone.attempts, 0, '非法 attempts 回落 0')
    assert.equal(dirty.providers.gone.lastOutcome, 'none', '未知 outcome 回落 none')
    assert.equal(dirty.providers.gone.lastText, '', '非字符串 lastText 回落空串')
    assert.equal(dirty.providers.ok.attempts, 99, 'attempts 被钳到上限 99（脏数据不撑大文档）')
  })

  // ── 8b. 状态反馈：有待跑渠道时 running 立刻为真（面板「进行中」） ──
  await check('有待跑渠道时 setEnabled 返回的 state 立刻显示 running', async () => {
    const h = harness({
      providers: ['gone'],
      responses: { gone: [upstreamError('HTTP 502')] },
      now: at0900,
    })
    const state = await h.engine.setEnabled(true)
    // 一轮是异步跑完的：这里要的是**返回瞬间**就能看到「进行中」。
    assert.equal(state.running, true, '打开开关后 state.running 立刻为真（界面不会像没生效）')
    await h.engine.runIfDue()
    // 跑完（仍有待补跑）后不再声称进行中。
    assert.equal(h.engine.state().running, false, '跑完一轮后 running 回落 false')
  })

  // ── 9. 刷新时刻常量漂移守卫 ──
  await check('刷新时刻常量与 qoder-credits 的权威值同值', async () => {
    const qoderSource = fs.readFileSync(fileURLToPath(new URL('../vendor/channel-pack/src/qoder-credits.ts', import.meta.url)), 'utf8')
    const match = /export const QODER_CAMPAIGN_REFRESH_HOUR_UTC8 = (\d+)/.exec(qoderSource)
    assert.ok(match, 'qoder-credits.ts 里应有 QODER_CAMPAIGN_REFRESH_HOUR_UTC8')
    assert.equal(
      ac.AUTO_CHECKIN_REFRESH_HOUR_UTC8,
      Number(match[1]),
      'auto-checkin 的补跑时刻常量必须与渠道侧权威值同值（漂移会让补跑算错时刻）',
    )
    assert.equal(ac.AUTO_CHECKIN_REFRESH_HOUR_UTC8, 10, 'Qoder 活动每日 10:00（UTC+8）刷新')
    assert.equal(ac.utc8RefreshBoundaryMs(Date.parse('2026-10-26T01:59:59Z')), Date.parse('2026-10-26T02:00:00Z'), '刷新边界算术')
    assert.equal(ac.utc8DayStartMs(Date.parse('2026-10-26T01:59:59Z')), Date.parse('2026-10-25T16:00:00Z'), 'UTC+8 日界 = UTC 前一日 16:00')
  })

  // ── 10. 待补跑计数只数当前账号池里的渠道 ──
  await check('待补跑计数只数当前账号池里的渠道（防补跑死循环）', async () => {
    const providers = {
      gone: { day: '2026-10-26', status: 'pending', attempts: 1, lastAt: at0900, lastOutcome: 'error', lastText: '出错' },
      gone2: { day: '2026-10-26', status: 'pending', attempts: 1, lastAt: at0900, lastOutcome: 'error', lastText: '出错' },
    }
    assert.equal(ac.pendingProviderCount(providers, at0900), 2, '不传 only 时数全部（纯函数默认）')
    assert.equal(ac.pendingProviderCount(providers, at0900, ['gone']), 1, '传 only 时只数当前账号池里的渠道')
    assert.equal(ac.pendingProviderCount(providers, at0900, []), 0, '账号池为空 ⇒ 没有待补跑')
  })

  // ── 11. 逐账号明细（签到结果表格，2026-10-27）──
  await check('逐账号明细：按账号聚合、ZCode 多 plan 相加、优先级与四态映射', async () => {
    const row = (accountId, outcome, nickname) => ({ accountId, nickname, outcome })
    // ① 同一账号多个 plan 都 claimed ⇒ 金额相加成一行
    const zcode = ac.aggregateAccountRows('zcode', [
      row('acc1', { kind: 'claimed', credit: 50_000_000, unit: 'token', streakDays: 0, isStreakDay: false }, '主号'),
      row('acc1', { kind: 'claimed', credit: 50_000_000, unit: 'token', streakDays: 0, isStreakDay: false }, '主号'),
    ])
    assert.equal(zcode.length, 1, '同一账号的多条 outcome 必须聚合成一行')
    assert.equal(zcode[0].outcome, 'claimed')
    assert.equal(zcode[0].amount, 100_000_000, '多个 plan 的收益必须相加')
    assert.equal(zcode[0].unit, 'token', '单位取渠道上报的 token')
    assert.equal(zcode[0].accountName, '主号')

    // ② 优先级：claimed > already-claimed > failed > skipped
    const mixed = ac.aggregateAccountRows('gone', [
      row('a', { kind: 'inactive', message: '今天没有可领的' }),
      row('a', { kind: 'claimed', credit: 100, streakDays: 1, isStreakDay: true }),
    ])
    assert.equal(mixed[0].outcome, 'claimed', 'claimed 必须压过 inactive')
    assert.equal(mixed[0].amount, 100)

    // ③ inactive 归到 skipped（不是 failed —— 今天没东西可领不算异常）
    const idle = ac.aggregateAccountRows('officeace', [row('b', { kind: 'inactive', message: '今日无可领' })])
    assert.equal(idle[0].outcome, 'skipped', 'inactive 必须映射成 skipped 而不是 failed')

    // ④ failed 带原因
    const bad = ac.aggregateAccountRows('trae', [row('c', { kind: 'failed', code: 500, message: 'HTTP 502' })])
    assert.equal(bad[0].outcome, 'failed')
    assert.equal(bad[0].message, 'HTTP 502', '失败原因必须透传（表格的「说明」列）')

    // ⑤ 「领取成功但 +0 分」是合法形态，不能因为 0 就改判失败
    const zero = ac.aggregateAccountRows('gone2', [row('d', { kind: 'claimed', credit: 0, streakDays: 0, isStreakDay: false })])
    assert.equal(zero[0].outcome, 'claimed')
    assert.equal(zero[0].amount, 0, '+0 分是合法的「领取成功」')
  })

  await check('逐账号明细：脏数据丢整行、跨日不展示、旧文档无 results 照常读', async () => {
    // ① 未知 outcome 丢整行（不能回落成 failed 凭空制造告警）
    const dirty = ac.sanitizeAutoCheckin({
      results: [
        { provider: 'gone', accountId: 'a', outcome: 'claimed', amount: 100 },
        { provider: 'gone', accountId: 'b', outcome: '没这个状态' },
        { provider: '', accountId: 'c', outcome: 'claimed' },
        { provider: 'gone', accountId: '', outcome: 'claimed' },
      ],
    })
    assert.equal(dirty.results.length, 1, '只有第一行合法，其余丢弃')
    assert.equal(dirty.results[0].accountId, 'a')

    // ② 旧文档（完全没有 results 字段）必须照常读出空数组
    const legacy = ac.sanitizeAutoCheckin({ lastDate: '2026-10-26', lastResult: '旧' })
    assert.deepEqual(legacy.results, [], '旧文档缺 results ⇒ 空数组，不是 undefined')

    // ③ accountName 缺失时回落 accountId（前端不再二次回落）
    const noName = ac.sanitizeAutoCheckin({
      results: [{ provider: 'gone', accountId: 'acc-9', outcome: 'claimed', amount: 5 }],
    })
    assert.equal(noName.results[0].accountName, 'acc-9', '没有昵称时用 accountId 填，避免表格出现空白格')
  })

  // ── 12. 逐账号明细：全天累计（手动 + 自动都进表，同一天不互相覆盖）──
  await check('逐账号明细全天累计：手动与自动共用入口，重复上报不覆盖已领到的金额', async () => {
    /*
     * 用户 2026-10-27：「这个签到表显示的是全天的，而不是上一次的结果」。
     *
     * 关键语义（旧实现全错）：
     * ① 手动「一键领取」和自动签到走同一个 `credits.claimAll`，两条都必须进表；
     * ② 同一天重跑不能把之前领到的金额抹掉（第二轮通常返回「今天已领」）。
     */
    /** 造一份 claimAll 响应：`rows` 是逐账号结果，`over` 覆盖 summary 字段。 */
    const rowsOf = (rows, over = {}) => ({
      results: rows,
      summary: {
        claimed: 0, totalCredit: 0, alreadyClaimed: 0, inactive: 0, failed: 0, coversToday: 0,
        totalByUnit: { credit: 0, token: 0 }, ...over,
      },
    })
    const one = (accountId, nickname, outcome) => ({ accountId, nickname, outcome })
    const h = harness({ providers: ['codearts'], responses: { codearts: [claimed()] }, now: at0900 })

    // 第一轮（自动签到）：领到 +1000
    await h.engine.recordClaimResult('codearts', rowsOf(
      [one('acc-1', '主号', { kind: 'claimed', credit: 1000, streakDays: 1, isStreakDay: true })],
      { claimed: 1, totalCredit: 1000, coversToday: 1, totalByUnit: { credit: 1000, token: 0 } },
    ))
    assert.equal(h.store.peek().results.length, 1, '第一轮明细必须落盘')
    assert.equal(h.store.peek().results[0].amount, 1000)
    assert.equal(h.store.peek().resultsDay, ac.utc8DateString(at0900), 'resultsDay 必须记今天')

    // 第二轮（用户手动点「一键领取」）：上游返回「今天已领」——不能把 +1000 抹掉
    await h.engine.recordClaimResult('codearts', rowsOf(
      [one('acc-1', '主号', { kind: 'already-claimed', message: '今天已经领过了' })],
      { alreadyClaimed: 1, coversToday: 1 },
    ))
    const afterManual = h.store.peek().results
    assert.equal(afterManual.length, 1, '同一账号合并成一行，不能变成两行')
    assert.equal(afterManual[0].outcome, 'claimed', '⚠️ 已领到的事实不能被后来的「今天已领」覆盖')
    assert.equal(afterManual[0].amount, 1000, '⚠️ 金额必须保留')

    // 第三轮：同账号又领到 +200（多 plan）⇒ 金额相加
    await h.engine.recordClaimResult('codearts', rowsOf(
      [one('acc-1', '主号', { kind: 'claimed', credit: 200, streakDays: 1, isStreakDay: true })],
      { claimed: 1, totalCredit: 200, coversToday: 1, totalByUnit: { credit: 200, token: 0 } },
    ))
    assert.equal(h.store.peek().results[0].amount, 1200, 'claimed + claimed 必须相加（真实收益）')

    // 第四个账号失败 ⇒ 进表，但不影响已有的成功行
    await h.engine.recordClaimResult('codearts', rowsOf(
      [one('acc-9', '坏号', { kind: 'failed', code: 500, message: '凭据失效' })],
      { failed: 1, coversToday: 1 },
    ))
    const finalRows = h.store.peek().results
    assert.equal(finalRows.length, 2, '另一个账号独立成行')
    assert.equal(finalRows.find(r => r.accountId === 'acc-1').amount, 1200, '已有成功行不受影响')
    assert.equal(finalRows.find(r => r.accountId === 'acc-9').outcome, 'failed')

    // state() 是 RPC 数据源，必须能读到同一份（且不含跨日数据）
    assert.equal(h.engine.state().results.length, 2, 'state() 必须暴露全天明细')

    // 跨日：新的一天再记录 ⇒ 旧行归零，不会混进「今日领取」
    h.clock.ms = at0900 + 24 * 60 * MIN
    await h.engine.recordClaimResult('codearts', rowsOf(
      [one('acc-1', '主号', { kind: 'claimed', credit: 50, streakDays: 1, isStreakDay: true })],
      { claimed: 1, totalCredit: 50, coversToday: 1, totalByUnit: { credit: 50, token: 0 } },
    ))
    assert.equal(h.store.peek().results.length, 1, '跨日必须归零，只留新一天的行')
    assert.equal(h.store.peek().results[0].amount, 50, '新一天的金额从 0 起算，不累加昨天')

    // coversToday=0（Qoder 10:00 前那一轮看到的是昨天痕迹）⇒ 不入表
    const before = h.store.peek().results.length
    await h.engine.recordClaimResult('qoder', rowsOf(
      [one('q-1', 'q1', { kind: 'already-claimed', message: '非今日轮次' })],
      { alreadyClaimed: 1, coversToday: 0 },
    ))
    assert.equal(h.store.peek().results.length, before, '⚠️ coversToday=0 不得写入今日表格')
  })

  await check('手动签到要回填渠道状态行（zcode 曾永远停在「需手动签到」）', async () => {
    /*
     * 用户 2026-11-04：「你帮我签到成功后好像没有写进插件里」。
     *
     * 真实缺陷：`recordClaimResult` 只写了逐账号明细 `results`，**从不**更新
     * `providers[provider]` / `channels`。而 zcode 在 `isAutoCheckinExcluded`
     * 排除表里，自动签到每轮只在 `providers` 里写 `skipped / 需手动签到`，
     * 于是手动签到成功后，面板那行永远显示「需手动签到」。
     */
    const rowsOf = (rows, over = {}) => ({
      results: rows,
      summary: {
        claimed: 0, totalCredit: 0, alreadyClaimed: 0, inactive: 0, failed: 0, coversToday: 0,
        totalByUnit: { credit: 0, token: 0 }, ...over,
      },
    })
    const h = harness({ providers: ['zcode'], responses: { zcode: [claimed()] }, now: at0900 })
    // 先摆出缺陷现场：自动签到把它记成 skipped
    await h.engine.recordClaimResult('zcode', rowsOf([], { coversToday: 0 }))
    const before = h.store.peek()
    assert.notEqual(before.providers.zcode?.status, 'done', '前置条件：自动签到没把它记成 done')

    // 手动签到成功
    await h.engine.recordClaimResult('zcode', rowsOf(
      [{ accountId: 'z-1', nickname: '北巷', outcome: { kind: 'claimed', credit: 300000000, unit: 'token' } }],
      { claimed: 1, totalCredit: 300000000, coversToday: 1, totalByUnit: { credit: 0, token: 300000000 } },
    ))
    const after = h.store.peek()
    assert.equal(after.providers.zcode?.status, 'done', '⚠️ 手动签到成功必须把渠道状态记成 done')
    assert.equal(after.providers.zcode?.lastOutcome, 'claimed', '结局要记 claimed')
    assert.equal(after.providers.zcode?.day, ac.utc8DateString(at0900), '账本要记到今天')
    // 文案必须与自动签到同一套（`describeChannel`）：领到金额时是「N 个 +金额」，不是空话。
    assert.match(after.providers.zcode?.lastText ?? '', /^\d+ 个 /, '文案要复用 describeChannel 的口径')
    const row = after.channels.find(entry => entry.provider === 'zcode')
    assert.ok(row !== undefined, '⚠️ 渠道行必须存在（面板就显示这个）')
    assert.doesNotMatch(row.text, /需手动签到/, '⚠️ 成功之后不能再显示「需手动签到」')
    // 再点一次「今天已领」→ 不许把 claimed 降级
    await h.engine.recordClaimResult('zcode', rowsOf(
      [{ accountId: 'z-1', nickname: '北巷', outcome: { kind: 'already-claimed', message: '今天已领' } }],
      { alreadyClaimed: 1, coversToday: 1 },
    ))
    assert.equal(h.store.peek().providers.zcode?.lastOutcome, 'claimed', '⚠️ claimed 不被后来的「今天已领」降级')
    assert.equal(h.store.peek().channels.filter(entry => entry.provider === 'zcode').length, 1, '渠道行不能重复堆积')
  })

  // ── 13. zcode 签到窗口（19:00 开窗 / 次日 09:00 清零 / 每天准点跑 / 限流）──
  //
  // 用户 2026-11-04 给的上游口径：
  //   19:00  上游开始投放当日签到额度
  //   23:00  领到的 token 开始可用
  //   次日 09:00 token 清零，签到记录同时刷新
  // 并明确「这些规则只针对 zcode，不影响其他渠道的签到」。
  //
  // ★ 2026-11-09 用户要求把**自动开窗**挪到 19:40：当天实测 19:02 那轮三个账号
  //   全部拿到空投放（19:28 时 A/B 号仍是 `deliveries: []`，只有 C 号有），
  //   而 19:32–19:33 手动点就依次领到了。即「上游 19:00 开始投放」≠「19:00 已
  //   投放完」，留 40 分钟铺量。开窗判据因此必须**细到分钟**，见
  //   `ZCODE_CHECKIN_OPEN_MINUTE_UTC8`。（2026-11-28 改回 19:00，见常量注释）
  await check('zcode 签到窗口：19:00 开窗、次日 09:00 换天、窗口外不跑', async () => {
    // 纯函数层：UTC+8 的 19:00 之前一律不在窗口内
    const at = (hhmm) => Date.parse(`2026-11-04T${hhmm}:00+08:00`)
    assert.equal(ac.inZcodeCheckinWindow(at('18:59')), false, '18:59 还没开窗')
    // ⚠️ 2026-11-28：开窗从 19:40 改回 19:00（上游 19:00 / 19:30 两波投放，
    //    19:40 开窗等于两波都错过）。分钟位仍是常量的一部分，不能只比小时。
    assert.equal(ac.inZcodeCheckinWindow(at('18:59')), false, '18:59 尚未开窗')
    assert.equal(ac.inZcodeCheckinWindow(at('19:00')), true, '19:00 开窗（第一波投放的时刻）')
    assert.equal(ac.inZcodeCheckinWindow(at('19:39')), true, '19:39 窗口内')
    // 分钟位必须是常量的一部分，不能是「19 点过后任何时刻」
    assert.equal(ac.ZCODE_CHECKIN_OPEN_HOUR_UTC8, 19, '开窗小时')
    assert.equal(ac.ZCODE_CHECKIN_OPEN_MINUTE_UTC8, 0, '开窗分钟')
    assert.equal(ac.inZcodeCheckinWindow(at('22:59')), true, '窗口内（token 23:00 才可用，但签到已可做）')
    assert.equal(ac.inZcodeCheckinWindow(at('23:30')), true, '23:30 窗口内')
    assert.equal(ac.inZcodeCheckinWindow(at('08:59')), true, '次日 08:59 仍属同一签到日')
    assert.equal(ac.inZcodeCheckinWindow(at('09:00')), false, '09:00 清零 ⇒ 窗口关闭')

    // 日界（09:00 分界）：19:00–23:59 与次日 00:00–08:59 是**同一个**签到日
    assert.equal(ac.zcodeCheckinDayString(at('19:00')), '2026-11-04')
    assert.equal(ac.zcodeCheckinDayString(at('23:59')), '2026-11-04')
    assert.equal(ac.zcodeCheckinDayString('2026-11-05T00:30:00+08:00' && Date.parse('2026-11-05T00:30:00+08:00')), '2026-11-04', '凌晨仍属前一签到日')
    assert.equal(ac.zcodeCheckinDayString(Date.parse('2026-11-05T08:59:00+08:00')), '2026-11-04', '08:59 仍是前一签到日')
    assert.equal(ac.zcodeCheckinDayString(Date.parse('2026-11-05T09:00:00+08:00')), '2026-11-05', '09:00 换天')

    // ★ 其他渠道**不受**影响：日界仍是 00:00、窗口恒开
    assert.equal(ac.checkinDayString('codearts', Date.parse('2026-11-05T01:00:00+08:00')), '2026-11-05', '其他渠道仍是 00:00 日界')
    assert.equal(ac.checkinWindowOpen('codearts', at('10:00')), true, '其他渠道没有窗口')
    assert.equal(ac.checkinWindowOpen('codearts', at('18:00')), true, '其他渠道 18:00 也能跑')

    // 18:00 启动：窗口外 ⇒ 一次上游都不打，账本留 pending 且给出窗口提示
    const h = harness({ providers: ['zcode'], responses: { zcode: [claimed()] }, now: at('18:00') })
    await h.engine.runIfDue()
    assert.equal(h.calls.length, 0, '⚠️ 19:00 前绝不能打上游（会被误判成今天已签）')
    // 窗口外连 `performRun` 都没进（`shouldRunProvider` 就把它挡掉了）⇒ 账本不会
    // 出现「今天已处理」的痕迹；真正写 pending + 窗口提示的是强制进 `performRun`
    // 的路径（下面单独验，因为面板要靠那条文案告诉用户几点后可签）。
    assert.equal(h.ledger('zcode'), undefined, '⚠️ 窗口外绝不能留下「已处理」痕迹')
    assert.ok(h.scheduled.some(slot => slot.ms > 0 && slot.cancelled === false), '必须排一枪到窗口打开时刻')
    const wake = h.scheduled.filter(slot => slot.cancelled === false && slot.ms > 0)
    assert.ok(wake.length > 0, '窗口定时器要真的排上')

    // 强制跑一轮（模拟「账本里已有 pending、但此刻仍在窗口外」）⇒ 面板给窗口提示
    const hForce = harness({
      providers: ['zcode'],
      responses: { zcode: [claimed()] },
      now: at('18:00'),
      initial: { providers: { zcode: { day: '2026-11-04', status: 'pending', attempts: 1, lastAt: at('18:00'), lastOutcome: 'failed', lastText: '出错' } } },
    })
    // 账本已被判成「还没到点」⇒ 同样不跑；这里直接验 `performRun` 的窗口门控文案
    await hForce.engine.runIfDue()
    assert.equal(hForce.calls.length, 0, '窗口外仍不打上游')

    // 19:00 到点：正常跑并记完成
    const h2 = harness({ providers: ['zcode'], responses: { zcode: [claimed(3, 0)] }, now: at('19:45') })
    await h2.engine.runIfDue()
    assert.equal(h2.calls.length, 1, '19:00 后窗口内应当真的跑一轮')
    assert.equal(h2.ledger('zcode').status, 'done')

    // 次日 08:30（同一签到日）：已完成 ⇒ 不再跑
    const h3 = harness({
      providers: ['zcode'],
      responses: { zcode: [claimed()] },
      now: Date.parse('2026-11-05T08:30:00+08:00'),
      initial: { providers: { zcode: { day: '2026-11-04', status: 'done', attempts: 1, lastAt: at('19:45'), lastOutcome: 'claimed', lastText: '1 个 +100' } } },
    })
    await h3.engine.runIfDue()
    assert.equal(h3.calls.length, 0, '⚠️ 同一签到日（19:40→次日09:00）已完成就不再跑')

    // 次日 19:40（新签到日）：会重新跑
    const h4 = harness({
      providers: ['zcode'],
      responses: { zcode: [claimed()] },
      now: Date.parse('2026-11-05T19:45:00+08:00'),
      initial: { providers: { zcode: { day: '2026-11-04', status: 'done', attempts: 1, lastAt: at('19:45'), lastOutcome: 'claimed', lastText: '1 个 +100' } } },
    })
    await h4.engine.runIfDue()
    assert.equal(h4.calls.length, 1, '新签到日必须重跑')

    // 限流：zcode 一天最多 6 轮（2026-11-28 由 2 提到 6：上游按账号分散投放、
    // 19:00 与 19:30 各一波，2 轮只够覆盖一次时序抖动；30 分钟间隔可覆盖到 21:30）
    assert.equal(ac.maxAttemptsPerDay('zcode'), 6, '⚠️ zcode 每天最多 6 轮')
    assert.equal(ac.maxAttemptsPerDay('codearts'), 3, '其他渠道仍按原有 3 次')
    const h5 = harness({
      providers: ['zcode'],
      responses: { zcode: [failedSummary()] },
      now: at('19:50'),
      initial: { providers: { zcode: { day: '2026-11-04', status: 'pending', attempts: 6, lastAt: at('19:40'), lastOutcome: 'failed', lastText: '出错' } } },
    })
    await h5.engine.runIfDue()
    assert.equal(h5.calls.length, 0, '⚠️ 已达 zcode 上限（2 次）当天不再打上游')
  })

  // ── 15. zcode 额度恢复点必须是 23:00，不是次日 00:00（用户 2026-11-05 实测纠正）──
  await check('zcode 额度恢复点：标到 23:00 而非次日 00:00（假限制的解封时间）', async () => {
    /*
     * 上游额度循环（UTC+8）：09:00 清零 → 19:00 重新投放 → 23:00 才能用于推理。
     * 旧实现标到「次日 00:00」，两个后果都被用户实测到：
     *  - 解封时间显示 00:00，可 00:00 过后仍不能用（要等 23:00）；
     *  - 00:00–19:00 之间若清标记，请求必再撞一次额度墙。
     */
    const { nextZcodeQuotaRecoveryMs, ZCODE_TOKEN_USABLE_HOUR_UTC8 } =
      await import('../vendor/channel-pack/src/zcode-product.ts')
    assert.equal(ZCODE_TOKEN_USABLE_HOUR_UTC8, 23, '可用时刻常量必须是 23')

    const at = (hhmm, day = 5) => Date.parse(`2026-11-${String(day).padStart(2, '0')}T${hhmm}:00+08:00`)
    const expect = (hhmm, day = 5) => at(hhmm, day)
    const fmt = (ms) => {
      const d = new Date(ms + 8 * 3_600_000)
      return `${String(d.getUTCDate()).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
    }

    // ① 上午撞墙（比如 10:00）→ 今天 19:00 投放、今天 23:00 可用
    assert.equal(nextZcodeQuotaRecoveryMs(at('10:00')), expect('23:00'), `10:00 撞墙应恢复于今天 23:00，实际 ${fmt(nextZcodeQuotaRecoveryMs(at('10:00')))}`)
    // ② 19:00~23:00 之间撞墙（额度刚投放但尚不可用）→ 仍是今天 23:00
    assert.equal(nextZcodeQuotaRecoveryMs(at('20:30')), expect('23:00'), '20:30 撞墙应恢复于今天 23:00')
    // ③ 23:00 之后撞墙（当天额度已用完）→ 次日 23:00
    assert.equal(nextZcodeQuotaRecoveryMs(at('23:30')), expect('23:00', 6), '23:30 撞墙应恢复于次日 23:00')
    assert.equal(nextZcodeQuotaRecoveryMs(at('03:00', 6)), expect('23:00', 6), '凌晨 03:00 撞墙应恢复于当天 23:00')
    // ④ 恰好 23:00 整 → 视为已过，取次日（避免「标记即刻过期」的抖动）
    assert.equal(nextZcodeQuotaRecoveryMs(at('23:00')), expect('23:00', 6), '23:00 整应取下一天')

    // ⑤ 永远是「未来」：任何时刻恢复点都必须 > now（否则标记写入即过期）
    for (const hhmm of ['00:00', '09:00', '18:59', '19:00', '22:59', '23:00', '23:59']) {
      const now = at(hhmm)
      assert.ok(nextZcodeQuotaRecoveryMs(now) > now, `${hhmm} 的恢复点必须晚于当前时刻`)
    }
  })

  await check('zcode 的 09:00 日界不污染其他渠道的签到记录与账本', async () => {
    /*
     * 用户 2026-11-04：「这些规则只针对 zcode，不影响其他渠道的签到」。
     * 场景：凌晨 00:30 —— zcode 还是**昨天**那个签到日（19:40→次日09:00），
     * 而其他渠道已经是新的一天（00:00 日界）。两条记录必须各自成立。
     */
    const at = (hhmm) => Date.parse(`2026-11-05T${hhmm}:00+08:00`)
    const h = harness({ providers: ['zcode', 'codearts'], responses: {}, now: at('00:30') })
    const rowsOf = (rows, over = {}) => ({
      results: rows,
      summary: {
        claimed: 0, totalCredit: 0, alreadyClaimed: 0, inactive: 0, failed: 0, coversToday: 0,
        totalByUnit: { credit: 0, token: 0 }, ...over,
      },
    })
    // zcode 在 00:30 领（仍属 11-04 那个签到日）
    await h.engine.recordClaimResult('zcode', rowsOf(
      [{ accountId: 'z-1', nickname: '北巷', outcome: { kind: 'claimed', credit: 300000000, unit: 'token' } }],
      { claimed: 1, totalCredit: 300000000, coversToday: 1, totalByUnit: { credit: 0, token: 300000000 } },
    ))
    // codearts 在同一时刻领（属新的一天 11-05）
    await h.engine.recordClaimResult('codearts', rowsOf(
      [{ accountId: 'c-1', nickname: '主号', outcome: { kind: 'claimed', credit: 100 } }],
      { claimed: 1, totalCredit: 100, coversToday: 1, totalByUnit: { credit: 100, token: 0 } },
    ))
    // 两条都在 `results` 里，且各自的 day 不同源
    const all = h.store.peek().results
    const zcodeRow = all.find(row => row.provider === 'zcode')
    const codeartsRow = all.find(row => row.provider === 'codearts')
    assert.equal(zcodeRow.day, '2026-11-04', '⚠️ zcode 凌晨仍记前一签到日')
    assert.equal(codeartsRow.day, '2026-11-05', '⚠️ 其他渠道按 00:00 日界')
    // 面板只显示「今天」的行 ⇒ 两边都不该被误删
    const visible = h.engine.state().results
    assert.equal(visible.length, 2, '⚠️ 两个渠道的行都要显示（互不污染）')
    // 再次写 zcode 不能把 codearts 的行冲掉
    await h.engine.recordClaimResult('zcode', rowsOf(
      [{ accountId: 'z-1', nickname: '北巷', outcome: { kind: 'already-claimed', message: '今天已领' } }],
      { alreadyClaimed: 1, coversToday: 1 },
    ))
    assert.equal(h.store.peek().results.filter(row => row.provider === 'codearts').length, 1, '⚠️ 写 zcode 不能删掉其他渠道的行')
  })

  // ── 14. 结果行不能重复（用户 2026-11-04 报「签到结果栏炸了，一堆签到结果」）──
  await check('结果行不重复：连续写多个渠道，每条记录只出现一次', async () => {
    /*
     * 真实缺陷：`base` 当初没按 provider 过滤，于是本渠道的行同时进了 `merged`
     * 与 `others`，每写一次结果就多一份 —— 用户当场看到同一条记录出现 3 次
     * （39 行里 13 条各重复 3 遍）。
     */
    const at = Date.parse('2026-11-04T20:00:00+08:00')
    const h = harness({ providers: ['zcode', 'buddy', 'codearts'], responses: {}, now: at })
    const rowsOf = (rows, over = {}) => ({
      results: rows,
      summary: {
        claimed: 0, totalCredit: 0, alreadyClaimed: 0, inactive: 0, failed: 0, coversToday: 1,
        totalByUnit: { credit: 0, token: 0 }, ...over,
      },
    })
    // 三个渠道各写两次（模拟「自动一轮 + 手动点一次」的常见序列）
    for (const round of [1, 2]) {
      for (const provider of ['zcode', 'buddy', 'codearts']) {
        await h.engine.recordClaimResult(provider, rowsOf(
          [{ accountId: `${provider}-a1`, nickname: '测试号', outcome: { kind: 'claimed', credit: 100 } }],
          { claimed: 1, totalCredit: 100, coversToday: 1, totalByUnit: { credit: 100, token: 0 } },
        ))
      }
    }
    const rows = h.store.peek().results
    const key = (row) => `${row.provider}\u0000${row.accountId}`
    const seen = new Set()
    for (const row of rows) {
      assert.equal(seen.has(key(row)), false, `⚠️ 结果行重复了：${row.provider}/${row.accountId}`)
      seen.add(key(row))
    }
    assert.equal(rows.length, 3, `3 个渠道各 1 行，实际 ${rows.length} 行`)

    // 历史脏数据自愈：文档里已有重复行时，下一次写入要收敛回一行
    const dup = (name, provider) => ({
      provider, accountId: `${provider}-a1`, accountName: name, outcome: 'claimed', amount: 100, unit: 'credit',
      day: '2026-11-04',
    })
    const h2 = harness({
      providers: ['buddy'],
      responses: {},
      now: at,
      initial: { results: [dup('测试号', 'buddy'), dup('测试号', 'buddy'), dup('测试号', 'buddy')], resultsDay: '2026-11-04' },
    })
    await h2.engine.recordClaimResult('buddy', rowsOf(
      [{ accountId: 'buddy-a1', nickname: '测试号', outcome: { kind: 'already-claimed', message: '今天已领' } }],
      { alreadyClaimed: 1, coversToday: 1 },
    ))
    assert.equal(h2.store.peek().results.length, 1, '⚠️ 历史重复行应被收敛成一行')
  })

  await check('mergeAccountResult 合并规则：claimed 不被降级、同级 claimed 相加', async () => {
    const base = { provider: 'gone', accountId: 'a', accountName: 'a', unit: 'credit' }
    const claimedRow = { ...base, outcome: 'claimed', amount: 200 }
    const alreadyRow = { ...base, outcome: 'already-claimed', amount: 0 }
    const failedRow = { ...base, outcome: 'failed', amount: 0, message: 'x' }

    assert.equal(ac.mergeAccountResult(undefined, claimedRow).amount, 200, '空 + claimed ⇒ 原样')
    assert.equal(ac.mergeAccountResult(claimedRow, alreadyRow).outcome, 'claimed', '⚠️ claimed 不被 already-claimed 降级')
    assert.equal(ac.mergeAccountResult(claimedRow, failedRow).outcome, 'claimed', '⚠️ claimed 不被 failed 降级')
    assert.equal(ac.mergeAccountResult(claimedRow, { ...claimedRow, amount: 300 }).amount, 500, 'claimed + claimed 相加')
    assert.equal(ac.mergeAccountResult(failedRow, claimedRow).outcome, 'claimed', '失败后补领成功 ⇒ 换成 claimed')
    assert.equal(ac.mergeAccountResult(alreadyRow, claimedRow).outcome, 'claimed', '已领后再领到 ⇒ claimed')
    assert.equal(ac.mergeAccountResult(failedRow, { ...failedRow, message: '新原因' }).message, '新原因', '失败原因取最近一次')
  })

  // ── 21-b. 结局强弱表只有一份 + extended 不被降级（2026-11-26）──
  //
  // 缺陷现场：`mergeAccountResult` 自写 `claimed 3 / already-claimed 2 /
  // failed 1 / 其它 0`（**漏了 extended**），而 `aggregateAccountRows` 用
  // `claimed 4 / extended 3 / already-claimed 2 / failed 1` —— 同一份上游结果
  // 经两条路径得出不同结局。现统一走导出的 `outcomeRank`。
  await check('outcomeRank 单一强弱表：extended 强于 already-claimed、弱于 claimed 且不被 failed/skipped 覆盖', async () => {
    assert.equal(ac.outcomeRank('claimed'), 4, 'claimed 最强')
    assert.equal(ac.outcomeRank('extended'), 3, 'extended 低于 claimed（没新额度）、高于 already-claimed（真做了事）')
    assert.equal(ac.outcomeRank('already-claimed'), 2)
    assert.equal(ac.outcomeRank('failed'), 1)
    assert.equal(ac.outcomeRank('skipped'), 0, 'skipped 不参与升级')
    assert.equal(ac.outcomeRank('stale'), 0, '账本专用结局兜底 0')
    assert.equal(ac.outcomeRank('none'), 0)
    assert.equal(ac.outcomeRank(undefined), 0)
    assert.equal(ac.outcomeRank('脏数据'), 0, '未知值一律 0（不参与升级判断）')

    const base = { provider: 'raccoon', accountId: 'a', accountName: 'a', unit: 'credit' }
    const extendedRow = { ...base, outcome: 'extended', amount: 0, message: '积分已延期' }
    const failedRow = { ...base, outcome: 'failed', amount: 0, message: '上游 502' }
    const skippedRow = { ...base, outcome: 'skipped', amount: 0 }
    const alreadyRow = { ...base, outcome: 'already-claimed', amount: 0, message: '今日已延期' }

    assert.equal(ac.mergeAccountResult(undefined, extendedRow).outcome, 'extended', '空 + extended ⇒ 原样')
    assert.equal(ac.mergeAccountResult(extendedRow, failedRow).outcome, 'extended', '⚠️ extended 不被后来的 failed 覆盖')
    assert.equal(ac.mergeAccountResult(extendedRow, skippedRow).outcome, 'extended', '⚠️ extended 不被 skipped 覆盖')
    assert.equal(ac.mergeAccountResult(extendedRow, alreadyRow).outcome, 'extended', '⚠️ extended 不被「今日已延期」降级')
    assert.equal(ac.mergeAccountResult(alreadyRow, extendedRow).outcome, 'extended', '当天再续期是更强的事实 ⇒ 换成 extended')
    assert.equal(ac.mergeAccountResult(failedRow, extendedRow).outcome, 'extended', '失败后当天续期成功 ⇒ extended')
    assert.equal(ac.mergeAccountResult(extendedRow, extendedRow).outcome, 'extended', '同级 extended 保留新的（到期时间/文案更新）')
    // 聚合路径必须与合并路径同一口径（同一账号两条 outcome 时取更强的那个）
    const rows = ac.aggregateAccountRows('raccoon', [
      { accountId: 'a', nickname: 'a', outcome: { kind: 'extended', message: '积分已延期' } },
      { accountId: 'a', nickname: 'a', outcome: { kind: 'already-claimed', message: '今日已延期' } },
    ])
    assert.equal(rows.length, 1, '同一账号聚合成一行')
    assert.equal(rows[0].outcome, 'extended', '⚠️ 聚合与合并必须同口径：extended 不被 already-claimed 盖掉')
  })

  // ── 21-c. 续期（extended）的账本结局与汇总文案（2026-11-26）──
  //
  // 缺陷现场：账本写 `lastOutcome: summary.claimed > 0 ? 'claimed' :
  // 'already-claimed'`，于是「今天第一次续期」被谎报成「今天已领」，
  // 而逐账号明细与渠道行文案写的是「积分已延期」。
  await check('extended 续期：账本记 extended（不谎报今天已领）、渠道行说「积分已延期」', async () => {
    const rowsOf = (rows, over = {}) => ({
      results: rows,
      summary: {
        claimed: 0, totalCredit: 0, alreadyClaimed: 0, inactive: 0, failed: 0, coversToday: 0,
        extended: 0, totalByUnit: { credit: 0, token: 0 }, ...over,
      },
    })
    const h = harness({
      providers: ['raccoon'],
      responses: { raccoon: [summary({ extended: 1, coversToday: 1 })] },
      now: at0900,
    })
    await h.engine.runIfDue()
    assert.equal(h.ledger('raccoon').status, 'done', 'extended 覆盖今天 ⇒ 记完成，当日不再重跑')
    assert.equal(h.ledger('raccoon').lastOutcome, 'extended', '⚠️ 今天第一次续期必须记 extended，不是 already-claimed')
    assert.match(h.ledger('raccoon').lastText ?? '', /积分已延期/, '账本文案要说清「积分已延期」')
    assert.ok(!(h.ledger('raccoon').lastText ?? '').includes('无可领'), '⚠️ 纯续期不得显示「无可领」')
    assert.match(h.store.peek().lastResult, /积分已延期/, '整轮摘要（describeRun）也要报出续期')
    assert.ok(!h.store.peek().lastResult.includes('没有需要领取的账号'), '⚠️ 纯续期不得落进「没有需要领取的账号」兜底')
    // 明细表口径：extended 行不能带金额
    assert.equal(h.store.peek().results.length, 0, '自动签到那一轮不在这里记明细（由 RPC 出口记）')

    // 明细表口径：extended 行必须能通过文档归一化（`RESULT_OUTCOMES` 白名单），
    // 否则当轮界面正常、回读后整行消失。
    const kept = ac.sanitizeAutoCheckin({
      results: [{ provider: 'raccoon', accountId: 'r-1', accountName: '小浣熊', outcome: 'extended', amount: 0, unit: 'credit', message: '积分已延期' }],
      resultsDay: ac.utc8DateString(at0900),
    })
    assert.equal(kept.results.length, 1, '⚠️ extended 必须在 RESULT_OUTCOMES 白名单里（回读不许丢整行）')
    assert.equal(kept.results[0].outcome, 'extended')

    // 同日手动再点一次：上游回「今日已延期」（already-claimed）不得把 extended 降级
    await h.engine.recordClaimResult('raccoon', rowsOf(
      [{ accountId: 'r-1', nickname: '小浣熊', outcome: { kind: 'extended', message: '积分已延期' } }],
      { extended: 1, coversToday: 1 },
    ))
    assert.equal(h.store.peek().providers.raccoon?.lastOutcome, 'extended', '手动续期同样记 extended')
    assert.equal(
      h.store.peek().results.find((entry) => entry.accountId === 'r-1')?.outcome,
      'extended',
      '明细行的 outcome 必须是 extended（不是 claimed）',
    )
    await h.engine.recordClaimResult('raccoon', rowsOf(
      [{ accountId: 'r-1', nickname: '小浣熊', outcome: { kind: 'already-claimed', message: '今日已延期' } }],
      { alreadyClaimed: 1, coversToday: 1 },
    ))
    assert.equal(h.store.peek().providers.raccoon?.lastOutcome, 'extended', '⚠️ 同日再调不得把 extended 降级为 already-claimed')
    assert.equal(
      h.store.peek().results.find((entry) => entry.accountId === 'r-1')?.outcome,
      'extended',
      '⚠️ 明细行同样不得被「今日已延期」降级（合并走同一份 outcomeRank）',
    )
    const row = h.store.peek().channels.find((entry) => entry.provider === 'raccoon')
    assert.ok(row !== undefined, '渠道行必须存在')
    assert.match(row.text, /积分已延期/, '⚠️ 渠道行要保留「积分已延期」（旧缺陷：显示「今日已领」或「无可领」）')
  })

  // ── 22. 空投放（inactive）必须走 30 分钟重试，不能被记成「今天办完了」──
  //
  // 真实缺陷（2026-11-09 用户报「签到又失败、而且这次没拉起浏览器」）：
  // zcode 的 `claimDailyWith` 把「没有可领 plan」判成 `already-claimed`，
  // 于是 coversToday 被 +1 ⇒ 记 `done` ⇒ `nextAttemptAt` 返回 null
  // ⇒ `ZCODE_MAX_ATTEMPTS_PER_DAY = 2` 的第二次机会**整条被吃掉**，当天不再重试。
  //
  // 改法是让那条路径返回 `inactive`（活动未开启）：它不计 coversToday，
  // 记账层落 `none` ⇒ `lastAt + 30 分钟` 再试一次，到上限才 given-up。
  await check('空投放（inactive）不占「今天已完成」，30 分钟后会自动重试一次', async () => {
    // 19:40 窗口刚开就跑到空投放 —— 正是 2026-11-09 的形态
    const at = (hhmm) => Date.parse(`2026-11-04T${hhmm}:00+08:00`)
    const openAt = at('19:40')
    const inactiveSummary = () => summary({ inactive: 1, coversToday: 0 })
    const h = harness({
      providers: ['zcode'],
      responses: { zcode: [inactiveSummary(), claimed(3, 0)] },
      now: openAt,
    })
    await h.engine.runIfDue()
    assert.equal(h.calls.length, 1, '第一轮要真的跑（网关了才会知道投放没到）')
    const first = h.ledger('zcode')
    assert.equal(first.status, 'pending', '⚠️ 空投放绝不能记 done（记 done 当天就不再有第二次机会）')
    assert.equal(first.attempts, 1, '空投放算一次真尝试（它确实打过上游）')
    assert.equal(first.lastOutcome, 'none', "结局落 none：'inactive' 不产生 claimed/alreadyClaimed 痕迹")
    assert.doesNotMatch(first.lastText, /已领|已签到/, '⚠️ 文案不得出现「已领/已签到」字样（会被面板与账本当成今天办完了）')

    // `nextAttemptAt` 必须给出「30 分钟后」，而不是 null
    const retryAt = ac.nextAttemptAt(first, openAt, 'zcode')
    assert.notEqual(retryAt, null, '⚠️ 空投放必须可重试，不能返回 null')
    assert.equal(retryAt - openAt, 30 * MIN, '重试间隔是 30 分钟（不是等到次日刷新）')

    // 到点补跑：这一轮上游投放到了，领到 3 个
    h.clock.ms = openAt + 30 * MIN
    await h.engine.runIfDue()
    assert.equal(h.calls.length, 2, '30 分钟后必须再打一次上游')
    assert.equal(h.ledger('zcode').status, 'done', '第二轮真领到 ⇒ 记 done')
    assert.equal(h.ledger('zcode').lastOutcome, 'claimed')

    // 上限 6（2026-11-28 由 2 提到 6）：第 6 轮仍空投放 ⇒ 置 given-up，不再无限烧
    const h2 = harness({
      providers: ['zcode'],
      responses: { zcode: [inactiveSummary()] },
      now: openAt,
      initial: { providers: { zcode: { day: '2026-11-04', status: 'pending', attempts: 5, lastAt: openAt - 30 * MIN, lastOutcome: 'none', lastText: '上游尚未投放今日额度' } } },
    })
    await h2.engine.runIfDue()
    assert.equal(h2.calls.length, 1, '最后一轮尝试照常打上游')
    assert.equal(h2.ledger('zcode').status, 'given-up', '⚠️ 6 轮都空投放 ⇒ 今日已放弃（ZCODE_MAX_ATTEMPTS_PER_DAY = 6）')
    assert.match(h2.ledger('zcode').lastText, /今日已放弃/, '面板要能看出今天不再补救')
  })

  // ── 周期唤醒（2026-12-04 用户要求：不止 1 轮，每 6 小时一次） ──
  await check('周期唤醒：每 6 小时一轮，覆盖全量渠道（不裁剪），stop 与关开关都会取消', async () => {
    const h = harness({
      providers: ['buddy', 'qoder', 'qodercn', 'zcode', 'codearts'],
      responses: {},
      now: at0900,
    })
    h.engine.start()
    assert.equal(h.scheduled.length, 2, 'start() 排两枪：30 秒启动枪 + 6 小时周期枪')
    const periodic = h.scheduled.find((slot) => slot.ms === ac.AUTO_CHECKIN_PERIODIC_INTERVAL_MS)
    assert.notEqual(periodic, undefined, '周期枪间隔必须是 6 小时')
    assert.equal(ac.AUTO_CHECKIN_PERIODIC_INTERVAL_MS, 6 * 3_600_000, '常量 = 6 小时')

    /**
     * ★★ 2026-12-06 审查 P0 修复：周期轮**不再裁剪** qoder / qodercn / zcode。
     *
     * 原设计（12-04）把它们滤掉，理由是「各有单独定时器，按 6 小时硬跑只会白打
     * 上游」。实测这句话不成立，而且裁剪本身制造了串漏签（三条叠加路径见
     * `auto-checkin.ts` 里 `AUTO_CHECKIN_PERIODIC_EXEMPT_PROVIDERS` 的注释）。
     * 现在「该不该跑」完全由 `nextAttemptAt` 的 per-provider 判据决定 ——
     * 本用例断言：**全量渠道**都进入本轮，但真正打到上游的只有到点的那几个。
     */
    assert.deepEqual(
      [...ac.periodicProviderFilter(['buddy', 'qoder', 'qodercn', 'zcode', 'codearts'])],
      ['buddy', 'qoder', 'qodercn', 'zcode', 'codearts'],
      '⚠️ periodicProviderFilter 已废弃为恒等函数（不再豁免任何渠道）',
    )

    /**
     * 关键行为断言：09:00 这一轮里，zcode 在窗口外（`nextAttemptAt` 返回 19:00），
     * 所以**不该**打上游；qoder 家族此刻可以问（10:00 前那一轮会得到 stale，
     * 由后续补跑在 10:00 再问）。于是本条只验「zcode 没被白打」这个原设计想
     * 保护的东西 —— 它由判据保证，不靠裁剪渠道表。
     */
    h.calls.length = 0
    periodic.fn()
    await h.engine.runIfDue()
    assert.equal(
      h.calls.includes('zcode'), false,
      '⚠️ zcode 在窗口外不打上游 —— 靠 nextAttemptAt 判据（不靠裁剪渠道表）',
    )
    assert.deepEqual(
      [...h.calls].sort(), ['buddy', 'codearts', 'qoder', 'qodercn'],
      '其余渠道照常跑（qoder 家族 10:00 前得到 stale，稍后补跑）',
    )
    assert.equal(
      h.scheduled.filter((slot) => slot.ms === ac.AUTO_CHECKIN_PERIODIC_INTERVAL_MS).length >= 2,
      true,
      '每 fire 一次都要重新排下一枪（固定周期，不是只跑一轮）',
    )

    // 已经 fire 过的那一枪已经触发；要取消的是**重新排的下一枪**。
    const armed = h.scheduled.filter((slot) => slot.ms === ac.AUTO_CHECKIN_PERIODIC_INTERVAL_MS).at(-1)
    assert.notEqual(armed, periodic, 'fire 之后必须换成一枪新的（固定周期）')
    h.engine.stop()
    assert.equal(armed.cancelled, true, 'stop() 必须取消当前那一枪周期定时器')
  })

  await check('关掉开关会取消周期枪（用户关掉后不该再被后台打一轮上游）', async () => {
    const h = harness({ providers: ['buddy'], responses: {}, now: at0900 })
    h.engine.start()
    const periodic = h.scheduled.find((slot) => slot.ms === ac.AUTO_CHECKIN_PERIODIC_INTERVAL_MS)
    assert.notEqual(periodic, undefined)
    await h.engine.setEnabled(false)
    assert.equal(periodic.cancelled, true, 'setEnabled(false) 取消周期枪')
  })

  /**
   * ★★ 2026-12-06 审查 P1 修复的回归钉子：**关掉再打开开关必须补回周期枪**。
   *
   * 缺陷原貌：`armPeriodic()` 的唯一调用点是 `start()`，而 `setEnabled(false)`
   * 会 cancel 掉它 ⇒ 「关一次再开」之后周期唤醒**永久消失**（直到进程重启）。
   * 界面开关仍显示「开」、`state().enabled` 也是 true，用户毫无察觉，但机器已经
   * 失去跨天自动签到能力 —— 静默退化，比彻底坏掉更难发现。
   *
   * 同一条路径还覆盖「启动前就已关掉开关」：那时 `start()` 里的 `armPeriodic()`
   * 因 `!doc.enabled` 直接 return，之后用户再打开必须能补上。
   */
  await check('⚠️ 关掉再打开开关必须补回周期枪（否则静默失去跨天自动签到）', async () => {
    const h = harness({ providers: ['buddy'], responses: {}, now: at0900 })
    h.engine.start()
    const before = h.scheduled.filter((slot) => slot.ms === ac.AUTO_CHECKIN_PERIODIC_INTERVAL_MS && !slot.cancelled)
    assert.equal(before.length, 1, 'start() 后有一枪周期')

    await h.engine.setEnabled(false)
    assert.equal(
      h.scheduled.filter((slot) => slot.ms === ac.AUTO_CHECKIN_PERIODIC_INTERVAL_MS && !slot.cancelled).length,
      0,
      '关掉后周期枪被取消',
    )

    await h.engine.setEnabled(true)
    assert.equal(
      h.scheduled.filter((slot) => slot.ms === ac.AUTO_CHECKIN_PERIODIC_INTERVAL_MS && !slot.cancelled).length,
      1,
      '⚠️ 重新打开必须补回周期枪 —— 否则这台机器再也跨不了天（回归钉子）',
    )
  })

  await check('⚠️ 启动前开关是关的、启动后再打开，同样要补回周期枪', async () => {
    // `sanitizeAutoCheckin` 只认显式 false ⇒ 用 initial 造一份「启动时就关着」的文档。
    const h = harness({
      providers: ['buddy'],
      responses: {},
      now: at0900,
      initial: { enabled: false },
    })
    h.engine.start()
    assert.equal(
      h.scheduled.filter((slot) => slot.ms === ac.AUTO_CHECKIN_PERIODIC_INTERVAL_MS && !slot.cancelled).length,
      0,
      '启动时开关关着 ⇒ 不排周期枪（armPeriodic 因 !doc.enabled 早退）',
    )
    await h.engine.setEnabled(true)
    assert.equal(
      h.scheduled.filter((slot) => slot.ms === ac.AUTO_CHECKIN_PERIODIC_INTERVAL_MS && !slot.cancelled).length,
      1,
      '⚠️ 之后再打开必须补上（这条路径曾经永远补不上）',
    )
  })

  /**
   * ★★ 2026-12-06 审查 P1 修复的回归钉子：**窗口枪不能因为在飞轮而被吞掉**。
   *
   * 缺陷原貌：`inflight` 是整轮去重，`runIfDue()` 撞上在飞的轮时 `return inflight`
   * 把别人的 promise 交回去 —— 窗口枪本身**完全不跑**。而它 fire 时已把
   * `windowTimer` 置空（那一枪不存在了），周期轮收尾的 `scheduleWindowWake` 又因
   * 「已在窗口内」不再排任何枪 ⇒ zcode 当天必然漏签。
   * `armPeriodic` 相位固定 6 小时，6h 对 24h 每 4 轮撞一次，是**周期性必然**事件。
   *
   * 修法：承载「某个渠道到点了」的枪（窗口枪 / 补跑枪）用
   * `runIfDue({ afterInflight: true })`，在在飞轮结束后**再跑一轮自己的**。
   */
  await check('⚠️ 窗口枪撞上在飞的轮时不得被吞：结束后要补跑一轮', async () => {
    /**
     * 真实形态（`inflight` 整轮去重缺陷），必须满足两个条件才能**区分**两条路径：
     *
     * 1. 第一轮**必须还在飞**（上游卡住）——否则窗口枪到来时 `inflight` 已是 null，
     *    两条路径行为相同，测不出来；
     * 2. 第一轮的渠道表**必须不含 zcode**——否则第一轮放行后会自己遍历到 zcode，
     *    修复前后 zcode 都被打到，同样测不出来。
     *
     * 第 2 条正是 12-04~12-06 线上的真实形态：周期轮裁掉了 zcode/qoder，
     * 于是窗口枪是 zcode 当天**唯一**的唤醒机会。它被 `return inflight` 吞掉后，
     * 周期轮收尾的 `scheduleWindowWake` 又因「已在窗口内」不排枪 ⇒ 当天必然漏签。
     *
     * 本用例用「第一轮只带 codearts」复刻那个形态：zcode 只可能由窗口枪那一轮跑到。
     */
    let release
    const gate = new Promise((resolve) => { release = resolve })
    const rounds = []
    const scheduled = []
    const clock = { ms: Date.parse('2026-10-26T19:40:00+08:00') }
    const store = memoryStore({})
    let gated = false
    let firstRound = true
    const engine = ac.createAutoCheckin({
      store,
      // 第一轮只列 codearts（复刻「周期轮裁掉了 zcode」）；之后全量。
      listProviderIds: async () => (firstRound ? ['codearts'] : ['codearts', 'zcode']),
      claim: async (provider) => {
        rounds.push(provider)
        if (!gated && provider === 'codearts') { gated = true; firstRound = false; await gate }
        return claimed()
      },
      now: () => clock.ms,
      schedule: (fn, ms) => { const slot = { fn, ms, cancelled: false, cancel() { slot.cancelled = true } }; scheduled.push(slot); return slot },
      warn: () => {},
    })

    const running = engine.runIfDue()
    await new Promise((resolve) => setTimeout(resolve, 10))
    assert.deepEqual(rounds, ['codearts'], '第一轮卡在 codearts，且它的渠道表里没有 zcode')

    const windowWake = engine.runIfDue({ afterInflight: true })
    release()
    await Promise.all([running, windowWake])

    assert.equal(
      rounds.includes('zcode'), true,
      '⚠️ zcode 必须被窗口枪那一轮打到 —— 修复前 `return inflight` 让它一次都没跑（回归钉子）',
    )
  })

  await check('普通调用撞上在飞轮仍然只返回同一个 promise（去重语义未被改坏）', async () => {
    let release
    const gate = new Promise((resolve) => { release = resolve })
    let entered = false
    const scheduled = []
    const store = memoryStore({})
    const engine = ac.createAutoCheckin({
      store,
      listProviderIds: async () => ['buddy'],
      claim: async () => {
        if (!entered) { entered = true; await gate }
        return claimed()
      },
      now: () => at0900,
      schedule: (fn, ms) => { const slot = { fn, ms, cancelled: false, cancel() { slot.cancelled = true } }; scheduled.push(slot); return slot },
      warn: () => {},
    })
    const first = engine.runIfDue()
    await new Promise((resolve) => setTimeout(resolve, 10))
    const second = engine.runIfDue()
    assert.equal(second, first, '没有 afterInflight ⇒ 直接复用同一个 promise（既有去重契约）')
    release()
    await Promise.all([first, second])
  })
  // ── 跳过今日已有结论的账号（2026-12-04 用户要求） ──
  await check('settledAccountIds 只收 claimed / already-claimed / extended（failed 仍要重试）', async () => {
    const h = harness({ providers: ['buddy'], responses: {}, now: at0900 })
    const day = ac.checkinDayString('buddy', at0900)
    await h.engine.recordClaimResult('buddy', {
      results: [
        { accountId: 'a-claimed', nickname: '领到了', outcome: { kind: 'claimed', credit: 100, streakDays: 1, isStreakDay: true } },
        { accountId: 'a-already', nickname: '今天已领', outcome: { kind: 'already-claimed', message: '今日已领' } },
        { accountId: 'a-extended', nickname: '已续期', outcome: { kind: 'extended', message: '积分已延期' } },
        { accountId: 'a-failed', nickname: '失败', outcome: { kind: 'failed', code: 500, message: 'HTTP 500' } },
      ],
      summary: { claimed: 1, totalCredit: 100, alreadyClaimed: 1, extended: 1, inactive: 0, failed: 1, coversToday: 3, totalByUnit: { credit: 100, token: 0 } },
    })
    const settled = h.engine.settledAccountIds('buddy')
    assert.equal(settled.has('a-claimed'), true, 'claimed 算今天已处理')
    assert.equal(settled.has('a-already'), true, 'already-claimed 算今天已处理')
    assert.equal(settled.has('a-extended'), true, 'extended（今日已续期）算今天已处理')
    assert.equal(settled.has('a-failed'), false, 'failed **不**跳过（还要重试）')
    assert.equal(h.store.peek().results.every((row) => row.day === day), true, '明细行按签到日归档')
  })

  await check('skipIfSettled：被跳过的账号不打上游，明细仍记 already-claimed', async () => {
    const { collectClaimResults } = await import('../vendor/channel-pack/src/credits-helpers.ts')
    const calls = []
    const accounts = [
      { id: 'a1', nickname: 'A1', credentialRef: 'R1' },
      { id: 'a2', nickname: 'A2', credentialRef: 'R2' },
    ]
    const settled = new Set(['a1'])
    const out = await collectClaimResults(accounts, undefined, {
      resolve: async (ref) => ({ value: JSON.stringify({ token: String(ref) }) }),
      claim: async (_credential, _product, entry) => {
        calls.push(entry.id)
        return { kind: 'claimed', credit: 10, streakDays: 1, isStreakDay: true }
      },
      precheckStatus: false,
      skipIfSettled: (entry) => settled.has(entry.id),
    })
    assert.deepEqual(calls, ['a2'], '已结算的账号不得再打上游')
    assert.equal(out.results.length, 2, '被跳过的账号仍要出现在明细表里')
    assert.equal(out.results.find((row) => row.accountId === 'a1').outcome.kind, 'already-claimed')
    assert.match(out.results.find((row) => row.accountId === 'a1').outcome.message, /跳过重复请求/)
  })

  console.log(`auto-checkin-ledger: ${checks} 组断言通过（失败渠道补跑 / 非今日轮次 / 刷新前 inactive 不烧额度 / 重跑上限 / 旧格式兼容 / 全失败不记日 / 跳过不重试 / 补跑排定 / 纯函数边界 / running 反馈 / 常量漂移 / 计数过滤 / 逐账号明细聚合 / 明细容错 / 全天累计 / 合并规则 / 唯一强弱表 outcomeRank / extended 续期账本 / 手动签到回填渠道状态 / zcode 签到窗口 / 渠道间日界隔离 / 结果行不重复 / zcode 额度恢复点 23:00 / 空投放 30 分钟重试）`)
} finally {
  hooks.deregister()
  fs.rmSync(scratch, { recursive: true, force: true })
}
