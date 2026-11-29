import { modelAvailability } from '../../src/model-test.js'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { buildStats } from '../../src/core/stats.js'
import { generateKey } from '../../src/forward.js'
import { structuralRejection } from '../../src/trust.js'
import { publicModelVisibility, validateModelVisibility, isModelHidden } from '../../src/store.js'
import { COMBO_MEMBER_LIMIT } from '../../src/combos.js'
import { normalizeCombos, buildComboCatalog, isComboEntry } from '../../src/combos.js'
import {
  CUSTOM_ENDPOINTS_FILE,
  loadCustomEndpoints,
  normalizeBaseUrl,
  normalizeCustomEndpoints,
  probeCustomEndpoint,
  redactKeysInText,
  saveCustomEndpoints,
  serializeCustomEndpointForRpc,
} from './custom-endpoints.mjs'

const PREFIX = '/api/management'
const BOOTSTRAP_MS = 10 * 60_000
const SESSION_MS = 8 * 60 * 60_000
const MAX_BODY_BYTES = 16 * 1024
/**
 * 登录限速（审计 P1）：`/session` 此前**零限速** —— 唯一 429 是
 * `sessions.size >= 64`，那只限制「已有会话数」，猜密码可以无限打。
 *
 * 内存级滑动窗口、双维度（来源 IP + 全局），不引依赖：
 * - 每来源 5 次失败 / 分钟（局域网单机场景，够用且不误伤）；
 * - 全局 30 次失败 / 分钟（防止换 IP 横向打）；
 * - **只有密码错误才计数**，成功登录清零该来源；
 * - 阈值与时钟都可通过 `createLoginThrottle` 注入，测试无需等真实时间。
 */
const LOGIN_WINDOW_MS = 60_000
const LOGIN_SOURCE_LIMIT = 5
const LOGIN_GLOBAL_LIMIT = 30
const ASSETS = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
])
const SECURITY_HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
}

function fail(statusCode, message) {
  return Object.assign(new Error(message), { statusCode })
}

/**
 * save 前的 key 继承（见 customEndpoints.save 路由内注释）：前端只持有脱敏
 * 视图（label + tail），回传条目不带明文时按条目 id 并回原明文。
 */
function mergeCustomEndpointKeys(incoming, previous) {
  if (previous === undefined || previous.apiKeys.length === 0) return incoming
  if (!Array.isArray(incoming.apiKeys)) return incoming
  const previousById = new Map(previous.apiKeys.map(entry => [entry.id, entry]))
  const merged = incoming.apiKeys.map(item => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return item
    if (typeof item.key === 'string' && item.key.trim() !== '') return item
    if (typeof item.id !== 'string') return item
    const old = previousById.get(item.id)
    if (old === undefined) return item
    return { ...item, key: old.key }
  })
  return { ...incoming, apiKeys: merged }
}

function matches(actual, expected) {
  if (typeof actual !== 'string' || typeof expected !== 'string' || expected === '') return false
  const left = Buffer.from(actual)
  const right = Buffer.from(expected)
  return left.length === right.length && crypto.timingSafeEqual(left, right)
}

/**
 * 读请求体（审计 P3）——超限后必须**排干**再回 413。
 *
 * 旧实现用 `for await` + 超限直接 `throw`：异步迭代器提前 `return` 会销毁
 * `IncomingMessage`（进而销毁 socket），413 可能写不回去，客户端只看到连接
 * 重置而不是状态码。现在改成事件式读取：超限后不再缓存，但让 `data` 事件
 *（`req.resume()` 等价语义）把剩余数据流完，再在 `end` 时拒绝，保证响应
 * 一定送得出去。调用方（handleRequest）对 413 还会显式带 `Connection: close`。
 */
function readBody(req, limit = MAX_BODY_BYTES) {
  const contentType = String(req.headers['content-type'] ?? '').toLowerCase()
  if (!contentType.startsWith('application/json')) return Promise.reject(fail(415, '请求必须使用 application/json'))
  return new Promise((resolve, reject) => {
    let bytes = 0
    let overflowed = false
    let settled = false
    const chunks = []
    const finish = fn => value => { if (!settled) { settled = true; fn(value) } }
    const done = finish(resolve)
    const stop = finish(reject)
    req.on('data', chunk => {
      bytes += chunk.length
      if (bytes > limit) {
        // 丢弃已缓存的片段，继续消费（不再 push）—— drain 完再回 413。
        if (!overflowed) { overflowed = true; chunks.length = 0 }
        req.resume()
        return
      }
      chunks.push(chunk)
    })
    req.once('end', () => {
      if (overflowed) { stop(fail(413, '请求内容过大')); return }
      let value
      try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
      catch { stop(fail(400, '请求不是有效 JSON')); return }
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        stop(fail(400, '请求必须是 JSON 对象'))
        return
      }
      done(value)
    })
    req.once('error', error => stop(error))
    // 客户端中途断开（未完整传完）：别让 handler 永远挂着；
    // 响应写不出去由上层 `res.destroyed` 判定兜住。
    req.once('close', () => { if (!req.complete) stop(fail(400, '请求已中断')) })
  })
}

