/**
 * WorkBuddy 任务引擎的**桥接层**（vendored magpie 引擎 → 本仓库的调用面）。
 *
 * ## 为什么是「搬」而不是重写
 *
 * 这套引擎（`vendor/workbuddy-tasks/engine/`，7770 行）是 magpie 社区版
 * `magpie-workbuddy-tasks@0.4.6` 的原样拷贝，MIT 协议（见同目录 LICENSE）。
 * 它已经把上游每一个腿（成长任务事件链、小程序埋点、运营活动、连登、旅行、
 * 夜猫子、盲盒）的真实契约踩平了 —— 重写一遍只会把同样的坑再踩一遍，
 * 而且每处坑都是「上游契约漂移」这类**只能实测得知**的信息。
 *
 * ## 本文件只负责两件事
 *
 * 1. **凭据映射**：把本仓库 `BuddyCredential` 映射成引擎认识的 `acct` 形状
 *   （引擎读 `acct.access` / `acct.uid` / `acct.domain` / `acct.nickname` 等，
 *   与 magpie 的 `plugin-auth.json` 字段同名，见 `engine/accountio.mjs`）。
 * 2. **腿名统一**：把本仓库的腿名（`streak` / `travel` / `growth` / `mp` /
 *    `campaign` / `night` / `buddy`）映射到引擎的入口函数，并归一返回形状。
 *
 * ⚠️ **不要**在这里实现任何上游逻辑：一旦开始「顺手改一点」，这份 vendored
 * 代码就和上游脱钩，将来对不上时无从判断是我们改坏了还是上游变了。
 */

import { runStreakSteward } from './engine/streak.mjs'
import { runCatTravel, runNightTask } from './engine/travel.mjs'
import { runGrowthTasks } from './engine/tasks.mjs'
import { runMiniProgramTasks } from './engine/miniprogram.mjs'
import { runCampaignTasks } from './engine/campaign.mjs'
import { runBuddyOpen } from './engine/buddy.mjs'
import { reportDailyActivity } from './engine/daily.mjs'
import { billBase, makeSpacer } from './engine/upstream.mjs'

/** 本仓库的凭据（`BuddyCredential`）里引擎需要的字段。 */
export const ENGINE_CREDENTIAL_FIELDS = ['access_token', 'refresh_token', 'user_id', 'domain', 'nickname', 'expires_at', 'refresh_expires_at']

/**
 * 本仓库凭据 → 引擎的 `acct`。
 *
 * ⚠️ 引擎判「国内版」用的是 `acct.provider === 'workbuddy'`（magpie 的命名），
 * 而本仓库的国内版是 `buddy`。这里**必须**翻成 `workbuddy`，否则引擎会直接
 * 返回「国际版不适用」—— 这正是我们之前那个「任务跑在国际版账号上」的坑。
 */
export function toEngineAccount(credential, meta) {
  const account = {
    provider: 'workbuddy',
    uid: String(credential.user_id ?? ''),
    access: String(credential.access_token ?? ''),
    refresh: String(credential.refresh_token ?? ''),
    nickname: String(meta?.nickname ?? credential.nickname ?? ''),
    domain: String(credential.domain ?? '').trim() || 'copilot.tencent.com',
    expires: Number.isFinite(Date.parse(String(credential.expires_at ?? '')))
      ? Date.parse(String(credential.expires_at))
      : undefined,
    accountId: String(meta?.id ?? ''),
  }
  if (credential.enterprise_id) account.enterpriseId = String(credential.enterprise_id)
  return account
}

/** 引擎的腿 → 入口。缺项表示该腿尚未接入。 */
const LEGS = {
  streak: (acct, opts) => runStreakSteward(acct, opts),
  travel: (acct, opts) => runCatTravel(acct, opts),
  growth: (acct, opts) => runGrowthTasks(acct, opts),
  mp: (acct, opts) => runMiniProgramTasks(acct, opts),
  campaign: (acct, opts) => runCampaignTasks(acct, opts),
  night: (acct, opts) => runNightTask(acct, opts),
  buddy: (acct, opts) => runBuddyOpen(acct, opts),
}

/** 已接入引擎的腿（RPC 与 UI 用它决定「能不能勾选」）。 */
export const ENGINE_LEGS = Object.keys(LEGS)

/**
 * 跑一个腿。
 *
 * @param leg 腿名
 * @param credential 本仓库凭据
 * @param meta `{ id, nickname }`（账号池条目）
 * @param options `{ log, signal, env, spacer }`
 * @returns `{ ok, restricted, credit, message }` —— 与 RPC 既有返回形状对齐
 */
export async function runEngineLeg(leg, credential, meta, options = {}) {
  const run = LEGS[leg]
  if (run === undefined) return { ok: false, restricted: false, credit: 0, message: `未接入的任务腿：${leg}` }
  const acct = toEngineAccount(credential, meta)
  if (acct.uid === '' || acct.access === '') {
    return { ok: false, restricted: false, credit: 0, message: '凭据缺少 uid/access（请重新登录该账号）' }
  }
  const spacer = options.spacer ?? makeSpacer({ gapMs: 1000 })
  const opts = { spacer, env: options.env, log: options.log, signal: options.signal, reportBase: billBase() }
  try {
    const result = await run(acct, opts)
    const credit = Number(result?.credit ?? result?.earned ?? 0)
    // 引擎的 `restricted` 是账号级风控信号：调用方必须据此冻结该账号。
    const restricted = result?.restricted === true
    const logs = Array.isArray(result?.logs) ? result.logs : []
    const message = logs.length > 0
      ? logs.join('；')
      : String(result?.message ?? result?.msg ?? (result?.ok === false ? '失败（上游未给原因）' : '完成'))
    return { ok: result?.ok !== false, restricted, credit: Number.isFinite(credit) ? credit : 0, message }
  } catch (error) {
    return { ok: false, restricted: false, credit: 0, message: error instanceof Error ? error.message : String(error) }
  }
}

/** 每日活跃心跳（点亮连登）：每账号每北京日一条 chat 事件。 */
export async function runDailyActivity(credential, meta, options = {}) {
  const acct = toEngineAccount(credential, meta)
  const sentMap = options.sentMap ?? {}
  const result = await reportDailyActivity(acct, {
    sentMap,
    onSent: options.onSent,
    spacer: options.spacer ?? makeSpacer({ gapMs: 1000 }),
    env: options.env,
    log: options.log,
    signal: options.signal,
  })
  return {
    ok: result?.error === undefined,
    sent: result?.sent === true,
    skipped: result?.skipped === true,
    message: result?.error ?? (result?.sent === true ? '已点亮今日活跃' : '今日已点亮，跳过'),
  }
}