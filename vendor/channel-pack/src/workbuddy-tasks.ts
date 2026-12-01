/**
 * WorkBuddy 日常收益自动化（P1：连签 + 猫猫旅行）。
 *
 * ## 上游契约来源
 *
 * 全部对齐 magpie 的 `magpie-workbuddy-tasks@0.4.6`（`engine/streak.mjs`、
 * `engine/travel.mjs`、`engine/identity.mjs`、`engine/constants.mjs`）——
 * 那是与 `workbuddy2api-hub` 的 Python 源逐字对齐过的实现。这里只搬 P1 需要的
 * 三条链路，**不搬**小程序链/运营活动/夜猫子/盲盒（事件指纹与活动契约复杂度
 * 高一个量级，且最容易随上游漂移）。
 *
 * | 动作 | 方法与路径 | 域名 |
 * |---|---|---|
 * | 连登状态 | `GET /activity/growth/streak` | chat（copilot.tencent.com） |
 * | 连登日历 | `GET /activity/growth/heatmap` | chat |
 * | 用补签卡 | `POST /activity/growth/makeup-cards/use` `{target_date}` | chat |
 * | 新手礼包 | `POST /billing/meter/claim-gift` `{}` | bill（www.codebuddy.cn） |
 * | 活动补偿 | `POST /billing/meter/claim-compensation` `{}` | bill |
 * | 旅行状态 | `GET /activity/growth/buddy/travel/status` | chat |
 * | 旅行派出 | `POST /activity/growth/buddy/travel/depart` `{location_id}` | chat |
 * | 旅行领奖 | `POST /activity/growth/buddy/travel/claim` `{}` | chat |
 *
 * ## 两条铁律（照抄参考实现，不是可选项）
 *
 * 1. **403 / code 11140 立即冻结**该账号，后续所有腿跳过，**绝不自动冷却重试**
 *    —— 上游的风控是账号级、且同设备连坐，自动重试只会拉更多账号下水。
 * 2. **良性业务 403 必须先放行**（`no active buddy`、连登天数不足…）：上游把
 *    一部分业务拒绝也回 HTTP 403，误判成风控会让常态操作把账号冻住，只能人工解冻。
 */
import { randomBytes, randomUUID } from 'node:crypto'

import type { BuddyCredential } from './buddy.js'
import {
  WORKBUDDY_TASK_MIN_GAP_MS,
  appendWorkbuddyTaskLog,
  saveWorkbuddyTasksState,
  type WorkbuddyTaskLeg,
  type WorkbuddyTasksState,
} from './workbuddy-tasks-store.js'

/** 对话域（成长中心的一切读写都在这）。 */
export const WORKBUDDY_CHAT_BASE = 'https://copilot.tencent.com'
/** 计费域（礼包/补偿）。 */
export const WORKBUDDY_BILL_BASE = 'https://www.codebuddy.cn'
/** 桌面端身份常量（2026-10-18 实跑抓包口径）。 */
export const WORKBUDDY_DESKTOP_VERSION = '5.8.3'
export const WORKBUDDY_DESKTOP_UA = 'WorkBuddy/5.8.3 WorkBuddy/5.8.3 CLI/2.161.0'
const CN_ORIGIN = 'https://www.codebuddy.cn'

/**
 * 良性业务 403 的白名单（**精确全等**，归一后比较）。
 *
 * 刻意不做子串包含：兄弟实现用 `"天数不足" in msg` 会把「权限不足」这类真风控
 * 文案也放行。宁可少放行，绝不放松红线。
 */
export const BENIGN_403_MESSAGES: readonly string[] = [
  'no active buddy',
  '连登天数不足',
  '今日已领取',
  '已经领取',
  '已领取',
  '次数不足',
  '积分不足',
]

export function isBenign403Message(message: string): boolean {
  const normalized = String(message ?? '').trim().toLowerCase()
  return normalized !== '' && BENIGN_403_MESSAGES.some(item => item.toLowerCase() === normalized)
}