function validateSettings(patch) {
  const visibility = validateModelVisibility(patch)
  const booleans = new Set(['enabled', 'exposeRegionModels', 'streamRecovery', 'standaloneProbe', 'standaloneLanEnabled'])
  // defaultMaxTokens 上限 524288（2026-11-29 用户要求）：131072 是老默认，
  // 而 autoclaw（393216）等渠道的上游输出上限早已超过它 —— 用户设 524288
  // 让长输出任务跑满；每渠道实际生效值仍被 `Math.min(entry.maxOutput, …)`
  // 的双端钳制保护，不会把上限打到拒绝请求的渠道上。
  const numbers = { probeIntervalMinutes: [1, 1440], defaultMaxTokens: [512, 524288], standaloneLanPort: [0, 65535] }
  const result = {}
  for (const [key, value] of Object.entries(patch)) {
    if (Object.hasOwn(visibility, key)) { result[key] = visibility[key]; continue }
    if (booleans.has(key)) {
      if (typeof value !== 'boolean') throw fail(400, `${key} 必须是布尔值`)
    } else if (Object.hasOwn(numbers, key)) {
      const [min, max] = numbers[key]
      if (!Number.isInteger(value) || value < min || value > max) throw fail(400, `${key} 必须是 ${min} 到 ${max} 的整数`)
    } else if (key === 'combos') {
      /**
       * 路由链（2026-11-17，对齐插件版 `src/combos.js`）。
       *
       * 只校验「是不是数组」+ 单链成员上限（2026-11-19 决策二），逐项归一交给
       * `normalizeCombos` —— 它已经处理了非对象项、重复 id、空 models、未知
       * strategy、非法 stickyLimit。
       * ⚠️ 上限与 `POST /combos`（357 行）**必须一致**：这里若只验数组，
       * `POST /settings` 就成了绕过单链 ≤1000 检查的旁路（审计 🟡#35）。
       * 常量来自 `COMBO_MEMBER_LIMIT`，两处天然对齐。
       */
      if (!Array.isArray(value)) throw fail(400, 'combos 必须是数组')
      if (value.some(row => row !== null && typeof row === 'object' && Array.isArray(row.models) && row.models.length > COMBO_MEMBER_LIMIT)) {
        throw fail(400, `一条链最多引用 ${COMBO_MEMBER_LIMIT} 个模型`)
      }
    } else throw fail(400, `不支持的设置字段：${key}`)
    result[key] = value
  }
  return result
}

export function managementSettings(value) {
  return {
    ...publicModelVisibility(value),
    enabled: value.enabled !== false,
    exposeRegionModels: value.exposeRegionModels !== false,
    streamRecovery: value.streamRecovery !== false,
    standaloneProbe: value.standaloneProbe === true,
    standaloneLanEnabled: value.standaloneLanEnabled === true,
    standaloneLanPort: value.standaloneLanPort ?? 0,
    probeIntervalMinutes: value.probeIntervalMinutes ?? 15,
    defaultMaxTokens: value.defaultMaxTokens ?? 524288,
    combos: Array.isArray(value.combos) ? value.combos : [],
  }
}

/**
 * 面板密码的唯一口径（导出给 `service.mjs` 打启动日志，避免两处各写一份 trim）。
 *
 * ⚠️ 审计 P3：旧实现 `String(OFM_PASSWORD).trim()` 当密码 —— 带首尾空格的
 * 口令**永远登不上**，纯空格又会被当成「未设置」而直接免认证。
 * 现在：`trim() === ''` 只用于判定「是否设置」，比较一律用**原值**。
 */
export function panelPasswordState(value = process.env.OFM_PASSWORD) {
  const raw = String(value ?? '')
  return { password: raw, required: raw.trim() !== '', padded: raw !== raw.trim() }
}

/**
 * 归一化限速用的来源地址：`::ffff:127.0.0.1` → `127.0.0.1`，
 * 丢掉 IPv6 的 zone id，其余（含 `::1`）原样保留。
 */
export function normalizeSourceAddress(value) {
  const raw = String(value ?? '').trim().toLowerCase()
  if (raw === '') return 'unknown'
  const address = raw.includes('%') ? raw.slice(0, raw.indexOf('%')) : raw
  return address.startsWith('::ffff:') && address.includes('.') ? address.slice(7) : address
}

/**
 * 内存级登录失败滑动窗口（无依赖）。
 *
 * @param {{ now?: () => number, windowMs?: number, sourceLimit?: number, globalLimit?: number }} [options]
 */
