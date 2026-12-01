/**
 * Channel Pack 多账号管理的 RPC 端点注册。
 *
 * 使用 DSH 的 connection.fetch.register() 模式注册 HTTP API 端点，
 * 与 dsh-im 的 registerManagementRpc 一致。
 * 通道名 channel-pack → 路径 /api/channel-pack
 * 端点方法：account.list / account.create / account.adopt（粘贴凭据）/ account.update / account.delete /
 *           account.reorder / account.refresh / account.retest / account.retestAll /
 *           account.test / account.reset / account.resetAll / login.poll /
 *           credits.status / credits.claimAll / credits.balances /
 *           model.list / model.setDisabled /
 *           captcha.demand / captcha.carrierUrl / captcha.contribute（内部载体，
 *           载体页见 src/zcode-carrier-page.ts 与 src/captcha-carrier-server.ts）/
 *           backup.export / backup.import / backup.status
 * 另有一条 GET 路由 `/api/channel-pack/captcha-carrier`：渲染内部载体的载体页
 * （⚠ 手工诊断用；guest 加载不到它，见该路由注释里的主进程取证）。
 */

import type { Context } from '@deepseek-ai/cordis'
import { directFetch } from './direct-fetch.js'
import { credentialRef, type CredentialRef } from '@deepseek-ai/dsh-credentials'
import { AccountPool } from './account-pool.js'
import { isGatewayEnabled } from './openai-gateway/config.js'
import { collectGatewayEffortViews, collectGatewayModels, toGatewayModelIds, type GatewayModelSource } from './openai-gateway/models.js'
import {
  applyGatewayDesiredState,
  gatewayAddress,
  gatewayApiKey,
  isGatewayRunning,
  setGatewayDesiredEnabled,
} from './openai-gateway/runtime.js'
import type { CodeArtsAuth } from './service.js'
import type { AccountAnomaly, CodeArtsCredential, ModelQuota } from './types.js'
import type { BuddyAuth } from './buddy-auth.js'
import type { QoderAuth } from './qoder-auth.js'
import type { TraeAuth } from './trae-auth.js'
import type { ClineAuth } from './cline-auth.js'
import { LOOMY } from './loomy-product.js'
import {
  type ChannelAccountEnv,
  type ChannelAccountRegistry,
  toStatusEnvelope,
} from './channel-account.js'
import { buildChannelAccountRegistry } from './channel-accounts/index.js'
import {
  loomyWechatFlow,
  forgetLoomyWechatFlow,
  wechatQrOf,
  wechatPollOf,
  wechatSmsOf,
  type LoomyWechatFlowContext,
} from './loomy-wechat-login.js'
import { startLoomySmsLoginFlow, type LoomySmsLoginFlow } from './loomy-sms-login.js'
import { buddyExpiringWindowDays } from './buddy-balance-rank.js'
import { readCredits } from './commandcode-credits.js'
import type { CreditPackage } from './credits.js'
import type { CommandCodeCredential } from './commandcode.js'
import { COMMANDCODE } from './commandcode-product.js'
import { AUTOCLAW } from './autoclaw-product.js'
import type { AutoClawCredential } from './autoclaw.js'
import type { OfficeAceCredential } from './officeace.js'
import { refreshAutoclawCredential, resolveAutoclawDeviceId } from './autoclaw-sms.js'
import { startAutoclawLoginFlow, type AutoclawLoginFlow } from './autoclaw-login-page.js'
import { resolveChannelPackHome } from './channel-pack-store.js'
import type { LoomyAuth } from './loomy-auth.js'
import type { LoomyCredential } from './loomy.js'
import { RACCOON } from './raccoon-product.js'
import type { RaccoonAuth } from './raccoon-auth.js'
import { validateApiKey } from './commandcode-auth.js'
import type { ZcodeAuth } from './zcode-auth.js'
import { ZCODE } from './zcode-product.js'
import type { ZcodeCredential } from './zcode.js'
import { phoneFromUserId, isUsableZcodeCredential } from './zcode.js'
import { zcodeEffectiveActivityGrants } from './zcode-upstream.js'
import type { ZcodeBalanceResult } from './zcode-upstream.js'
import { ZCODE_LOGIN_PROVIDER, type ZcodeLoginProvider } from './zcode-login.js'
import type { RaccoonCredential } from './raccoon.js'
import type { StartedRaccoonLoginFlow } from './raccoon-login-page.js'
import { MINIMAX } from './minimax-product.js'
import type { MinimaxAuth, StartedMinimaxLoginFlow } from './minimax-auth.js'
import { isMinimaxRefreshable, minimaxCredentialExpiresAtMs } from './minimax.js'
import type { MinimaxCredential } from './minimax.js'
import {
  claimMinimaxDailyCheckin,
  fetchMinimaxCreditBalance,
  fetchMinimaxSigninStatus,
} from './minimax-credits.js'
import { ANTIGRAVITY, antigravityAccountLabel, antigravityCredentialExpiresAtMs, isGeminiRefreshable } from './antigravity.js'
import type { AntigravityCredential } from './antigravity.js'
import type { AntigravityAuth, StartedAntigravityLoginFlow } from './antigravity-auth.js'
import { fetchGeminiCreditBalance } from './antigravity-credits.js'
import { QODER, QODER_CN, QWENWORK, type QoderProduct } from './qoder-product.js'
import { TRAE } from './trae-product.js'
import { CLINE } from './cline-product.js'
import {
  fetchQoderUserNickname,
  isQoderRefreshable,
  qoderCredentialExpiresAtMs,
  withQoderNickname,
} from './qoder.js'
import type { QoderCredential } from './qoder.js'
import { claimQoderDailyCheckin, fetchQoderCreditBalance } from './qoder-credits.js'
import { isTraeRefreshable, traeCredentialExpiresAtMs, traeDisplayNickname } from './trae.js'
import type { TraeCredential } from './trae.js'
import { fetchClineCreditBalance } from './cline-credits.js'
import { fetchClineUsageLimits } from './cline-quota.js'
import { clineUpstreamOf, readClineRequestHistory } from './cline-request-log.js'
import { readTokenLedger, readTokenLedgerDayMap, readTokenLedgerHistory, TOKEN_LEDGER_HISTORY_MAX_DAYS, type TokenLedgerModelRow } from './token-ledger.js'
import {
  clineCredentialExpiresAtMs,
  isClineRefreshable,
  type ClineCredential,
} from './cline.js'
import { decorateLoginUrl, fetchAuthState, runBuddyLoginFlow } from './buddy-oauth.js'
import { credentialExpiresAtMs } from './buddy.js'
import type { BuddyCredential } from './buddy.js'
import {
  claimDailyCheckin,
  claimUnitOf,
  fetchCheckinStatus,
  fetchCreditBalance,
  type CheckinStatus,
  type ClaimOutcome,
  type CreditBalance,
} from './credits.js'
import { CODEBUDDY, WORKBUDDY, productById, type BuddyProduct } from './product.js'
import { ZCODE_CAPTCHA_FALLBACK, type ZcodeCaptchaConfig } from './zcode-captcha.js'
import {
  claimCodeArtsDailyCheckin,
  fetchCodeArtsAccountInfoDetailed,
} from './codearts-credits.js'
import {
  claimTraeDailyCheckin,
  fetchTraeCheckinStatus,
  fetchTraeCreditBalance,
} from './trae-credits.js'
import {
  pickTestModel,
  resetAccount,
  resetAllAccounts,
  retestAccount,
  retestAllAccounts,
  testAccount,
} from './account-probe.js'
import { exportBackup, importBackup } from './backup.js'
import { handleOpencodeRpc } from './opencode-rpc.js'
import { clearDeadModels, deadModelIdsFor } from './dead-model-store.js'
import { OPENCODE } from './opencode-product.js'
import { existsSync, readFileSync, writeFileSync, renameSync, chmodSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type {
  ProviderAccountEntry,
  RpcBackupExportResponse,
  RpcBackupImportRequest,
  RpcBackupImportResponse,
  RpcBackupStatusResponse,
  RpcListAccountsRequest,
  RpcListAccountsResponse,
  RpcCreateAccountRequest,
  RpcCreateAccountResponse,
  RpcPollLoginRequest,
  RpcPollLoginResponse,
  RpcSmsLoginRequest,
  RpcLoginCallbackRequest,
  RpcLoginCallbackResponse,
  RpcUpdateAccountRequest,
  RpcDeleteAccountRequest,
  RpcReorderAccountsRequest,
  RpcGetAccountStrategyRequest,
  RpcGetAccountStrategyResponse,
  RpcSetAccountStrategyRequest,
  AccountStrategy,
  RpcGetProviderOrderResponse,
  RpcSetProviderOrderRequest,
  RpcRefreshAccountRequest,
  RpcRefreshAccountResponse,
  RpcRetestAccountRequest,
  RpcRetestAllRequest,
  RpcTestAccountRequest,
  RpcTestAccountResponse,
  RpcResetAccountRequest,
  RpcResetAllRequest,
  RpcCreditsStatusRequest,
  RpcCreditsStatusResponse,
  RpcCreditsClaimAllRequest,
  RpcCreditsClaimAllResponse,
  RpcCreditsClaimSummary,
  RpcCreditsBalancesRequest,
  RpcCreditsBalanceExtra,
  RpcCreditsBalancesResponse,
  RpcClineQuotaRequest,
  RpcClineQuotaResponse,
  RpcClineRequestLogRequest,
  RpcClineRequestLogResponse,
  RpcCreditsClaimAccountResult,
  RpcSendSmsRequest,
  RpcSendSmsResponse,
  RpcSubmitSmsRequest,
  RpcSubmitSmsResponse,
  RpcOnboardingStatusRequest,
  RpcOnboardingStatusResponse,
  RpcOnboardingClaimRequest,
  RpcOnboardingClaimResponse,
  RpcLoomyPermanentLockRequest,
  RpcPermanentLockRequest,
  RpcPermanentLockResponse,
  RpcModelListRequest,
  RpcModelListResponse,
  RpcModelSetDisabledRequest,
  RpcModelSetDisabledResponse,
  RpcModelSetAllDisabledRequest,
  RpcModelSetAllDisabledResponse,
  RpcModelSetDisabledManyRequest,
  RpcModelSetDisabledManyResponse,
  RpcModelClearDeadRequest,
  RpcModelClearDeadResponse,
  RpcProviderStatusRequest,
  RpcProviderStatusResponse,
  RpcProviderSetEnabledRequest,
  RpcProviderSetEnabledResponse,
  RpcGatewayStatusResponse,
  RpcGatewaySetEnabledRequest,
  RpcGatewayModel,
  RpcUsageBadgeRequest,
  RpcUsageBadgeResponse,
  RpcUsageBadgePreferenceRequest,
  RpcUsageBadgePreferenceResponse,
  RpcUsageTokenLedgerRequest,
  RpcUsageTokenLedgerResponse,
  RpcUsageTokenLedgerHistoryRequest,
  RpcUsageTokenLedgerHistoryResponse,
  RpcUsageAutoCheckinRequest,
  RpcUsageAutoCheckinResponse,
  ProviderStatus,

  ProviderAccountStatus,
} from './types.js'
import {
  createBadgePreferenceStore,
} from './badge-preferences.js'
import { createUsageBadge, type BadgeRpcResult } from './usage-badge.js'
import { createAutoCheckin, createAutoCheckinStore } from './auto-checkin.js'

// ── credits 编排 helpers 已迁至 credits-helpers.ts（2026-11-07 t4-C1 断环）──
// 本文件内部与外部调用方都从这里拿；credits-helpers 不反向依赖本文件。
import {
  collectCreditsStatus,
  collectClaimResults,
  collectCreditBalances,
  computeClaimSummary,
  type CreditsEndpointDeps,
} from './credits-helpers.js'
export {
  collectCreditsStatus,
  collectClaimResults,
  collectCreditBalances,
  computeClaimSummary,
  type CreditsEndpointDeps,
} from './credits-helpers.js'

/** Channel Pack RPC API 路径 */
export const CHANNEL_PACK_API_PATH = '/api/channel-pack'
/**
 * 内部 captcha **载体页**的 GET 路径（与 GUI 同源，故 `<webview>` 能导航过来）。
 *
 * ⚠ 它挂在 `/api/` 前缀下，因而不是「随便一个静态页」：DSH 的 `/api` 路由会先过
 *   Connection 的 Host/Origin 栏与**浏览器会话认证**（`dsh-client-connection` 的
 *   `admit()` ⇒ 未认证回 401）。桌面版的 guest 与 GUI 是否同 partition、
 *   因而带得上那份会话 cookie，属 Task 5 的**实测项**，不在这里放宽。
 */
export const CAPTCHA_CARRIER_PATH = '/api/channel-pack/captcha-carrier'
/**
 * 卡片内嵌登录流程的驱动路由（**2 条精确路径**，2026-10-30 深夜修）。
 *
 * ⚠⚠ 初版注册成一条前缀 `/api/channel-pack/login`，靠 handler 内解析子路径
 * 分发——**不可用**：dsh 分发器按 `fetchRoutes.get(pathname)` **精确匹配完整
 * pathname**（本文件 captcha-carrier 注释已记录该机制），子路径永远轮不到
 * handler。症状：autoclaw 发码一直失败（请求 404）。
 * 修复 = 拆成 2 条整路径注册，与 captcha-carrier 同范式。
 */
export const AUTOCLAW_SEND_PATH = '/api/channel-pack/login/autoclaw/send'
export const AUTOCLAW_VERIFY_PATH = '/api/channel-pack/login/autoclaw/verify'
/**
 * Loomy 短信登录的两条内嵌路由（2026-11-20）。
 *
 * 与 autoclaw 同范式（两条**精确路径**，不靠前缀匹配 —— 见上方那段
 * 「初版注册成一条前缀…不可用」的教训）：dsh 分发器按完整 pathname 精确匹配。
 */
export const LOOMY_SMS_SEND_PATH = '/api/channel-pack/login/loomy/send'
export const LOOMY_SMS_VERIFY_PATH = '/api/channel-pack/login/loomy/verify'
/** Gateway RPC 端点名（connection.rpc.call 的 endpoint 参数） */
const CHANNEL_PACK_ENDPOINT = 'channel-pack'

/** 生成 8 字符随机短 ID（小写 hex） */
function shortId(): string {
  const buf = new Uint8Array(4)
  crypto.getRandomValues(buf)
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * ZCode 登录渠道的白名单归一。
 *
 * ## 为什么要有这道
 *
 * `account.create` 的载荷来自**客户端自报**（RPC 入口没有 schema 校验），
 * 而 `ZcodeLoginProvider` 只是个 TypeScript 联合类型 —— 运行时任何字符串都能进来。
 * 原先只写 `req.zcodeProvider ?? 'bigmodel'`：缺省兜底是对的，但**没有校验**，
 * 传入 `zhiPu` / `ZAI`（大小写不同）这类未登记值会被原样送进
 * `startZcodeLogin` → 打到一个不存在的授权端点，表现为
 * 「授权页打不开」或「轮询到超时」这类极难定位的失败。
 *
 * ## 为什么**回落**而不是报错
 *
 * 回落方向与既有的 `?? 'bigmodel'` 兜底一致：老客户端、新客户端、
 * 手改过载荷的用户都还能登录（只是用缺省渠道）。且前端只会下发下拉框里的
 * 两个值，正常路径永远走不到这条分支 —— 它是**兜底**不是**主路径**。
 * 真正非法的输入会留一条 `console.warn`（与本文件其余告警同一惯例），
 * 便于事后发现是哪个客户端在发怪值。
 *
 * @param raw 客户端自报的渠道（可能未登记）
 * @returns 可安全交给 `zcode.startLogin` 的渠道
 */
export function normalizeZcodeLoginProvider(raw: string | undefined): ZcodeLoginProvider {
  if (raw === 'zai') return 'zai'
  if (raw !== ZCODE_LOGIN_PROVIDER) {
    // ⚠ 只在**非缺省**时记 warn：`undefined` 是绝大多数调用方的形态（老客户端不传），
    //   对它刷日志等于每建一个账号多一行噪音，会把真正的异常埋掉。
    if (raw !== undefined) {
      console.warn(
        `[channel-pack] 未登记的 zcode 登录渠道 ${JSON.stringify(raw)}，已回落到 ${ZCODE_LOGIN_PROVIDER}`,
      )
    }
  }
  return ZCODE_LOGIN_PROVIDER
}

/** 通用凭据 JSON 解析：parse 失败或形状守卫不过 → undefined（audit 2026-11-06：5 个同构函数抽取）。 */
function parseJsonCredential<T extends object>(raw: string, guard: (parsed: object) => boolean): T | undefined {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return undefined
    return guard(parsed) ? (parsed as T) : undefined
  } catch {
    return undefined
  }
}

/** 解析凭据 JSON（守卫：access_token 为 string）。 */
function parseBuddyCredential(raw: string): BuddyCredential | undefined {
  return parseJsonCredential<BuddyCredential>(raw, (parsed) => typeof (parsed as Record<string, unknown>)['access_token'] === 'string')
}

/** 解析凭据 JSON（守卫：access_key_id 为 string）。 */
function parseCodeArtsCredential(raw: string): CodeArtsCredential | undefined {
  return parseJsonCredential<CodeArtsCredential>(raw, (parsed) => typeof (parsed as Record<string, unknown>)['access_key_id'] === 'string')
}

/** 解析凭据 JSON（守卫：access_token 为 string）。 */
function parseQoderCredential(raw: string): QoderCredential | undefined {
  return parseJsonCredential<QoderCredential>(raw, (parsed) => typeof (parsed as Record<string, unknown>)['access_token'] === 'string')
}

/** 解析凭据 JSON（守卫：access_token 为 string）。 */
function parseTraeCredential(raw: string): TraeCredential | undefined {
  return parseJsonCredential<TraeCredential>(raw, (parsed) => typeof (parsed as Record<string, unknown>)['access_token'] === 'string')
}

/** 解析凭据 JSON（守卫：access_token 为 string）。 */
function parseClineCredential(raw: string): ClineCredential | undefined {
  return parseJsonCredential<ClineCredential>(raw, (parsed) => typeof (parsed as Record<string, unknown>)['access_token'] === 'string')
}

/**
 * 构造 Raccoon 账号的**展示名**：`RaccoonAva (1100)`。
 *
 * ## 为什么要追加手机号尾号
 *
 * 服务端的 `name` 是**自动生成的默认名**（实测本机账号为 `RaccoonAva`，
 * 即「Raccoon」+ 随机串）。实证：
 *
 * - `GET /user_info` 的 `data.name = "RaccoonAva"`；
 * - JWT payload 里同样带 `name: "RaccoonAva"`（官方客户端就是读这个：
 *   `M = () => { ... userName: t.name, id: t.sid }`）；
 * - `wechat_bindings` 只有 `[{id, bound_at}]` —— **没有微信昵称/头像**。
 *   微信扫码走 `snsapi_login`（只给 openid），要昵称需额外申请
 *   `snsapi_userinfo`，这里显然没申请。
 *
 * 所以「显示 `RaccoonAva`」本身与官方一致、**不是取错字段**；但它是默认名，
 * 注册第二个账号时服务端很可能又给一个相近的名字 → 多账号重名、无法区分。
 *
 * 修法参考 Loomy（`Loomy 2222`）：这边有真实名字可用，故**保留原名再挂尾号**，
 * 兼顾「看得出服务端原名字」与「多账号可区分」。
 *
 * 退化顺序：昵称 + 手机号尾号 → 昵称 + 用户 id → 昵称 → 账号 id。
 * ⚠️ 手机号取**后 4 位**（够区分且不完整暴露号码）。
 */
export function buildRaccoonNickname(
  credential: Pick<RaccoonCredential, 'nickname' | 'phone' | 'user_id'>,
  fallbackId: string,
): string {
  const nickname = typeof credential.nickname === 'string' ? credential.nickname.trim() : ''
  const phone = typeof credential.phone === 'string' ? credential.phone.trim() : ''
  const userId = typeof credential.user_id === 'string' ? credential.user_id.trim() : ''

  // 消歧后缀：优先手机号尾号（更利于用户辨认是哪个号），否则用户 id
  const suffix = phone.length >= 4
    ? phone.slice(-4)
    : userId.length > 0 ? userId : ''

  if (nickname.length > 0) {
    // 已有该后缀时不重复追加（例如服务端名字里本就带手机号尾号）
    return suffix.length > 0 && !nickname.includes(suffix) ? `${nickname} (${suffix})` : nickname
  }
  if (suffix.length > 0) return `Raccoon ${suffix}`
  return fallbackId
}

/**
 * 支持「锁定永久积分」的 provider 白名单。
 *
 * ⚠️ **必须与前端 `credits-capabilities.js` 的 `supportsPermanentLock` 一致**：
 * 前端拿它决定要不要渲染按钮、要不要发读取请求；后端拿它拒绝越权写入。
 * 两边不一致的后果是「按钮出现但点了报错」或「功能存在却点不出来」。
 *
 * 只有这三家有两个可分的积分池：
 * - Loomy：服务端直接给 `dailyBalance`（当日到期）与 `balance`（永久）；
 * - CodeBuddy / WorkBuddy：要从资源包列表按**扣费截止距今是否满 15 天**现算
 *   （判据见 `buddy-balance-rank.ts`，实测两站形状不同但都成立）。
 * 其余渠道（CodeArts / LobsterAI / Qoder / TRAE / Cline / Raccoon）的积分
 * 模型里没有「会不会作废」这一层区分，登记进来只会多一个无效开关。
 */
export const PERMANENT_LOCK_PROVIDERS: ReadonlySet<string> = new Set([
  LOOMY.id,
  CODEBUDDY.id,
  WORKBUDDY.id,
])

/**
 * 汇总一次批量领取的结果。
 * 纯函数，便于单测；inactive（无资格/活动结束）与 failed 分开计数，
 * 因为前者是正常的业务状态、后者才是需要用户关注的问题。
 *
 * ★ **按单位分开累加**（2026-10-04，真实缺陷）：`totalCredit` 这个标量会把
 * 不同量纲加在一起（ZCode 的 1 亿 token + 100 积分 = `100000100`），单位信息
 * 一旦在这一层丢掉，下游无论怎么写文案都只能标一个「积分」。故同时产出
 * `totalByUnit`，消费方一律用它（见 `RpcCreditsClaimSummary.totalByUnit`）。
 *
 * ⚠️ `totalCredit` **保留原语义**（跨单位求和），只为不破坏既有契约；
 * **不要**在展示路径上用它 —— 那正是本缺陷的成因。
 */






/** `ctx.llm` 上本模块实际用到的部分。 */
type LlmServiceLike = {
  listProviders?(): readonly { id: string }[]
  listModels(provider: string): Promise<Array<{ id: string; name: string }>>
  listAllModels?(provider: string): readonly { id: string; name: string }[]
  /**
   * 可选：解析单个模型的精确元信息（**思考档位**只在这里）。
   *
   * ⚠️ 声明为可选：网关的档位对照表是附加能力，宿主没提供时目录照常返回，
   * 只是每个模型不带档位字段。
   */
  resolveModelInfo?(provider: string, model: string, signal?: AbortSignal): Promise<unknown>
}

/**
 * 读取 `ctx.llm` 用于枚举 provider 的模型目录。
 *
 * ## ⚠️ 必须**优先属性访问** `ctx.llm`
 *
 * `src/index.ts` 里 `mountOpenAiGateway` 传的是 `ctx.llm`（属性），而本模块
 * 原先只走 `ctx.get('llm')`。在 connection 上下文里后者可能拿不到
 * `listProviders` —— 结果是**同一时刻**两个页面给出矛盾答案：
 * `/v1/models` 正常返回 36 个模型，而设置页的清单恒为 0 个。
 * 两处服务来源不一致还会让「纠错建议里给的 ID」与「网关实际接受的 ID」可能不同。
 *
 * 用 `ctx.get`（而非插件级 `inject`）作回退：Channel Pack 的账号管理是主要职责，
 * 模型开关只是附加能力；llm 服务完全缺失时账号面板仍应可用。
 *
 * `listAllModels` 是本插件适配器额外提供的**不受用户黑名单影响**的完整目录
 * （见各适配器的同名方法）。DSH 的 `llm` 服务只保证 `listModels`，故它与
 * `listProviders` 都声明为可选。
 */
function llmServiceOf(ctx: Context): LlmServiceLike | undefined {
  const direct = (ctx as unknown as { llm?: LlmServiceLike }).llm
  if (direct !== undefined && direct !== null) return direct
  return ctx.get('llm') as LlmServiceLike | undefined
}

/**
 * 采集网关目录（**含思考档位视图**）。
 *
 * ⚠️ 两个 RPC 分支（`gateway.getEnabled` / `gateway.setEnabled`）必须共用本函数：
 * 设置页看到的档位与 `/v1/reasoning-efforts` 返回的必须同源，各算一遍必然漂移，
 * 而漂移的症状是「照着设置页填的对不上网关实际接受的」—— 本功能存在的全部理由
 * 就是消灭这种对照错误，自己再造一个就毫无意义了。
 *
 * 档位要逐模型 `resolveModelInfo` 才拿得到（`listModels` 不带），成本是每个模型
 * 一次**读缓存**的调用（远端目录刚被 `listModels` 拉过），与 DSH 自己
 * `buildModelCatalog` 的形状一致。
 */
async function collectGatewayCatalog(
  llm: LlmServiceLike | undefined,
  providers: readonly { id: string }[],
  onError: (provider: string, error: unknown) => void,
): Promise<RpcGatewayModel[]> {
  const source: GatewayModelSource = {
    listProviders: () => providers,
    listModels: (provider) => llm!.listModels(provider),
  }
  const resolve = llm?.resolveModelInfo
  if (typeof resolve === 'function') {
    source.resolveModelInfo = (provider, model) => resolve.call(llm, provider, model)
  }
  const groups = await collectGatewayModels(source, onError)
  const views = await collectGatewayEffortViews(source, groups, onError)
  return toGatewayModelIds(groups, views)
}

/**
 * 列出可用于枚举目录的 provider。
 *
 * ⚠️ `listProviders` 取不到时**用已注册适配器的 key 兜底** —— 那些 key 就是本
 * 插件注册的 provider 全集，比「什么都没有」有用得多。仍取不到才返回
 * `undefined`（调用方据此给出明确原因，而不是显示一个空清单让用户去猜）。
 */
function providerIdsOf(
  llm: LlmServiceLike | undefined,
  modelAdapters: Readonly<Record<string, ModelCatalogSource>> | undefined,
): readonly { id: string }[] | undefined {
  if (llm?.listProviders !== undefined) {
    try {
      const listed = llm.listProviders()
      if (Array.isArray(listed) && listed.length > 0) return listed
    } catch {
      // 落到下面的兜底。
    }
  }
  const keys = Object.keys(modelAdapters ?? {})
  return keys.length > 0 ? keys.map((id) => ({ id })) : undefined
}

/** RPC 的可选配置；追加字段以兼容现有 provider / modelAdapters 的位置参数调用。 */
export interface ChannelPackRpcConfig {
  disableOpencode?: boolean
  /** 本插件实例的 CodeArts 签名传输；旧调用省略时沿用 directFetch。 */
  codeartsFetcher?: typeof fetch
  /**
   * 「异常汇总」要扫描的渠道 id 列表（`account.anomalies` 用）。
   *
   * 省略 = 不返回任何异常（该端点退化为空结果），这样旧调用点无需改动。
   * 由 `index.ts` 传入全部已注册的 provider。
   */
  anomalyProviders?: readonly string[]

}

/**
 * 注册 Channel Pack 管理 API 端点。
 *
 * `connection` 服务只存在于 Web bundle；这里用**惰性注入**而非插件级静态
 * `inject`，因此在 headless / CLI profile 下本模块正常加载、只是不注册端点，
 * 而不是把整个插件树卡在 pending（那会让 profile 启动直接失败）。
 */
export function registerChannelPackRpc(
  ctx: Context,
  pool: AccountPool,
  codearts: CodeArtsAuth,
  buddy: BuddyAuth,
  workbuddy: BuddyAuth,
  qoder: QoderAuth,
  /** Qoder **中国版**实例（与 `qoder` 同协议、不同 product；RPC 分支按注册表分派）。 */
  qoderCn: QoderAuth,
  trae: TraeAuth,
  cline: ClineAuth,
  loomy: LoomyAuth,
  raccoon: RaccoonAuth,
  /** MiniMax Code **中国版**实例（OAuth 设备码 + PKCE，与 Qoder 同型但协议不同）。 */
  minimax: MinimaxAuth,
  zcode: ZcodeAuth,
  /**
   * Gemini（Google Cloud Code Assist 免费线）实例（本地回调 OAuth）。
   *
   * ⚠️ **必须排在最后一个 provider 形参位**（即 `zcode` 之后、`modelAdapters`
   * 之前）：本仓库全部 `registerChannelPackRpc` 调用点都是**位置传参**，历史上已因
   * 少传/插队错位复发 6 次。新 provider 一律**追加**在末尾，既有的 14 个调用点
   * 才不用逐个补占位。
   */
  antigravity: AntigravityAuth,
  /**
   * 千问办公（QwenWork 个人版）实例。
   *
   * ⚠️ 照本文件既有约定：**新 provider 一律追加在末尾**（`antigravity` 之后、
   * `modelAdapters` 之前），既有调用点才不用逐个补占位。它与 Qoder 同族
   * （同一套设备码协议、同一个 clientId），所以进入 `qoderFamily` 表，
   * 与 `qoder` / `qoderCn` 共用全部按族分派的路径。
   */
  qwenwork: QoderAuth,
  /**
   * provider → 适配器实例（可选）。
   *
   * 用于「显示列表」拿到**不受用户黑名单影响**的全量目录（`listAllModels`），
   * 使被关闭的模型也能显示正确的展示名（含倍率），而不是退化成裸 id。
   * 省略时退化为只用 `ctx.llm.listModels()` 的历史行为。
   */
  modelAdapters?: Readonly<Record<string, ModelCatalogSource>>,
  config: ChannelPackRpcConfig = {},
): void {
  ctx.inject(['connection'], (connectionCtx) => {
    registerChannelPackEndpoints(
      connectionCtx as Context, pool, codearts, buddy, workbuddy,
      qoder, qoderCn, trae, cline, loomy, raccoon, minimax, zcode, antigravity, qwenwork, modelAdapters, config,
    )
  })
}

/**
 * 「显示列表」所需的最小适配器接口：能给出**不套用户黑名单**的完整目录。
 *
 * 只声明用到的方法（结构化类型），避免让本模块依赖五个具体适配器类。
 */
export interface ModelCatalogSource {
  listAllModels(): readonly { id: string; name: string; isFree?: boolean }[]
  /**
   * 单个 id 的友好展示名（可选）。用于「补回被关闭 / 已失效的模型」——
   * 那些 id 不在当前目录里，没有它就只能拿裸 id 当名字，界面会出现
   * `qmodel_38max` 这类内部编码（2026-10-26 用户报障：「模型列表出现
   * qmodel 等字段，国内版和国际版都这样」）。
   */
  displayNameFor?(modelId: string): string | undefined
  /**
   * 强制重新拉取远端目录（可选）。供「重新获取模型」按钮使用：
   * 拉成功返回 `true`，失败或该渠道不支持远端目录返回 `false`（不抛错）。
   */
  refreshCatalog?(): Promise<boolean>
  /**
   * 单个模型的**剩余额度**标签（可选，如 `剩 3.0M`）。
   *
   * 只有按模型分账的渠道实现（目前 ZCode）。返回 `undefined` 表示该渠道
   * 不按模型分账或查不到 —— 客户端据此不渲染绿色标签。
   */
  /**
   * 单个模型的**额度状态**（可选）。
   *
   * 返回结构化数据而非拼好的文案：文案与格式由前端 i18n 决定
   * （`kind` 定配色，`amount`/`unit` 是原始数据）。
   */
  quotaFor?(modelId: string): ModelQuota | undefined
}

/**
 * 广播「模型目录可能已变化」。
 *
 * ⚠️ **改黑名单后必须调用**，否则「关闭后选择器里仍能看到该模型，重启后才消失」
 * （真实缺陷，用户报障）。根因在客户端而非适配器：
 * `dsh-client-ui-model-selection` 的 `ModelCatalogDirectory` 把 `modelCatalog`
 * 响应存进一个 `status === 'ready'` 即**短路返回缓存**的 store，只在三个转发的
 * 宿主事件上 `refresh()`：`llm/adapters-updated` / `settings/document-updated`
 * / `credentials/reference-updated`。
 *
 * 0.1.7 起黑名单落在插件自有文档 `$DSH_HOME/channel-pack/state.json`（不再经 settings
 * 文档，见 channel-pack-store.ts），因此写开关**不会**触发上述任何一个事件 → 客户端
 * 一直复用旧目录，直到重启（`connection/reset` → `resetGeneration()`）才重拉。
 *
 * 三者中 `llm/adapters-updated` 最贴合：按契约它是**无载荷**的「目录可能变了，
 * 请重新读 listModels」通知（dsh-llm README：*consumers re-read the registries*），
 * 正是这里要表达的语义。它也在 `API_REMOTE_FORWARDED_EVENTS` 白名单里，故会真的
 * 送达浏览器。不改变拓扑，故 dsh-llm 的 invariant 监听（对每个 provider 读一次
 * `retryPolicy`）必然通过，不会误报 INVARIANT。
 *
 * ⚠️ **通知失败不能反噬已经落盘的开关**：否则用户看到「切换失败」而实际已生效，
 * 再点一次又因幂等而看似「无效」，比不提示更难排查。故这里自行吞掉异常只记日志。
 */
function broadcastCatalogChanged(ctx: Context): void {
  try {
    ctx.emit('llm/adapters-updated')
  } catch (error) {
    ctx.logger.warn(`[channel-pack] 广播模型目录变更事件失败：${String(error)}`)
  }
}

/**
 * 取某 provider 的**全量模型 id**（不套黑名单），供「关闭全部」与「关闭供应商」共用。
 *
 * 两条路径的优先级（与 `model.list` 保持一致的取舍，但**不需要展示名**：
 * 这里只要 id 来写黑名单，故不走 `model.list` 那套回填 disabled 的复杂逻辑）：
 * 1. 优先 `ownEntry(modelAdapters, provider)?.listAllModels()` —— **同步**，不触发远端拉取；
 * 2. 缺失时退化 `llm.listModels(provider)` —— 异步，且**结果已被黑名单过滤**。
 *
 * ⚠️ 第 2 条路径拿不到「已关闭」的模型（它们不在 `listModels` 返回值里），
 * 故它写出的黑名单是**不完整**的。这对「关闭全部」无影响（已关闭的本就无需再关），
 * 但意味着**不能用它判断「是否全部已关闭」** —— 状态判定必须用
 * `listAllModels()` 的全量目录（见 `provider.status`）。
 *
 * @returns `{ ids }` 成功；`{ error }` 失败原因（调用方据此拒绝且**不落盘**）。
 */
async function fullCatalogIds(
  ctx: Context,
  modelAdapters: Readonly<Record<string, ModelCatalogSource>> | undefined,
  provider: string,
): Promise<{ ids: string[] } | { error: string }> {
  const all = ownEntry(modelAdapters, provider)?.listAllModels()
  if (all !== undefined) return { ids: all.map((model) => model.id) }
  const llm = llmServiceOf(ctx)
  if (llm === undefined) return { error: 'llm 服务不可用' }
  try {
    return { ids: (await llm.listModels(provider)).map((model) => model.id) }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { error: `读取模型列表失败：${reason}` }
  }
}

/** 注册 Channel Pack 管理 API 端点。使用 ctx.connection.fetch.register() 注册 HTTP POST 端点。 */
function registerChannelPackEndpoints(
  ctx: Context,
  pool: AccountPool,
  codearts: CodeArtsAuth,
  buddy: BuddyAuth,
  workbuddy: BuddyAuth,
  qoder: QoderAuth,
  qoderCn: QoderAuth,
  trae: TraeAuth,
  cline: ClineAuth,
  loomy: LoomyAuth,
  raccoon: RaccoonAuth,
  minimax: MinimaxAuth,
  zcode: ZcodeAuth,
  antigravity: AntigravityAuth,
  qwenwork: QoderAuth,
  modelAdapters?: Readonly<Record<string, ModelCatalogSource>>,
  config: ChannelPackRpcConfig = {},
): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const connection = (ctx as any).connection ?? ctx.get('connection')
  if (!connection || typeof connection.fetch?.register !== 'function') {
    ctx.logger.warn('[channel-pack] connection.fetch not available, RPC endpoints not registered')
    return
  }

  /**
   * Qoder **同协议族**成员：国际版与中国版共用同一组 RPC 实现，只换 `product`
   * 与 `auth` 实例。
   *
   * 为什么用注册表而不是给每个 provider 各加一条 `|| provider === X.id`：
   * 本文件里 Qoder 相关分支有**四处**（登录 / 单账号续期 / 余额 / 领取）。
   * 平行 case 的数量与「漏接一处」的概率同向增长 —— 本插件在 `workbuddy` 上
   * 就真漏过一次（`account.refresh` 端点对它一直报 `Unknown provider`）。
   * 注册表把「同族」这件事表达成数据结构，加第 N 个同族产品只改这一处。
   */
  interface QoderFamilyMember {
    readonly product: QoderProduct
    readonly auth: QoderAuth
  }

  const qoderFamily: readonly QoderFamilyMember[] = [
    { product: QODER, auth: qoder },
    { product: QODER_CN, auth: qoderCn },
    { product: QWENWORK, auth: qwenwork },
  ]
  /** 该 provider 是否属于 Qoder 同族（国际版或中国版）。 */
  const isQoderFamily = (provider: string): boolean =>
    qoderFamily.some((member) => member.product.id === provider)
  /**
   * 取同族成员；不存在时抛错。
   *
   * ⚠️ 调用方**必须**先用 `isQoderFamily()` 判定。这里抛错而不是返回
   * `undefined`，是为了让分支内部不必写 `!` 或 `as` —— 那两类断言会在
   * 将来有人把判定改成别的条件时静默失效。
   */
  const requireQoderFamily = (provider: string): QoderFamilyMember => {
    const member = qoderFamily.find((item) => item.product.id === provider)
    if (member === undefined) throw new Error(`Unknown Qoder family provider: ${provider}`)
    return member
  }

  /**
   * Loomy 短信登录的中间状态（账号 id → { phone, msgid }）。
   *
   * 为什么放内存而不是凭据存储：msgid 是**一次性的中间态**（5 分钟有效），
   * 登录完成后即无意义；写进 `ctx.credentials` 会污染凭据命名空间，
   * 且它不含任何秘密（不能用于认证）。
   */

  /**
   * 登录后台失败的终态（账号占位条目会被清掉，所以不能再靠 account.list
   * 判断失败）。短暂保留失败原因，让前端下一次 login.poll 能收到可读反馈，
   * 而不是继续等待十分钟直到超时。
   */
  const pendingLoginFailures = new Map<string, string>()

  /**
   * 卡片内嵌登录流程表（2026-10-30）：autoclaw 短信的**进行中状态**都放在
   * 这里，卡片经 DSH GET/POST 路由（`/api/channel-pack/login/...`）驱动，
   * 不再有 127.0.0.1 本地页 —— 远程浏览器（NAS 场景）直接可用。
   * 键 = flowId（account.create 生成并返回给前端），值 = 流程对象。
   */
  const embeddedLoginFlows = new Map<string, AutoclawLoginFlow | LoomySmsLoginFlow>()

  /**
   * 记录一条后台登录失败原因，供下一次 `login.poll` 读走。
   *
   * ⚠️ 此前有 12 个渠道的分支只 `logger.warn` + 删除占位账号：前端 `login.poll`
   * 既看不到账号、也看不到失败表，只能干等 10 分钟超时并显示「登录已过期」，
   * 真实原因（回调端口被占 / 授权被拒 / 网络失败 / state 失效）永远到不了用户眼前。
   * `commandcode` / `officeace` / `antigravity` 三个分支早已这么写，这里统一。
   */
  const recordLoginFailure = (accountId: string, error: unknown): void => {
    pendingLoginFailures.set(
      accountId,
      (error instanceof Error ? error.message : String(error)).slice(0, 500),
    )
  }

  /**
   * 用量徽标的显示偏好（`$DSH_HOME/channel-pack/ui-preferences.json`）。
   *
   * ⚠️ 与账号池**分开**的独立文档：`state.json` 是整体替换语义，同机另一条工作区
   * 里的旧版本代码整体重写它时不会带上不认识的键 —— 理由与后果见
   * `badge-preferences.ts` 的文件头。
   */
  const badgePreferences = createBadgePreferenceStore(ctx)

  /**
   * 「每日首次启动自动签到」（独立文档 `auto-checkin.json`）。
   *
   * ⚠️ **不维护第二份「哪些渠道能签到」的名单**：判据交给下面的 `claim` ——
   * `credits.claimAll` 对不支持的渠道会**不发上游请求**就返回明确错误，本执行体
   * 把它计为「跳过」。客户端的能力表（`credits-capabilities.js`）仍是唯一权威。
   *
   * ⚠️ 「有账号的渠道」由账号池派生（`pool.listAllAccounts()` 只是同步内存副本
   * 的异步外壳），不遍历 12 个渠道里没账号的那些 —— 那些调下去只会拿到空结果。
   */
  const autoCheckin = createAutoCheckin({
    store: createAutoCheckinStore(ctx),
    listProviderIds: async () => {
      const accounts = await pool.listAllAccounts()
      return [...new Set(accounts.map((entry) => entry.provider))].sort()
    },
    claim: (provider) =>
      handleMethod('credits.claimAll', { provider }) as Promise<BadgeRpcResult<RpcCreditsClaimAllResponse>>,
    warn: (message) => ctx.logger?.warn?.(message),
  })
  // 启动时排定一轮（延迟 30s；内部自己判开关与「今天是否已跑」）。
  autoCheckin.start()
  /**
   * ⚠️ `ctx.effect` 必须**可选调用**：本文件此前没用过它，而大量单测的 ctx 桩是
   * 最小化的（没有 `effect`）—— 直接调用会让 138 条无关用例报
   * `ctx.effect is not a function`（2026-10-02 实测到）。真实宿主里它一定存在，
   * 故这里的降级只影响桩环境，不影响生产环境的清理语义。
   */
  ctx.effect?.(() => () => autoCheckin.stop(), 'channel-pack: auto checkin')

  /**
   * 用量徽标读数服务（宿主侧 TTL 缓存 + 只保留启用账号 + 附加订阅读数）。
   *
   * ⚠️ **取数直接复用内部 `handleMethod`**，不另写 provider 分派：
   * `credits.balances` 的 12 条分支（含 codearts 的「Token 计费账户」文案、
   * zcode 的逐桶折算等）是唯一口径，复制一份必然漂移。
   * 后台读取没有客户端请求信号；CodeArts 仍使用所属插件的传输与上游超时。
   *
   * ⚠️ 订阅窗口**只对 Cline** 存在（能力矩阵里的 `subscriptionQuota`）—— 这个
   * 「哪个渠道有窗口」的判断留在装配层，`usage-badge.ts` 因此不认识任何具体渠道。
   */
  const usageBadge = createUsageBadge({
    collectBalances: (provider) =>
      handleMethod('credits.balances', { provider }) as Promise<BadgeRpcResult<RpcCreditsBalancesResponse>>,
    collectQuota: (provider) =>
      provider === CLINE.id
        ? handleMethod('cline.quota', { provider }) as Promise<BadgeRpcResult<RpcClineQuotaResponse>>
        : undefined,
    listAccounts: (provider) => pool.listAccountsByProvider(provider),
    readPreference: () => badgePreferences.load(),
    readAutoCheckin: () => autoCheckin.state(),
    warn: (message) => ctx.logger?.warn?.(message),
  })

  connection.fetch.register({
    path: CHANNEL_PACK_API_PATH,
    methods: ['POST'],
    requestBody: 'buffered' as const,
    async fetch(request: Request): Promise<Response> {
      if (request.method !== 'POST') {
        return new Response('method not allowed', { status: 405 })
      }
      const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
      if (contentType !== 'application/json') {
        return new Response('content type must be application/json', { status: 415 })
      }

      let message: Record<string, unknown>
      try {
        message = await request.json() as Record<string, unknown>
      } catch {
        return new Response('body is not JSON', { status: 400 })
      }

      const rpcId = typeof message.rpcId === 'string' ? message.rpcId : 'invalid-request'
      const call = message.payload as Record<string, unknown> | undefined
      if (
        message.type !== 'client-request' || typeof message.rpcId !== 'string'
        || message.method !== CHANNEL_PACK_ENDPOINT
        || !call || typeof call.method !== 'string'
        || !Object.prototype.hasOwnProperty.call(call, 'payload')
      ) {
        return reply(rpcId, { ok: false, error: { code: 'gateway/bad-request', message: 'Invalid Channel Pack management request.' } })
      }
      if (call.payload !== null && typeof call.payload !== 'object') {
        // 2026-11-08 终审 R2：payload 必须是对象（或 null→按无参处理），原始类型
        // 会让各 case 的属性访问抛 TypeError 并把异常 message 回显给调用方。
        return reply(rpcId, { ok: false, error: { code: 'gateway/bad-request', message: 'payload must be an object.' } })
      }

      try {
        const result = await handleMethod(call.method as string, call.payload, request.signal)
        return reply(rpcId, result)
      } catch (error) {
        // 必须返回规范的 RPC 错误响应（而不是裸 500 文本），
        // 否则客户端 unwrapRpcResult 无法识别错误，表现为"点击无反应"。
        const message = error instanceof Error ? error.message : String(error)
        ctx.logger.warn(`[channel-pack] ${String(call.method)} failed: ${message}`)
        return reply(rpcId, {
          ok: false,
          error: { code: 'channel-pack/handler-failed', message },
        })
      }
    },
  })

  /**
   * 载体页要用的 captcha 配置：**远端优先、拉不到就兜底**。
   *
   * ⚠ 远端那次请求**不是**在 GET 处理里现加的额外开销 —— `fetchCaptchaConfig()`
   * 自带 60 秒 TTL 缓存（`src/zcode-auth.ts` 的 `captchaConfigCacheInstance`），
   * 与推理侧 `index.ts` 走的是同一份缓存实例。
   * ⚠ 拉不到（无凭据 / 网络失败 / 该形态的 zcode 实例没有这个方法）一律回落
   *   `ZCODE_CAPTCHA_FALLBACK`：载体页**必须**给得出去。回 500 的话，client 那边
   *   表现为「导航成功但没有 `window.__zcodeCaptcha`」，比配置旧一点难查得多。
   */
  async function carrierCaptchaConfig(): Promise<ZcodeCaptchaConfig> {
    try {
      const remote = await zcode.fetchCaptchaConfig()
      return remote ?? ZCODE_CAPTCHA_FALLBACK
    } catch {
      return ZCODE_CAPTCHA_FALLBACK
    }
  }

  /**
   * 卡片内嵌登录流程的驱动路由（2026-10-30）。
   *
   * ## 背景
   * autoclaw 短信的旧形态起一个 `127.0.0.1:<随机端口>` 本地页，远程浏览器
   *（DSH 在 NAS、浏览器在 PC）打不开，登录必败。现在流程状态在
   * `embeddedLoginFlows`（内存表），卡片经**这里**驱动——地址就是浏览器已经在
   * 用的 DSH origin（`http://192.168.2.6:28000/...`），天然可达。
   *
   * ## 路由
   * - `POST <base>/autoclaw/send?flow=<id>` body `{ phone }` → `{ ok, message? }`
   * - `POST <base>/autoclaw/verify?flow=<id>` body `{ code }` → `{ ok, message? }`
   *
   * flowId 是 account.create 发给前端的随机短 ID；未知/已清理的 flowId 一律 404。
   * autoclaw 的手机号/验证码校验在流程对象里（与旧本地页同一套实现）。
   */
  /** 组标准 JSON 响应（no-store：扫码/短信状态都不得缓存）。 */
  const embeddedJson = (payload: unknown, status = 200): Response =>
    new Response(JSON.stringify(payload), {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    })

  // 按流程类型取对象：两条 autoclaw 路由只要 AutoclawLoginFlow，
  // 类型不匹配（同 flowId 不可能，防御）一律按未知处理 → 404。




  connection.fetch.register({
    path: AUTOCLAW_SEND_PATH,
    methods: ['POST'],
    requestBody: 'buffered' as const,
    async fetch(request: Request): Promise<Response> {
      if (request.method !== 'POST') return embeddedJson({ error: 'method not allowed' }, 405)
      const flowId = new URL(request.url ?? '/', 'http://127.0.0.1').searchParams.get('flow') ?? ''
      const flow = flowId === '' ? undefined : embeddedLoginFlows.get(flowId)
      if (flow === undefined || !('sendCode' in flow)) return embeddedJson({ error: 'not found' }, 404)
      let body: Record<string, unknown> = {}
      try { body = await request.json() as Record<string, unknown> } catch { /* 空/坏体按空处理 */ }
      return embeddedJson(await (flow as AutoclawLoginFlow).sendCode(typeof body.phone === 'string' ? body.phone : ''))
    },
  })

  connection.fetch.register({
    path: AUTOCLAW_VERIFY_PATH,
    methods: ['POST'],
    requestBody: 'buffered' as const,
    async fetch(request: Request): Promise<Response> {
      if (request.method !== 'POST') return embeddedJson({ error: 'method not allowed' }, 405)
      const flowId = new URL(request.url ?? '/', 'http://127.0.0.1').searchParams.get('flow') ?? ''
      const flow = flowId === '' ? undefined : embeddedLoginFlows.get(flowId)
      if (flow === undefined || !('verify' in flow)) return embeddedJson({ error: 'not found' }, 404)
      let body: Record<string, unknown> = {}
      try { body = await request.json() as Record<string, unknown> } catch { /* 空/坏体按空处理 */ }
      return embeddedJson(await (flow as AutoclawLoginFlow).verify(typeof body.code === 'string' ? body.code : ''))
    },
  })

  // ── Loomy 短信登录（2026-11-20，形状照抄 autoclaw） ─────────────────
  connection.fetch.register({
    path: LOOMY_SMS_SEND_PATH,
    methods: ['POST'],
    requestBody: 'buffered' as const,
    async fetch(request: Request): Promise<Response> {
      if (request.method !== 'POST') return embeddedJson({ error: 'method not allowed' }, 405)
      const flowId = new URL(request.url ?? '/', 'http://127.0.0.1').searchParams.get('flow') ?? ''
      const flow = flowId === '' ? undefined : embeddedLoginFlows.get(flowId)
      if (flow === undefined || !('sendCode' in flow)) return embeddedJson({ error: 'not found' }, 404)
      let body: Record<string, unknown> = {}
      try { body = await request.json() as Record<string, unknown> } catch { /* 空/坏体按空处理 */ }
      return embeddedJson(await (flow as LoomySmsLoginFlow).sendCode(typeof body.phone === 'string' ? body.phone : ''))
    },
  })

  connection.fetch.register({
    path: LOOMY_SMS_VERIFY_PATH,
    methods: ['POST'],
    requestBody: 'buffered' as const,
    async fetch(request: Request): Promise<Response> {
      if (request.method !== 'POST') return embeddedJson({ error: 'method not allowed' }, 405)
      const flowId = new URL(request.url ?? '/', 'http://127.0.0.1').searchParams.get('flow') ?? ''
      const flow = flowId === '' ? undefined : embeddedLoginFlows.get(flowId)
      if (flow === undefined || !('verify' in flow)) return embeddedJson({ error: 'not found' }, 404)
      let body: Record<string, unknown> = {}
      try { body = await request.json() as Record<string, unknown> } catch { /* 空/坏体按空处理 */ }
      return embeddedJson(await (flow as LoomySmsLoginFlow).verify(typeof body.code === 'string' ? body.code : ''))
    },
  })


  /**
   * 给 `account.list` 的返回项补上**只存在于凭据里**的展示字段（账号名 / 手机号）。
   *
   * ## 为什么只能在 RPC 层补
   *
   * 账号池（`channel-pack/state.json`）的条目只有 `id`/`provider`/`nickname`/
   * `credentialRef` 等字段，**没有**账号名与手机号 —— 它们在**凭据**里
   * （`user_info.displayName` 与由 17 位 `user_id` 派生的手机号）。
   * 且 `sanitizeAccounts`（`src/channel-pack-store.ts:173-191`）只保留三个字段，
   * 写回池也会被丢掉。故每次列表时从**各账号自己的 ref** 现读。
   *
   * ## ⚠ 只对 zcode 做，且逐条独立失败
   *
   * - 只认 `zcode`：其余 11 个 provider 的凭证形状不同，通读一遍纯属浪费
   *   （`account.list` 是进面板就发的热路径）。
   * - 单条解析失败**不影响整行**：拿不到就不补字段，绝不让账号列表整体失败
   *   （列表可用性远比这两个展示字段重要）。
   *
   * ## 取值顺序：先信凭据里已存的，再现场派生
   *
   * 新凭据由 `startLogin` 直接写入 `account_name` /
   * `phone`；**旧凭据**（本次改动之前登录的）没有这两个字段，故现场兜底：
   * 手机号从 `user_id` 派生、账号名回退到**不像占位串**的 `account_label`。
   */
  async function enrichAccountIdentity(
    accounts: readonly ProviderAccountStatus[],
    provider: string,
  ): Promise<ProviderAccountStatus[]> {
    if (provider !== ZCODE.id) return [...accounts]
    const out: ProviderAccountStatus[] = []
    for (const account of accounts) {
      try {
        const resolved = await ctx.credentials.resolve(credentialRef(account.credentialRef))
        if (!resolved) { out.push(account); continue }
        const credential = JSON.parse(resolved.value) as ZcodeCredential
        const accountName = typeof credential.account_name === 'string'
          && credential.account_name.trim().length > 0
          ? credential.account_name.trim()
          // 旧凭据没有 account_name：只有 `account_label` 不是占位串时才能当名字用。
          // `id:xxxxxx` 与 `设备xxxxxxxx` 都是兜底产物，展示它们等于没展示。
          : (typeof credential.account_label === 'string'
            && credential.account_label.trim().length > 0
            && !/^id:/.test(credential.account_label)
            && !/^设备/.test(credential.account_label)
            ? credential.account_label.trim()
            : undefined)
        const phone = typeof credential.phone === 'string' && credential.phone.trim().length > 0
          ? credential.phone.trim()
          : phoneFromUserId(credential.user_id)
        out.push({
          ...account,
          ...(accountName !== undefined ? { accountName } : {}),
          ...(phone !== undefined ? { phone } : {}),
        })
      } catch {
        // 凭据损坏/未配置：保留原条目（这些账号在卡片上会由额度那一栏报错说明）。
        out.push(account)
      }
    }
    return out
  }

  /**
   * 把上游余额**逐桶**映射成 `CreditBalance`。
   *
   * ## 为什么必须逐桶（而不是只取首桶）
   *
   * `CreditBalance` 的形状是 `{total, packages[], expiredTotal?}` 这类**积分包**
   * 结构，而 ZCode 是「按模型分的 token 额度池」。上游一个 resource bucket
   * = 一个模型一段额度，故**一个桶一个包**。
   *
   * ⚠ 旧实现只取 `buckets[0]`（经 `result.planName`）拼**一个**包，但
   * `balance.total` 用的是 `result.remaining`（**全桶汇总**）—— 多桶账号下
   * 那个包的数字比它自己的 `totalUnits` 还大，自相矛盾，且其余模型的额度
   * 被**静默丢掉**，用户看不出「GLM-5.3 与 GLM-5.3-Flash 各剩多少」。
   *
   * ## 空桶的兜底
   *
   * 上游可能一个桶都不给（实测企业版之外仍有账号只有 0 桶）。此时**不能**返回
   * 空 `packages`（前端会显示成「没有额度」而不是「查不到」），故给一个具名占位包，
   * 让 UI 至少能显示「0 / 0」并带上 `result.planName`。
   */
  function buildZcodeBalance(result: ZcodeBalanceResult): CreditBalance {
    /**
     * ## 三个不能再省的口径（2026-10-28 用户指出）
     *
     * 1. **过期不算**：`balances[]` 里可能残留已经过了 `expires_at` 的桶
     *    （实测 `…-0817` 到期后仍在下发），不滤掉就会把「早就作废的额度」
     *    当成本刻余量显示。
     * 2. **没生效也不算**：活动额度领到手不等于立刻可用（实测当天领的 3 亿
     *    `effective_at` 是当晚 23:00）。只有到点之后才计入。
     * 3. **同一份额度只能算一次**：`plans[].entitlements[].grant_units` 与
     *    `balances[]` 的桶是同一份额度的两种形态，相加就翻倍。
     *    故 `zcodeEffectiveActivityGrants` 只会吐出「还没被桶表达」的那部分。
     */
    const nowMs = Date.now()
    const nowSec = Math.floor(nowMs / 1000)
    const packages: CreditBalance['packages'] = []
    for (const bucket of result.buckets) {
      // ① 过期桶直接丢弃（详见上面第 1 条）。
      if (bucket.expiresAt !== undefined && bucket.expiresAt <= nowSec) continue
      const remaining = bucket.availableUnits ?? bucket.remainingUnits ?? 0
      const total = bucket.totalUnits ?? 0
      packages.push({
        name: bucket.showName ?? result.planName ?? 'ZCode 免费额度',
        // ⚠ 单位是 **token**（不是 credit）—— 如实标注，
        // 避免用户以为 ZCode 有 1 亿积分。
        unit: 'token',
        remaining,
        total,
        used: Math.max(0, total - remaining),
        active: true,
        // ZCode 的额度按日刷新（`period: 'one_time'` 的活动包到点失效），
        // 故周期起止都留空，只用 `expiredTime` 给到期时刻。
        cycleStartTime: '',
        cycleEndTime: '',
        expiredTime: bucket.expiresAt !== undefined
          ? new Date(bucket.expiresAt * 1000).toISOString()
          : (result.expiresAt !== undefined ? new Date(result.expiresAt * 1000).toISOString() : ''),
      })
    }
    /**
     * ② 已生效、但上游还没以桶形式下发的活动额度（见上面第 2/3 条）。
     *
     * 它们在 `plans[]` 里就已经写明了额度与到点时刻，只是 `balances[]` 还没跟上
     * （实测：领取后到 `effective_at` 之间，`balances[]` 里一条都不多）。若不补，
     * 用户在「已经生效」之后仍会看到旧的小额度，以为没领到。
     */
    for (const grant of zcodeEffectiveActivityGrants(result, nowMs)) {
      const name = grant.showName ?? grant.planName ?? 'ZCode 活动额度'
      packages.push({
        name,
        unit: 'token',
        remaining: grant.units,
        total: grant.units,
        used: 0,
        active: true,
        // 生效时刻放 `cycleStartTime`：前端若要展示「活动·到 xx」，
        // 起点与终点都已经有了。
        cycleStartTime: new Date(grant.effectiveAtMs).toISOString(),
        cycleEndTime: grant.endsAtMs === Number.MAX_SAFE_INTEGER
          ? ''
          : new Date(grant.endsAtMs).toISOString(),
        expiredTime: grant.endsAtMs === Number.MAX_SAFE_INTEGER
          ? ''
          : new Date(grant.endsAtMs).toISOString(),
      })
    }
    if (packages.length === 0) {
      packages.push({
        name: result.planName ?? 'ZCode 免费额度',
        unit: 'token',
        remaining: result.remaining,
        total: result.total,
        used: Math.max(0, result.total - result.remaining),
        active: true,
        cycleStartTime: '',
        cycleEndTime: '',
        expiredTime: result.expiresAt !== undefined
          ? new Date(result.expiresAt * 1000).toISOString()
          : '',
      })
    }
    return {
      // ⚠ 汇总必须**由包相加**得出，不能再用 `result.remaining`：
      //   那个值只含 `balances[]`，会把生效中的活动额度漏掉（用户看到的
      //   「明明领了 3 亿，面板还是 5M」就是这么来的）。
      total: packages.reduce((sum, item) => sum + item.remaining, 0),
      // ZCode 不在同一响应里区分「已失效包」，故为 0。
      expiredTotal: 0,
      packages,
    }
  }

  /**
   * 分发端点方法到对应的处理器。
   *
   * ⚠️ **opencode 的方法在此之前先试一次**（2026-10-02 修）。
   *
   * 背景：`opencode-rpc.ts` 曾自己调 `rpc.register('channel-pack', …)`，以为能与
   * 本文件的 handler 并存。真机报障「添加失败：unknown method:
   * opencode.addAnonymous」—— Channel Pack **只有这一条通道**（本函数的
   * `connection.fetch.register`），它的 `switch` 穷举所有方法，
   * `default` 直接回 `unknown method` 且不让路。
   *
   * ⚠️ 顺序很重要：必须放在 `switch` **之前**、且 `handleOpencodeRpc` 对不认识
   * 的方法返回 `undefined` —— 否则 opencode 的方法名永远落不到这里，
   * 反过来（switch 先匹配）又会被别的 provider 的 case 误吞。
   */
  /**
   * 真实的 RPC 分派（内部实现）。
   *
   * ⚠️ 不要直接调它 —— 外部一律走下面的 `handleMethod` 包装，那里负责
   * 「签到明细记录」这件跨切面的事（见 `handleMethod` 的说明）。
   */
  // 渠道账户资产注册表（2026-11-06 纵切：16 渠道按 (provider, method) 登记）。
  // 装配期构建一次；未登记的组合落原 switch 分支（双路径安全网，见工作区档案 §1）。
  const accountsRegistry: ChannelAccountRegistry = buildChannelAccountRegistry({
    pool,
    qoderFamily,
    buildZcodeBalance,
  })

  // 每次 RPC 现建 env：fetcher 必须是本函数内 codeartsFetcher（绑 signal 级联）。
  function makeCreditsEnv(
    req: { provider: string; force?: boolean },
    accounts: readonly ProviderAccountEntry[],
    codeartsFetcher: typeof fetch,
    signal?: AbortSignal,
  ): ChannelAccountEnv {
    return {
      provider: req.provider,
      accounts,
      resolve: (ref) => ctx.credentials.resolve(ref),
      warn: (msg) => ctx.logger?.warn?.(msg),
      fetcher: codeartsFetcher,
      signal,
      ...req.force === undefined ? {} : { force: req.force },
    }
  }

  async function dispatchMethod(method: string, payload: unknown, signal?: AbortSignal): Promise<unknown> {
    // 每个 RPC 独立绑定传输与取消信号，避免使用最后挂载上下文的默认出口。
    // 合并上游自行设置的超时，既保留超时也响应客户端断开；后台调用可省略 signal。
    const codeartsFetcher: typeof fetch = (input, init) => {
      const fetcher = config.codeartsFetcher ?? directFetch
      if (!signal) return fetcher(input, init)
      const upstreamSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
      return fetcher(input, {
        ...init,
        signal: upstreamSignal ? AbortSignal.any([signal, upstreamSignal]) : signal,
      })
    }
    if (method.startsWith('opencode.')) {
      if (config.disableOpencode === true) {
        return { ok: false, error: { code: 'provider-disabled', message: 'OpenCode account integration is disabled in this host' } }
      }
      const handled = await handleOpencodeRpc(ctx, pool, method, payload)
      if (handled !== undefined) return handled
    }
    switch (method) {
      /**
       * 用手动粘贴的凭据添加账号。
       *
       * 纯粘贴登录形态已全部移除（OrcaTerm 已删），剩余渠道都能在插件内完成授权：
       * 吊销且没有可脚本化的刷新端点，所以这里只做**形状校验**：
       * AutoClaw 国内站是短信、其余渠道都能在插件内完成授权。
       * 改渠道登录方式时务必同步本注释与 `ADOPTABLE_CHANNELS`，否则会误导后来的人。
       *
       * ⚠️ 形状校验**复用各渠道自己的解析函数**（见 `ADOPTABLE_CHANNELS`）：
       * 另写一套判据会出现「UI 收下了、适配器用不了」的半残凭据。
       */
      case 'account.adopt': {
        const req = payload as { provider?: unknown; credential?: unknown }
        const provider = typeof req.provider === 'string' ? req.provider : ''
        const text = typeof req.credential === 'string' ? req.credential : ''
        const channel = ownEntry(ADOPTABLE_CHANNELS, provider)
        if (channel === undefined) {
          return { ok: false, error: { code: 'bad-request', message: `provider does not accept pasted credentials: ${provider}` } }
        }
        if (text.trim() === '') {
          return { ok: false, error: { code: 'bad-request', message: 'credential is empty' } }
        }
        let parsed = channel.parse(text)
        if (parsed === undefined) {
          return { ok: false, error: { code: 'bad-request', message: `凭据形状不合法，应为：${channel.hint}` } }
        }
        const id = `${provider}-${shortId()}`
        const refName = `${provider.toUpperCase().replace(/-/g, '_')}_ACCOUNT_${shortId().toUpperCase()}`
        try {
          // 用声明契约里的 `credentials.set`（@deepseek-ai/dsh-credentials 声明
          // resolve / describe / set / unset）。这里原先写的是 `credentials.write`：
          // 抽象契约中**没有**该方法，但本机实时实现 @deepseek-ai/dsh-credentials-local
          // 0.2.1-rc.2 恰好实现了这个未声明的 `write`（lib/index.js:608），故当时在
          // 真实 host 上能跑通 —— 改用 `set` 是为对齐声明契约、不再依赖未声明方法。
          await ctx.credentials.set(credentialRef(refName), JSON.stringify(parsed))
        } catch (error) {
          return { ok: false, error: { code: 'internal', message: `凭据写入失败：${error instanceof Error ? error.message : String(error)}` } }
        }
        // 昵称优先用凭据里已解析出的身份，退化为 provider 名。
        // 只写 `provider` 会让账号列表显示成裸 provider id，
        // 用户分不清是哪个号（多账号时尤其明显）。
        const nickname = typeof parsed.nickname === 'string' && parsed.nickname !== ''
          ? parsed.nickname
          : typeof parsed.account_id === 'string' && parsed.account_id !== ''
            ? parsed.account_id
            : provider
        await pool.addAccount({
          id,
          provider,
          nickname,
          enabled: true,
          credentialRef: refName,
          createdAt: Date.now(),
          // 真续期渠道（OfficeAce / AutoClaw）才可静默续期；
          // Cookie 型渠道只能重新粘贴。
          refreshable: typeof parsed.refresh_token === 'string' && parsed.refresh_token !== '',
        })
        return { ok: true, value: { accountId: id } }
      }

      /**
       * 「异常汇总」：跨**全部渠道**列出当前仍在生效的模型限流。
       *
       * ## 为什么单独一个端点
       *
       * 用户的实际场景：4 个账号、2 个模型交叉限流（a 缺 hy3、b 缺 ds、
       * c 缺 hy3、d 缺 ds）。这种"账号 × 模型"的二维状态放进账号界面或
       * 模型界面都会丢信息，而 20 个渠道又需要逐个卡片点开才能发现 ——
       * 故单独汇总成一个板块，列在渠道列表下方。
       *
       * ## 两类语义
       *
       * - `modelName === undefined` → **该账号全部模型都被限**（"整个用不了"，
       *   是用户最关心的结论，铺开成 N 行反而看不出来）；
       * - 有 `modelName` → 只有该模型被限。
       *
       * 只返回**尚未到期**的记录（`resetAtMs > now`）；已过期的由
       * `sweepExpiredRateLimits` 清，不该出现在"异常"里。
       */
      case 'account.anomalies': {
        const now = Date.now()
        const anomalies: AccountAnomaly[] = []
        for (const provider of config.anomalyProviders ?? []) {
          if (typeof provider !== 'string' || provider.length === 0) continue
          let accounts
          try {
            accounts = await pool.listAccounts(provider)
          } catch {
            // 单渠道读失败不能拖垮整个汇总（它是"看一眼"的辅助板块）。
            continue
          }
          /**
           * 该渠道的目录：**id 与展示名都要**。
           *
           * ⚠️ `modelRateLimits` 的 key 是**模型 id**（Qoder 的 `dfmodel`、
           * `qmodel_38max` 这类内部编码），**不是**展示名。直接拿 key 当名字
           * 显示，界面就会出现 `dfmodel`（用户 2026-10-27 报障）。
           *
           * ⚠️ 「是否全部模型都被限」必须用 **id** 比较（key 就是 id），
           * 早期版本拿 `name` 和 id 比，永远不相等 → 该分支是死代码。
           */
          const catalog = ownEntry(modelAdapters, provider)?.listAllModels() ?? []
          const idToName = new Map(catalog.map((model) => [model.id, model.name]))
          const knownIds = catalog.map((model) => model.id)
          for (const account of accounts) {
            /**
             * ★ **账号级风控**（ZCode 3012）优先于限流入账（用户 2026-11-03：
             * 「风控类型应显示红色」）。一条记录两类语义不能混：风控没有模型
             * 维度，`modelName` 恒 `undefined`、`kind='risk-blocked'` 由前端
             * 映射成红色徽标。已到期不列（与限流同一口径，过期的由
             * `sweepExpiredRiskBlocks` 留档清理）。
             */
            const riskUntil = Number(account.riskBlockedUntilMs)
            if (Number.isFinite(riskUntil) && riskUntil > now) {
              anomalies.push({
                provider,
                accountId: account.id,
                accountName: account.nickname || account.id,
                kind: 'risk-blocked',
                resetAtMs: riskUntil,
              })
            }
            /**
             * ★ **验证被阻断**（不是风控，2026-11-04）。
             *
             * 上游要安全验证、而我们这侧产不出 param（没有 chromium 内核 /
             * 验证退避冷却中）。它此前只在领取结果的 toast 里一闪而过，
             * 用户看到的现象是「领取失败但异常汇总里什么都没有」。
             *
             * ⚠ 这里**不复用 `riskBlockedUntilMs`**：那条有 30 分钟 → 24 小时的
             *   冷却阶梯，而这条只是「环境缺件」，装好浏览器立刻就能再试。
             *   用同一个字段会让用户等一个根本不存在的冷却。
             * ⚠ 只报最近 24 小时内的：更早的已经不代表当前环境状态。
             */
            const verifyAt = Number(account.verificationBlockedAtMs)
            /**
             * ★ **上游没给解封时间的错误，按 1 小时算**（用户 2026-11-04 定的规则：
             * 「实际上没有给解封时间的错误，按照 1 个小时来显示」）。
             *
             * 「验证受阻」就是这类：上游只告诉我们「这次领取需要安全验证」，没有
             * 任何冷却参数 —— 它甚至不是上游对账号的惩罚，而是我们这侧缺件。
             *
             * 所以在这里**折算**出一个解封时刻 = 发生时刻 + 1 小时，填进
             * `resetAtMs`。这样：
             * - 「解封时间」这一列对**所有**异常只有一种语义，界面不需要按 kind 分叉；
             * - 一小时后条目自然从汇总消失（`resetAtMs <= now` 即不再列出），
             *   不会再出现「早就过了解封时间还挂在列表里」的观感
             *   （用户此前实测看到两条 02:24 的记录挂了一整天）。
             *
             * ⚠️ 不要把发生时刻本身当成解封时间填进去：那正是此前的老 bug ——
             * 界面显示一个早已过去的「解封时间」，却因为判据是「24 小时内发生过」
             * 而一直不消失。
             */
            const VERIFY_DEFAULT_COOLDOWN_MS = 60 * 60 * 1000
            if (Number.isFinite(verifyAt) && verifyAt > 0) {
              const verifyResetAt = verifyAt + VERIFY_DEFAULT_COOLDOWN_MS
              if (verifyResetAt > now) {
                anomalies.push({
                  provider,
                  accountId: account.id,
                  accountName: account.nickname || account.id,
                  kind: 'verification-blocked',
                  resetAtMs: verifyResetAt,
                  happenedAtMs: verifyAt,
                })
              }
            }
            const limits = Object.entries(account.modelRateLimits ?? {})
              .filter(([, resetAt]) => Number(resetAt) > now)
            if (limits.length === 0) continue
            // 该账号在**所有已知模型**上都被限 → 收敛成一条"全部模型"。
            const everyModel = knownIds.length > 0
              && knownIds.every((id) => limits.some(([key]) => key === id))
            if (everyModel) {
              // 全部限流时报**最晚**解禁时刻（最后一个模型恢复的时间）。
              const resetAtMs = limits.reduce((max, [, at]) => Math.max(max, Number(at) || 0), 0)
              anomalies.push({
                provider,
                accountId: account.id,
                accountName: account.nickname || account.id,
                resetAtMs,
              })
              continue
            }
            for (const [modelId, resetAt] of limits) {
              anomalies.push({
                provider,
                accountId: account.id,
                accountName: account.nickname || account.id,
                // 展示名优先；查不到（模型已下架）才退回 id —— 有名字总比编码好。
                modelName: idToName.get(modelId) ?? modelId,
                resetAtMs: Number(resetAt) || 0,
              })
            }
          }
        }
        // 先按解禁时间升序：最早解禁的排前面（用户最可能关心"哪个快好了"）。
        anomalies.sort((a, b) => a.resetAtMs - b.resetAtMs)
        return { ok: true, value: { anomalies } }
      }

      case 'account.list': {
        const req = payload as RpcListAccountsRequest
        const accounts = await pool.listAccounts(req.provider)
        return { ok: true, value: { accounts: await enrichAccountIdentity(accounts, req.provider) } }
      }

  /**
   * account.create 的占位条目样板（2026-11-06 审计：12 处逐字重复收敛）。
   * 无凭据的启用条目，让客户端 login.poll 能立刻看到「登录中」状态；
   * 各分支先/后启动登录流程的顺序差异不在本 helper 管辖内。
   */
  async function addPlaceholderAccount(id: string, provider: string, refName: string): Promise<void> {
    await pool.addAccount({
      id,
      provider,
      nickname: id,
      enabled: true,
      credentialRef: refName,
      refreshable: false,
      createdAt: Date.now(),
    })
  }

      case 'account.create': {
        const req = payload as RpcCreateAccountRequest
        const { provider } = req
        if (provider === 'opencode' && config.disableOpencode === true) {
          return { ok: false, error: { code: 'provider-disabled', message: 'OpenCode account integration is disabled in this host' } }
        }
        const id = `${provider}-${shortId()}`
        const suffix = shortId().toUpperCase()
        // ⚠️ `credentialRef()` 的校验是 `/^[A-Za-z_][A-Za-z0-9_]*$/` —— **不允许连字符**。
        const refName = `${provider.toUpperCase().replace(/-/g, '_')}_ACCOUNT_${suffix}`

        // CodeBuddy 系（buddy / workbuddy）共用两步登录流程：
        // 只获取 loginUrl 和 state 立即返回，后台用同一个 state 异步执行
        // 完整登录流程。两者的差异只在产品配置（platform、登录 URL 附加
        // 参数、X-Product-Code、User-Agent），全部由 product 承载。
        const product = productById(provider)
        if (product !== undefined) {
          let state: string
          let authUrl: string
          try {
            const authState = await fetchAuthState(undefined, undefined, product)
            state = authState.state
            // WorkBuddy 的登录 URL 需要追加 version 与 loginSessionId
            authUrl = decorateLoginUrl(authState.authUrl, product)
          } catch (error) {
            const reason = error instanceof Error ? error.message : String(error)
            throw new Error(`无法获取 ${product.displayName} 登录地址（Host 网络请求失败）：${reason}`)
          }
          const ref = credentialRef(refName)
          // 先在 pool 中添加启用的占位条目（无凭据），方便客户端 login.poll 检测到
          await addPlaceholderAccount(id, product.id, refName)
          // 后台异步执行完整登录流程，使用同一个 state
          runBuddyLoginFlow({ openBrowser: () => {}, state, product }).then(async (flow) => {
            await ctx.credentials.set(ref, flow.access)
            // 续期定时器归属该产品自己的服务实例
            ;(product.id === CODEBUDDY.id ? buddy : workbuddy).scheduleRefresh()
            const credential = parseBuddyCredential(flow.access)
            await pool.updateAccount(id, {
              nickname: credential?.nickname ?? id,
              // Buddy 的 expires_at 是字符串形式的毫秒时间戳，
              // 必须用 credentialExpiresAtMs 解析（Date.parse 对纯数字串会得到 NaN）。
              expiresAt: credential ? credentialExpiresAtMs(credential) : undefined,
              refreshable: Boolean(credential?.refresh_token),
            })
          }).catch((err) => {
            ctx.logger.warn(`[channel-pack] background ${product.id} login failed for ${id}: ${err}`)
            recordLoginFailure(id, err)
            // 登录失败：移除占位条目，避免留下无凭据的幽灵账号
            void pool.removeAccount(id).catch(() => {})
          })
          return { ok: true, value: { accountId: id, loginUrl: authUrl } }
        } else if (provider === AUTOCLAW.id) {
          // AutoClaw（国内站）：手机号 + 短信验证码。范式照 raccoon ——
          // 起一个本地弹窗页承载表单，对外仍返回 `loginUrl`，前端走两步式 + `login.poll`，
          // **客户端无需任何改动**。短信是真实副作用：只有用户在页面上点
          // 「发送验证码」才会发（页面侧 60 秒冷却）。
          const home = resolveChannelPackHome(ctx)
          if (home === undefined) {
            return { ok: false, error: { code: 'internal', message: '无法定位插件数据目录，短信登录不可用' } }
          }
          // 2026-10-30：卡片内嵌形态 —— account.create 返回 flowId，卡片渲染
          // 手机号/验证码表单，发码与验证走 DSH 路由（不再有 127.0.0.1 本地页）。
          const flow = await startAutoclawLoginFlow({
            product: AUTOCLAW,
            fetcher: codeartsFetcher,
            deviceId: resolveAutoclawDeviceId(home),
          })
          const flowId = `autoclaw-${id}`
          embeddedLoginFlows.set(flowId, flow)
          const cleanup = (): void => { embeddedLoginFlows.delete(flowId) }
          flow.result.then(async (credential) => {
            cleanup()
            await ctx.credentials.set(credentialRef(refName), JSON.stringify(credential))
            await pool.updateAccount(id, {
              nickname: credential.nickname ?? id,
              expiresAt: credential.expire_time,
              refreshable: typeof credential.refresh_token === 'string' && credential.refresh_token !== '',
            })
          }).catch((error: unknown) => {
            cleanup()
            ctx.logger.warn(`[channel-pack] background ${AUTOCLAW.id} login failed for ${id}: ${String(error)}`)
            recordLoginFailure(id, error)
            void pool.removeAccount(id).catch(() => {})
          })
          await pool.addAccount({
            id,
            provider,
            nickname: id,
            enabled: true,
            credentialRef: refName,
            refreshable: false,
            createdAt: Date.now(),
          })
          return { ok: true, value: { accountId: id, loginKind: 'autoclaw-sms', flowId } }
        } else if (provider === 'commandcode') {
          // Command Code：浏览器 OAuth + 本地回调（端口 5959 起）。
          // 与 codearts 同款两步式：先返回 loginUrl 让前端立刻 window.open，
          // 后台再等回调 —— 阻塞等待会让弹窗被浏览器拦截。
          //
          // ⚠️ 用**动态 import** 而不是给 registerChannelPackRpc 加位置形参：
          // 该函数的形参是位置传参，历史上已因插队错位复发 6 次（见其注释）。
          const { startCommandCodeLogin } = await import('./commandcode-auth.js')
          const { COMMANDCODE } = await import('./commandcode-product.js')
          const started = await startCommandCodeLogin({ product: COMMANDCODE, fetcher: codeartsFetcher })
          await pool.addAccount({
            id, provider, nickname: id, enabled: true,
            credentialRef: refName, refreshable: false, createdAt: Date.now(),
          })
          started.result.then(async ({ credential }) => {
            await ctx.credentials.set(credentialRef(refName), JSON.stringify(credential))
            await pool.updateAccount(id, {
              nickname: credential.nickname ?? credential.key_name ?? id,
            })
          }).catch((err) => {
            ctx.logger.warn(`[channel-pack] background ${provider} login failed for ${id}: ${err}`)
            // ⚠️ 只写日志不够：占位条目随即被删除，前端 `login.poll` 就再也拿不到
            // 任何线索，只能干等到 10 分钟超时才显示「登录已过期」（本缺陷）。
            // 与 codearts / antigravity 同款：原因放进失败表，由下一次 poll 读走。
            pendingLoginFailures.set(id, (err instanceof Error ? err.message : String(err)).slice(0, 500))
            void pool.removeAccount(id).catch(() => {})
          })
          return { ok: true, value: { accountId: id, loginUrl: started.loginUrl } }
        } else if (provider === 'officeace') {
          // OfficeAce：自助 OAuth + **轮询授权码**（回调不落本机）。
          // 三步：取 state → 拼授权页 URL → 后台轮询 code → 换 STS → 验权限。
          const oa = await import('./officeace.js')
          const { OFFICEACE } = await import('./officeace-product.js')
          const pkce = await oa.createPkcePair()
          const state = await oa.fetchState(codeartsFetcher, OFFICEACE)
          const loginUrl = oa.buildAuthorizeUrl(OFFICEACE, state, pkce.challenge)
          await pool.addAccount({
            id, provider, nickname: id, enabled: true,
            credentialRef: refName, refreshable: false, createdAt: Date.now(),
          })
          // ⚠ stsPersisted：catch 里区分「失败发生在凭据落盘前还是后」的标记。
          // 落盘**前**失败（轮询超时/用户放弃授权）→ 删占位条目（没有凭据的条目
          // 只是幽灵账号）；落盘**后**失败（validate 没拿到网关三件套等）→
          // **保留账号**：此刻凭据（含一次性 refresh_token + DPoP）已在库里，
          // 删条目等于把续期链钥匙一并作废，用户必须重开浏览器。validate 失败
          // （未开通 MaaS）可在开通后点「续期」补齐网关信息（续期分支会补一次
          // validatePermission，见 account.refresh 的 officeace case）。
          let stsPersisted = false
          void (async () => {
            const code = await oa.pollAuthCode(codeartsFetcher, OFFICEACE, state)
            const dpop = await import('./officeace-dpop.js')
            const dpopKey = await dpop.createDpopKeyPair()
            const sts = await oa.exchangeCodeForSts(codeartsFetcher, OFFICEACE, code, pkce.verifier, dpopKey)
            // ⚠ **STS 一成功立即落盘**（magpie officeace-auth 的实测教训，用户
            // 实际报障「凭证老是失效」的根因之一）：refresh_token 一次性轮换 ——
            // 换码那刻起授权码已作废、新 refresh_token 只在内存里。旧实现先去
            // validatePermission 再落盘，中途崩掉（网络断/进程重启）它就跟着丢了，
            // 用户只能重开浏览器。先落盘 = 续期链钥匙先保住。
            const dpopJwk = await dpop.exportDpopJwkPair(dpopKey)
            // ⚠ stsPersisted 必须在 set **成功之后**才置位（2026-11-06 审计）：
            // set 本身抛错（存储异常）时凭据没落盘，此刻置位会让 catch 误判
            // 「落盘后失败」而保留幽灵账号。
            await ctx.credentials.set(credentialRef(refName), JSON.stringify({ ...sts, dpop: dpopJwk }))
            stsPersisted = true
            await pool.updateAccount(id, {
              refreshable: typeof sts.refresh_token === 'string' && sts.refresh_token !== '',
            })
            const permission = await oa.validatePermission(codeartsFetcher, OFFICEACE, sts)
            // 网关三件套在 validate 的 model_info 里（STS 响应没有）；缺了说明
            // 账号未开通。⚠ 凭据**已落盘**、账号条目**保留**：catch 不删账号
            // （下方 catch 与本分支约定：凭据可用时只报失败原因）。
            //
            // 文案口径（2026-11-15，用户实测 Windows 端后定稿）：
            // - 「登录」本身**没有失败** —— 浏览器授权、STS 换取、凭据落盘全部
            //   成功，refresh_token + DPoP 都保住了；失败的只是「读取订阅」这一步。
            // - 旧文案「云端未返回模型网关信息（可能未开通服务…）」把业务状态说成
            //   了模糊的「可能」，且不提「续期可补」这条现成的补救路径 —— 用户
            //   会去反复重新登录（永远没用：没开通时 validate 永远拿不到三件套）。
            // - 新文案三件事说死：①这不是登录失败，凭据已保存；②需要用**该账号**
            //   在官方客户端开通服务；③开通后点「续期」即可补齐，无需重新授权。
            //   （续期 = 换 AK/SK + 重读 validate，只读；开通 = POST
            //   client-subscription，本插件与 magpie 都未实现 —— 唯一途径是官方客户端。）
            if (permission.baseUrl === undefined || permission.appKey === undefined || permission.appSecret === undefined) {
              throw new Error(
                'OfficeAce：授权成功、凭据已保存，但该账号尚未开通果办服务（无模型网关信息）。'
                + '请用此账号在 OfficeAce 官方客户端开通/兑换后，回到面板点「续期」补齐 —— 无需重新登录。',
              )
            }
            const credential = {
              ...sts,
              base_url: permission.baseUrl,
              app_key: permission.appKey,
              app_secret: permission.appSecret,
              ...(permission.accountId === undefined ? {} : { account_id: permission.accountId }),
              ...(permission.principalId === undefined ? {} : { principal_id: permission.principalId }),
              ...(permission.nickname === undefined ? {} : { nickname: permission.nickname }),
              ...(permission.projectId === undefined ? {} : { project_id: permission.projectId }),
              // 2026-11-07（Windows 用户报障「登录 3 次仍缺 model_api_url_base」）：
              // 上游 validate 对某些账号下发的 model_info **对象存在但 model_api_url_base
              // 为空** —— 三件套校验通过（baseUrl/appKey/appSecret 有值），旧逻辑原样
              // 把残缺 modelInfo 写进凭据 ⇒ 余额/订阅路径读 `.model_api_url_base` 报
              // 「凭据缺少」。判据收紧：base 不可用就不写入残缺对象（续期链会走
              // client-subscription 重新拉取，见 ⑥b）。
              ...(permission.modelInfo === undefined
                ? {}
                : String((permission.modelInfo as Record<string, unknown>).model_api_url_base ?? '').trim() !== ''
                  ? { model_info: permission.modelInfo }
                  : {}),
              // 续期链的钥匙：一次性 refresh_token + 本次 DPoP 密钥对（JWK 落库，
              // 续期签 proof 必须用同一把私钥 —— 参考实现同款约束）。
              dpop: dpopJwk,
            }
            await ctx.credentials.set(credentialRef(refName), JSON.stringify(credential))
            await pool.updateAccount(id, {
              nickname: credential.nickname ?? id,
              expiresAt: credential.expire_time,
              refreshable: typeof credential.refresh_token === 'string' && credential.refresh_token !== '',
            })
          })().catch((err) => {
            ctx.logger.warn(`[channel-pack] background ${provider} login failed for ${id}: ${err}`)
            // 失败原因给 login.poll（本缺陷）；凭据已落盘时**保留账号**——
            // 删条目等于把一次性 refresh_token 一并作废（详见 stsPersisted 声明处）。
            pendingLoginFailures.set(id, (err instanceof Error ? err.message : String(err)).slice(0, 500))
            if (!stsPersisted) void pool.removeAccount(id).catch(() => {})
          })
          return { ok: true, value: { accountId: id, loginUrl } }
        } else if (provider === 'codearts') {
          // CodeArts 也是**回调式**登录（本地回调服务器收授权码），但同样必须
          // 走两步式：先返回 loginUrl 让前端立刻 window.open，后台再等回调。
          //
          // 为什么不能像早期那样 await 整个流程（真实缺陷）：浏览器只在用户
          // 点击后的短暂窗口（transient activation，约 5 秒）内允许 window.open。
          // 阻塞数十秒后才返回 URL，弹窗必被拦截并返回 null，前端兜底逻辑
          // 便执行 `window.location.href = loginUrl`，把整个设置页跳走
          // ——用户报的「主页面直接跳转过去了」正是此因。
          const started = await codearts.startLogin({ refName })
          // 先登记启用的占位条目（无凭据），使前端 login.poll 能立即看到该账号；
          // 登录成功后再回填昵称/有效期等真实字段。
          await addPlaceholderAccount(id, 'codearts', refName)
          started.result.then(async (loginResult) => {
            const credential = parseCodeArtsCredential(loginResult.access)
            await pool.updateAccount(id, {
              nickname: credential?.user_name !== undefined && credential.user_name.length > 0
                ? credential.user_name
                : id,
              expiresAt: credential?.expires_at !== undefined
                ? (Number.isNaN(Date.parse(credential.expires_at)) ? undefined : Date.parse(credential.expires_at))
                : undefined,
              refreshable: Boolean(credential?.refresh_token),
            })
          }).catch((error: unknown) => {
            ctx.logger.warn(`[channel-pack] background codearts login failed for ${id}: ${String(error)}`)
            recordLoginFailure(id, error)
            // 登录失败：移除占位条目，避免留下无凭据的幽灵账号
            void pool.removeAccount(id).catch(() => {})
          })
          return { ok: true, value: { accountId: id, loginUrl: started.loginUrl } }
        } else if (isQoderFamily(provider)) {
          // Qoder 同族（国际版 / 中国版）与 codearts 同款两步式，
          // 但登录机制不同：它是**设备码轮询**（不开本地回调服务器，见 src/qoder-oauth.ts），
          // 同样必须在用户授权前返回 loginUrl，理由见上面的 codearts 分支。
          //
          // ⚠️ 分支内一律用 `product` / `auth`，**不要**出现 `QODER` 字面量 ——
          // 否则中国版会拿国际版的域名与 client_id 发请求。
          const { product, auth } = requireQoderFamily(provider)
          const started = await auth.startLogin({ refName })
          // 先登记启用的占位条目（无凭据），使前端 login.poll 能立即看到该账号；
          // 登录成功后再回填昵称/有效期等真实字段。
          await addPlaceholderAccount(id, product.id, refName)
          started.result.then(async (loginResult) => {
            const credential = parseQoderCredential(loginResult.access)
            // ⚠️ 设备码轮询响应**不带 `user_name`**，故 `credential.nickname` 恒为空
            // —— 必须补一次 userinfo 才能拿到真实名字，否则账号卡片只能显示
            // `qodercn-xxxx`（多账号无法区分）。见 `fetchQoderUserNickname` 的说明。
            //
            // ⚠️ **失败不阻塞登录**：昵称只是展示信息，拿不到就退回账号 id
            //（与 `toLoginFlowResult` 对过期时间的处理同原则）。
            let nickname = credential?.nickname
            if ((nickname === undefined || nickname.length === 0) && credential !== undefined) {
              nickname = await fetchQoderUserNickname(credential, product)
              // 写回**凭据**（不只账号条目）：账号条目会随 Channel Pack 的账号操作
              // 整体重写，而凭据里存一份才能在续期后与其它面板都稳定拿到。
              if (nickname !== undefined && loginResult.access.length > 0) {
                const updated = withQoderNickname(credential, nickname)
                await ctx.credentials.set(credentialRef(refName), JSON.stringify(updated))
              }
            }
            await pool.updateAccount(id, {
              nickname: nickname !== undefined && nickname.length > 0 ? nickname : id,
              expiresAt: credential !== undefined ? qoderCredentialExpiresAtMs(credential) : undefined,
              refreshable: credential !== undefined && isQoderRefreshable(credential),
            })
          }).catch((error: unknown) => {
            ctx.logger.warn(`[channel-pack] background ${product.id} login failed for ${id}: ${String(error)}`)
            recordLoginFailure(id, error)
            // 登录失败：移除占位条目，避免留下无凭据的幽灵账号
            void pool.removeAccount(id).catch(() => {})
          })
          return { ok: true, value: { accountId: id, loginUrl: started.loginUrl } }
        } else if (provider === TRAE.id) {
          // TRAE 回调式登录 + 两步式返回（与 LobsterAI / codearts 同因）。
          const started = await trae.startLogin({ refName })
          // 先登记启用的占位条目（无凭据），使前端 login.poll 能立即看到该账号；
          // 登录成功后再回填昵称/有效期等真实字段。
          await addPlaceholderAccount(id, TRAE.id, refName)
          started.result.then(async (loginResult) => {
            const credential = parseTraeCredential(loginResult.access)
            await pool.updateAccount(id, {
              // ⚠️ 用 `traeDisplayNickname`（手机号优先）而非直接取 `nickname`：
              // 服务端 ScreenName 是**按 uid 自动生成的默认名**，多账号无法区分
              // （用户报障 2026-09-27）。见该函数的说明。
              nickname: traeDisplayNickname(credential, id),
              expiresAt: credential !== undefined ? traeCredentialExpiresAtMs(credential) : undefined,
              refreshable: credential !== undefined && isTraeRefreshable(credential),
            })
          }).catch((error: unknown) => {
            ctx.logger.warn(`[channel-pack] background ${TRAE.id} login failed for ${id}: ${String(error)}`)
            recordLoginFailure(id, error)
            // 登录失败：移除占位条目，避免留下无凭据的幽灵账号
            void pool.removeAccount(id).catch(() => {})
          })
          return { ok: true, value: { accountId: id, loginUrl: started.loginUrl } }
        } else if (provider === CLINE.id) {
          // Cline 是 **WorkOS 设备码轮询**登录（见 src/cline-oauth.ts）：
          // 与 Qoder 同为「不开本地回调服务器」的轮询式，但判据形态不同 ——
          // Qoder 看 HTTP 404，Cline 看响应体的 `error: authorization_pending`。
          //
          // ⚠️ 与 Qoder 的另一处差异：`startLogin` 内部要先发一次
          // `POST {workOsBase}/user_management/authorize/device` 拿到设备码，
          // 才能返回 loginUrl（Qoder 的 URL 是纯本地构造的）。那只是一次
          // 快速 POST，仍远快于浏览器手势窗口，故两步式的理由与 Qoder 一致。
          const started = await cline.startLogin({ refName })
          // 先登记启用的占位条目（无凭据），使前端 login.poll 能立即看到该账号；
          // 登录成功后再回填昵称/有效期等真实字段。
          await addPlaceholderAccount(id, CLINE.id, refName)
          started.result.then(async (loginResult) => {
            const credential = parseClineCredential(loginResult.access)
            await pool.updateAccount(id, {
              nickname: credential?.nickname !== undefined && credential.nickname.length > 0
                ? credential.nickname
                : id,
              expiresAt: credential !== undefined ? clineCredentialExpiresAtMs(credential) : undefined,
              refreshable: credential !== undefined && isClineRefreshable(credential),
            })
          }).catch((error: unknown) => {
            ctx.logger.warn(`[channel-pack] background ${CLINE.id} login failed for ${id}: ${String(error)}`)
            recordLoginFailure(id, error)
            // 登录失败：移除占位条目，避免留下无凭据的幽灵账号
            void pool.removeAccount(id).catch(() => {})
          })
          return { ok: true, value: { accountId: id, loginUrl: started.loginUrl } }
        } else if (provider === LOOMY.id) {
          /**
           * Loomy 走**卡片内嵌短信登录**（2026-11-20 用户定稿）。
           *
           * ## 为什么放弃微信扫码
           *
           * 实测扫码链路已失效（`open.weixin.qq.com/connect/qrconnect` 在当前
           * appid 下打不开），用户明确「扫码功能失效了，不要了，只留短信登录」。
           * 微信流程代码保留在 `loomy-wechat-login.ts`（将来恢复可切回），
           * 但**不再接线**：这里只创建短信 flow。
           *
           * ## 形状照抄 autoclaw
           *
           * `loginKind: 'loomy-sms'` + flowId，前端凭它渲染与 autoclaw 相同的
           * 两段式表单（手机号 → 发码 60s 倒计时 → 验证码 → 登录），
           * 经 `LOOMY_SMS_SEND_PATH` / `LOOMY_SMS_VERIFY_PATH` 驱动。
           *
           * ⚠️ 绝不在此处发短信：短信是真实副作用，只在用户显式点
           *    「发送验证码」时触发（约束 ①）。
           */
          const flowId = shortId()
          const flow = startLoomySmsLoginFlow({
            product: loomy.product,
            // 复用 LoomyAuth 的完整登录语义（换 session + 写凭据 + 回填账号池）。
            complete: (phone, code, msgid, opts) =>
              loomy.loginWithSmsCode(phone, code, msgid, { ...opts, accountId: id, pool }),
            refName,
          })
          // 先登记占位条目（无凭据），使前端 login.poll 立刻看得到这个账号。
          await addPlaceholderAccount(id, LOOMY.id, refName)

          embeddedLoginFlows.set(flowId, flow)
          flow.result.then(async (login) => {
            const credential = JSON.parse(login.access) as LoomyCredential
            await pool.updateAccount(id, {
              nickname: credential.phone.length >= 4
                ? `Loomy ${credential.phone.slice(-4)}`
                : id,
              expiresAt: login.expires > 0 ? login.expires : undefined,
              // ⚠️ 恒 false：Loomy 无续期端点。
              refreshable: false,
            })
            // 新手任务在登录成功时幂等补领（一次性账号初始化奖励）。
            try {
              const onboarding = await loomy.claimOnboardingTasks(credential)
              const earned = onboarding.claimed.reduce((sum, row) => sum + row.points, 0)
              if (onboarding.claimed.length > 0) {
                ctx.logger?.warn?.(`[channel-pack] ${LOOMY.id} 新手任务自动领取：${onboarding.claimed.length} 项，+${earned} 积分（${onboarding.skipped.length} 项已领过跳过）`)
              }
            } catch (error: unknown) {
              ctx.logger?.warn?.(`[channel-pack] ${LOOMY.id} 新手任务自动领取失败（不影响登录）：${error instanceof Error ? error.message : String(error)}`)
            }
          }).catch((error: unknown) => {
            ctx.logger.warn(`[channel-pack] background ${LOOMY.id} sms login failed for ${id}: ${String(error)}`)
            recordLoginFailure(id, error)
            // 登录失败：移除占位条目，避免留下无凭据的幽灵账号
            void pool.removeAccount(id).catch(() => {})
          })

          return { ok: true, value: { accountId: id, loginKind: 'loomy-sms', flowId } }
        } else if (provider === RACCOON.id) {
          // raccoon 走**本地页承载**的微信扫码 / 短信双路径登录（与 Loomy 同型）：
          // `startLogin` 立即返回指向 127.0.0.1 的 `loginUrl`，后台 await 结果。
          //
          // ⚠️ 绝不能在用户授权完成后才返回 loginUrl —— `window.open` 只在
          //    用户手势窗口内有效，那时手势早已过期、弹窗必被拦截。
          //
          // ⚠️ 先登记**占位条目**（无凭据），使前端 `login.poll` 能立即看到该账号；
          //    登录成功后再回填昵称与 refreshable。失败则删除占位条目。
          await addPlaceholderAccount(id, RACCOON.id, refName)

          let raccoonStarted: StartedRaccoonLoginFlow
          try {
            raccoonStarted = await raccoon.startLogin()
          } catch (error) {
            // 起本地服务器失败：删掉占位条目，不留幽灵账号。
            void pool.removeAccount(id).catch(() => {})
            const reason = error instanceof Error ? error.message : String(error)
            throw new Error(`无法启动 Raccoon 登录（本地登录页启动失败）：${reason}`)
          }

          raccoonStarted.result.then(async (credential) => {
            const result = await raccoon.persistLogin(credential, { refName })
            const saved = JSON.parse(result.access) as RaccoonCredential
            await pool.updateAccount(id, {
              // ⚠️ 服务端的 `name` 是**自动生成的默认名**（本机账号是
              // `RaccoonAva`，即「Raccoon」+ 随机串），微信扫码**不回传微信昵称**
              //（`wechat_bindings` 只有绑定 id 与时间，无昵称/头像）。
              // 它是账号的**正式名字**（JWT payload 里也有 `name`，官方客户端
              // 就显示它），故**保留**；但若注册第二个账号，服务端很可能又给一个
              // 相近的默认名 → 多账号重名、无法区分。
              //
              // 故追加**手机号尾号**消歧：`RaccoonAva (1100)`。
              // 与 Loomy 的 `Loomy 2222` 同策略（那边没有真实名字可用，
              // 这边有，所以保留原名再挂尾号）。
              nickname: buildRaccoonNickname(saved, id),
              expiresAt: result.expires > 0 ? result.expires : undefined,
              // ⚠️ raccoon **有** refresh 端点，与 Loomy（恒 false）不同。
              refreshable: result.refreshable,
            })
          }).catch((error: unknown) => {
            ctx.logger.warn(`[channel-pack] background ${RACCOON.id} login failed for ${id}: ${String(error)}`)
            recordLoginFailure(id, error)
            // 登录失败：移除占位条目，避免留下无凭据的幽灵账号
            void pool.removeAccount(id).catch(() => {})
          })

          return { ok: true, value: { accountId: id, loginUrl: raccoonStarted.loginUrl } }
        } else if (provider === MINIMAX.id) {
          // MiniMax Code（中国版）走 **OAuth 设备码 + PKCE**（与 Qoder 同型：
          // 不起本地监听端口，`startLogin` 立即返回指向 `agent.minimax.cn` 的
          // `verification_uri_complete`，后台轮询换 token）。
          //
          // ⚠️ 绝不能在用户授权完成后才返回 loginUrl —— `window.open` 只在
          //    用户手势窗口内有效，那时手势早已过期、弹窗必被拦截。
          //
          // ⚠️ 先登记**占位条目**（无凭据），使前端 `login.poll` 能立即看到该账号；
          //    登录成功后再回填昵称与 `expiresAt`。失败则删除占位条目。
          //    写法照 `RACCOON.id` 分支（那是已验证的形态）。
          await addPlaceholderAccount(id, MINIMAX.id, refName)

          let minimaxStarted: StartedMinimaxLoginFlow
          try {
            minimaxStarted = await minimax.startLogin()
          } catch (error) {
            // 设备码申请失败：删掉占位条目，不留幽灵账号。
            void pool.removeAccount(id).catch(() => {})
            const reason = error instanceof Error ? error.message : String(error)
            throw new Error(`无法启动 MiniMax 登录（设备码申请失败）：${reason}`)
          }

          minimaxStarted.result.then(async (credential) => {
            const result = await minimax.persistLogin(credential, { refName })
            await pool.updateAccount(id, {
              // ⚠️ `persistLogin` 的 `accountId` 对真实凭据**恒为 `undefined`** ——
              // MiniMax 的 `access_token` **不是 JWT**（`mmoat_` 前缀、60 字符、
              // 0 个点），故 `decodeJwtSub` 恒不命中、`account_id` 不会被写入。
              // 这是**预期行为**（账号 id 由本层生成），不是缺陷：此时退化为 `id`。
              // 一旦上游改发 JWT，这里会自动用上服务端的 account_id。
              nickname: result.accountId === undefined ? id : `MiniMax ${result.accountId.slice(0, 8)}`,
              // ⚠️ **必须用 `minimaxCredentialExpiresAtMs`**（优先 `expires_at`，
              // 它由 OAuth 响应的 `expires_in` 自算）—— 不能指望从 token 解 JWT，
              // 那样会得到 `undefined`，UI 永远显示「未知」。
              expiresAt: minimaxCredentialExpiresAtMs(credential),
              // ⚠️ MiniMax **有** refresh 端点（与 Loomy 恒 false 不同）。
              refreshable: isMinimaxRefreshable(credential),
            })
          }).catch((error: unknown) => {
            ctx.logger.warn(`[channel-pack] background ${MINIMAX.id} login failed for ${id}: ${String(error)}`)
            recordLoginFailure(id, error)
            // 登录失败：移除占位条目，避免留下无凭据的幽灵账号
            void pool.removeAccount(id).catch(() => {})
          })

          return { ok: true, value: { accountId: id, loginUrl: minimaxStarted.loginUrl } }
        } else if (provider === ZCODE.id) {
          /**
           * zcode 走**两步式**（与 codearts / qoder 等同型）：
           * 立刻返回官方授权 URL 让前端弹窗，后台轮询等服务端回调完成。
           *
           * ⚠ 必须**先返回 URL 再等结果** —— `window.open` 只在用户手势
           * 窗口内有效（`AGENTS.md` 记过 CodeArts 早期「主页面被跳转」的
           * 缺陷就是等授权完才返回 URL 导致的）。
           *
           * ## ⚠ 本分支**不再读官方客户端的本机凭据**（2026-10-05 用户决策）
           *
           * 早先有两道「先复用本机已有账号」的短路（孤儿条目收编 + 同 `user_id`
           * 去重返回），它们依赖解密 `~/.zcode/v2/credentials.json` ——
           * **已整体删除**（理由见 `src/zcode.ts` 文件头）。⇒ 现在点「添加账号」
           * **一律**新起一轮 OAuth。
           *
           * ⚠ 「点一次多一条」仍由**登录成功后**的去重兜住（下方
           * `loginResult` 分支里的 `findAccountIdByIdentityField`）——
           * 判据是插件自己拿到的 `user_id`，不再依赖本机文件。
           */
          const started = await zcode.startLogin({
            refName,
            // ⚠️ 缺省 `'bigmodel'`（既有行为不变）；`'zai'` 走 chat.z.ai 国际版。
            // ⚠️ 必须过白名单（真实修复，Gitee issue IKJLK3 E2）：`req` 是**客户端
            //   自报**的（RPC 载荷没有 schema 校验），原先只做 `?? 'bigmodel'` 兜底，
            //   任何其它字符串都会被原样送进 `startZcodeLogin` → 打到一个不存在的
            //   授权端点，表现为「授权页打不开 / 轮询到超时」这类难以定位的失败。
            //   未登记值一律回落到缺省渠道并记日志（不报错，见下）。
            provider: normalizeZcodeLoginProvider(req.zcodeProvider),
          })
          // 先登记占位条目（无凭据），使前端 `login.poll` 能立即看到该账号；
          // 登录成功后再回填昵称。失败则删除占位条目。
          await pool.addAccount({
            id,
            provider: ZCODE.id,
            nickname: id,
            enabled: true,
            credentialRef: refName,
            // ⚠ 静态凭据（JWT 无 exp），没有 refresh 端点 —— 恒 false。
            refreshable: false,
            createdAt: Date.now(),
          })
          started.result.then(async (saved) => {
            /**
             * ★★ **重复账号去重**（真实缺陷，2026-10-02）。
             *
             * ## 为什么必须做
             *
             * 同一账号点两次「添加账号」会得到**两条独立条目** ——
             * 它们各自参与选号、各自消耗额度，而 UI 上看起来像两个账号
             * （昵称也一样，无从分辨）。此前 `user_id` 甚至**没有被存进
             * 凭据**，连判据都没有。
             *
             * ## 判据必须是 `user_id`，不能用 `device_mid`
             *
             * `device_mid` 在插件登录路径下由我们**随机生成**
             * （`generateDeviceMid()`，实测其值不被服务端绑定校验）——
             * **同一账号每次重新登录都会变**。拿它判重会把同一账号
             * 判成不同账号，反而**永远去重不掉**。
             * `user_id` 是**服务端下发**的稳定标识，才正确。
             *
             * ## 时机：必须在**登录成功之后**
             *
             * 登录前只有占位条目（无凭据、无 `user_id`），无从判断 ——
             * 故去重放在这个回调里，不在 `addAccount` 之前。
             *
             * ## ⚠ 处置：**不删条目**，而是把它标成**停用**并改名
             *
             * 为什么不直接 `removeAccount(id)`：前端 `login.poll` 是靠
             * 「条目还在 + 凭据已写入」判断登录成功的。
             * **删掉条目会让它显示成「登录失败」**，而事实恰恰相反
             * （登录成功了，只是这个账号已存在）—— 那会误导用户去反复重试。
             *
             * 停止则该条目：① 仍在列表里（`login.poll` 如实报告成功）；
             * ② `enabled: false` ⇒ **不参与自动选号**（这是去重的实际效果）；
             * ③ 昵称写明「重复」⇒ 用户一眼能看出发生了什么、可自行删除。
             *
             * ⚠ 保留**原来那条**（`existingId`）继续可用，不动它：它可能
             * 已被排序、改名或承载限流记录，删它损失更大。
             */
            const userId = saved.credential.user_id
            const label = saved.credential.account_label ?? id
            if (typeof userId === 'string' && userId.length > 0) {
              const existingId = await pool.findAccountIdByIdentityField(
                ZCODE.id,
                'user_id',
                userId,
              )
              if (existingId.length > 0 && existingId !== id) {
                ctx.logger.warn(
                  `[channel-pack] zcode 该账号（user_id=${userId}）已存在于 ${existingId}，`
                  + `新条目 ${id} 已自动停用（不参与选号）`,
                )
                await pool.updateAccount(id, {
                  nickname: `ZCode ${label}（重复，已停用）`,
                  enabled: false,
                })
                return
              }
            }
            await pool.updateAccount(id, { nickname: `ZCode ${label}` })
          }).catch((error: unknown) => {
            ctx.logger.warn(`[channel-pack] background ${ZCODE.id} login failed for ${id}: ${String(error)}`)
            recordLoginFailure(id, error)
            // 登录失败：移除占位条目，避免留下无凭据的幽灵账号
            void pool.removeAccount(id).catch(() => {})
          })
          return { ok: true, value: { accountId: id, loginUrl: started.loginUrl } }
        } else if (provider === ANTIGRAVITY.id) {
          /**
           * Gemini（Cloud Code Assist）走**浏览器回调式 OAuth**（本地
           * `createServer` 监听 `127.0.0.1` 的 `/oauth-callback`）。
           *
           * ⚠️ 与 zcode / codearts 同型：**必须先返回 URL 再等结果** ——
           * `window.open` 只在用户手势窗口内有效，等授权完成才返回 URL
           * 会让弹窗被浏览器拦截（AGENTS.md 记过 CodeArts 的同类缺陷）。
           * `AntigravityAuth.startLogin` 内部已保证「立即返回」，这里不得 `await result`。
           *
           * ⚠️ 先登记**占位条目**（无凭据），使前端 `login.poll` 能立即看到
           * 该账号；登录成功后再回填昵称与 `expiresAt`。失败则删除占位条目，
           * 不留幽灵账号（照 MINIMAX.id 分支的已验证形态）。
           */
          await addPlaceholderAccount(id, ANTIGRAVITY.id, refName)
          pendingLoginFailures.delete(id)

          let antigravityStarted: StartedAntigravityLoginFlow
          try {
            antigravityStarted = await antigravity.startLogin()
          } catch (error) {
            // 回调端口占用/网络失败：删掉占位条目，不留幽灵账号。
            void pool.removeAccount(id).catch(() => {})
            const reason = error instanceof Error ? error.message : String(error)
            throw new Error(`无法启动 Gemini 登录（本地回调服务启动失败）：${reason}`)
          }

          antigravityStarted.result.then(async (credential) => {
            // ⚠️ 不接收 `persistLogin` 的返回值：它给的是 OIDC `sub`，只适合当稳定
            // 标识。展示名一律走 `antigravityAccountLabel`（见下）。
            await antigravity.persistLogin(credential, { refName })
            await pool.updateAccount(id, {
              // ⚠️ 用 `antigravityAccountLabel`（邮箱优先）而非 `accountId.slice(0, 8)`：
              // `sub` 是 21 位数字，截前 8 位得到 `Gemini 10500520` 这种**不可辨认**
              // 的展示名（用户报障 2026-10-03）。`sub` 的价值是「稳定标识」，不是
              // 「显示名」—— 展示要的是可辨识，邮箱正好。
              // 取不到邮箱时该函数回退 `sub`，两者都无则退化为池 id。
              nickname: antigravityAccountLabel(credential) ?? id,
              // ⚠️ **必须用 `antigravityCredentialExpiresAtMs`**：它认 `expiry`
              //（RFC3339）与 `expires_in`，取不到就返回 `undefined` ——
              // 传 `undefined` 是「不知道」，不会被写成 0 而让 UI 显示「已过期」。
              expiresAt: antigravityCredentialExpiresAtMs(credential),
              // ⚠️ Google OAuth 默认 `access_type=offline`，故 refresh_token
              // 必定下发；这里仍按凭据本体如实判定，不写死 true。
              refreshable: isGeminiRefreshable(credential),
            })
            pendingLoginFailures.delete(id)
          }).catch((error: unknown) => {
            const reason = error instanceof Error ? error.message : String(error)
            ctx.logger.warn(`[channel-pack] background ${ANTIGRAVITY.id} login failed for ${id}: ${reason}`)
            pendingLoginFailures.set(id, reason.slice(0, 500))
            // 登录失败：移除占位条目，避免留下无凭据的幽灵账号
            void pool.removeAccount(id).catch(() => {})
          })

          return { ok: true, value: { accountId: id, loginUrl: antigravityStarted.loginUrl } }
        } else {
          return { ok: false, error: { code: 'bad-request', message: `unknown provider: ${provider}` } }
        }
      }

      case 'account.update': {
        const req = payload as RpcUpdateAccountRequest
        // 2026-11-08 终审 H3：patch 字段白名单——RPC 契约（RpcUpdateAccountRequest）
        // 只允许 nickname/enabled；直接透传任意键会被 account-pool 的展开合并
        // 越权改写 credentialRef/id/provider/opencodeProxy 等内部字段。
        const patch: Record<string, unknown> = {}
        if (req.patch !== null && typeof req.patch === 'object') {
          if (typeof req.patch.nickname === 'string') patch.nickname = req.patch.nickname
          if (typeof req.patch.enabled === 'boolean') patch.enabled = req.patch.enabled
        }
        await pool.updateAccount(req.accountId, patch as Partial<ProviderAccountEntry>)
        return { ok: true, value: undefined }
      }

      case 'account.delete': {
        const req = payload as RpcDeleteAccountRequest
        await pool.removeAccount(req.accountId)
        return { ok: true, value: undefined }
      }

      // 拖拽排序：重写该 provider 账号在池中的顺序。
      // 该顺序是自动选号与限流换号的候选优先级，因此不是纯 UI 操作。
      case 'account.reorder': {
        const req = payload as RpcReorderAccountsRequest
        if (typeof req.provider !== 'string' || req.provider.length === 0) {
          return { ok: false, error: { code: 'bad-request', message: 'provider 必填' } }
        }
        if (!Array.isArray(req.orderedIds) || req.orderedIds.some(id => typeof id !== 'string')) {
          return { ok: false, error: { code: 'bad-request', message: 'orderedIds 必须是字符串数组' } }
        }
        try {
          await pool.reorderAccounts(req.provider, req.orderedIds)
        } catch (error) {
          // 集合不一致（前端列表过期）是可预期的并发情况，回可读错误让用户
          // 刷新重试，而不是抛成 channel-pack/handler-failed 那种「未知故障」。
          return {
            ok: false,
            error: {
              code: 'bad-request',
              message: error instanceof Error ? error.message : String(error),
            },
          }
        }
        return { ok: true, value: undefined }
      }

      case 'account.getStrategy': {
        const view = pool.accountStrategy()
        /**
         * 顺便统计「有多少个渠道会受影响」：全局设置只有在 ≥2 个可用账号的
         * 渠道上才看得出来。数一遍全部账号，按 provider 归并。
         */
        let usableProviders = 0
        try {
          const accounts = await pool.listAllAccounts()
          const perProvider = new Map<string, number>()
          for (const account of accounts) {
            if (account.enabled === false) continue
            perProvider.set(account.provider, (perProvider.get(account.provider) ?? 0) + 1)
          }
          for (const count of perProvider.values()) if (count > 1) usableProviders += 1
        } catch {
          usableProviders = 0
        }
        const value: RpcGetAccountStrategyResponse = {
          strategy: view.strategy,
          stickyLimit: view.stickyLimit,
          usableProviders,
        }
        return { ok: true, value }
      }

      case 'account.setStrategy': {
        const req = payload as RpcSetAccountStrategyRequest
        if (req.strategy !== 'sequential' && req.strategy !== 'round-robin') {
          return { ok: false, error: { code: 'bad-request', message: 'strategy 只能是 sequential 或 round-robin' } }
        }
        try {
          const value = await pool.setAccountStrategy(req.strategy as AccountStrategy, req.stickyLimit)
          ctx.logger?.info?.(
            `[channel-pack] 账号轮询（渠道内，全局）→ ${req.strategy}`
            + (req.strategy === 'round-robin' ? `，每账号连续 ${value.stickyLimit} 次后切换` : ''),
          )
          return { ok: true, value }
        } catch (error) {
          return {
            ok: false,
            error: { code: 'bad-request', message: error instanceof Error ? error.message : String(error) },
          }
        }
      }

      // ── 自定义接口（2026-11-29）────────────────────────────
      // 整表替换语义（与 combos 的整表一致）：save 是唯一写路径，含添加/
      // 删除/改名/改策略。id 缺失的条目视为**新增**（分配 custom-<hex>）；
      // 内存里已有、但本次没带上的条目视为**删除**。
      /**
       * WorkBuddy 任务自动化（P1：连签 + 猫猫旅行）的 RPC 面。
       *
       * 设计取舍：**只读与只写分离** —— `status` 绝不触发上游请求（面板挂载就调它），
       * 一切真实动作必须显式走 `run`。自动化有真实副作用，不能因为「打开了页面」
       * 就给上游发请求。
       */

      case 'usage.autoCheckin': {
        const req = payload as RpcUsageAutoCheckinRequest
        /**
         * 关闭那行**常驻**的自动签到状态文字。
         *
         * ⚠️ 与 `enabled` 分开判而不是「先 dismiss 再 enabled」：两者语义独立，
         * 一次请求只该做一件事 —— 否则 `{ dismiss: true, enabled: true }` 会
         * 既关文字又改开关，客户端将来误传就难查。
         */
        if (req.dismiss !== undefined) {
          if (typeof req.dismiss !== 'boolean') {
            return {
              ok: false,
              error: {
                code: 'bad-request',
                message: `dismiss 必须是布尔值（收到：${JSON.stringify(req.dismiss)}）`,
              },
            }
          }
          if (req.dismiss) {
            const value: RpcUsageAutoCheckinResponse = { autoCheckin: await autoCheckin.dismiss() }
            return { ok: true, value }
          }
        }
        if (req.enabled === undefined) {
          const value: RpcUsageAutoCheckinResponse = { autoCheckin: autoCheckin.state() }
          return { ok: true, value }
        }
        if (typeof req.enabled !== 'boolean') {
          return {
            ok: false,
            error: {
              code: 'bad-request',
              message: `enabled 必须是布尔值（收到：${JSON.stringify(req.enabled)}）`,
            },
          }
        }
        const value: RpcUsageAutoCheckinResponse = { autoCheckin: await autoCheckin.setEnabled(req.enabled) }
        return { ok: true, value }
      }

      default:
        return { ok: false, error: { code: 'bad-request', message: `unknown method: ${method}` } }
    }
  }

  /**
   * RPC 统一出口（**所有**调用方都走这里：前端面板与自动签到）。
   *
   * ## 为什么要包一层
   *
   * 用户 2026-10-27：「这个签到表显示的是全天的，而不是上一次的结果」。
   * 而**手动点「一键领取」与自动签到调的是同一个 `credits.claimAll`** ——
   * 若把明细记录写进自动签到那一轮（原先的实现），手动领到的永远进不了表格，
   * 且同一天重跑会覆盖掉之前领到的金额。
   *
   * 故记录点放在这个**共同出口**：只对 `credits.claimAll` 生效，把这一轮的
   * 逐账号结果并进当天（合并规则见 `mergeAccountResult`）。
   *
   * ⚠️ 记录失败**不能**影响领取结果：积分已经到账了，表格缺一行是小事。
   *    故这里 try/catch 吞掉并只告警。
   */
  async function handleMethod(method: string, payload: unknown, signal?: AbortSignal): Promise<unknown> {
    const result = await dispatchMethod(method, payload, signal)
    if (method === 'credits.claimAll') {
      try {
        const provider = (payload as { provider?: unknown }).provider
        const envelope = result as { ok?: boolean; value?: RpcCreditsClaimAllResponse } | undefined
        if (typeof provider === 'string' && provider !== '' && envelope?.ok === true) {
          await autoCheckin.recordClaimResult(provider, envelope.value)
        }
      } catch (error) {
        ctx.logger?.warn?.(
          `[channel-pack] 签到明细记录失败（不影响本次领取）: `
          + `${error instanceof Error ? error.message : String(error)}`,
        )
      }
    }
    return result
  }
}