export interface WorkbuddyAccountHandle {
  /** 账号池 id（`workbuddy-xxxxxxxx`）。 */
  id: string
  /** 展示名（日志用）。 */
  nickname: string
  /** 凭据。 */
  credential: BuddyCredential
}

export interface WorkbuddyCallResult {
  ok: boolean
  data?: Record<string, unknown>
  msg: string
  status: number
  /** 账号级风控（403 / 11140）。调用方必须冻结该账号。 */
  restricted: boolean
  /** 上游把业务拒绝也回 403 的情况（不是风控）。 */
  benign403: boolean
}

/** 上游返回体的信封（`{code,msg,data}`）。 */
function parseEnvelope(text: string): { code: number; msg: string; data?: Record<string, unknown> } {
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { code: -1, msg: '响应不是对象' }
    const record = parsed as Record<string, unknown>
    const code = Number.isFinite(Number(record.code)) ? Number(record.code) : 0
    const msg = typeof record.msg === 'string' ? record.msg : (typeof record.message === 'string' ? record.message : '')
    const data = typeof record.data === 'object' && record.data !== null && !Array.isArray(record.data)
      ? record.data as Record<string, unknown>
      : undefined
    return { code, msg, data }
  } catch {
    return { code: -1, msg: '响应不是 JSON' }
  }
}

/** 32 位 hex（参考实现用它当消息 id / trace id）。 */
const hex32 = (): string => randomBytes(16).toString('hex')

/**
 * 桌面端 chat 头族（`identity.chatHeaders` 的 CN 分支）。
 *
 * ⚠️ 这些头不是装饰：上游按 `X-IDE-*` / `X-Agent-*` / `X-Domain` 判断「是不是
 * 官方桌面客户端」。缺了它们，请求可能直接落到「非授权客户端」分支。
 */
export function workbuddyChatHeaders(credential: BuddyCredential, now = Date.now()): Record<string, string> {
  const uid = String(credential.user_id ?? 'anonymous')
  const domain = String(credential.domain ?? '').trim() || 'copilot.tencent.com'
  const messageId = hex32()
  const trace = hex32()
  const span = hex32().slice(0, 16)
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/plain, */*',
    'X-Requested-With': 'XMLHttpRequest',
    Origin: CN_ORIGIN,
    Referer: `${CN_ORIGIN}/`,
    'X-CodeBuddy-Request': '1',
    'Accept-Language': 'zh-CN',
    'X-Agent-Intent': 'craft',
    'X-Agent-Purpose': 'conversation',
    'X-Agent-Type': 'main',
    'X-IDE-Name': 'WorkBuddy',
    'X-IDE-Type': 'WorkBuddy',
    'X-IDE-Version': WORKBUDDY_DESKTOP_VERSION,
    'X-Private-Data': 'true',
    'X-Product': 'SaaS',
    'X-Domain': domain,
    'User-Agent': WORKBUDDY_DESKTOP_UA,
    'X-User-Id': uid,
    Authorization: `Bearer ${String(credential.access_token ?? '')}`,
    'X-Conversation-ID': randomUUID(),
    'X-Conversation-Request-ID': trace,
    'X-Root-Request-ID': trace,
    'X-Conversation-Message-ID': messageId,
    'X-Request-ID': messageId,
    'X-Trace-ID': trace,
    traceparent: `00-${trace}-${span}-01`,
    b3: `${trace}-${span}-1`,
    'X-B3-TraceId': trace,
    'X-B3-SpanId': span,
    'X-B3-Sampled': '1',
  }
  if (credential.enterprise_id) {
    headers['X-Enterprise-Id'] = String(credential.enterprise_id)
    headers['X-Tenant-Id'] = String(credential.enterprise_id)
  }
  return headers
}

/** 计费域头族（礼包/补偿）：只带必要身份，不冒充对话客户端。 */
export function workbuddyBillingHeaders(credential: BuddyCredential): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/plain, */*',
    Origin: CN_ORIGIN,
    Referer: `${CN_ORIGIN}/`,
    'User-Agent': `WorkBuddy/${WORKBUDDY_DESKTOP_VERSION}`,
    Authorization: `Bearer ${String(credential.access_token ?? '')}`,
    'X-User-Id': String(credential.user_id ?? ''),
  }
}

/** 睡眠（可被 abort 中断）。 */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) { reject(new Error('已取消')); return }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve() }, ms)
    const onAbort = (): void => { clearTimeout(timer); reject(new Error('已取消')) }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * 一次上游调用（含信封判定与风控分类）。
 *
 * 风控判定顺序**必须**是「良性 403 → 风控」：上游把 `no active buddy` 这类业务
 * 拒绝也回 403，先判风控就会把常态冻成僵号。
 */