export function createLoginThrottle({
  now = () => Date.now(), windowMs = LOGIN_WINDOW_MS,
  sourceLimit = LOGIN_SOURCE_LIMIT, globalLimit = LOGIN_GLOBAL_LIMIT,
} = {}) {
  /** 只记录**失败**时间戳，成功登录由 `reset` 清掉本来源。 */
  const failures = new Map()
  const globalFailures = []
  const prune = (list, at) => {
    while (list.length > 0 && at - list[0] >= windowMs) list.shift()
    return list
  }
  const active = source => prune(failures.get(source) ?? [], now())
  return {
    /**
     * @returns {{allowed: boolean, scope?: 'source'|'global', retryAfterMs?: number}}
     */
    check(source) {
      const at = now()
      prune(globalFailures, at)
      const own = active(source)
      if (own.length >= sourceLimit) {
        return { allowed: false, scope: 'source', retryAfterMs: Math.max(0, own[0] + windowMs - at) }
      }
      if (globalFailures.length >= globalLimit) {
        return { allowed: false, scope: 'global', retryAfterMs: Math.max(0, globalFailures[0] + windowMs - at) }
      }
      return { allowed: true }
    },
    fail(source) {
      const at = now()
      let own = failures.get(source)
      if (own === undefined) { own = []; failures.set(source, own) }
      prune(own, at).push(at)
      prune(globalFailures, at).push(at)
      // 来源数有界：窗口内已无失败的条目顺手回收，避免长期运行的 Map 膨胀。
      if (failures.size > 64) {
        for (const [key, list] of failures) if (prune(list, at).length === 0) failures.delete(key)
      }
    },
    reset(source) { failures.delete(source) },
    /** 只读快照，供测试/诊断确认窗口状态。 */
    snapshot(source) {
      const at = now()
      return { source: active(source).length, global: prune(globalFailures, at).length, windowMs }
    },
  }
}

/** 判断请求是否经 HTTPS（反代 `x-forwarded-proto` 或直连 TLS）。 */
function secureRequest(req) {
  if (req.socket?.encrypted === true) return true
  const forwarded = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase()
  return forwarded === 'https'
}