/** 构造带 rpcId 的响应 JSON */
/** 2026-11-08 终审 R4：原型链安全的属性查表（'constructor'/'__proto__' 等
 * Object.prototype 成员名会让 `table[key]` 拿到继承值再炸调用方）。 */
function ownEntry<T>(table: Record<string, T> | undefined, key: string): T | undefined {
  if (table === undefined) return undefined
  return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined
}

function reply(rpcId: string, result: unknown): Response {
  // 2026-11-08 终审 R1（原 t4 #11+#4 合并）：失败信封不再强注空 details 覆盖端点
  // 自带的真实 details；响应补 no-store——本响应承载 gateway Key/账号信息/备份
  // 载荷，禁止被任何中间层缓存。
  const value = typeof result === 'object' && result !== null && (result as Record<string, unknown>).ok === false
    ? { ...result as Record<string, unknown>, error: { ...(result as Record<string, unknown>).error as Record<string, unknown> } }
    : result
  return Response.json({ type: 'server-response', rpcId, result: value }, {
    headers: { 'cache-control': 'no-store' },
  })
}

// ── 需要手动粘贴凭据的渠道（无自动化登录流程）──────────────
//
// 这些渠道的上游没有设备码或本地回调 OAuth，只能由用户在官方页面登录后
// 复制 Cookie / 令牌粘贴进来。`account.adopt` 就是它们的「添加账号」入口。
//
// ⚠️ 每个渠道的凭据**形状校验必须复用该渠道自己的解析函数** ——
// 不要在 RPC 里另写一套判据，否则 UI 收下了、适配器用不了。
/** 粘贴凭据的渠道描述。 */
interface AdoptableChannel {
  /** 用户该粘贴什么（提示文案用）。 */
  hint: string
  /** 校验并归一凭据；返回 `undefined` 表示形状不合法。 */
  parse: (text: string) => Record<string, unknown> | undefined
}

/** 粘贴型渠道表。键是 provider id。
 *
 * 2026-11-05 起为空表：纯粘贴登录形态已全部移除（MonkeyCode 改扫码后删除、
 * OrcaTerm 随渠道整体删除），所有剩余渠道都在插件内完成授权。
 * `account.adopt` 对任何 provider 都会走「provider does not accept pasted
 * credentials」拒绝；`adoptableChannelHint()` 恒返回 undefined，前端不再渲染
 * 粘贴入口。保留表本身是为了 `account.adopt` 的通用拒绝路径不改动。
 */
const ADOPTABLE_CHANNELS: Readonly<Record<string, AdoptableChannel>> = {}

/** 列出可粘贴凭据的渠道（UI 据此决定「添加账号」的交互形态）。 */
export function adoptableChannelHint(provider: string): string | undefined {
  return ownEntry(ADOPTABLE_CHANNELS, provider)?.hint
}