export async function workbuddyCall(
  fetcher: typeof fetch,
  url: string,
  init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: string },
  signal?: AbortSignal,
): Promise<WorkbuddyCallResult> {
  let response: Response
  try {
    response = await fetcher(url, {
      method: init.method,
      headers: init.headers,
      ...(init.body === undefined ? {} : { body: init.body }),
      signal: signal ?? AbortSignal.timeout(30_000),
    })
  } catch (error) {
    return { ok: false, msg: error instanceof Error ? error.message : String(error), status: 0, restricted: false, benign403: false }
  }
  const text = await response.text().catch(() => '')
  const envelope = parseEnvelope(text)
  const benign403 = response.status === 403 && isBenign403Message(envelope.msg)
  // 风控：403（非良性）或信封 code 11140。
  // ⚠️ 良性 403 必须**同时**豁免 HTTP 状态与信封 code：上游把业务拒绝写成
  // `{status:403, code:403, msg:'no active buddy'}` 两个位置都有，只豁免一处
  // 会导致「明明判定为良性、结果还是冻号」（本测试就抓到过一次）。
  const restricted = !benign403 && (response.status === 403 || envelope.code === 403 || envelope.code === 11140)
  if (!response.ok || (envelope.code !== 0 && envelope.code !== -1 && !benign403)) {
    return {
      ok: false,
      ...(envelope.data === undefined ? {} : { data: envelope.data }),
      msg: envelope.msg || `HTTP ${response.status}`,
      status: response.status,
      restricted,
      benign403,
    }
  }
  return {
    ok: true,
    ...(envelope.data === undefined ? {} : { data: envelope.data }),
    msg: envelope.msg,
    status: response.status,
    restricted: false,
    benign403: false,
  }
}

// ── 连签 ────────────────────────────────────────────────────────────────

export interface WorkbuddyStreakSnapshot {
  days: number
  makeupCards: number
  today: string
  todayActive: boolean | null
  heatmap: Array<{ date: string; score: number }>
  makeupDates: string[]
  launchDate: string
}

/** 上游 `makeup_cards` 有两种形状：对象 `{balance}` 或裸数字。 */
function makeupCardsOf(data: Record<string, unknown> | undefined): number {
  const raw = data?.makeup_cards
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0
  if (typeof raw === 'object' && raw !== null) {
    const balance = Number((raw as Record<string, unknown>).balance)
    return Number.isFinite(balance) ? balance : 0
  }
  return 0
}

function heatmapFrom(data: Record<string, unknown> | undefined): Array<{ date: string; score: number }> {
  const cells = data?.cells
  if (!Array.isArray(cells)) return []
  const rows: Array<{ date: string; score: number }> = []
  for (const cell of cells) {
    if (typeof cell !== 'object' || cell === null) continue
    const record = cell as Record<string, unknown>
    const date = String(record.date ?? '').trim()
    if (date === '') continue
    const score = Number(record.score)
    rows.push({ date, score: Number.isFinite(score) ? score : 0 })
  }
  return rows
}