/** 管理读写要求鉴权；登录恢复仅允许同源页面触发固定本机动作。 */
export function createManagement({
  stores, runtime, channels, info, onSettingsChanged,
  logger = console, loginThrottle = createLoginThrottle(),
}) {
  // loginTerminal / openLoginTerminal 已随 /login/terminal 路由删除（决策三）；
  // login-terminal.mjs 文件与测试保留为实现库，不进运行路径。
  let bootstrap = { token: crypto.randomBytes(32).toString('base64url'), until: Date.now() + BOOTSTRAP_MS }
  const sessions = new Map()
  let cookieName
  let closed = false
  const loginPlatform = process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : 'unsupported'
  const assets = new Map([...ASSETS].map(([url, [file, type]]) => [
    url, { type, body: file === 'index.html'
      ? Buffer.from(fs.readFileSync(new URL(`./web/${file}`, import.meta.url), 'utf8')
        .replace('data-login-platform="unsupported"', `data-login-platform="${loginPlatform}"`))
      : fs.readFileSync(new URL(`./web/${file}`, import.meta.url)) },
  ]))
  // 只公开构建清单中经过路径校验的 JS/CSS，绝不按请求路径读取磁盘。
  const manifest = JSON.parse(fs.readFileSync(new URL('./web/assets.json', import.meta.url), 'utf8'))
  if (!Array.isArray(manifest) || manifest.some(name => typeof name !== 'string' || !/^[\w-]+\.(js|css)$/.test(name))) {
    throw new Error('独立端资源清单无效')
  }
  for (const name of manifest) assets.set(`/assets/${name}`, {
    type: name.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8',
    body: fs.readFileSync(new URL(`./web/${name}`, import.meta.url)),
  })
  const json = (res, status, payload, headers = {}) => {
    res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': 'application/json; charset=utf-8', ...headers })
    res.end(JSON.stringify(payload))
  }
  const cookie = req => {
    const parts = String(req.headers.cookie ?? '').split(';')
    return parts.map(value => value.trim()).find(value => value.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1)
  }
  /**
   * Cookie 属性与下发处**同一份**（审计 P2）：HTTPS 反代进来的请求加
   * `Secure`；局域网明文 HTTP 不加 —— 否则浏览器根本不会回传 Cookie，
   * 用户在 `--lan-panel` 下反而登不上。
   */
  const cookieAttributes = req => secureRequest(req) ? '; Secure' : ''
  const clearCookie = req => `${cookieName}=; Path=${PREFIX}; HttpOnly; SameSite=Strict; Max-Age=0${cookieAttributes(req)}`
  const pruneSessions = () => {
    for (const [id, until] of sessions) if (until <= Date.now()) sessions.delete(id)
  }
  /**
   * 面板**密码**（环境变量 `OFM_PASSWORD`，2026-11-17 用户要求）。
   *
   * ## 语义（用户原话）
   * 「把 api key 登录变成环境变量里面的 ofm_password 登录，127.0.0.1 和局域网都是，
   *  如果不设置，直接不需要认证，点退出后认证界面只有登录，没有输入密码，
   *  如果设置了，需要输入密码才能登录」面板令牌已更名为 OFM_PASSWORD
   *
   * 于是有两条互斥的形态：
   *
   * | `OFM_PASSWORD` | 行为 |
   * |---|---|
   * | 未设置 / 空 | **完全免认证** —— 回环与局域网一律直接进控制台；     * |               | 登录页只剩一个「登录」按钮（没有密码框） |
   * | 已设置 | 登录页输密码；`/v1/*` 推理**不受影响**，仍只认 LAN key |
   *
   * ## 为什么不再接受 API Key 登录
   * 此前 `forwardKey` 同时是「推理凭据」和「管理面凭据」，一个泄露两边全开。
   * 改成密码后两套凭据彻底分离：密码只解锁管理面，API Key 只调推理。
   *
   * ⚠️ 只有**空值 / 纯空白**才算未设置 —— 别的都当成真实密码（哪怕很短），
   *   不做长度校验：容器里 `-e OFM_PASSWORD=x` 也应当按用户本意生效。
   */
  const { password: panelPassword, required: panelPasswordRequired, padded: panelPasswordPadded } = panelPasswordState()
  if (panelPasswordRequired && panelPasswordPadded) {
    // 不含密码本身，只说明比较口径。
    logger.warn?.('our-free-model standalone: OFM_PASSWORD 含首尾空格，已按原值比较（含首尾空格）')
  }
  /** 登录页是否需要密码框。同时用于 `/auth` 这个**免认证**接口。 */
  const passwordRequired = () => panelPasswordRequired
  const authenticated = req => {
    // 未设密码 = 不认证任何人，也放行所有人（用户明确要求「直接不需要认证」）。
    if (!passwordRequired()) return true
    const bearer = /^Bearer (.+)$/i.exec(String(req.headers.authorization ?? ''))?.[1]
    // 脚本 / 自动化可以用密码当 Bearer 调管理 API。
    if (matches(bearer, panelPassword)) return true
    pruneSessions()
    return sessions.has(cookie(req))
  }
  const persist = patch => {
    const previous = stores.settings.get()
    stores.settings.update(patch)
    stores.settings.flush()
    if (stores.settings.writeFailed) {
      // 不向页面谎报保存成功；保留原运行配置并由后续写入重试落盘。
      stores.settings.value = previous
      throw fail(500, '无法保存设置，请检查数据目录权限和磁盘空间')
    }
  }
  /**
   * 自定义接口的**当前落盘真值**（读路径每次重读文件：与 /combos 每次读设置
   * 同一 freshness 口径，多窗口编辑不互相覆盖）。
   */
  const customEndpointRows = () => loadCustomEndpoints(info().dataDir)
  const summary = () => {
    const state = runtime.state()
    const available = stores.availability.get()
    const routable = new Set(runtime.publicModelRows().map(entry => entry.id))
    return {
      ...info(),
      channels: channels?.state(),
      settings: managementSettings(stores.settings.get()),
      catalogSyncedAt: stores.settings.get().catalogSyncedAt ?? 0,
      probedAt: available.at ?? 0,
      catalog: state.catalog.map(entry => {
        const measured = modelAvailability(entry.id, available, Boolean(entry.channel))
        return ({
        id: entry.id, name: entry.name, channel: entry.channel ?? 'anonymous',
        vision: entry.vision === true, reasoning: entry.reasoning === true || (entry.reasoning !== null && typeof entry.reasoning === 'object'),
        contextWindow: entry.contextWindow ?? entry.context_window, maxOutput: entry.maxOutput ?? entry.max_tokens,
        routable: routable.has(entry.id),
        hiddenByUser: isModelHidden(entry, state.settings),
        hiddenByGroup: isModelHidden(entry, { ...state.settings, hiddenModelIds: [] }),
        ...measured, availability: measured.availabilitySource === 'listing' ? 'listed' : measured.availability,
      }) }),
    }
  }

  async function route(req, res, pathname) {
    const method = req.method ?? 'GET'
    /**
     * `POST /login/terminal` 已删除（2026-11-19 决策三）。
     *
     * 它是免鉴权端点（原在鉴权网关之前，仅靠 Origin/Sec-Fetch-Site 防护，
     * curl 可整体伪造），且功能已死：密码迁移（OFM_PASSWORD）后
     * `/session` 只认密码，终端助手复制的 `forwardKey` 对登录无用；
     * 前端也已不调用（grep 零命中）。审计 🟡#33/#34 两条发现一并消解。
     * `login-terminal.mjs` 文件与测试保留（实现干净、有覆盖），
     * 但不再进运行路径 —— 将来要清理连同 prepare-desktop / pack-standalone
     * 的清单项一起。
     */
    /**
     * `GET /auth` —— **免认证**，只回答「这个面板要不要密码」。
     *
     * 为什么需要单独一条：登录页渲染时还没有任何会话，拿不到 summary；
     * 而表单要不要显示密码框完全取决于 `OFM_PASSWORD` 是否设置。
     * 把这条放在 `authenticated()` 之前是有意的 —— 它不泄露任何秘密，
     * 只暴露一个布尔值（攻击者本来也能从前端行为看出来）。
     */
    if (method === 'GET' && pathname === `${PREFIX}/auth`) {
      json(res, 200, { required: passwordRequired() })
      return
    }
    if (method === 'POST' && pathname === `${PREFIX}/session`) {
      const source = normalizeSourceAddress(req.socket?.remoteAddress)
      const limit = loginThrottle.check(source)
      if (!limit.allowed) {
        /**
         * 命中限速：先排水再回 429，避免客户端还在上传时连接被重置。
         * ⚠️ 日志只写来源与限速维度，**绝不写请求体**（里面是密码）。
         */
        req.resume()
        logger.warn?.(`管理面登录限速：来源 ${source} ${limit.scope === 'global' ? '全局' : '失败次数'}超限，拒绝本次尝试`)
        throw Object.assign(fail(429, '登录尝试过于频繁，请稍后重试'), {
          retryAfter: Math.max(1, Math.ceil(limit.retryAfterMs / 1000)),
        })
      }
      const body = await readBody(req)
      const validBootstrap = bootstrap !== null && bootstrap.until > Date.now() && matches(body.bootstrapToken, bootstrap.token)
      /**
       * 三种进入方式，按用户 2026-11-17 的要求收敛为**密码优先**：
       * 1. 未设 `OFM_PASSWORD` → 直接放行（登录页只有一个「登录」按钮，`body.password` 为空）
       * 2. 设了 → 校验 `body.password`（同时容忍 `body.key`，便于既有脚本与
       *    `#login=` 一次性链接复用同一入口）
       * 3. 一次性 bootstrap 链接（本机 CLI 打印）继续有效，不受密码影响
       */
      const passwordOk = !passwordRequired()
        || matches(body.password, panelPassword)
        || matches(body.key, panelPassword)
      if (!validBootstrap && !passwordOk) {
        // 失败计数**只在真正尝试了密码**时累加（bootstrap 链接失效不计入，
        // 它是 256bit 随机串，猜不出来）。成功登录会在下面清零该来源。
        if (passwordRequired() && (body.password !== undefined || body.key !== undefined)) loginThrottle.fail(source)
        throw fail(401, passwordRequired() ? '密码不正确' : '登录链接已失效')
      }
      pruneSessions()
      if (sessions.size >= 64) throw fail(429, '管理会话过多，请稍后重试')
      if (validBootstrap) bootstrap = null
      loginThrottle.reset(source)
      const id = crypto.randomBytes(32).toString('base64url')
      sessions.set(id, Date.now() + SESSION_MS)
      const secure = secureRequest(req)
      json(res, 200, { ok: true, transportInsecure: !secure }, {
        'set-cookie': `${cookieName}=${id}; Path=${PREFIX}; HttpOnly; SameSite=Strict; Max-Age=${SESSION_MS / 1000}${cookieAttributes(req)}`,
      })
      return
    }
    if (!authenticated(req)) throw fail(401, '请先登录管理页面')
    if (method === 'POST' && pathname === `${PREFIX}/logout`) {
      await readBody(req)
      sessions.delete(cookie(req))
      json(res, 200, { ok: true }, { 'set-cookie': clearCookie(req) })
    } else if (method === 'GET' && pathname === `${PREFIX}/summary`) {
      json(res, 200, summary())
    } else if (method === 'GET' && pathname === `${PREFIX}/stats`) {
      // ⚠️ `includeCacheRead` 必须与插件设置页同口径（用户 2026-10-25 要求
      // 「今日消耗 / 累计消耗 / 消耗分布 / 用量一览的总 token 都算上缓存」）。
      // 缺了这个选项，独立端与插件看板的总量会系统性差一截 —— 缓存读同样是
      // 模型真实处理过的 token，只是计费打折。口径来源见 src/core/stats.js。
      json(res, 200, buildStats(stores.stats.get(), runtime.catalog, { includeCacheRead: true }))
    } else if (method === 'POST' && pathname === `${PREFIX}/channels/rpc` && channels) {
      // 渠道备份导入包含多账号凭据，仍限制总大小，但不能套设置表单的 16KB。
      const body = await readBody(req, 8 * 1024 * 1024)
      if (body.method === 'gateway.getEnabled' || body.method === 'gateway.setEnabled') {
        if (body.method === 'gateway.setEnabled') {
          if (typeof body.payload?.enabled !== 'boolean') throw fail(400, 'enabled 必须是布尔值')
          persist({ enabled: body.payload.enabled })
          await onSettingsChanged()
        }
        const base = new URL(info().baseUrl)
        json(res, 200, { ok: true, value: {
          enabled: stores.settings.get().enabled !== false, running: stores.settings.get().enabled !== false,
          blockedByEnv: false, address: { host: base.hostname, port: Number(base.port) },
          apiKey: { value: stores.settings.get().forwardKey, path: `${info().dataDir}/settings.json`, fromEnv: false },
          models: runtime.publicModelRows(), modelsSource: 'catalog',
        } })
      } else {
        const controller = new AbortController()
        const abort = () => controller.abort()
        res.once('close', abort)
        try { json(res, 200, await channels.rpc(body, controller.signal)) }
        finally { res.removeListener('close', abort) }
      }
    } else if (method === 'POST' && pathname === `${PREFIX}/settings`) {
      const patch = validateSettings(await readBody(req))
      persist(patch)
      await onSettingsChanged()
      json(res, 200, { settings: managementSettings(stores.settings.get()), lan: info().lan })
    }
    /**
     * 路由（降级链）—— 结构与插件端 `index.js` 的 `combos.list` / `save` / `preview`
     * 一一对应（2026-11-17 用户要求「把插件端功能全部读一遍再改」「轮询可以添加
     * 渠道的成员等等」）。
     *
     * ## 三个端点，为什么不是一个
     * - `GET  /combos`          —— 链路 + **候选模型** + **解析结果(usable)**
     * - `POST /combos`          —— 整表替换，回写 `usable`
     * - `POST /combos/preview`  —— 编辑器里「链路能力交集」的实时预览
     *
     * 预览必须单独一条：它算的是**还没保存**的草稿链，不能借道 GET。
     */
    const comboModels = () => {
      /**
       * 候选 = 本服务的全部真实模型，排除链路自身（**链路不能嵌套**：
       * `buildComboCatalog` 建索引时就跳过 combo 行，嵌套只会变成死成员）。
       *
       * ⚠️ 与插件端同步的一条规则：推理总开关关闭（`settings.enabled === false`）
       * 时，免费车道与 Kilo 的模型实际不可用（adapter 会拦），候选里再列出来
       * 只会误导 —— 排除「无 channel 字段（免费车道）」与 `channel === 'kilo'`
       * 两类行。渠道模型不受该开关影响。
       *
       * `provider` 是分组的键：同名 GLM-5.3 会来自好几家，平铺成一列时用户
       * 无从分辨，必须按供应商分组展示。
       */
      const enabled = stores.settings.get().enabled !== false
      return runtime.catalog
        .filter(entry => !isComboEntry(entry))
        .filter(entry => enabled || (entry.channel !== undefined && entry.channel !== 'kilo'))
        .map(entry => ({
          id: entry.id,
          name: entry.name ?? entry.id,
          channel: entry.channel ?? 'free',
          vision: entry.vision === true,
          contextWindow: entry.contextWindow,
          maxOutput: entry.maxOutput,
          ...entry.provider === undefined ? {} : { provider: entry.provider },
        }))
    }
    /** 链路的解析结果：`models` 是**当前目录里查得到**的成员，带能力交集。 */
    const comboUsable = () => runtime.catalog
      .filter(entry => isComboEntry(entry))
      .map(entry => ({
        id: entry.id, name: entry.name, models: entry.combo,
        contextWindow: entry.contextWindow, maxOutput: entry.maxOutput, vision: entry.vision === true,
      }))

    if (method === 'GET' && pathname === `${PREFIX}/combos`) {
      json(res, 200, {
        combos: normalizeCombos(stores.settings.get().combos),
        models: comboModels(),
        usable: comboUsable(),
        strategies: ['fallback', 'round-robin'],
      })
    } else if (method === 'POST' && pathname === `${PREFIX}/combos/preview`) {
      const body = await readBody(req)
      if (!Array.isArray(body.models)) throw fail(400, 'models 必须是模型 id 数组')
      if (body.models.length > COMBO_MEMBER_LIMIT) throw fail(400, `一条链最多引用 ${COMBO_MEMBER_LIMIT} 个模型`)
      const rows = buildComboCatalog(normalizeCombos([{ name: 'preview', models: body.models }]), runtime.catalog)
      const row = rows[0]
      json(res, 200, {
        capacity: row === undefined ? null : {
          contextWindow: row.contextWindow, maxOutput: row.maxOutput, vision: row.vision === true,
        },
      })
    } else if (method === 'POST' && pathname === `${PREFIX}/combos`) {
      /**
       * 整表替换（不是逐条 CRUD）：前端编辑器天然持有完整列表，逐条增删会引入
       * 「删到一半失败」的中间态。**非法项由 `normalizeCombos` 归一丢弃**，
       * 所以一次失败的编辑最多被归一，不会把设置写坏。
       *
       * 链长上限 1000 与 preview 对齐 —— 无上限的链会被 `completeCombo` 顺序
       * 全走一遍，放大重试面。
       */
      const body = await readBody(req)
      if (!Array.isArray(body.combos)) throw fail(400, '请提供 combos 数组')
      for (const row of body.combos) {
        if (row !== null && typeof row === 'object' && Array.isArray(row.models) && row.models.length > COMBO_MEMBER_LIMIT) {
          throw fail(400, '一条链最多引用 1000 个模型')
        }
      }
      const rows = normalizeCombos(body.combos)
      persist({ combos: rows })
      await onSettingsChanged?.()
      json(res, 200, { combos: rows, usable: comboUsable() })
    } else if (method === 'GET' && pathname === `${PREFIX}/lan/key`) {
      json(res, 200, { key: stores.settings.get().standaloneLanKey ?? '' })
    } else if (method === 'POST' && pathname === `${PREFIX}/lan/key/rotate`) {
      const body = await readBody(req)
      if (body.confirm !== true || Object.keys(body).length !== 1) throw fail(400, 'LAN key rotation requires only confirm: true')
      persist({ standaloneLanKey: generateKey() })
      json(res, 200, { key: stores.settings.get().standaloneLanKey })
    } else if (method === 'GET' && pathname === `${PREFIX}/key`) {
      json(res, 200, { key: stores.settings.get().forwardKey })
    } else if (method === 'POST' && pathname === `${PREFIX}/key/rotate`) {
      const body = await readBody(req)
      if (body.confirm !== true) throw fail(400, '请确认轮换 API Key')
      const id = cookie(req)
      persist({ forwardKey: generateKey() })
      // 仅当前管理会话保留；旧密钥与其他会话立即失效。
      const until = sessions.get(id)
      sessions.clear()
      if (until) sessions.set(id, until)
      bootstrap = null
      json(res, 200, { key: stores.settings.get().forwardKey })
    } else if (method === 'POST' && pathname === `${PREFIX}/models/refresh`) {
      const body = await readBody(req)
      if (body.probe !== undefined && typeof body.probe !== 'boolean') throw fail(400, 'probe 必须是布尔值')
      await runtime.refreshCatalog({ probe: body.probe === true, force: body.probe === true })
      json(res, 200, summary())
    } else if (method === 'POST' && pathname === `${PREFIX}/models/test`) {
      const body = await readBody(req)
      if (stores.settings.get().enabled === false) throw fail(503, '推理服务已暂停，请先在服务设置中启用')
      if (typeof body.model !== 'string' || body.model.length > 300) throw fail(400, '请选择有效模型')
      const controller = new AbortController()
      const abort = () => controller.abort()
      res.once('close', abort)
      try {
        const result = await runtime.testModel(body.model, undefined, { signal: controller.signal })
        if (!controller.signal.aborted) json(res, 200, result)
      } catch (error) {
        if (!controller.signal.aborted) throw fail(error.status === 404 ? 404 : error.code === 'TIMEOUT' ? 504 : 502, String(error.message ?? '模型测试失败'))
      } finally {
        res.removeListener('close', abort)
      }
    } else if (method === 'GET' && pathname === `${PREFIX}/customEndpoints.list`) {
      json(res, 200, { endpoints: customEndpointRows().map(serializeCustomEndpointForRpc) })
    } else if (method === 'POST' && pathname === `${PREFIX}/customEndpoints.save`) {
      /**
       * 整表替换（与插件端 RPC `customEndpoints.save` 同语义，也同 /combos）：
       * id 缺失/不认识的条目 = 新增（分配 custom-<hex>）；内存里有、本次没带
       * 的 = 删除。
       *
       * ⚠️ key 继承做在这一层：`list` 只回 tail 尾 4 位，前端没有明文 ——
       * 编辑一条接口但不重输旧 key 时回传条目只有 id/label/enabled/tail，
       * 直接 normalize 会把无明文条目当非法丢弃，一次保存清空整张 key 表。
       * 规则：条目带非空明文以输入为准；不带明文且 id 对上已有条目 → 注入
       * 原明文；前端没回传的 key = 用户删了它（整表替换语义不变）。
       */
      const body = await readBody(req)
      if (!Array.isArray(body.endpoints)) throw fail(400, 'endpoints 必须是数组（整表替换）')
      const dataDir = info().dataDir
      const existing = loadCustomEndpoints(dataDir)
      const existingById = new Map(existing.map(row => [row.id, row]))
      const seenIds = new Set()
      const next = []
      for (const raw of body.endpoints) {
        if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) continue
        const incomingId = typeof raw.id === 'string' && raw.id.startsWith('custom-') ? raw.id : undefined
        const id = incomingId !== undefined && existingById.has(incomingId)
          ? incomingId
          : (() => {
            let generated = `custom-${crypto.randomBytes(4).toString('hex')}`
            while (existingById.has(generated) || seenIds.has(generated)) generated = `custom-${crypto.randomBytes(4).toString('hex')}`
            return generated
          })()
        if (seenIds.has(id)) continue
        seenIds.add(id)
        const merged = mergeCustomEndpointKeys(raw, existingById.get(id))
        const [normalized] = normalizeCustomEndpoints([{ ...merged, id }])
        if (normalized === undefined) continue
        next.push({ ...normalized, createdAt: existingById.get(id)?.createdAt ?? normalized.createdAt })
      }
      try {
        saveCustomEndpoints(dataDir, next)
      } catch (error) {
        throw fail(500, `写入 ${CUSTOM_ENDPOINTS_FILE} 失败: ${error instanceof Error ? error.message : String(error)}`)
      }
      json(res, 200, { endpoints: next.map(serializeCustomEndpointForRpc) })
    } else if (method === 'POST' && pathname === `${PREFIX}/customEndpoints.setStrategy`) {
      const body = await readBody(req)
      if (typeof body.id !== 'string' || body.id === '') throw fail(400, 'id 必填')
      if (body.strategy !== 'sequential' && body.strategy !== 'round-robin') throw fail(400, 'strategy 只能是 sequential 或 round-robin')
      const dataDir = info().dataDir
      const current = loadCustomEndpoints(dataDir)
      const target = current.find(row => row.id === body.id)
      if (target === undefined) throw fail(404, `接口 ${body.id} 不存在`)
      const stickyRaw = typeof body.stickyLimit === 'number' ? body.stickyLimit : Number(body.stickyLimit)
      const next = current.map(row => row.id === body.id
        ? {
          ...row,
          strategy: body.strategy,
          ...(Number.isFinite(stickyRaw) && stickyRaw >= 1 ? { stickyLimit: Math.min(1000, Math.trunc(stickyRaw)) } : {}),
        }
        : row)
      try { saveCustomEndpoints(dataDir, next) } catch (error) {
        throw fail(500, `写入 ${CUSTOM_ENDPOINTS_FILE} 失败: ${error instanceof Error ? error.message : String(error)}`)
      }
      const updated = next.find(row => row.id === body.id)
      json(res, 200, { endpoint: updated === undefined ? undefined : serializeCustomEndpointForRpc(updated) })
    } else if (method === 'POST' && pathname === `${PREFIX}/customEndpoints.test`) {
      /**
       * 测连：已存 id（用第一条 enabled key）或表单裸参数（baseUrl/protocol/
       * apiKey，保存前验证，不落盘）。与插件端 RPC `customEndpoints.test`
       * 同契约：返回 ok/message（脱敏后），上游失败也算 HTTP 200。
       */
      const body = await readBody(req)
      let baseUrl
      let protocol
      let apiKey
      if (typeof body.id === 'string' && body.id !== '') {
        const target = loadCustomEndpoints(info().dataDir).find(row => row.id === body.id)
        if (target === undefined) throw fail(404, `接口 ${body.id} 不存在`)
        baseUrl = target.baseUrl
        protocol = target.protocol
        const firstKey = target.apiKeys.find(entry => entry.enabled !== false)
        if (firstKey === undefined) throw fail(400, '该接口没有可用的 API Key')
        apiKey = firstKey.key
      } else {
        baseUrl = normalizeBaseUrl(body.baseUrl)
        if (baseUrl === undefined) throw fail(400, 'baseUrl 必须是可解析的 http(s) URL')
        protocol = body.protocol === 'reasoning' ? 'reasoning' : 'openai'
        if (typeof body.apiKey !== 'string' || body.apiKey.trim() === '') throw fail(400, 'apiKey 必填')
        apiKey = body.apiKey.trim()
      }
      const probe = {
        id: 'custom-test', name: 'test', baseUrl, protocol,
        apiKeys: [{ id: 'key-test', key: apiKey, enabled: true }],
        strategy: 'sequential', stickyLimit: 10, enabled: true,
        models: typeof body.model === 'string' && body.model.trim() !== '' ? [{ id: body.model.trim() }] : [],
        createdAt: Date.now(),
      }
      try {
        const detail = await probeCustomEndpoint(probe)
        json(res, 200, { ok: true, detail: redactKeysInText(detail, probe.apiKeys) })
      } catch (error) {
        json(res, 200, { ok: false, error: redactKeysInText(error instanceof Error ? error.message : String(error), probe.apiKeys) })
      }
    } else throw fail(404, '管理接口不存在')
  }

  return {
    setPort(port) { cookieName = `ofm_management_${port}` },
    get bootstrapFragment() { return bootstrap === null ? '' : `#login=${bootstrap.token}` },
    async handleRequest(req, res) {
      const pathname = new URL(req.url ?? '/', 'http://localhost').pathname
      const asset = assets.get(pathname)
      const isApi = pathname === PREFIX || pathname.startsWith(`${PREFIX}/`)
      if (!asset && !isApi) return false
      // 不接受插件专用 dsh-app Referer；独立管理只允许本页面的 HTTP 来源。
      const referer = req.headers.referer
      const origin = req.headers.origin
      const malformedSource = [referer, origin].some(value => value !== undefined && (
        typeof value !== 'string' || !value.startsWith('http://')
      ))
      if (closed || !cookieName) json(res, 503, { error: '服务正在停止或启动' })
      else if (malformedSource || structuralRejection(req) !== undefined) json(res, 403, { error: '管理接口仅允许本机同源访问' })
      else if (asset) {
        if (req.method !== 'GET' && req.method !== 'HEAD') json(res, 405, { error: '资源仅支持 GET 或 HEAD' })
        else {
          res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': asset.type })
          res.end(req.method === 'HEAD' ? undefined : asset.body)
        }
      } else {
        try { await route(req, res, pathname) } catch (error) {
          if (!res.destroyed && !res.headersSent) {
            /**
             * 413（请求体超限）与 429（登录限速）显式 `Connection: close`：
             * 这两种场景客户端通常还有未发完/未读的数据，主动断连比让
             * keep-alive 半途复用更可预期。429 另带 `Retry-After`。
             */
            const headers = {}
            if (error.retryAfter !== undefined) headers['retry-after'] = String(error.retryAfter)
            if (error.statusCode === 413 || error.statusCode === 429) headers.connection = 'close'
            json(res, error.statusCode ?? 500, {
              error: error.statusCode ? error.message : '管理操作失败，请查看服务日志',
            }, headers)
          }
        }
      }
      return true
    },
    dispose() { closed = true; bootstrap = null; sessions.clear() },
  }
}