export async function fetchWorkbuddyStreak(
  fetcher: typeof fetch,
  account: WorkbuddyAccountHandle,
  signal?: AbortSignal,
): Promise<{ ok: boolean; restricted: boolean; msg: string; snapshot: WorkbuddyStreakSnapshot }> {
  const empty: WorkbuddyStreakSnapshot = {
    days: 0, makeupCards: 0, today: '', todayActive: null, heatmap: [], makeupDates: [], launchDate: '',
  }
  const headers = workbuddyChatHeaders(account.credential)
  const streak = await workbuddyCall(fetcher, `${WORKBUDDY_CHAT_BASE}/activity/growth/streak`, { method: 'GET', headers }, signal)
  if (streak.restricted) return { ok: false, restricted: true, msg: streak.msg, snapshot: empty }
  if (!streak.ok) return { ok: false, restricted: false, msg: streak.msg, snapshot: empty }

  const streakData = (streak.data?.streak ?? {}) as Record<string, unknown>
  const snapshot: WorkbuddyStreakSnapshot = {
    ...empty,
    days: Number(streakData.days ?? 0) || 0,
    makeupCards: makeupCardsOf(streak.data),
    makeupDates: Array.isArray(streak.data?.makeup_dates)
      ? (streak.data.makeup_dates as unknown[]).map(item => String(item)).filter(item => item !== '')
      : [],
    launchDate: String(streak.data?.launch_date ?? '').trim(),
  }

  const heatmap = await workbuddyCall(fetcher, `${WORKBUDDY_CHAT_BASE}/activity/growth/heatmap`, { method: 'GET', headers }, signal)
  if (heatmap.restricted) return { ok: false, restricted: true, msg: heatmap.msg, snapshot }
  if (heatmap.ok) {
    snapshot.heatmap = heatmapFrom(heatmap.data)
    const today = heatmap.data?.today as Record<string, unknown> | undefined
    snapshot.today = String(today?.date ?? '').trim()
    snapshot.todayActive = typeof today?.is_active === 'boolean' ? today.is_active : null
  }
  return { ok: true, restricted: false, msg: '', snapshot }
}

/** 领新手礼包 / 活动补偿（计费域）。业务拒绝（已领过）静默，返回实际到账积分。 */
export async function claimWorkbuddyGifts(
  fetcher: typeof fetch,
  account: WorkbuddyAccountHandle,
  signal?: AbortSignal,
): Promise<{ ok: boolean; restricted: boolean; earned: number; logs: string[] }> {
  const logs: string[] = []
  let earned = 0
  const headers = workbuddyBillingHeaders(account.credential)
  for (const gift of [{ key: 'claim-gift', name: '新手礼包' }, { key: 'claim-compensation', name: '活动补偿' }]) {
    const res = await workbuddyCall(fetcher, `${WORKBUDDY_BILL_BASE}/billing/meter/${gift.key}`, { method: 'POST', headers, body: '{}' }, signal)
    if (res.restricted) return { ok: false, restricted: true, earned, logs }
    if (!res.ok) {
      // 已领过是常态，不算失败，只记一行
      logs.push(`${gift.name}：${res.benign403 ? '已领过' : res.msg}`)
      continue
    }
    const credit = Number(res.data?.credit ?? res.data?.reward_credit ?? 0)
    if (Number.isFinite(credit) && credit > 0) {
      earned += credit
      logs.push(`${gift.name}：+${credit} 积分`)
    } else {
      logs.push(`${gift.name}：无奖励`)
    }
  }
  return { ok: true, restricted: false, earned, logs }
}

/**
 * 用补签卡补**最近的一个断点**（每轮最多 1 张）。
 *
 * 为什么只补一张：补签会改变连登天数与日历，循环补等于拿旧数据连续决策；
 * 参考实现同样是 `MAKEUP_MAX_PER_RUN = 1`。
 */
export async function makeupWorkbuddyStreak(
  fetcher: typeof fetch,
  account: WorkbuddyAccountHandle,
  snapshot: WorkbuddyStreakSnapshot,
  signal?: AbortSignal,
): Promise<{ used: boolean; date: string; message: string; restricted: boolean }> {
  if (snapshot.makeupCards <= 0) return { used: false, date: '', message: '没有补签卡', restricted: false }
  if (snapshot.heatmap.length === 0 || snapshot.today === '') {
    return { used: false, date: '', message: '日历读不到，不补签', restricted: false }
  }
  const makeupSet = new Set(snapshot.makeupDates)
  const month = snapshot.today.slice(0, 7)
  // 候选：当月、服务端今天之前、score 明确 0（不是缺失）、没补过、不早于上线日
  const candidates = snapshot.heatmap
    .filter(cell => cell.date.startsWith(month)
      && cell.date < snapshot.today
      && cell.score === 0
      && !makeupSet.has(cell.date)
      && (snapshot.launchDate === '' || cell.date >= snapshot.launchDate))
    .sort((a, b) => (a.date < b.date ? 1 : -1))
  if (candidates.length === 0) return { used: false, date: '', message: '当月没有可补断点', restricted: false }
  const target = candidates[0]!.date
  const res = await workbuddyCall(
    fetcher,
    `${WORKBUDDY_CHAT_BASE}/activity/growth/makeup-cards/use`,
    { method: 'POST', headers: workbuddyChatHeaders(account.credential), body: JSON.stringify({ target_date: target }) },
    signal,
  )
  if (res.restricted) return { used: false, date: target, message: '账号已被风控限制', restricted: true }
  if (!res.ok) return { used: false, date: target, message: `补签未成功：${res.msg}`, restricted: false }
  return { used: true, date: target, message: `已补签 ${target}`, restricted: false }
}

// ── 猫猫旅行 ─────────────────────────────────────────────────────────────

export interface WorkbuddyTravelResult {
  ok: boolean
  action: 'claim' | 'depart' | 'traveling' | 'skip' | 'restricted'
  message: string
  credit: number
  restricted: boolean
}

/** 一次旅行动作：`arrived` 领奖 / `idle` 派出 / `traveling` 只报告。 */
export async function runWorkbuddyTravel(
  fetcher: typeof fetch,
  account: WorkbuddyAccountHandle,
  signal?: AbortSignal,
): Promise<WorkbuddyTravelResult> {
  const headers = workbuddyChatHeaders(account.credential)
  const status = await workbuddyCall(fetcher, `${WORKBUDDY_CHAT_BASE}/activity/growth/buddy/travel/status`, { method: 'GET', headers }, signal)
  if (status.restricted) return { ok: false, action: 'restricted', message: '账号已被风控限制', credit: 0, restricted: true }
  if (!status.ok) return { ok: false, action: 'skip', message: `查询旅行状态失败：${status.msg}`, credit: 0, restricted: false }
  const state = String(status.data?.state ?? '')

  if (state === 'arrived') {
    const claim = await workbuddyCall(fetcher, `${WORKBUDDY_CHAT_BASE}/activity/growth/buddy/travel/claim`, { method: 'POST', headers, body: '{}' }, signal)
    if (claim.restricted) return { ok: false, action: 'restricted', message: '领奖时被风控限制', credit: 0, restricted: true }
    if (!claim.ok) {
      if (claim.benign403) return { ok: true, action: 'skip', message: '没有可领取的旅行奖励', credit: 0, restricted: false }
      return { ok: false, action: 'skip', message: `领奖失败：${claim.msg}`, credit: 0, restricted: false }
    }
    const credit = Number(claim.data?.reward_credit ?? 0)
    return { ok: true, action: 'claim', message: `旅行归来领奖 +${Number.isFinite(credit) ? credit : 0} 积分`, credit: Number.isFinite(credit) ? credit : 0, restricted: false }
  }

  if (state === 'traveling') {
    const arriveAt = Number(status.data?.arrive_at)
    const serverNow = Number(status.data?.server_now)
    const minutes = Number.isFinite(arriveAt) && Number.isFinite(serverNow) && arriveAt > serverNow
      ? Math.round((arriveAt - serverNow) / 60)
      : null
    return { ok: true, action: 'traveling', message: minutes === null ? '猫猫旅行中' : `猫猫旅行中，约 ${minutes} 分钟后归来`, credit: 0, restricted: false }
  }

  if (state === 'idle') {
    // 先取地点列表（失败就用 1 —— 参考实现同样是「先直接派，失败再修」）
    let locationId = 1
    const config = await workbuddyCall(fetcher, `${WORKBUDDY_CHAT_BASE}/activity/growth/buddy/travel/config`, { method: 'GET', headers }, signal)
    if (config.restricted) return { ok: false, action: 'restricted', message: '取地点列表时被风控限制', credit: 0, restricted: true }
    const locations = config.data?.locations
    if (config.ok && Array.isArray(locations) && locations.length > 0) {
      const first = locations[0] as Record<string, unknown>
      const id = Number(first?.id)
      if (Number.isFinite(id)) locationId = id
    }
    const depart = await workbuddyCall(
      fetcher,
      `${WORKBUDDY_CHAT_BASE}/activity/growth/buddy/travel/depart`,
      { method: 'POST', headers, body: JSON.stringify({ location_id: locationId }) },
      signal,
    )
    if (depart.restricted) return { ok: false, action: 'restricted', message: '派出旅行时被风控限制', credit: 0, restricted: true }
    if (!depart.ok) {
      if (depart.benign403) return { ok: true, action: 'skip', message: '还没有 Buddy，先去完成「领取一只 Buddy」任务', credit: 0, restricted: false }
      return { ok: false, action: 'skip', message: `派出失败：${depart.msg}`, credit: 0, restricted: false }
    }
    const name = String((depart.data?.location as Record<string, unknown> | undefined)?.name ?? '')
    return { ok: true, action: 'depart', message: name === '' ? '猫猫已出发' : `猫猫已出发前往「${name}」`, credit: 0, restricted: false }
  }

  return { ok: true, action: 'skip', message: `旅行状态未知（${state || '空'}），本轮跳过`, credit: 0, restricted: false }
}

// ── 排程判定（纯函数，单测可直接注入时间）────────────────────────────────

/** 北京时间的日期与小时（UTC+8，算术换算，与本项目其它日界口径一致）。 */
export function beijingClock(nowMs: number): { day: string; hour: number } {
  const shifted = new Date(nowMs + 8 * 3600 * 1000)
  const day = `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`
  return { day, hour: shifted.getUTCHours() }
}

/**
 * 该时刻应当自动执行哪些腿。
 *
 * 规则（缺一不可）：
 * 1. 排程开关打开；
 * 2. 该腿**已实现**（未实现的腿不能被排程偷偷跑起来）；
 * 3. 该腿的 `hours` 为空（不限）或包含当前北京小时。
 *
 * 抽成纯函数是为了让「小时窗口」这类边界能被测试钉住 —— 用真定时器测的话
 * 只能等一分钟，实际没人会等。
 */
export function pickScheduledLegs(
  settings: { scheduler: boolean; legs: readonly string[]; hours: Record<string, readonly number[]> },
  nowMs: number,
  implemented: readonly string[] = ['streak', 'travel'],
): WorkbuddyTaskLeg[] {
  if (settings.scheduler !== true) return []
  const { hour } = beijingClock(nowMs)
  return settings.legs.filter((leg): leg is WorkbuddyTaskLeg => {
    if (!implemented.includes(leg)) return false
    const window = settings.hours[leg] ?? []
    return window.length === 0 || window.includes(hour)
  })
}

// ── vendored 引擎（magpie-workbuddy-tasks）────────────────────────────────

/**
 * 加载 vendored 引擎的桥接层。
 *
 * 为什么用**多候选动态 import**：同一份代码有三种落点 ——
 * 源码树里是 `vendor/workbuddy-tasks/`，Docker 镜像把它拷到
 * `packages/standalone/workbuddy-tasks`（bundled `business.mjs` 就在它旁边），
 * 插件包里则与 `vendor/channel-pack/pack.js` 平级。写死一条路径必然有一处失效，
 * 而失效的表现是「任务静默少跑一条腿」，极难发现 —— 所以逐个试、全试不到才报。
 */
type EngineBridge = {
  ENGINE_LEGS: string[]
  runEngineLeg: (
    leg: string,
    credential: unknown,
    meta: { id: string; nickname: string },
    options: { log?: (line: string) => void; signal?: AbortSignal; sentMap?: Record<string, string>; onSent?: (uid: string, key: string) => void },
  ) => Promise<{ ok: boolean; restricted: boolean; credit: number; message: string }>
}

const ENGINE_CANDIDATES = [
  // 源码树：vendor/channel-pack/src/* → vendor/workbuddy-tasks/
  '../../workbuddy-tasks/bridge.mjs',
  // 插件包：vendor/channel-pack/pack.js → vendor/workbuddy-tasks/
  '../workbuddy-tasks/bridge.mjs',
  // Docker：/app/packages/standalone/channels/business.mjs → /app/vendor/workbuddy-tasks/
  '../../../vendor/workbuddy-tasks/bridge.mjs',
  // Docker（构建时拷到打平目录的情况）
  '../workbuddy-tasks/bridge.mjs',
  './workbuddy-tasks/bridge.mjs',
]

let enginePromise: Promise<EngineBridge | undefined> | undefined

export function loadWorkbuddyEngine(): Promise<EngineBridge | undefined> {
  enginePromise ??= (async () => {
    for (const spec of ENGINE_CANDIDATES) {
      try {
        const mod = (await import(/* @vite-ignore */ spec)) as EngineBridge
        if (Array.isArray(mod.ENGINE_LEGS) && typeof mod.runEngineLeg === 'function') return mod
      } catch { /* 换下一个候选 */ }
    }
    return undefined
  })()
  return enginePromise
}

// ── 编排 ────────────────────────────────────────────────────────────────

export interface WorkbuddyRunOptions {
  fetcher: typeof fetch
  home: string
  state: WorkbuddyTasksState
  accounts: readonly WorkbuddyAccountHandle[]
  legs?: WorkbuddyTaskLeg[]
  signal?: AbortSignal
  log?: (line: string) => void
}

export interface WorkbuddyRunSummary {
  accountId: string
  legs: Array<{ leg: string; ok: boolean; message: string }>
  credit: number
}

/**
 * 跑一轮（按账号串行、按腿串行，中间保持最小间隔）。
 *
 * 冻结语义：任何一个腿命中风控 → **立刻**把该账号写进 `accounts[id].frozen`，
 * 该账号本轮剩余腿全部跳过，后续轮次同样跳过，直到用户手动解冻。
 */
export async function runWorkbuddyTasks(options: WorkbuddyRunOptions): Promise<WorkbuddyRunSummary[]> {
  const { fetcher, home, state, accounts, signal } = options
  const log = options.log ?? (() => {})
  const legs = (options.legs ?? state.settings.legs).filter(leg =>
    (state.settings.legs as readonly string[]).includes(leg))
  const gap = Math.max(WORKBUDDY_TASK_MIN_GAP_MS, state.settings.gapMs)
  const summaries: WorkbuddyRunSummary[] = []

  let first = true
  const breathe = async (): Promise<void> => {
    if (first) { first = false; return }
    await sleep(gap, signal)
  }

  for (const account of accounts) {
    const accountState = state.accounts[account.id] ?? { frozen: false, frozenAt: 0, frozenReason: '', lastRunAt: 0, lastResult: '' }
    state.accounts[account.id] = accountState
    if (accountState.frozen) {
      log(`[${account.nickname}] 已冻结（${accountState.frozenReason || '风控'}），跳过`)
      summaries.push({ accountId: account.id, legs: [], credit: 0 })
      continue
    }
    const summary: WorkbuddyRunSummary = { accountId: account.id, legs: [], credit: 0 }

    for (const leg of legs) {
      if (signal?.aborted === true) break
      await breathe()
      const record = (ok: boolean, message: string): void => {
        summary.legs.push({ leg, ok, message })
        appendWorkbuddyTaskLog(state, { at: Date.now(), accountId: account.id, leg, ok, message })
        log(`[${account.nickname}] ${leg}: ${message}`)
      }

      if (leg === 'streak') {
        const streak = await fetchWorkbuddyStreak(fetcher, account, signal)
        if (streak.restricted) {
          accountState.frozen = true
          accountState.frozenAt = Date.now()
          accountState.frozenReason = `streak: ${streak.msg}`
          record(false, `命中风控，已冻结：${streak.msg}`)
          break
        }
        if (!streak.ok) { record(false, `状态查询失败：${streak.msg}`); continue }
        const gift = await claimWorkbuddyGifts(fetcher, account, signal)
        if (gift.restricted) {
          accountState.frozen = true
          accountState.frozenAt = Date.now()
          accountState.frozenReason = 'streak/claim-gift: 风控'
          record(false, '领礼包时命中风控，已冻结')
          break
        }
        summary.credit += gift.earned
        let message = `连登 ${streak.snapshot.days} 天，补签卡 ${streak.snapshot.makeupCards} 张`
        if (gift.logs.length > 0) message += `；${gift.logs.join('；')}`
        const makeup = await makeupWorkbuddyStreak(fetcher, account, streak.snapshot, signal)
        if (makeup.restricted) {
          accountState.frozen = true
          accountState.frozenAt = Date.now()
          accountState.frozenReason = 'streak/makeup: 风控'
          record(false, '补签时命中风控，已冻结')
          break
        }
        if (makeup.used) message += `；${makeup.message}`
        record(true, message)
        continue
      }

      if (leg === 'travel') {
        const travel = await runWorkbuddyTravel(fetcher, account, signal)
        if (travel.restricted) {
          accountState.frozen = true
          accountState.frozenAt = Date.now()
          accountState.frozenReason = `travel: ${travel.message}`
          record(false, `${travel.message}（已冻结）`)
          break
        }
        summary.credit += travel.credit
        record(travel.ok, travel.message)
        continue
      }

      // 其余腿（growth / mp / campaign / night / buddy）走 vendored 引擎 ——
      // 那些事件链、埋点、活动契约都在 magpie 的原样实现里，我们只负责凭据与冻结。
      const engine = await loadWorkbuddyEngine()
      if (engine === undefined) {
        record(false, `任务引擎不可用，跳过 ${leg}`)
        continue
      }
      if (!engine.ENGINE_LEGS.includes(leg)) {
        record(false, `引擎未接入该任务腿：${leg}`)
        continue
      }
      const rich = await engine.runEngineLeg(leg, account.credential, { id: account.id, nickname: account.nickname }, {
        ...(signal === undefined ? {} : { signal }),
        log: (line: string) => log(`[${account.nickname}] ${line}`),
      })
      if (rich.restricted) {
        accountState.frozen = true
        accountState.frozenAt = Date.now()
        accountState.frozenReason = `${leg}: 上游风控`
        record(false, `命中风控，已冻结：${rich.message}`)
        break
      }
      summary.credit += rich.credit
      record(rich.ok, rich.message)
    }

    accountState.lastRunAt = Date.now()
    accountState.lastResult = summary.legs.map(item => `${item.leg}:${item.ok ? 'ok' : 'fail'}`).join(' ') || '跳过'
    summaries.push(summary)
    saveWorkbuddyTasksState(home, state)
  }
  saveWorkbuddyTasksState(home, state)
  return summaries
}
