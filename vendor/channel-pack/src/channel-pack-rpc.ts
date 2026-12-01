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
import {
  WORKBUDDY_TASK_IMPLEMENTED_LEGS,
  WORKBUDDY_TASK_LEGS,
  WORKBUDDY_TASK_MIN_GAP_MS,
  loadWorkbuddyTasksState,
  normalizeWorkbuddyTasksState,
  saveWorkbuddyTasksState,
} from './workbuddy-tasks-store.js'
import { beijingClock, loadWorkbuddyEngine, pickScheduledLegs, runWorkbuddyTasks, type WorkbuddyAccountHandle } from './workbuddy-tasks.js'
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
import {
  CUSTOM_ENDPOINTS_FILE,
  loadCustomEndpoints,
  newCustomEndpointId,
  normalizeBaseUrl,
  normalizeCustomEndpoints,
  saveCustomEndpoints,
  type CustomEndpoint,
  type CustomEndpointKey,
} from './custom-endpoints-store.js'
import { CustomEndpointAdapter, redactCustomKeys } from './custom-endpoint-adapter.js'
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
  /**
   * 「自定义接口」装配（2026-11-29）。全部可省（旧调用点/单测不装时端点退化
   * 为「未启用」），由 `index.ts` 注入。
   */
  customEndpoints?: {
    /** 自定义接口配置文档所在 home（`$DSH_HOME`）。 */
    home: string | undefined
    /** 当前内存快照（save 前的读取来源）。 */
    rows(): readonly CustomEndpoint[]
    /** save 落盘后重建适配器路由；返回重建后的 provider 路由表。 */
    rebuild(): string[]
    /** 适配器实例（listModels 目录与测连共用其 fetchImpl）。 */
    adapter: CustomEndpointAdapter
  }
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
  /** `workbuddy.tasks.run` 的互斥标志：自动化有真实副作用，不许并发跑两轮。 */
  let workbuddyTasksRunning = false

  /**
   * 任务自动化只支持**国内版**。
   *
   * ⚠️ 本仓库的 provider 命名与 magpie **相反**，这里曾经写错过一次：
   * `buddy` = WorkBuddy 国内版（copilot.tencent.com），
   * `workbuddy` = 国际版（workbuddy.ai）；
   * 而 magpie 里的 `workbuddy` 指的是国内版。写错的后果是任务跑到国际版账号上
   * （成长中心/旅行那些端点在国际版根本不存在），表现为「点了执行没任何记录」。
   */
  const WORKBUDDY_TASKS_PROVIDER = 'buddy'

  /**
   * 取「可执行」的 WorkBuddy 账号（启用 + 凭据可解析）。
   *
   * ⚠️ 停用账号**不参与**自动化：那是用户的显式意图，自动化不能绕过。
   * 凭据损坏的账号单独跳过，不影响其它账号（与账号池的选择口径一致）。
   */
  const collectWorkbuddyAccounts = async (wanted?: ReadonlySet<string>): Promise<WorkbuddyAccountHandle[]> => {
    const handles: WorkbuddyAccountHandle[] = []
    for (const entry of pool.listAccountsByProvider(WORKBUDDY_TASKS_PROVIDER)) {
      if (entry.enabled === false) continue
      if (wanted !== undefined && !wanted.has(entry.id)) continue
      const resolved = await ctx.credentials.resolve(credentialRef(entry.credentialRef))
      if (!resolved) continue
      try {
        handles.push({
          id: entry.id,
          nickname: entry.nickname ?? entry.id,
          credential: JSON.parse(resolved.value) as never,
        })
      } catch { /* 凭据损坏：跳过该账号 */ }
    }
    return handles
  }

  /**
   * WorkBuddy 任务排程器。
   *
   * 为什么是「每分钟轮询 + 小时窗口」而不是 setTimeout 到下一个整点：宿主可能被
   * 挂起/休眠、系统时钟也可能被改，一次性长定时器会漂；每分钟对一次当前北京小时，
   * 错过的下一次自然补上，且用 `lastKey` 保证**同一小时只跑一轮**。
   *
   * ⚠️ 默认关闭（`scheduler: false`）：自动化的副作用是真实的上游调用，
   * 必须用户显式打开。
   */
  const workbuddyScheduleState = { lastKey: '' }
  ctx.effect(() => {
    const tick = async (): Promise<void> => {
      try {
        const home = resolveChannelPackHome(ctx)
        if (home === undefined) return
        const state = loadWorkbuddyTasksState(home)
        const now = Date.now()
        const legs = pickScheduledLegs(state.settings, now)
        if (legs.length === 0) return
        const clock = beijingClock(now)
        const key = `${clock.day}#${clock.hour}#${legs.join(',')}`
        if (workbuddyScheduleState.lastKey === key) return
        if (workbuddyTasksRunning) return
        workbuddyScheduleState.lastKey = key
        ctx.logger.info(`[channel-pack] WorkBuddy 任务排程触发：${legs.join(',')}（${clock.day} ${clock.hour} 时）`)
        await runWorkbuddyTasks({
          fetcher: directFetch, home, state,
          accounts: await collectWorkbuddyAccounts(),
          legs,
          log: (line) => ctx.logger.info(`[channel-pack] ${line}`),
        })
      } catch (error) {
        ctx.logger.warn(`[channel-pack] WorkBuddy 任务排程失败: ${String(error)}`)
      }
    }
    const timer = setInterval(() => { void tick() }, 60_000)
    return () => clearInterval(timer)
  })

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
      // ⚠️ 旧方法名兼容：改名前的页面（缓存/旧构建）仍会发 workbuddy.tasks.*，
      // 直接落到 default 会报「未知方法」，看起来像功能被删了。这里在 case 之前
      // 统一归一，旧名等价于新名。
      case 'workbuddy.tasks.status':
      case 'workbuddy.tasks.save':
      case 'workbuddy.tasks.run':
      case 'workbuddy.tasks.setFrozen':
      case 'workbuddy.tasks.logs':
      case 'workbuddy.tasks.__schedulerProbe':
      case 'buddy.tasks.status': {
        const home = resolveChannelPackHome(ctx)
        if (home === undefined) return { ok: false, error: { code: 'internal', message: '定位不到插件数据目录' } }
        const state = loadWorkbuddyTasksState(home)
        const accounts = pool.listAccountsByProvider(WORKBUDDY_TASKS_PROVIDER).map((entry) => ({
          id: entry.id,
          nickname: entry.nickname,
          enabled: entry.enabled,
          ...state.accounts[entry.id] ?? { frozen: false, frozenAt: 0, frozenReason: '', lastRunAt: 0, lastResult: '' },
        }))
        return {
          ok: true,
          value: {
            settings: state.settings,
            accounts,
            logs: state.runs.slice(-50),
            legs: WORKBUDDY_TASK_LEGS,
            // 已实现的腿 = 我们自己的两条 + vendored 引擎接进来的那些
            implementedLegs: [...new Set([
              ...WORKBUDDY_TASK_IMPLEMENTED_LEGS,
              ...((await loadWorkbuddyEngine())?.ENGINE_LEGS ?? []),
            ])],
            minGapMs: WORKBUDDY_TASK_MIN_GAP_MS,
          },
        }
      }

      case 'buddy.tasks.save': {
        const home = resolveChannelPackHome(ctx)
        if (home === undefined) return { ok: false, error: { code: 'internal', message: '定位不到插件数据目录' } }
        const req = (payload ?? {}) as Record<string, unknown>
        const current = loadWorkbuddyTasksState(home)
        // 归一即校验：非法值不是「拒绝」而是**钳到合法值**（例如 gapMs 太小 → 1000），
        // 因为这里面对的是面板旋钮，静默钳位比报错更可用；但未知任务腿必须拒绝，
        // 否则会出现「设置里能勾、跑起来不认」。
        const incomingLegs = (req.settings as Record<string, unknown> | undefined)?.legs
        if (Array.isArray(incomingLegs)) {
          // ⚠️ 必须校验**原始入参**：normalize 会静默丢掉未知腿，等到那时再判就永远
          // 查不出来 —— 表现为「勾了没生效」而不是报错。
          const unknown = incomingLegs.filter((leg) => !(WORKBUDDY_TASK_LEGS as readonly string[]).includes(String(leg)))
          if (unknown.length > 0) {
            return { ok: false, error: { code: 'bad-request', message: `未知任务腿：${unknown.map(String).join(',')}` } }
          }
        }
        const next = normalizeWorkbuddyTasksState({ ...current, settings: { ...current.settings, ...(req.settings ?? {}) } })
        saveWorkbuddyTasksState(home, next)
        return { ok: true, value: { settings: next.settings } }
      }

      case 'buddy.tasks.run': {
        const home = resolveChannelPackHome(ctx)
        if (home === undefined) return { ok: false, error: { code: 'internal', message: '定位不到插件数据目录' } }
        if (workbuddyTasksRunning) {
          return { ok: false, error: { code: 'busy', message: '上一轮还在跑，等它结束' } }
        }
        const state = loadWorkbuddyTasksState(home)
        const req = (payload ?? {}) as Record<string, unknown>
        const wanted = Array.isArray(req.accounts) && req.accounts.length > 0
          ? new Set((req.accounts as unknown[]).map(String))
          : undefined
        const legs = Array.isArray(req.legs) && req.legs.length > 0
          ? (req.legs as unknown[]).map(String).filter((leg): leg is never => true) as never
          : undefined
        const handles = await collectWorkbuddyAccounts(wanted)
        workbuddyTasksRunning = true
        try {
          const summaries = await runWorkbuddyTasks({
            fetcher: directFetch, home, state, accounts: handles,
            ...(legs === undefined ? {} : { legs }),
            log: (line) => ctx.logger.info(`[channel-pack] ${line}`),
          })
          // 空跑要说人话：没有可执行账号是**最常见**的情况（账号被停用/全部冻结），
          // 静默返回空会让用户以为按钮坏了（用户实测「没有执行记录」）。
          const note = summaries.length === 0
            ? '没有可执行的 WorkBuddy 账号（未启用或全部已冻结）'
            : summaries.every((row) => row.legs.length === 0)
              ? '账号都在冻结中，本轮未执行'
              : ''
          return { ok: true, value: { summaries, settings: state.settings, note } }
        } finally {
          workbuddyTasksRunning = false
        }
      }

      /** WorkBuddy 任务的宿主排程：每分钟检查一次，按北京小时窗口触发。 */
      case 'buddy.tasks.__schedulerProbe': {
        // 仅供测试/排障：不触发任何上游，只回答「此刻会不会自动跑、跑哪些腿」。
        const home = resolveChannelPackHome(ctx)
        if (home === undefined) return { ok: false, error: { code: 'internal', message: '定位不到插件数据目录' } }
        const state = loadWorkbuddyTasksState(home)
        const now = Date.now()
        return { ok: true, value: { legs: pickScheduledLegs(state.settings, now), clock: beijingClock(now) } }
      }

      case 'buddy.tasks.setFrozen': {
        const home = resolveChannelPackHome(ctx)
        if (home === undefined) return { ok: false, error: { code: 'internal', message: '定位不到插件数据目录' } }
        const req = (payload ?? {}) as Record<string, unknown>
        const accountId = typeof req.accountId === 'string' ? req.accountId.trim() : ''
        if (accountId === '') return { ok: false, error: { code: 'bad-request', message: '缺少 accountId' } }
        if (typeof req.frozen !== 'boolean') return { ok: false, error: { code: 'bad-request', message: 'frozen 必须是布尔值' } }
        const state = loadWorkbuddyTasksState(home)
        const entry = state.accounts[accountId] ?? { frozen: false, frozenAt: 0, frozenReason: '', lastRunAt: 0, lastResult: '' }
        entry.frozen = req.frozen
        entry.frozenAt = req.frozen ? Date.now() : 0
        entry.frozenReason = req.frozen ? '手动冻结' : ''
        state.accounts[accountId] = entry
        saveWorkbuddyTasksState(home, state)
        return { ok: true, value: { accountId, frozen: entry.frozen } }
      }

      case 'buddy.tasks.logs': {
        const home = resolveChannelPackHome(ctx)
        if (home === undefined) return { ok: false, error: { code: 'internal', message: '定位不到插件数据目录' } }
        const req = (payload ?? {}) as Record<string, unknown>
        const limit = Number.isFinite(Number(req.limit)) ? Math.min(200, Math.max(1, Math.trunc(Number(req.limit)))) : 50
        const state = loadWorkbuddyTasksState(home)
        return { ok: true, value: { logs: state.runs.slice(-limit) } }
      }

      case 'customEndpoints.list': {
        const cfg = config.customEndpoints
        if (cfg === undefined) {
          return { ok: false, error: { code: 'not-supported', message: 'custom endpoints assembly is not installed in this host' } }
        }
        return { ok: true, value: { endpoints: cfg.rows().map(serializeCustomEndpointForRpc) } }
      }

      case 'customEndpoints.save': {
        const cfg = config.customEndpoints
        if (cfg === undefined || cfg.home === undefined) {
          return { ok: false, error: { code: 'not-supported', message: 'custom endpoints assembly is not installed in this host' } }
        }
        const req = payload as { endpoints?: unknown }
        if (!Array.isArray(req.endpoints)) {
          return { ok: false, error: { code: 'bad-request', message: 'endpoints 必须是数组（整表替换）' } }
        }
        const existing = cfg.rows()
        const existingById = new Map(existing.map((endpoint) => [endpoint.id, endpoint]))
        // 先过 normalize（非法项丢弃、去重），再补 id / createdAt：新增条目
        // 分配内部 id；前端传回的已有条目保留原 id（id 是内部路由键，改名
        // 不能换 id，否则账号池里的限流标记与 provider 目录会断链）。
        const seenIds = new Set<string>()
        const next: CustomEndpoint[] = []
        for (const raw of req.endpoints) {
          if (typeof raw !== 'object' || raw === null) continue
          const rec = raw as Record<string, unknown>
          const incomingId = typeof rec.id === 'string' && rec.id.startsWith('custom-') ? rec.id : undefined
          const id = incomingId !== undefined && existingById.has(incomingId)
            ? incomingId
            : ((): string => {
              // 新增：确保不撞现有 id。
              let generated = newCustomEndpointId()
              while (existingById.has(generated) || seenIds.has(generated)) generated = newCustomEndpointId()
              return generated
            })()
          if (seenIds.has(id)) continue
          seenIds.add(id)
          // ★ key 继承（2026-11-30，两端 UI 落地时补的契约闭环）：RPC `list`
          //   只回 `tail` 尾 4 位，前端**没有明文**；编辑一条接口但不重输旧 key
          //   时，回传的 key 条目只有 id/label/enabled/tail —— `normalizeKeys`
          //   把无明文条目当非法丢弃，一次保存就清空整张 key 表。这里按条目
          //   id 把明文并回去：带了明文（新增/重输）以带的为准；没带且 id 对
          //   上已有条目 → 继承原明文；前端没回传的 key = 用户删了它
          //   （整表替换语义不变）。
          const merged = mergeCustomEndpointKeys(rec, existingById.get(id))
          const [normalized] = normalizeCustomEndpoints([{ ...merged, id }])
          if (normalized === undefined) continue
          // createdAt 以内存快照为权威（前端可能不回传该字段）。
          next.push({ ...normalized, createdAt: existingById.get(id)?.createdAt ?? normalized.createdAt })
        }
        try {
          saveCustomEndpoints(cfg.home, next)
        } catch (error) {
          return {
            ok: false,
            error: { code: 'io-error', message: `写入 ${CUSTOM_ENDPOINTS_FILE} 失败: ${error instanceof Error ? error.message : String(error)}` },
          }
        }
        const providers = cfg.rebuild()
        ctx.logger?.info?.(`[channel-pack] 自定义接口已保存 ${next.length} 条，重建路由: ${providers.join(', ') || '（无）'}`)
        return { ok: true, value: { endpoints: next.map(serializeCustomEndpointForRpc), providers } }
      }

      case 'customEndpoints.setStrategy': {
        const cfg = config.customEndpoints
        if (cfg === undefined || cfg.home === undefined) {
          return { ok: false, error: { code: 'not-supported', message: 'custom endpoints assembly is not installed in this host' } }
        }
        const req = payload as { id?: unknown; strategy?: unknown; stickyLimit?: unknown }
        if (typeof req.id !== 'string' || req.id === '') {
          return { ok: false, error: { code: 'bad-request', message: 'id 必填' } }
        }
        if (req.strategy !== 'sequential' && req.strategy !== 'round-robin') {
          return { ok: false, error: { code: 'bad-request', message: 'strategy 只能是 sequential 或 round-robin' } }
        }
        const current = loadCustomEndpoints(cfg.home)
        const target = current.find((endpoint) => endpoint.id === req.id)
        if (target === undefined) {
          return { ok: false, error: { code: 'not-found', message: `接口 ${req.id} 不存在` } }
        }
        const stickyLimitRaw = typeof req.stickyLimit === 'number' ? req.stickyLimit : Number(req.stickyLimit)
        const next = current.map((endpoint) => endpoint.id === req.id
          ? {
            ...endpoint,
            strategy: req.strategy as CustomEndpoint['strategy'],
            ...(Number.isFinite(stickyLimitRaw) && stickyLimitRaw >= 1
              ? { stickyLimit: Math.min(1000, Math.trunc(stickyLimitRaw)) }
              : {}),
          }
          : endpoint)
        try {
          saveCustomEndpoints(cfg.home, next)
        } catch (error) {
          return {
            ok: false,
            error: { code: 'io-error', message: `写入 ${CUSTOM_ENDPOINTS_FILE} 失败: ${error instanceof Error ? error.message : String(error)}` },
          }
        }
        cfg.rebuild()
        const updated = next.find((endpoint) => endpoint.id === req.id)
        return { ok: true, value: { endpoint: updated !== undefined ? serializeCustomEndpointForRpc(updated) : undefined } }
      }

      case 'customEndpoints.test': {
        const cfg = config.customEndpoints
        // test 允许在「装配未装 / 保存前」用裸参数探测：baseUrl/protocol/apiKey
        // 直接来自表单，不落盘。
        const req = payload as {
          id?: unknown
          baseUrl?: unknown
          protocol?: unknown
          apiKey?: unknown
          model?: unknown
        }
        let baseUrl: string | undefined
        let protocol: CustomEndpoint['protocol']
        let apiKey: string
        if (typeof req.id === 'string' && req.id !== '' && cfg !== undefined) {
          const target = cfg.rows().find((endpoint) => endpoint.id === req.id)
          if (target === undefined) {
            return { ok: false, error: { code: 'not-found', message: `接口 ${req.id} 不存在` } }
          }
          baseUrl = target.baseUrl
          protocol = target.protocol
          const firstKey = target.apiKeys.find((entry) => entry.enabled !== false)
          if (firstKey === undefined) {
            return { ok: false, error: { code: 'bad-request', message: '该接口没有可用的 API Key' } }
          }
          apiKey = firstKey.key
        } else {
          baseUrl = normalizeBaseUrl(req.baseUrl)
          if (baseUrl === undefined) {
            return { ok: false, error: { code: 'bad-request', message: 'baseUrl 必须是可解析的 http(s) URL' } }
          }
          protocol = req.protocol === 'reasoning' ? 'reasoning' : 'openai'
          if (typeof req.apiKey !== 'string' || req.apiKey.trim() === '') {
            return { ok: false, error: { code: 'bad-request', message: 'apiKey 必填' } }
          }
          apiKey = req.apiKey.trim()
        }
        const probe: CustomEndpoint = {
          id: 'custom-test', name: 'test', baseUrl, protocol,
          apiKeys: [{ id: 'key-test', key: apiKey, enabled: true }],
          strategy: 'sequential', stickyLimit: 10, enabled: true,
          models: typeof req.model === 'string' && req.model.trim() !== ''
            ? [{ id: req.model.trim() }]
            : [],
          createdAt: Date.now(),
        }
        try {
          const detail = await probeCustomEndpoint(probe, cfg?.adapter.fetchImpl)
          return { ok: true, value: { ok: true, detail: redactCustomKeys(detail, probe.apiKeys) } }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          return { ok: true, value: { ok: false, error: redactCustomKeys(message, probe.apiKeys) } }
        }
      }

      case 'account.refresh': {
        const req = payload as RpcRefreshAccountRequest
        try {
          const accounts = await pool.listAllAccounts()
          const entry = accounts.find((a) => a.id === req.accountId)
          if (!entry) throw new Error(`Account ${req.accountId} not found`)

          // 按 **entry.provider** 分派到对应服务，并调用**按凭据 ref 的**
          // 续期入口 —— 三处都是修复既有缺陷的关键：
          //
          // 1. 原实现只处理 codearts / buddy，`workbuddy` 会落到 else 抛
          //    `Unknown provider` —— 即 `account.refresh` 端点**对 WorkBuddy 完全不可用**；
          // 2. 原实现调的是 `service.refresh()`，它读写的是该 provider 的
          //    **默认单凭据 ref**（如 BUDDY_ACCESS_TOKEN），而要刷的是池内条目的
          //    BUDDY_ACCOUNT_XXX —— 于是「刷这个账号」实际刷的是另一个凭据，
          //    结果要么报错要么静默改了错的对象。
          // 3. ⚠️ **每个分支都必须传 `pool` + `entry.id`**（issue !IKIRTT）：
          //    续期成功后要把新的 `expiresAt` 写回账号池，UI 才不再显示
          //    「已过期」。早先只有 raccoon 分支传了，其余七个分支漏传，
          //    凭据续好了、界面纹丝不动，用户没有任何自救手段。
          //
          // ⚠⚠ **本端点没有面板入口**（issue IKJOZA 取证）：账号卡片上并没有
          // 「刷新」按钮（按钮是 测试/重测/重置/停用/代理/指纹/删除），
          // 调用方是仓库外的脚本/手工 RPC。下面三处历史注释曾把它写成
          // 「账号卡片的刷新按钮」——那是失实的，会把排障的人引到不存在的 UI。
          switch (entry.provider) {
            case 'codearts':
              await codearts.refreshAccountCredential(entry.credentialRef, pool, entry.id)
              break
            case 'buddy':
              await buddy.refreshAccountCredential(entry.credentialRef, pool, entry.id)
              break
            case 'workbuddy':
              await workbuddy.refreshAccountCredential(entry.credentialRef, pool, entry.id)
              break
            case QODER.id:
            case QODER_CN.id:
            case QWENWORK.id:
              // 同协议族：按 provider 找到对应实例。
              // ⚠️ 只刷传入的这个 ref，不碰默认单凭据 ref（历史缺陷同因）。
              // ⚠️ **不要**图省事写 `qoder.refreshAccountCredential(...)` ——
              // 那会让中国版账号的续期去刷国际版的凭据（两站 token 不通用，
              // CN 永远续不动而国际版被无谓刷一次）。该串用由
              // 行为级用例锁死（已做反向验证）。
              await requireQoderFamily(entry.provider).auth.refreshAccountCredential(entry.credentialRef, pool, entry.id)
              break
            case TRAE.id:
              await trae.refreshAccountCredential(entry.credentialRef, pool, entry.id)
              break
            case CLINE.id:
              await cline.refreshAccountCredential(entry.credentialRef, pool, entry.id)
              break
            case LOOMY.id:
              // ⚠️ Loomy **没有 refresh 端点**：这里只能做**有效性探测**，
              // 失效时抛「请重新登录」。见 LoomyAuth.refreshAccountCredential。
              await loomy.refreshAccountCredential(entry.credentialRef, pool, entry.id)
              break
            case RACCOON.id:
              // raccoon **有** refresh 端点（refresh_token 轮换），这里是真续期。
              // ⚠️ 只读写传入的 ref，不碰默认单凭据 ref。
              // ⚠️ **必须传 pool + entry.id**：续期后要把新的 `expiresAt` 写回
              // 账号池，否则 UI 一直显示「已过期」（真实缺陷：JWT 已续到 15:09、
              // 账号池仍是 12:02，相差 3.1 小时，但功能完全正常）。
              await raccoon.refreshAccountCredential(entry.credentialRef, pool, entry.id)
              break
            case MINIMAX.id:
              // MiniMax **有** refresh 端点（`/oauth2/token` 的 refresh_token 授权），
              // 这里是真续期。⚠️ 必须传 pool + entry.id —— 续期后要把新的
              // `expiresAt` 写回账号池，否则 UI 一直显示「已过期」。
              await minimax.refreshAccountCredential(entry.credentialRef, pool, entry.id)
              break
            case ZCODE.id:
              /**
               * zcode **没有 refresh 端点**（凭据是静态的，与 Loomy 同类）。
               *
               * 但这个方法仍做实事：**逐账号重读自己的 ref 并规范化回写** ——
               * 用户重新登录后重新调用 `account.refresh` 即可生效而无需重启 DSH。
               * 凭据不可用时如实抛错（引导用户重新登录该账号）。
               */
              await zcode.refreshAccountCredential(entry.credentialRef, pool, entry.id)
              break
            case ANTIGRAVITY.id:
              // Gemini **有** refresh 端点（`oauth2.googleapis.com/token` 的
              // `refresh_token` grant），这里是真续期。
              // ⚠️ 必须传 pool + entry.id —— 续期后要把新的 `expiresAt` 写回
              // 账号池，否则 UI 一直显示「已过期」而实际能正常发消息。
              // ⚠️ Google 会**轮换 refresh_token**，`AntigravityAuth` 内部已回写新值。
              await antigravity.refreshAccountCredential(entry.credentialRef, pool, entry.id)
              break
            case AUTOCLAW.id: {
              // AutoClaw **有** refresh 端点（`/userapi/v1/refresh`，失败退
              // `/userapi/v1/agent-refresh`），且短信登录拿到的就是 24 小时 JWT +
              // refresh_token，所以这里是**真续期**。
              const resolved = await ctx.credentials.resolve(credentialRef(entry.credentialRef))
              if (resolved === undefined) throw new Error('凭据未配置')
              const current = JSON.parse(resolved.value) as AutoClawCredential
              const refreshed = await refreshAutoclawCredential({
                product: AUTOCLAW,
                fetcher: codeartsFetcher,
                credential: current,
              })
              if (!refreshed.ok) throw new Error(refreshed.error)
              await ctx.credentials.set(credentialRef(entry.credentialRef), JSON.stringify(refreshed.credential))
              await pool.updateAccount(entry.id, {
                expiresAt: refreshed.credential.expire_time,
                refreshable: typeof refreshed.credential.refresh_token === 'string'
                  && refreshed.credential.refresh_token !== '',
              })
              break
            }
            case COMMANDCODE.id: {
              // Command Code 是长期 API Key 型渠道（**没有 refresh_token**，key 不轮换），
              // 「刷新」即**真探活复核**：重读凭据后调 `/alpha/whoami`（validateApiKey），
              // 401 → key 已被上游吊销，如实报错引导重新粘贴（2026-11-01 用户报障：
              // 旧实现只查 key 形状，吊销后面板显示一切正常、直到对话 401）。
              // ⚠️ 该分支在 handleMethod 内，codeartsFetcher（含出口绑定与取消级联）
              // 就在作用域里，直接用 —— 与 credits.balances 的取数同一网络栈。
              // 缺了本分支时点刷新会抛 `Unknown provider: commandcode`（历史报障形态）。
              const resolved = await ctx.credentials.resolve(credentialRef(entry.credentialRef))
              if (resolved === undefined) throw new Error('凭据未配置')
              let key = ''
              try {
                const parsed = JSON.parse(resolved.value) as { access_token?: unknown }
                key = typeof parsed.access_token === 'string' ? parsed.access_token : ''
              } catch { key = '' }
              if (key === '') throw new Error('凭据不可用，请重新粘贴 API Key')
              const verdict = await validateApiKey(codeartsFetcher, COMMANDCODE, key)
              if (verdict.ok === false) {
                if (verdict.reason === 'invalid_key') {
                  // 终态：key 被吊销/不存在。上抛给调用方（「重新粘贴」引导）。
                  throw new Error('Key 已失效（上游 401），请到 Command Code 面板重新登录或粘贴新 Key')
                }
                // server_error / network_error：上游波动（该端点实测约 40% 挂起），
                // 不定罪 key —— 报可重试的临时性错误。
                throw new Error(
                  verdict.reason === 'server_error'
                    ? `上游状态异常（HTTP ${verdict.status ?? '非 2xx'}），稍后重试`
                    : '上游网络超时，稍后重试',
                )
              }
              await pool.updateAccount(entry.id, { refreshable: false })
              break
            }
            case 'officeace': {
              // OfficeAce **有真续期**（`grant_type=refresh_token` 换新 AK/SK，实测
              // 2026-10-24 连续两次 200；refresh_token 一次性轮换，新值必须落库）。
              // 凭据里的 `refresh_token` + `dpop` 私钥就是续期链钥匙（登录时落库的）。
              const { refreshOfficeAceCredential, validatePermission } = await import('./officeace.js')
              const { OFFICEACE } = await import('./officeace-product.js')
              const resolved = await ctx.credentials.resolve(credentialRef(entry.credentialRef))
              if (resolved === undefined) throw new Error('凭据未配置')
              const current = JSON.parse(resolved.value) as OfficeAceCredential
              const refreshed = await refreshOfficeAceCredential(codeartsFetcher, OFFICEACE, current)
              // 续期后补一次 validatePermission（magpie officeace-auth 的 doRefresh
              // 同款，2026-10-29）：① 登录时 validate 失败的账号（当时未开通 MaaS）
              // 开通后点「续期」即可补齐网关三件套，不必重开浏览器 —— 这是登录分支
              // 「STS 先落盘、账号保留」策略的配套补救路径；② STS 续期响应**不带**
              // model_info（比登录响应瘦），若 model_api_url_base 下发变化，这里同步。
              // validate 失败**不回滚**续期：新 AK/SK 已落盘，推理凭据可能仍有效
              //（magpie 同款取舍），只是网关信息维持原样。
              try {
                const permission = await validatePermission(codeartsFetcher, OFFICEACE, refreshed)
                if (permission.baseUrl !== undefined && permission.appKey !== undefined && permission.appSecret !== undefined) {
                  Object.assign(refreshed, {
                    base_url: permission.baseUrl,
                    app_key: permission.appKey,
                    app_secret: permission.appSecret,
                    ...(permission.accountId === undefined ? {} : { account_id: permission.accountId }),
                    ...(permission.principalId === undefined ? {} : { principal_id: permission.principalId }),
                    ...(permission.nickname === undefined ? {} : { nickname: permission.nickname }),
                    ...(permission.projectId === undefined ? {} : { project_id: permission.projectId }),
                    // 2026-11-07：同登录链 —— model_info 内 model_api_url_base 为空时
                    // 不覆盖旧值（保持凭据里可能已有的可用网关信息）。
                    ...(permission.modelInfo === undefined
                      ? {}
                      : String((permission.modelInfo as Record<string, unknown>).model_api_url_base ?? '').trim() !== ''
                        ? { model_info: permission.modelInfo }
                        : {}),
                  })
                  // 残缺 model_info（base 为空）不能留在凭据里：续期链每次都会
                  // 重新 validate，若上游持续不下发 base，这里显式清掉旧残缺对象，
                  // 让「凭据缺少」报错与真实状态一致，并提示用户走官方客户端兑换。
                  if (permission.modelInfo === undefined
                    || String((permission.modelInfo as Record<string, unknown>).model_api_url_base ?? '').trim() === '') {
                    const persist = JSON.parse((await ctx.credentials.resolve(credentialRef(entry.credentialRef)))?.value ?? '{}') as Record<string, unknown>
                    if (persist.model_info !== undefined) {
                      delete persist.model_info
                      await ctx.credentials.set(credentialRef(entry.credentialRef), JSON.stringify(persist))
                    }
                  }
                }
              } catch (error) {
                ctx.logger?.warn?.(
                  `[channel-pack] officeace 续期后的权限校验失败（保留原网关信息）：${error instanceof Error ? error.message : String(error)}`,
                )
              }
              await ctx.credentials.set(credentialRef(entry.credentialRef), JSON.stringify(refreshed))
              await pool.updateAccount(entry.id, {
                expiresAt: refreshed.expire_time,
                refreshable: typeof refreshed.refresh_token === 'string' && refreshed.refresh_token !== '',
              })
              break
            }
            default:
              throw new Error(`Unknown provider: ${entry.provider}`)
          }
          return { ok: true, value: { success: true } }
        } catch (error) {
          /**
           * ⚠⚠ **失败必须回 `ok: false`**，不得包成 `ok:true + value.success:false`
           * （Gitee issue IKJOZA，真实缺陷）。
           *
           * ## 原来的行为与代价
           * 本分支的 catch 曾把异常包进**成功**响应
           * （`{ok:true, value:{success:false, error}}`）。而客户端的
           * `unwrapRpcResult`（`plugin-src/management-rpc.mjs`）只判 `ok === true`
           * 就返回 `value` —— 于是**只判 `ok` 的调用方会把续期失败读成成功**。
           * 实测代价：报告方一个工具首版只判 `ok`，18 个「✅」里 **17 个实为失败**，
           * 真实原因是 `codearts 400 STS5.1806 invalid refresh token:
           * 'the refresh token has been used'` / `minimax refresh_token 已失效` /
           * `raccoon 登录态已过期`。
           *
           * ## 为什么这里不能学那四处「catch 仍回 ok:true」
           * 本文件确有四处 catch 后仍 `ok:true`，它们**都有额外的判别字段**，
           * 调用方不判它就会误读，本端点没有 —— 逐条对照：
           *
           * | 位置 | 形态 | 为何安全 |
           * |---|---|---|
           * | `login.poll` | `{done:false}` | 「用户尚未授权完」是正常中间态 |
           * | `login.submitSms` | `{done:false, error}` | 验证码输错可重试，前端必判 `done` |
           * | `credits.permanentLock` | 广播失败仍 `ok:true` | 广播失败不影响已落盘 |
           * | `credits.claimAll` | 单号失败进 `results[]` | 「单个失败不中断整体」是设计语义 |
           *
           * 本分支只有 `success` 一个布尔：**失败是业务终态，不是可自愈的中间态**，
           * 与上述四者不同类。
           *
           * ## 调用方现状（2026-10-29 复核，原「零调用方」结论已过期）
           * 面板 client.js 现有**两处** `rpc('account.refresh')`（卡片级「续期/
           * 重新校验」按钮 + 账号行级按钮，2026-10-06 fba1eb25 引入）。本分支
           * 只有 `success` 一个布尔且失败一律 `ok:false`：面板 unwrapRpcResult
           * 抛错 → onError 显示原因，失败可见，无静默误读路径 —— 契约对这两处
           * 调用方仍是安全的。
           *
           * ⚠⚠ **复现这条取证不要用 `git log -S "rpcCall('account.refresh'"`**：
           * 本注释自身引用了该字面量，`-S` 会**自匹配修复提交本身**。
           *
           * 回归用例在
           * 「issue IKJOZA」段（锁死「失败不得是 ok:true」+「失败必须带原因」）。
           */
          return {
            ok: false,
            error: {
              code: 'bad-request',
              message: error instanceof Error ? error.message : String(error),
            },
          }
        }
      }

      // ── Loomy 卡片内嵌二维码登录（2026-11-07 用户：不再弹本地页）──
      // flowId 由 account.create（loomy 分支）返回；qr/poll/sms 三条 RPC 由卡片驱动。
      case 'loomy.wechatQr': {
        const req = payload as { flowId: string }
        const flow = loomyWechatFlow(String(req.flowId ?? ''))
        if (flow === undefined) {
          return { ok: false, error: { code: 'bad-request', message: '登录流程不存在或已过期，请重新点「添加账号」' } }
        }
        try {
          return { ok: true, value: await wechatQrOf(flow) }
        } catch (error: unknown) {
          return { ok: false, error: { code: 'provider-error', message: `获取二维码失败：${error instanceof Error ? error.message : String(error)}` } }
        }
      }
      case 'loomy.wechatPoll': {
        const req = payload as { flowId: string }
        const flow = loomyWechatFlow(String(req.flowId ?? ''))
        if (flow === undefined) {
          return { ok: false, error: { code: 'bad-request', message: '登录流程不存在或已过期，请重新点「添加账号」' } }
        }
        try {
          const outcome = await wechatPollOf(flow)
          if (outcome.status === 'done') forgetLoomyWechatFlow(String(req.flowId ?? ''))
          return { ok: true, value: outcome }
        } catch (error: unknown) {
          return { ok: false, error: { code: 'provider-error', message: error instanceof Error ? error.message : String(error) } }
        }
      }
      case 'loomy.wechatSms': {
        const req = payload as { flowId: string; action: 'send_sms' | 'verify_sms' | 'skip'; phone?: string; code?: string }
        const flow: LoomyWechatFlowContext | undefined = loomyWechatFlow(String(req.flowId ?? ''))
        if (flow === undefined) {
          return { ok: false, error: { code: 'bad-request', message: '登录流程不存在或已过期，请重新点「添加账号」' } }
        }
        const result = await wechatSmsOf(flow, req.action, { phone: req.phone, code: req.code })
        if (!result.ok) {
          // 单步失败不终止流程（验证码输错等），卡片就地提示并允许重试。
          return { ok: false, error: { code: 'provider-error', message: result.message } }
        }
        if ('login' in result) forgetLoomyWechatFlow(String(req.flowId ?? ''))
        return { ok: true, value: result }
      }

      case 'login.poll': {
        const req = payload as RpcPollLoginRequest
        const failure = pendingLoginFailures.get(req.accountId)
        if (failure !== undefined) {
          pendingLoginFailures.delete(req.accountId)
          return { ok: true, value: { done: true, success: false, error: failure } }
        }
        const accounts = await pool.listAllAccounts()
        const entry = accounts.find((a) => a.id === req.accountId)
        if (!entry) return { ok: true, value: { done: false } }
        // 检查凭据是否已实际写入（占位条目没有凭据）。
        //
        // ⚠ **不能只判「resolve 出了非空字符串」**（审查发现）：占位条目被
        //   `credentials.set` 写入过一段**残缺 JSON** 时（例如只有 `zcode_jwt`、
        //   没有 `device_mid`），`resolve` 照样返回字符串，UI 就会弹「账号已添加」
        //   而实际上该账号一发请求就 `凭据无效`。这里对 zcode 追加**形状校验**。
        const ref = credentialRef(entry.credentialRef)
        const resolved = await ctx.credentials.resolve(ref)
        if (!resolved) return { ok: true, value: { done: false } }
        if (entry.provider === ZCODE.id) {
          let parsed: unknown
          try {
            parsed = JSON.parse(resolved.value)
          } catch {
            return { ok: true, value: { done: false } }
          }
          if (!isUsableZcodeCredential(parsed)) return { ok: true, value: { done: false } }
        }
        return { ok: true, value: { done: true, success: true } }
      }

      /**
       * 短信登录流程的**驱动端点**：发码 / 提交验证码（`autoclaw`、`loomy` 共用）。
       *
       * ## 为什么需要它
       *
       * `account.create` 对这两个渠道返回 `loginKind: '*-sms'` + `flowId`，
       * 流程对象进了 `embeddedLoginFlows` 内存表 —— 但**能驱动它的只有两条
       * 浏览器侧 HTTP 路由**（`LOOMY_SMS_SEND_PATH` 等，给卡片表单用）。
       * Docker 管理接口与聊天机器人（AstrBot 之类）拿得到 `flowId`，却没有任何
       * 能发短信的入口，只能提示「去网页点」。
       *
       * 这里把同一份 flow 暴露成 RPC：**不另写实现**，`sendCode`/`verify` 直接
       * 转给 flow —— 网页面板与 RPC 走的是同一条路径，不存在两套判据。
       *
       * ⚠️ **绝不在 RPC 里自己发短信**：短信是真实副作用，只能由用户显式动作
       *   触发（与 `account.create` 里「不在 create 时发码」同一条约束）。
       * ⚠️ **不新建流程**：`flowId` 未知（已超时/已清理/客户端乱造）一律报错
       *   而不是静默起一条新流程 —— 否则用户以为在接着上次登录，实际换了
       *   一个 flow，手机号与 msgid 全对不上。
       * ⚠️ 手机号/验证码的**格式校验交给 flow**（`normalizeLoomyPhone` 等），
       *    RPC 只挡空值：两套判据必然漂移。
       */
      case 'login.sms.send':
      case 'login.sms.verify': {
        const req = payload as RpcSmsLoginRequest
        const provider = typeof req.provider === 'string' ? req.provider.trim() : ''
        const flowId = typeof req.flowId === 'string' ? req.flowId.trim() : ''
        if (provider !== AUTOCLAW.id && provider !== LOOMY.id) {
          return {
            ok: false,
            error: { code: 'bad-request', message: `该 provider 不支持短信登录：${provider || '(空)'}` },
          }
        }
        if (flowId === '') {
          return {
            ok: false,
            error: { code: 'bad-request', message: '缺少 flowId（请先用 account.create 发起登录）' },
          }
        }
        const flow = embeddedLoginFlows.get(flowId)
        if (flow === undefined) {
          return {
            ok: false,
            error: { code: 'flow-not-found', message: '登录流程不存在或已结束，请重新发起登录' },
          }
        }
        // 内存表里两种流程形状相同（sendCode/verify/result/close），但类型上
        // 是两个 interface；按方法查一次成员存在性即可，不必分派两次。
        const smsFlow = flow as {
          sendCode?: (phone: string) => Promise<{ ok: boolean; message?: string }>
          verify?: (code: string) => Promise<{ ok: boolean; message?: string }>
        }
        if (method === 'login.sms.send') {
          const phone = typeof req.phone === 'string' ? req.phone.trim() : ''
          if (phone === '') {
            return { ok: false, error: { code: 'bad-request', message: '缺少手机号' } }
          }
          if (typeof smsFlow.sendCode !== 'function') {
            return { ok: false, error: { code: 'flow-not-sms', message: '该登录流程不是短信形态' } }
          }
          // flow 自己保证「冷却/已结束/归一化失败」都走 `{ ok:false, message }`
          // 这条正常返回路径，所以这里原样透传，不重写文案。
          return { ok: true, value: await smsFlow.sendCode(phone) }
        }
        const code = typeof req.code === 'string' ? req.code.trim() : ''
        if (code === '') {
          return { ok: false, error: { code: 'bad-request', message: '缺少验证码' } }
        }
        if (typeof smsFlow.verify !== 'function') {
          return { ok: false, error: { code: 'flow-not-sms', message: '该登录流程不是短信形态' } }
        }
        return { ok: true, value: await smsFlow.verify(code) }
      }

      /**
       * 重放**浏览器授权回调**：把用户地址栏里那条「打不开的 127.0.0.1 链接」
       * 交给宿主自己去访问。
       *
       * ## 为什么这条缝存在
       *
       * OAuth 类渠道的 `redirect_uri` 是 `http://127.0.0.1:<port>/…`，监听器在
       * **宿主**上。用户在另一台机器的浏览器里完成授权后，浏览器跳回那个地址 →
       * 打不开（Connection refused），**但地址栏里 code/state 是完整的**。
       * 以前只能靠 SSH 隧道把端口搬过来；现在把 URL 贴回来即可 —— 宿主向
       * 同一个 host:port 发一次 GET，等着的 flow 立即收到回调。
       *
       * ## 安全边界（不是可选的）
       *
       * 本方法等价于「让宿主访问自己的某个本地端口」。为保证它**不能**变成
       * 任意 SSRF 出口，只接受：
       * - `http:`（`https:` 到 loopback 没有意义，且多半是粘贴错了）；
       * - host 是 loopback（`127.0.0.1` / `localhost` / `[::1]`）；
       * - 路径不以管理面前缀开头，端口不是管理面端口。
       *
       * 回调的 state/code 校验仍在各渠道 flow 内 —— 这里不重复判据，
       * 否则会出现「RPC 认了、flow 不认」的分裂。
       */
      case 'login.callback': {
        const req = payload as RpcLoginCallbackRequest
        const raw = typeof req.url === 'string' ? req.url.trim() : ''
        const reject = (message: string): { ok: false; error: { code: string; message: string } } =>
          ({ ok: false, error: { code: 'bad-request', message } })
        if (raw === '') return reject('缺少回调链接（请把浏览器地址栏里那条 http://127.0.0.1:… 的 URL 整条贴过来）')
        let target: URL
        try {
          target = new URL(raw)
        } catch {
          return reject('回调链接不是合法 URL')
        }
        const hostname = target.hostname.toLowerCase()
        const loopback = hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1' || hostname === '[::1]'
        if (!loopback || target.protocol !== 'http:') {
          return reject('只接受形如 http://127.0.0.1:<端口>/… 的本地回调链接（把浏览器地址栏整条复制过来）')
        }
        // 管理面自身也在 loopback 上：挡住它，避免有人把「重放回调」当成
        // 「让宿主替自己调管理接口」的跳板。
        if (target.pathname.startsWith('/api/management') || target.port === '18900') {
          return reject('链接指向管理接口，不是登录回调')
        }
        let delivered = false
        let status: number | undefined
        let body = ''
        let error = ''
        try {
          const response = await directFetch(target.toString(), {
            method: 'GET',
            redirect: 'manual',
            signal: AbortSignal.timeout(15_000),
          })
          status = response.status
          delivered = response.ok
          const text = await response.text()
          // 只留排障需要的片段：回调页整页 HTML 对用户没有意义。
          body = text.slice(0, 400)
        } catch (caught) {
          error = caught instanceof Error ? caught.message : String(caught)
        }
        const value: RpcLoginCallbackResponse = {
          delivered,
          ...(status === undefined ? {} : { status }),
          ...(body === '' ? {} : { body }),
          ...(error === '' ? {} : { error }),
        }
        return { ok: true, value }
      }

      /**
       * 下发短信验证码（**仅 Loomy，备用登录路径**）。
       *
       * ⚠️ 主路径是**微信扫码**（`account.create` 返回本地弹窗页）。
       * 本端点与 `login.submitSms` 保留为**可独立调用的备用路径** ——
       * 不依赖 `account.create` 的中间态（早期版本从内存表取手机号，
       * 改微信登录后那张表不再被填充，会退化成坏死的死代码）。
       *
       * 手机号由**本端点自己接收**，故可脱离 `account.create` 单独使用。
       */
      /**
       * 提交短信验证码完成登录（**仅 Loomy，备用登录路径**）。
       *
       * 成功后：写凭据 → 回填账号昵称/有效期 → 清理中间态。
       */
      /**
       * 查询新手任务 / 一次性奖励状态（**Loomy** 的新手任务、**raccoon** 的登录奖励，只读）。
       *
       * ⚠️ 只读：**不得**在此触发任何 `complete`/`claim`（面板挂载时会调用它）。
       * ⚠️ 两个 provider 共用本端点，故判据是「属于其中之一」而非只认 Loomy。
       */
      /**
       * 「锁定永久积分」开关（读 / 写，**provider 维度**）。
       *
       * **用户需求**：锁定后选号只允许消耗**会近期作废**的积分，永久积分不参与 ——
       * 只剩永久积分的账号在锁定期间等同于不可用（「锁定后没有临时积分后找
       * 可用账号就是没有可用账号」）。解锁后恢复「没临时积分就用永久积分」。
       *
       * 三个 provider 都有这件事，但「什么算永久积分」不同（Loomy 看服务端的每日
       * 池字段；两个 buddy 看资源包扣费截止距今是否满 15 天，判据见
       * `buddy-balance-rank.ts`）。**语义相同、判据不同**，故共用一个端点与一张
       * 持久化表，而不是各加一条 case —— 平行分支越多，漏接概率越高。
       *
       * ⚠️ 开关是 **provider 级**（不分账号），持久化在
       * `$DSH_HOME/channel-pack/permanent-locks.json` 的 `locks` 表里（**不放 state.json**：
        * 那份文档同机多 profile 共享，另一条工作区的旧版本整体重写它时不会带上
        * 自己不认识的键 —— 理由见 `src/permanent-lock-store.ts` 文件头）
       * （`loomyPermanentLocked` 是同一值的兼容副本，见 `channel-pack-store.ts`）。
       *
       * ⚠️ `locked` 省略时**只读**（供面板初始化），给出布尔值才写入。
       */
      case 'credits.permanentLock':
      /**
       * Loomy 的历史端点名 —— 与上面**同一实现**，只是 provider 固定为 loomy
       * （老客户端 bundle 仍在调它，直接删会让 Loomy 面板的按钮静默失效）。
       */
      case 'loomy.permanentLock': {
        const req = payload as RpcPermanentLockRequest & RpcLoomyPermanentLockRequest
        // 老端点不认 provider 参数：即便载荷里带了也别照着执行。
        const provider = method === 'loomy.permanentLock'
          ? LOOMY.id
          : (typeof req.provider === 'string' ? req.provider.trim() : '')
        if (!PERMANENT_LOCK_PROVIDERS.has(provider)) {
          return {
            ok: false,
            error: { code: 'bad-request', message: `该 provider 不支持锁定永久积分：${provider || '(空)'}` },
          }
        }
        /**
         * 组装响应。
         *
         * ⚠️ 两个 buddy 必须**回传当前生效的窗口天数**：窗口可被
         * `DSH_BUDDY_EXPIRING_WINDOW_DAYS` 覆盖，前端文案若继续写死 15 就会
         * 与真实判据不一致（用户看到「只烧 15 天内的」而实际按 31 天筛号）。
         * Loomy 没有窗口概念 → 不带该字段。
         */
        const lockResponse = (): RpcPermanentLockResponse => ({
          provider,
          locked: pool.permanentLocked(provider),
          ...(provider === CODEBUDDY.id || provider === WORKBUDDY.id
            ? { windowDays: buddyExpiringWindowDays() }
            : {}),
        })
        if (req.locked === undefined) {
          return { ok: true, value: lockResponse() }
        }
        if (typeof req.locked !== 'boolean') {
          return { ok: false, error: { code: 'bad-request', message: 'locked 必须是布尔值' } }
        }
        await pool.setPermanentLocked(provider, req.locked)
        // ⚠️ 与 `model.setDisabled` 同理：本次写入会改变**选号结果**
        // （进而改变哪些账号会被使用），故广播一次让界面重新读取状态。
        // 包 try/catch：通知失败不能反噬已经落盘的开关。
        try {
          ctx.emit('llm/adapters-updated')
        } catch (error) {
          ctx.logger?.warn?.(`[channel-pack] 广播 llm/adapters-updated 失败（不影响已保存的开关）: ${String(error)}`)
        }
        return { ok: true, value: lockResponse() }
      }

      /**
       * 领取新手任务 / 一次性奖励（**Loomy** 的新手任务、**raccoon** 的登录奖励，一次性）。
       *
       * ⚠️ 这是**写**操作，且**每号只能领一次** —— 与 `credits.claimAll`
       *（每日签到）语义完全不同，故独立端点。
       */
      // ── 限流标记：重测（发真实请求验证）──
      // 标记只反映"上一次 429 时的快照"，服务端常在重置时间前提前放行。
      // 重测发一次最小对话请求：正常返回才清除标记，仍受限则保留并回报原因。
      // 重测该 provider 下的全部账号。**包含已停用账号**——用户明确要求
      // 停用账号也能重测（停用只影响自动选择，不影响手动排查）。
      // ── 限流标记：测试（**无条件**发一次真实请求）──
      //
      // ⚠️ 与 `account.retest` 的区别是**触发条件**，不是措辞：
      // `retestAccount` 只测那些已经有 `modelRateLimits` 标记的模型，没有标记时
      // 在 `modelIds.length === 0` 处提前返回、一次请求都不发。于是「这个账号
      // 到底还能不能用」在**没有历史 429** 时没有手动探活入口 —— 用户点「重测」
      // 看到瞬间返回，会以为按钮失灵（真实报障：「重测按钮你确认过会发请求吗，
      // 为什么响应这么快？」）。`account.test` 补齐的就是这个缺口。
      //
      // ⚠️ 它**不写任何存储**：不清标记、不写回新的重置时刻。测出「仍受限」只
      // 如实回报给用户看，不落盘 —— 落盘会把「一次手动探活」变成「改变选号
      // 状态」，那是重测的语义。
      case 'account.test': {
        const req = payload as RpcTestAccountRequest
        const accountId = req.accountId
        if (typeof accountId !== 'string' || accountId === '') {
          return { ok: false, error: { code: 'bad-request', message: '缺少 accountId' } }
        }
        const entry = pool.findAccount(accountId)
        if (entry === undefined) {
          return { ok: false, error: { code: 'bad-request', message: `账号 ${accountId} 不存在` } }
        }

        // 模型推断：显式指定 > 已有的限流标记（用户最可能想看的就是它）> 全量目录第一个。
        // ⚠️ 只有前两者都拿不到时才去读目录 —— `fullCatalogIds` 在读不到时返回
        // `{ error }`，若无条件先读它，一个「明明有标记可测」的账号会因为目录服务
        // 暂时不可用而被拒，属于自造的失败。
        //
        // 目录也读不出来时如实报错，**不**猜一个模型名发出去（猜错会得到与账号
        // 无关的 404，把「账号不可用」和「模型名不对」两件事混成一条报错）。
        let modelId = pickTestModel(entry, [], req.modelId)
        if (modelId === '') {
          const catalog = await fullCatalogIds(ctx, modelAdapters, entry.provider)
          if ('error' in catalog) {
            return {
              ok: false,
              error: { code: 'bad-request', message: `无法确定要测试的模型：${catalog.error}` },
            }
          }
          modelId = pickTestModel(entry, catalog.ids, req.modelId)
        }
        if (modelId === '') {
          return {
            ok: false,
            error: { code: 'bad-request', message: `${entry.provider} 没有可测试的模型` },
          }
        }

        const value: RpcTestAccountResponse = await testAccount(pool, accountId, modelId)
        return { ok: true, value }
      }

      // ── 限流标记：重置（不发请求，直接清除）──
      case 'account.reset': {
        const req = payload as RpcResetAccountRequest
        const value = await resetAccount(pool, req.accountId)
        return { ok: true, value }
      }

      // ── 每日签到（积分领取）──
      // 查询某 provider 下全部启用账号的签到状态。
      //
      // 2026-11-06 纵切后：codearts / trae / cline 的「无独立状态端点」与
      // cline / workbuddy / raccoon 的「不支持签到」已在 ChannelAccount 注册表里
      // 按 (provider, method) 分派；未迁移组合仍走下面的原分支。
      //   - MINIMAX：独立签到状态端点，走 collectCreditsStatus 真查；
      //   - CodeBuddy 系（buddy / workbuddy）：productById() 取 BuddyProduct，
      //     走 collectCreditsStatus 的默认实现；
      //   - codearts / trae / cline：无独立状态端点，如实返回 null（不是错误）。
      //
      // ⚠️ bad-request 对「已知但未迁移、也不在 productById 白名单」的 provider
      // 同样生效（历史注释称「只对未知 provider」不实）；前端能力表只让 buddy /
      // minimax 发本 RPC，其余渠道被 client.js 的守卫拦下，但后端分支必须保留。
      case 'credits.status': {
        const req = payload as RpcCreditsStatusRequest
        // 纵切分派：已迁移组合走注册表，未迁移组合落下面的原 if 链。
        // ⚠️ 历史注：balances 里 loomy/qoder/cline/raccoon/zcode 五家原分支已在
        // e3f481c 收口为 collectCreditBalances 版（错误文案与手写循环时代略有
        // 差异，见 t1-B6 的 describeCreditsError 分类）；该组分支对已登记
        // provider 不可达，仅作注册表未命中时的兜底。
        const migratedStatus = accountsRegistry.get(req.provider)?.status
        if (migratedStatus !== undefined) {
          const statusAccounts = await pool.listAccounts(req.provider)
          return toStatusEnvelope(await migratedStatus(
            makeCreditsEnv(req, statusAccounts, codeartsFetcher, signal)))
        }
        if (req.provider === 'codearts') {
          // CodeArts 没有独立的「签到状态」端点：可领状态要经
          // `statistics/plugin`（账户类型）+ `/v1/ops/delivery`（活动列表）
          // 两步才能得到，且语义与 CodeBuddy 的 CheckinStatus 不同构
          //（无 streak_days / daily_credit 等概念）。
          // 故与 LobsterAI 同样如实返回 null，而不是臆造一份状态对象。
          const accounts = await pool.listAccounts(req.provider)
          return {
            ok: true,
            value: {
              accounts: accounts.map((entry) => ({ accountId: entry.id, nickname: entry.nickname, status: null })),
            } satisfies RpcCreditsStatusResponse,
          }
        }
        if (req.provider === TRAE.id) {
          // TRAE 有签到状态端点，但需要发起 Ug 请求获取（见 claim 内部的多步流程）。
          // 与 LobsterAI/CodeArts 一样如实返回 null，由 claimAll 自行处理预检。
          const accounts = await pool.listAccounts(req.provider)
          return {
            ok: true,
            value: {
              accounts: accounts.map((entry) => ({ accountId: entry.id, nickname: entry.nickname, status: null })),
            } satisfies RpcCreditsStatusResponse,
          }
        }
        if (req.provider === CLINE.id) {
          // Cline **没有签到端点**（对整个 sidecar 二进制做字符串扫描，
          // checkin / check-in / daily / campaign 均无任何 Cline 业务端点命中；
          // 见 src/cline-credits.ts 的模块注释）。故如实返回 null，而不是臆造
          // 一份状态对象（workbuddy 的 claim 另走 bad-request 守卫）。
          const accounts = await pool.listAccounts(req.provider)
          return {
            ok: true,
            value: {
              accounts: accounts.map((entry) => ({ accountId: entry.id, nickname: entry.nickname, status: null })),
            } satisfies RpcCreditsStatusResponse,
          }
        }
        if (req.provider === MINIMAX.id) {
          // ⚠️ MiniMax **有**独立的签到状态端点（`/minimax-cloud/api/v1/signin/status`），
          // 与 LobsterAI/TRAE/Cline 那几个「如实返回 null」的 provider 不同 ——
          // 故走共享 helper 真查（`fetchMinimaxSigninStatus` 失败时返回 null，
          // 由 helper 逐账号 try/catch 兜住，单账号失败不中断整体）。
          //
          // ⚠️ **判据是 `is_today && status===3`**（见 `minimaxPanelToCheckinStatus`），
          // 不是「没有 Claimable」。`active` 恒 true（拿到响应即 true）。
          const minimaxStatusAccounts = await pool.listAccounts(req.provider)
          const value = await collectCreditsStatus<MinimaxCredential, undefined>(
            minimaxStatusAccounts, undefined, {
              resolve: (ref) => ctx.credentials.resolve(ref),
              fetchStatus: (credential) => fetchMinimaxSigninStatus(credential),
              warn: (msg) => ctx.logger?.warn?.(msg),
            },
          )
          return { ok: true, value: { accounts: value } satisfies RpcCreditsStatusResponse }
        }
        const product = productById(req.provider)
        if (product === undefined) {
          return { ok: false, error: { code: 'bad-request', message: `unsupported provider: ${req.provider}` } }
        }
        const accounts = await pool.listAccounts(req.provider)
        const results = await collectCreditsStatus(accounts, product, {
          resolve: (ref) => ctx.credentials.resolve(ref),
          warn: (msg) => ctx.logger?.warn?.(msg),
        })
        return { ok: true, value: { accounts: results } satisfies RpcCreditsStatusResponse }
      }

      // 一键领取：逐账号顺序执行（并发易触发风控），单个账号失败不中断整体。
      case 'credits.claimAll': {
        const req = payload as RpcCreditsClaimAllRequest
        const accounts = await pool.listAccounts(req.provider)
        const migratedClaim = accountsRegistry.get(req.provider)?.claim
        if (migratedClaim !== undefined) {
          return await migratedClaim(makeCreditsEnv(req, accounts, codeartsFetcher, signal))
        }
        if (req.provider === AUTOCLAW.id) {
          // AutoClaw 的签到是「完成客户端任务」通用入口的一个 task_id
          // （`autoclaw-task-complete` + `task_id=daily_signin`），走 userapi 域
          // 的官方客户端指纹签名头（见 autoclaw-sms.ts 的
          // `claimAutoclawDailyCheckin`）。上游按天幂等，且**成功判据是
          // body 里的 reward_points/success**，不能只看 HTTP 200。
          const { claimAutoclawDailyCheckin } = await import('./autoclaw-sms.js')
          const { AUTOCLAW: AUTOCLAW_PRODUCT } = await import('./autoclaw-product.js')
          const value = await collectClaimResults<AutoClawCredential, typeof AUTOCLAW_PRODUCT>(accounts, AUTOCLAW_PRODUCT, {
            fetcher: codeartsFetcher,
            resolve: (ref) => ctx.credentials.resolve(ref),
            claim: async (credential) => {
              const outcome = await claimAutoclawDailyCheckin({
                product: AUTOCLAW_PRODUCT,
                fetcher: codeartsFetcher,
                credential,
              })
              // ⚠️ 必须返回 ClaimOutcome（带 kind），不是 {claimed,message}：
              // computeClaimSummary 按 kind 分类，缺 kind 会走 default 计成
              // failed 且 coversToday=0 —— auto-checkin 的 shouldMarkToday
              // 因此永不满足，每次启动都重跑一轮（2026-10-26 实测发现）。
              return outcome.claimed > 0
                ? { kind: 'claimed', credit: outcome.claimed, streakDays: 1, isStreakDay: true, message: outcome.message }
                // ⚠️ 上游「签到成功但没有积分数」返回 success=true 且 reward=0
                // （如当日已通过客户端完成任务），这是**真签到**，必须记成
                // claimed（credit 0），否则会被错判成 failed → 自动签到永远重跑。
                : /签到成功/.test(outcome.message)
                  ? { kind: 'claimed', credit: 0, streakDays: 1, isStreakDay: true, message: outcome.message }
                  : /已签到|已领/.test(outcome.message)
                    ? { kind: 'already-claimed', message: outcome.message }
                    : { kind: 'failed', code: -1, message: outcome.message }
            },
            precheckStatus: false,
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: value satisfies RpcCreditsClaimAllResponse }
        }
        if (req.provider === 'officeace') {
          // OfficeAce 的签到：`POST {gateway}/v1/subscription/bonus/claim`
          // （V11 签名）—— 上游一次调用把当天所有可领奖励（每日签到 +
          // 一次性新人礼）一起发下来，故签到与新手任务是同一个上游动作。
          // 幂等由上游保证（重复领不报错，current_value 不变），
          // 因此没有「已领过」这条分支。积分增量 = 领奖前后 remaining 之差。
          const { claimBonus } = await import('./officeace.js')
          const { OFFICEACE } = await import('./officeace-product.js')
          const value = await collectClaimResults<OfficeAceCredential, typeof OFFICEACE>(accounts, OFFICEACE, {
            fetcher: codeartsFetcher,
            resolve: (ref) => ctx.credentials.resolve(ref),
            claim: async (credential) => {
              const outcome = await claimBonus(codeartsFetcher, OFFICEACE, credential)
              // 同 autoclaw：返回 ClaimOutcome（computeClaimSummary 按 kind 分类）。
              // ⚠️ `gained === undefined` 表示领前/领后余额读数没拿到（上游幂等、
              // 重复领不报错），claimBonus 如实回「已签到」—— 这是**已签过**，
              // 必须记成 already-claimed，而不是 failed（否则自动签到当天不重试、
              // 却又因为 coversToday=0 每次启动都重跑，2026-10-26 实测形态）。
              return outcome.gained === undefined
                ? { kind: 'already-claimed', message: outcome.message }
                : (outcome.gained ?? 0) > 0
                  ? { kind: 'claimed', credit: outcome.gained ?? 0, streakDays: 1, isStreakDay: true, message: outcome.message }
                  : /已领|没有可领/.test(outcome.message)
                    ? { kind: 'already-claimed', message: outcome.message }
                    : { kind: 'failed', code: -1, message: outcome.message }
            },
            precheckStatus: false,
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: value satisfies RpcCreditsClaimAllResponse }
        }
        if (isQoderFamily(req.provider)) {
          const { product } = requireQoderFamily(req.provider)
          // Qoder 的领取流程**自带活动列表查询**（loadCampaigns → 逐个 claim），
          // 故 precheckStatus: false 跳过外部那次检查 —— 否则会重复发一次 GET
          // （与 LobsterAI 传 false 的理由同类）。
          //
          // ⚠️ Qoder 的幂等判据是响应体的 `replayed:true`（重复领取同样返回
          // HTTP 200），已在 claimQoderCampaign 内部处理。
          const value = await collectClaimResults<QoderCredential, undefined>(accounts, undefined, {
            resolve: (ref) => ctx.credentials.resolve(ref),
            claim: (credential) => claimQoderDailyCheckin(credential, product),
            precheckStatus: false,
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: value satisfies RpcCreditsClaimAllResponse }
        }
        if (req.provider === 'codearts') {
          // CodeArts（华为云）走**签名**协议，与两个腾讯系 provider 都不同源：
          // 领取流程自带「账户类型 + 活动列表」预检（见 claimCodeArtsDailyCheckin），
          // 故 precheckStatus: false 跳过外部那次 CodeBuddy 式的状态查询 ——
          // 用 fetchCheckinStatus 打华为端点既发错请求又必然失败。
          const value = await collectClaimResults<CodeArtsCredential, undefined>(accounts, undefined, {
            resolve: (ref) => ctx.credentials.resolve(ref),
            claim: (credential) => claimCodeArtsDailyCheckin(credential, codeartsFetcher),
            precheckStatus: false,
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: value satisfies RpcCreditsClaimAllResponse }
        }
        if (req.provider === TRAE.id) {
          const value = await collectClaimResults<TraeCredential, undefined>(accounts, undefined, {
            resolve: (ref) => ctx.credentials.resolve(ref),
            // ⚠️ **必须开启状态预检**（`precheckStatus` 默认为 true，不要传 false）。
            //
            // TRAE 的 claim 对「今天已签到」是**幂等**的：实测重复领取同样返回
            // `{code:0, message:"success"}`，与真正领取成功**无法区分**。
            // 早期照抄 LobsterAI 传了 `precheckStatus: false`（那是「领取流程内部
            // 已做 slot/context 预检」的理由，TRAE 没有这回事），于是已签到的账号
            // 被报成「领取成功」（用户报障：显示成功但 +0 积分）。
            // 判据只能是 status 端点的 `checked_in`。
            fetchStatus: (credential) =>
              fetchTraeCheckinStatus(credential as TraeCredential, TRAE, fetch),
            claim: (credential, _product, entry) =>
              claimTraeDailyCheckin(
                credential as TraeCredential,
                TRAE,
                fetch,
              ),
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: value satisfies RpcCreditsClaimAllResponse }
        }
        if (req.provider === CLINE.id) {
          // Cline **没有签到端点**（见 src/cline-credits.ts 的模块注释：
          // 对整个 sidecar 做字符串扫描，无任何 checkin/campaign 业务端点）。
          // 客户端按能力矩阵（`credits-capabilities.js` 的
          // `cline: { balance: true, dailyCheckin: false }`）根本不会渲染
          // 「一键领取积分」按钮、也不会发起本调用；这里显式返回可读错误，
          // 而不是落到下面 `productById` 的 `unsupported provider` 泛化文案
          // —— 后者会让排查者以为是「provider 没注册」，而真相是「该产品无此能力」。
          return {
            ok: false,
            error: {
              code: 'bad-request',
              message: 'Cline 不支持每日签到（其后端没有签到接口）',
            },
          }
        }
        if (req.provider === 'workbuddy') {
          // WorkBuddy **国际版没有签到接口**：客户端能力矩阵登记为
          // `workbuddy: { balance: true, dailyCheckin: false }`，故它从不渲染
          // 「一键领取积分」按钮、也从不调用本方法 —— 也就是说这条守卫此前
          // **缺失但没被触发**（真实缺陷，2026-10-02 补）。
          //
          // ⚠️ 为什么必须补：没有它时 `workbuddy` 会落到下面 `productById` 拿到的
          // buddy 产品上，用**国际版**凭据去发国内版的签到请求 —— 必然失败，而且是
          // 一次真实的上游请求。而「每日首次启动自动签到」（`src/auto-checkin.ts`）
          // 正是靠「调用 `claimAll`、按返回的信封判跳过」来决定遍历范围的，它**不维护
          // 第二份能力名单** ⇒ 这里漏一个守卫，它就会真去发一轮必然失败的请求。
          // 两处是同源改动，别只改一半。
          return {
            ok: false,
            error: {
              code: 'bad-request',
              message: 'WorkBuddy 国际版不支持每日签到（其后端没有签到接口）',
            },
          }
        }
        if (req.provider === RACCOON.id) {
          /**
           * 商汤小浣熊的「签到」= **把当天 300 分从「当日 24:00 失效」续成 7 天**。
           *
           * ## 2026-11-19 语义修正（此前这里直接报「不支持每日签到」）
           *
           * 旧结论是「每日 300 由服务端按日自动发放，无端点」—— **发放**确实
           * 无端点，但**续期**有：`GET /office/v3/setting_info` 是客户端打开时
           * 发的请求，服务端借它判定「今天登录过」，从而把当日积分转成 7 天窗口。
           *
           * 用户实证（账单截图）：连续 7 天的 `daily_grant` 全部
           * `有效期至当日 24:00` 并当晚作废，而有一次登录的当天则是
           * `有效期至 11-25 24:00`。所以不做这个动作 = 每天白丢 300 分。
           *
           * ## 返回 `extended` 而不是 `claimed`
           *
           * 余额一分未增，只是寿命变长。映射成 `claimed` 会让面板渲染
           *「+300」绿色徽章，与事实不符；前端为 `extended` 单列一组
           *「积分已延期」。幂等：当天续过之后再调返回 `already-claimed`
           *（判据取账单，见 `claimRaccoonDailyCheckin`）。
           *
           * ## ⚠️ 必须显式 `precheckStatus: false`（2026-11-26 修复）
           *
           * 小浣熊**没有**独立的「今日签到状态」端点，`claimRaccoonDailyCheckin`
           * 自己查账单判幂等（是 7 天窗口还是当日清零态）。不传这个字段时
           * `collectClaimResults` 会走**默认** `fetchStatus` —— 那是 Buddy 系的
           * `fetchCheckinStatus(credential, product, fetcher)`，它会把**小浣熊
           * 凭据**发给 **buddy** 的签到状态端点。此前只因 `product` 是 `undefined`
           * 先在内部抛 TypeError 被吞成 `{ok:false}` 才「碰巧」没把凭据发出去，
           * 纯属巧合，不是设计。
           *
           * 现在两处都补上：这里显式传 `false`；`collectClaimResults` 里对
           * 「没传 false + 走默认 fetchStatus + product 为 undefined」直接抛错，
           * 不再静默降级（参照 autoclaw / officeace 分支的同款传法）。
           */
          const value = await collectClaimResults<RaccoonCredential, undefined>(accounts, undefined, {
            resolve: (ref) => ctx.credentials.resolve(ref),
            // 领取流程自带幂等判断（账单里的 expire_at），外部预检会打错端点。
            precheckStatus: false,
            claim: (credential) => raccoon.claimDailyCheckin(credential),
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: value satisfies RpcCreditsClaimAllResponse }
        }
        if (req.provider === MINIMAX.id) {
          // ⚠️ **必须开启状态预检**（`precheckStatus` 默认为 true，不要传 false）。
          //
          // 理由与 TRAE 那条同型（见上方 TRAE 分支的详细注释）：MiniMax 的
          // `claimMinimaxDailyCheckin` 靠响应体的 `claim_result` 判幂等
          //（`1`=真领取、`2`=已领过），这在 **HTTP 层**是可靠的；但状态预检是
          // 第二道防线 —— 若某天服务端对已领账号也回 `claim_result: 1`，
          // 预检能靠 `todayCheckedIn` 先挡住，避免把「今天已领」报成「+积分」。
          // 反之传 false 会让已签到账号走到 claim 请求（多发一次 POST）。
          const value = await collectClaimResults<MinimaxCredential, undefined>(accounts, undefined, {
            resolve: (ref) => ctx.credentials.resolve(ref),
            fetchStatus: (credential) => fetchMinimaxSigninStatus(credential),
            claim: (credential) => claimMinimaxDailyCheckin(credential),
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: value satisfies RpcCreditsClaimAllResponse }
        }
        if (req.provider === ZCODE.id) {
          /**
           * ZCode 的「一键领取」= 补激活上报 → preview → 逐个 claim。
           *
           * ⚠ **每个 plan 都要重新产一个 captcha**（captcha 一次性，
           * 复用会得 `3007`，这条路径每个 plan 都现产新的）—— 故不能复用 `collectClaimResults`
           * 那套「一个凭据一次 claim」的形状（它假设 `claim()` 内部
           * 自己处理幂等），这里自己遍历账号与 plan。
           *
           * ⚠ ZCode **没有**独立的「今日是否已领」端点，故不调
           * `precheckStatus`（`claimDailyWith` **自带**激活上报与
           * preview 查询，重复调用只会多发一次无谓请求）。
           */
          const results: RpcCreditsClaimAllResponse['results'] = []
          const outcomes: ClaimOutcome[] = []
          for (const account of accounts) {
            // ⚠ resolve 必须在 try 内（2026-11-06 审计 H1）：credentialRef 的
            // 正则校验/存储异常会抛错，裸抛会把整轮一键领取炸成 handler-failed。
            let resolved: { value: string } | undefined
            try {
              resolved = await ctx.credentials.resolve(credentialRef(account.credentialRef))
            } catch {
              resolved = undefined
            }
            let accountOutcomes: ClaimOutcome[]
            if (!resolved) {
              accountOutcomes = [{ kind: 'failed', code: -1, message: '凭据未配置' }]
            } else {
              let credential: ZcodeCredential | undefined
              try {
                credential = JSON.parse(resolved.value) as ZcodeCredential
              } catch {
                credential = undefined
              }
              if (credential === undefined) {
                accountOutcomes = [{ kind: 'failed', code: -1, message: '凭据解析失败' }]
              } else {
                /**
                 * captcha 回调：每次都现产一个新 param。
                 * 缺浏览器时抛错由 `claimDailyFor` 内部转成可读的
                 * failed outcome（不让整个端点失败）。
                 *
                 * ⚠⚠ **必须原样把 `config` 透传给 `mintCaptcha`**（真实缺陷，
                 * Gitee issue IKJNPS）。region 与 param 必须是**同一份配置**签出来的：
                 * 阿里云验签成对校验二者，不一致即 `400 / 3007`。此前这里**自己**去
                 * 拉一份 captcha 配置（拿到的是服务端真实 region，如 `sgp`），
                 * 而 `claimDailyFor` 的 region 走兜底常量 `cn` ⇒ 非 cn 区账号
                 * 「一键领取」100% 失败（用户报障：15/15 全部 captcha 校验失败）。
                 * 现在配置由 `claimDailyWith` 解析一次并传进来，两边天然同源。
                 */
                accountOutcomes = await zcode.claimDailyFor(credential, async (config) => {
                  return await zcode.mintCaptcha(config)
                })
              }
            }
            // ⚠ 一个账号可能有多条 outcome（多个 plan）——
            // `RpcCreditsClaimAccountResult` 只装一条，故逐条展开。
            for (const outcome of accountOutcomes) {
              results.push({ accountId: account.id, nickname: account.nickname, outcome })
              outcomes.push(outcome)
            }
          }
          return {
            ok: true,
            value: { results, summary: computeClaimSummary(outcomes) } satisfies RpcCreditsClaimAllResponse,
          }
        }
        const product = productById(req.provider)
        if (product === undefined) {
          return { ok: false, error: { code: 'bad-request', message: `unsupported provider: ${req.provider}` } }
        }
        const value = await collectClaimResults(accounts, product, {
          resolve: (ref) => ctx.credentials.resolve(ref),
          warn: (msg) => ctx.logger?.warn?.(msg),
        })
        return { ok: true, value: value satisfies RpcCreditsClaimAllResponse }
      }

      // 积分余额（Credits Balance）：逐账号顺序查询。
      //
      // 独立于 account.list 的原因：余额要为每个账号发一次网络请求，而
      // account.list 是打开面板就会调的轻量操作。混在一起会让账号列表被
      // 网络耗时拖慢，且一次查询失败会让整份列表都取不到。
      case 'credits.balances': {
        const req = payload as RpcCreditsBalancesRequest
        const accounts = await pool.listAccounts(req.provider)
        const migratedBalances = accountsRegistry.get(req.provider)?.balances
        if (migratedBalances !== undefined) {
          return await migratedBalances(makeCreditsEnv(req, accounts, codeartsFetcher, signal))
        }
        if (req.provider === 'codearts') {
          // 余额来自 `statistics/plugin`（与账户类型检测同一个响应），
          // 故用带原因的钩子：非积分账户要显示「Token 计费账户」而不是
          // 误导性的「余额查询失败」。
          const values = await collectCreditBalances<CodeArtsCredential, undefined>(accounts, undefined, {
            resolve: (ref) => ctx.credentials.resolve(ref),
            fetchBalanceDetailed: async (credential) => {
              // 用带原因的版本：`fetchCodeArtsAccountInfo` 只回 null，会把
              // 「AK 限流」「签名失败」「凭据过期」压成同一句笼统文案，
              // 用户与排查者都拿不到线索（本端点就因此把一次 401 显示成了
              // 无信息量的「账户信息查询失败」）。
              const result = await fetchCodeArtsAccountInfoDetailed(credential, codeartsFetcher)
              if (!result.ok) return { balance: null, error: `账户信息查询失败：${result.message}` }
              const info = result.info
              if (!info.isCreditPackage) {
                return {
                  balance: null,
                  error: info.isTokenPackage
                    ? 'Token 计费账户，无积分余额'
                    : '非积分计费账户，无积分余额',
                }
              }
              // 积分账户但没有 credit metric：如实报「无积分数据」，
              // 不显示成 0 —— 0 会让用户以为自己把积分用光了。
              if (info.credit === undefined) return { balance: null, error: '未返回积分数据' }
              return { balance: info.credit }
            },
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: { accounts: values } satisfies RpcCreditsBalancesResponse }
        }
        if (isQoderFamily(req.provider)) {
          const { product } = requireQoderFamily(req.provider)
          // 余额来自 `GET {product.openApiBase}/sash/api/v2/me/usage`（实测只需
          // Bearer + Cosy-ClientType，**不需要**模型列表那样的 WASM 签名）。
          // 2026-11-06「学 magpie 架构」：逐账号编排交给 collectCreditBalances，
          // 渠道只提供 fetchBalance 实现（product 由本分支闭包传入）。
          const values = await collectCreditBalances<QoderCredential, typeof product>(accounts, product, {
            resolve: (ref) => ctx.credentials.resolve(ref),
            fetchBalance: (credential, p) => fetchQoderCreditBalance(credential, p),
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: { accounts: values } satisfies RpcCreditsBalancesResponse }
        }
        if (req.provider === OPENCODE.id) {
          // ⚠️⚠️ **这里不查远端余额**（设计决定，2026-10-02，与用户确认走「限额状态」路 A）。
          //
          // ## 为什么
          //
          // OpenCode Zen **没有公开的余额查询端点**：实测 `/zen/v1/` 下的
          // `balance` / `credits` / `usage` / `billing` / `quota` / `limits` /
          // `subscription` / `workspace` 等 15 个候选路径**全部 404**
          // （返回官网页面 HTML，不是 API 的 JSON 404）。
          // 它确实有额度概念（余额耗尽回 `402 Insufficient account funds`），
          // 但那个数字只在控制台网页里看，没有 API 可查。
          //
          // ⇒ 徽标展示**我们真正测得到的东西**：每个通道（账号槽 / 匿名通道）
          // 当前是否可用、是否处于限额冷却。数据全部来自**本地状态**
          // （账号池的 `modelRateLimits` 与 `enabled`），**零网络请求**。
          //
          // ## 语义映射（不伪装成「余额」）
          //
          // `CreditBalance.total` 在此表示「**当前可用通道数**」，单位固定
          // 「通道」；限额中的通道数放进 `expiredTotal`，面板据此显示
          // 「另有 N 限额中」——与其它 provider 的「已失效资源包」口径一致，
          // 徽标的 UI 逻辑不用改。
          const values = accounts.map((account) => {
            const now = Date.now()
            const limits = Object.entries(account.modelRateLimits ?? {})
            const limitedUntil = limits.reduce((max, [, resetAt]) => Math.max(max, Number(resetAt) || 0), 0)
            // 只数**尚未到期**的限额（已过期的交给 sweepExpiredRateLimits 清理）。
            const limitedModels = limits.filter(([, resetAt]) => Number(resetAt) > now).length
            const available = account.enabled && limitedUntil <= now ? 1 : 0
            // ⚠️ `CreditPackage` 的必填字段对 opencode 大多**无意义**
            // （remaining/used/cycle* 都是「资源包计费周期」的概念，
            // 而我们表达的是「通道是否可用」）。按类型要求填中性值，
            // 徽标 UI 实际只读 `unit` / `total` / `active`（见 badge-model.js
            // 的 creditGroupsOf），故这些字段不会出现在展示里。
            const balance: CreditBalance = {
              total: available,
              packages: [{
                name: limitedModels > 0 ? `${limitedModels} 个模型限额中` : '可用通道',
                unit: '通道',
                remaining: available,
                total: available,
                used: 0,
                active: true,
                cycleStartTime: '',
                cycleEndTime: '',
                expiredTime: '',
              }],
              expiredTotal: account.enabled && limitedUntil > now ? 1 : 0,
            }
            return {
              accountId: account.id,
              nickname: account.nickname,
              balance,
              ...(!account.enabled
                ? { error: '已停用' }
                : limitedUntil > now
                  ? { error: `限额中，${new Date(limitedUntil).toLocaleString('zh-CN')} 恢复` }
                  : {}),
            }
          })
          return { ok: true, value: { accounts: values } satisfies RpcCreditsBalancesResponse }
        }
        if (req.provider === TRAE.id) {
          const values = await collectCreditBalances(accounts, TRAE, {
            resolve: (ref) => ctx.credentials.resolve(ref),
            fetchBalance: (credential, product) => fetchTraeCreditBalance(credential as TraeCredential, product),
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          // ⚠️ TRAE 也回传窗口天数：它的资源包现在带 `deductionEndTime`
          // （条目级 `expire_time`，秒→毫秒），面板要按「长期 / 临时」分桶显示。
          // 没有窗口天数前端会拒绝渲染分类行（见 credit-expiry.js 的
          // normalizeWindowDays —— 非 buddy provider 不带该字段被视为
          // "没有作废维度"，这是防止凭空渲染假分类行的门禁）。
          // 窗口语义与 buddy 系一致：距到期不足 windowDays 的算「临时」。
          return {
            ok: true,
            value: {
              accounts: values,
              windowDays: buddyExpiringWindowDays(),
            } satisfies RpcCreditsBalancesResponse,
          }
        }
        if (req.provider === MINIMAX.id) {
          // 余额来自 `GET /minimax-cloud/api/v1/credit/details`。
          //
          // ⚠️ **该端点是平铺响应**（`total_count` 与 `base_resp` 同级、**没有
          // `data` 键**）—— 与签到端点不同。`fetchMinimaxCreditBalance` 内部已
          // 用 `unwrapEnvelopeData` 兼容两种形状。
          // ⚠️ 查不到时（null）由 helper 统一补「余额查询失败」文案，卡片显示
          // 原因而非 0 —— 这与「余额为 0」是**两回事**，不能混为一谈
          //（本机实测 `total_count: 0` 且 `details` 缺失正是「真的为 0」）。
          const values = await collectCreditBalances<MinimaxCredential, undefined>(accounts, undefined, {
            resolve: (ref) => ctx.credentials.resolve(ref),
            fetchBalance: (credential) => fetchMinimaxCreditBalance(credential),
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: { accounts: values } satisfies RpcCreditsBalancesResponse }
        }
        if (req.provider === COMMANDCODE.id) {
          // Command Code：额度由 `readCredits` 读取（与 commandcode-service 共用实现，
          // 含「耗尽」判定；读不到数值时返回 null，不编 0）。
          const values = await collectCreditBalances<CommandCodeCredential, typeof COMMANDCODE>(accounts, COMMANDCODE, {
            fetcher: codeartsFetcher,
            resolve: (ref) => ctx.credentials.resolve(ref),
            fetchBalance: async (credential) => {
              const snapshot = await readCredits(codeartsFetcher, COMMANDCODE, credential)
              if (snapshot === undefined || snapshot.balance === undefined) return null
              return { total: snapshot.balance, packages: [], expiredTotal: 0 }
            },
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: { accounts: values } satisfies RpcCreditsBalancesResponse }
        }
        if (req.provider === AUTOCLAW.id) {
          // AutoClaw 是**积分制**：`GET {userapi}/agent-assetmgr/api/v2/wallets`
          // （v1 降级）。⚠️ 这个域认标准 `Authorization`，用对话链的
          // `X-Authorization` 会回 `code 410000 用户未登录` —— 实测踩过。
          const { fetchAutoClawWallets } = await import('./autoclaw-sms.js')
          const { AUTOCLAW: AUTOCLAW_PRODUCT } = await import('./autoclaw-product.js')
          const values = await collectCreditBalances<AutoClawCredential, typeof AUTOCLAW_PRODUCT>(accounts, AUTOCLAW_PRODUCT, {
            fetcher: codeartsFetcher,
            resolve: (ref) => ctx.credentials.resolve(ref),
            fetchBalanceDetailed: async (credential) => {
              const wallets = await fetchAutoClawWallets({
                product: AUTOCLAW_PRODUCT,
                fetcher: codeartsFetcher,
                credential,
              })
              if (wallets === undefined) return { balance: null, error: '未返回积分数据' }
              const total = wallets.reduce((sum, w) => sum + w.balance, 0)
              return {
                balance: {
                  total,
                  packages: wallets.map((w) => ({
                    name: w.displayName,
                    unit: 'credits',
                    remaining: w.balance,
                    total: w.balance,
                    used: 0,
                    active: true,
                    cycleStartTime: '',
                    cycleEndTime: '',
                    expiredTime: '',
                  })),
                  expiredTotal: 0,
                },
              }
            },
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: { accounts: values } satisfies RpcCreditsBalancesResponse }
        }
        if (req.provider === 'officeace') {
          // OfficeAce 果办是**积分制**：`GET {gateway}/v1/subscription`
          // （V11-HMAC-SHA256 签名 + `x-subscription-type: v2`，网关取凭据的
          // `model_info.model_api_url_base`）。实测（2026-10-24，真实账号 HTTP 200）：
          // `skus[].quotas[]` 里 `officeace_points`（500 总额 / 已用 current_value）
          // 与 `online_search_count`；`bonus_skus[]` 是奖励积分（新用户 4000 /
          // 每日签到 100，带过期时间）。剩余 = sku_value - current_value
          //（officeace2api `quota.mjs` 的 summarizeSubscription 同款口径）。
          const { fetchSubscriptionSnapshot } = await import('./officeace.js')
          const { OFFICEACE } = await import('./officeace-product.js')
          const values = await collectCreditBalances<OfficeAceCredential, typeof OFFICEACE>(accounts, OFFICEACE, {
            fetcher: codeartsFetcher,
            resolve: (ref) => ctx.credentials.resolve(ref),
            fetchBalance: async (credential) => {
              const snapshot = await fetchSubscriptionSnapshot(codeartsFetcher, OFFICEACE, credential)
              return {
                // total 口径与面板其它渠道一致：可用剩余（套餐 + 未过期奖励）。
                total: snapshot.remaining,
                packages: snapshot.packages.map((pkg) => ({
                  name: pkg.name,
                  unit: 'credits',
                  remaining: pkg.remaining,
                  total: pkg.total,
                  used: pkg.used,
                  active: true,
                  cycleStartTime: '',
                  cycleEndTime: pkg.expiresAt === 0 ? '' : new Date(pkg.expiresAt).toISOString(),
                  expiredTime: '',
                })),
                expiredTotal: 0,
              }
            },
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: { accounts: values } satisfies RpcCreditsBalancesResponse }
        }
        if (req.provider === ANTIGRAVITY.id) {
          // 余额 = **配额窗口**（不是充值积分）：`POST
          // /v1internal:retrieveUserQuotaSummary` 两个桶（`antigravity-5h` /
          // `antigravity-weekly`）的剩余比例。
          //
          // ⚠️ 用 `fetchBalanceDetailed`（而非 `fetchBalance`）：Gemini 的
          // 「未授权」与「查询失败」是**两回事** —— 前者要显示「尚未授权 Google
          // 账号」、后者要显示具体原因（网络/HTTP/响应形状）。
          // `collectCreditBalances` 会把 `{balance: null, error}` 原样透传给
          // 卡片（helper 只在 `error` 缺失时才补「余额查询失败」），故这里
          // **不需要**像 CLINE 分支那样手写 for 循环。
          //
          // ⚠️ 第二实参传 `ANTIGRAVITY` 而不是 minimax 那样的 `undefined`：
          // `fetchGeminiCreditBalance` 的第二形参就是 product（端点/超时来自
          // 产品配置）。
          //
          // ⚠️ 账号规格（Pro / Free / Ultra）搭这趟车回来：`loadCodeAssist` 与
          // 配额是同一函数里**并行**发的两个端点，档位挂在 `result.tier` 上。
          // 这里把它翻译成面板要的 `extra.accountTier` —— `label` 是短标签
          // （面板只放得下一个词），`title` 是上游原文（hover 才看得到）。
          // 档位取不到时 `extra` 缺席，面板不渲染那一行（**不是错误**）。
          const values = await collectCreditBalances<AntigravityCredential, typeof ANTIGRAVITY>(accounts, ANTIGRAVITY, {
            resolve: (ref) => ctx.credentials.resolve(ref),
            fetchBalanceDetailed: async (credential) => {
              const { balance, error, tier } = await fetchGeminiCreditBalance(credential, ANTIGRAVITY, { force: req.force === true })
              const extra: RpcCreditsBalanceExtra | undefined = tier === undefined
                ? undefined
                : { accountTier: { label: tier.label, title: `${tier.name}（${tier.id}）` } }
              return {
                balance,
                ...error === undefined ? {} : { error },
                ...extra === undefined ? {} : { extra },
              }
            },
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: { accounts: values } satisfies RpcCreditsBalancesResponse }
        }
        if (req.provider === CLINE.id) {
          // 余额来自 `GET /api/v1/users/{accountId}/balance`（实测
          // `{data:{userId, balance}, success:true}`）。
          // ⚠️ 账号 id 必须用凭据里的 `account_id`（`usr-…`），**不是** JWT 的
          // `sub`（`user_…`）—— 传后者实测返回 `400 Invalid request format`。
          // 2026-11-06「学 magpie 架构」：用 fetchBalanceDetailed 保留渠道自带的
          // 具体原因（含 HTTP 状态码与错误体摘要），编排交给通用 helper。
          const values = await collectCreditBalances<ClineCredential, typeof CLINE>(accounts, CLINE, {
            resolve: (ref) => ctx.credentials.resolve(ref),
            fetchBalanceDetailed: async (credential, product) => {
              const result = await fetchClineCreditBalance(credential, product)
              return result.balance === null
                ? { balance: null, error: result.error ?? '积分查询失败（凭据失效或响应异常）' }
                : { balance: result.balance }
            },
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: { accounts: values } satisfies RpcCreditsBalancesResponse }
        }

        if (req.provider === LOOMY.id) {
          // 2026-11-06「学 magpie 架构」试点：渠道只提供 fetchBalance 实现，
          // 逐账号编排（顺序执行 / 单账号失败不中断 / 凭据解析在 try 内）
          // 统一交给 collectCreditBalances —— 与其余 8 家同构，手写循环删除。
          // 余额来自 `GET /points/records`（**只读**，无副作用）；刻意不用
          // `first-login`：那是**写**端点，高频面板路径会意外触发签到。
          const values = await collectCreditBalances<LoomyCredential, typeof LOOMY>(accounts, LOOMY, {
            resolve: (ref) => ctx.credentials.resolve(ref),
            fetchBalance: (credential) => loomy.fetchCreditBalance(credential),
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: { accounts: values } satisfies RpcCreditsBalancesResponse }
        }
        if (req.provider === RACCOON.id) {
          // 余额来自 `GET /points/v1/balance`（**只读**，无副作用）。
          // 2026-11-06「学 magpie 架构」：编排交给 collectCreditBalances。
          const values = await collectCreditBalances<RaccoonCredential, undefined>(accounts, undefined, {
            resolve: (ref) => ctx.credentials.resolve(ref),
            fetchBalance: (credential) => raccoon.fetchCreditBalance(credential),
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: { accounts: values } satisfies RpcCreditsBalancesResponse }
        }
        if (req.provider === ZCODE.id) {
          /**
           * 2026-11-06「学 magpie 架构」：逐账号编排交给 collectCreditBalances，
           * 渠道独有的业务判定全部收进 fetchBalanceDetailed 一个钩子里：
           * - 网络异常真抛（fetchWithTimeout）→ 转成带原因的 error 行，单账号
           *   抖动不炸整轮（原手写循环里的 try/catch 语义完整保留）；
           * - enterprise=true → 「企业版不下发额度数字」；
           * - 正常 → buildZcodeBalance 逐桶映射（多桶不丢）。
           * 余额来自 `GET /zcode-plan/billing/balance`（**只读**，无副作用），
           * 单位是 token 而面板语义是积分：如实回数值，`balance: null` 表示查不到。
           */
          const values = await collectCreditBalances<ZcodeCredential, undefined>(accounts, undefined, {
            resolve: (ref) => ctx.credentials.resolve(ref),
            fetchBalanceDetailed: async (credential) => {
              let result: Awaited<ReturnType<typeof zcode.fetchBalanceFor>>
              try {
                result = await zcode.fetchBalanceFor(credential)
              } catch (error) {
                return { balance: null, error: `额度查询失败：${error instanceof Error ? error.message : String(error)}` }
              }
              if (result === undefined) {
                return { balance: null, error: '额度查询失败（凭据失效或网络异常）' }
              }
              if (result.enterprise === true) {
                return { balance: null, error: '企业版账号不下发额度数字，请在 ZCode 内查看' }
              }
              return { balance: buildZcodeBalance(result) }
            },
            warn: (msg) => ctx.logger?.warn?.(msg),
          })
          return { ok: true, value: { accounts: values } satisfies RpcCreditsBalancesResponse }
        }
        const product = productById(req.provider)
        if (product === undefined) {
          return { ok: false, error: { code: 'bad-request', message: `unsupported provider: ${req.provider}` } }
        }
        const values = await collectCreditBalances(accounts, product, {
          resolve: (ref) => ctx.credentials.resolve(ref),
          warn: (msg) => ctx.logger?.warn?.(msg),
        })
        // ⚠️ 只有 buddy 系会走到这里（`productById` 只认 CodeBuddy / WorkBuddy），
        // 而它们正是唯一需要「窗口天数」的 provider：面板要把资源包分成
        // 临时 / 永久两桶显示，窗口必须**由后端给出**（可被
        // DSH_BUDDY_EXPIRING_WINDOW_DAYS 覆盖），前端写死就会与选号判据分叉。
        return {
          ok: true,
          value: {
            accounts: values,
            windowDays: buddyExpiringWindowDays(),
          } satisfies RpcCreditsBalancesResponse,
        }
      }

      // ── Cline「订阅额度」：官方额度窗口 + 请求记录 ──
      //
      // 参考实现：`github.com/codeOct/dsh-cline-pass` 的额度管理与请求记录部分。
      // 两者都用 Cline 网关自己的端点（不是本地记账），故与「余额」是三份
      // 互不相同的读数：余额答「还剩多少」，额度答「各时间窗用掉百分之几」，
      // 请求记录答「每一笔花了多少」。
      //
      // ⚠️ **两个端点都只认 Cline**（额度端点路径里的 `users/me` 与请求记录的
      // `usages` 都是 Cline 网关的形状）。别的 provider 一律 `bad-request` ——
      // 这正是「不要在 UI 上吞掉错误，而是不发起这个请求」那条既有约定的
      // 服务端一半（客户端另由 `supportsSubscriptionQuota` 门控）。
      case 'cline.quota': {
        const req = payload as RpcClineQuotaRequest
        if (typeof req.provider !== 'string' || req.provider !== CLINE.id) {
          return { ok: false, error: { code: 'bad-request', message: `unsupported provider: ${String(req.provider)}` } }
        }
        const accounts = await pool.listAccounts(req.provider)
        const values: RpcClineQuotaResponse['accounts'] = []
        for (const account of accounts) {
          const resolved = await ctx.credentials.resolve(credentialRef(account.credentialRef))
          if (!resolved) {
            values.push({
              accountId: account.id, nickname: account.nickname,
              ok: false, windows: [], error: '凭据未配置',
            })
            continue
          }
          let credential: ClineCredential
          try {
            credential = JSON.parse(resolved.value) as ClineCredential
          } catch {
            values.push({
              accountId: account.id, nickname: account.nickname,
              ok: false, windows: [], error: '凭据解析失败',
            })
            continue
          }
          const result = await fetchClineUsageLimits(credential, CLINE)
          values.push({
            accountId: account.id,
            nickname: account.nickname,
            ok: result.ok,
            windows: result.windows,
            // ⚠️ 失败时带上**具体原因**（含 HTTP 状态与网关文案），
            // 而不是笼统一句「查询失败」—— 面板要显示原因而非 0%。
            ...result.error === undefined ? {} : { error: result.error },
          })
        }
        return { ok: true, value: { accounts: values } satisfies RpcClineQuotaResponse }
      }

      // ── 模型列表可见性（黑名单开关）──
      //
      // 列表来自 `ctx.llm.listModels()`——**适配器播报的权威目录**，正是
      // 对话框模型选择器读的同一份数据（会话控制器的 buildModelCatalog）。
      // 这样设置页展示的模型集合与实际可选集合永远一致，不会出现
      // 「设置在某个模型上，选择器里却找不到它」。
      case 'model.list': {
        const req = payload as RpcModelListRequest
        const llm = llmServiceOf(ctx)
        if (llm === undefined) {
          return { ok: false, error: { code: 'bad-request', message: 'llm 服务不可用' } }
        }
        let models: Array<{ id: string; name: string }>
        try {
          models = await llm.listModels(req.provider)
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error)
          return { ok: false, error: { code: 'bad-request', message: `读取模型列表失败：${reason}` } }
        }
        // 黑名单直接读账号池的进程内副本：开关写入后无需重建适配器，
        // 下一次 listModels 就会应用新的过滤结果。
        const disabledMap = pool.listDisabledModels(req.provider)
        // ⚠️ `llm.listModels()` 返回的目录**已被适配器过滤掉黑名单**：所有适配器
        // 的 listModels 内部都会实时 `filter(m => !disabledModelsFor(provider).has(m.id))`。
        // 若直接对这个结果回填 disabled，就形成闭环矛盾——`disabledMap` 里的键恰好是
        // `models` 中已被移除的那些元素，`.map()` 永远匹配不到它们，被关闭的
        // 模型连同它的开关一起从设置页消失，用户**再也无法重新打开**（只能手工
        // 编辑 settings.yaml）。这正是「关掉后彻底找不到该模型」的根因。
        //
        // 因此设置页的目录必须以**未过滤**的全量为准：
        // - 优先用适配器提供的 `listAllModels()`（不套黑名单，且带**最终展示名**，
        //   含倍率与同名消歧）；
        // - 它不存在时（外部/旧适配器）退化为「listModels 结果 + 黑名单补回裸 id」，
        //   此时关闭项只能显示 id（历史行为）。
        //
        // ⚠️ 展示名必须来自**不套黑名单**的全量目录而非裸 id：用户报障
        // 「关闭的就没有显示倍率，关闭的应该也显示倍率」—— 根因正是补回时只有
        // id 可用。适配器实例由 `registerChannelPackRpc` 的 `modelAdapters` 传入
        // （DSH 的 `ctx.llm` 只保证 `listModels`，不透传自定义方法）。
        // 对话框模型选择器读的仍是过滤后的 `listModels`，可见性行为完全不变。
        const catalogSource = ownEntry(modelAdapters, String(req.provider ?? ''))
        const all = catalogSource?.listAllModels()
        /**
         * 补回条目时的展示名：**先问适配器**（`displayNameFor` 能给出本地化名 +
         * 倍率），拿不到才退回裸 id。
         *
         * ⚠️ 这一行是「模型列表出现 qmodel 等字段」的修复点（2026-10-26 用户报障，
         * 国内版 qoder 与国际版同时出现）：用户把某渠道模型**全部关闭**后，
         * 被关闭的 id 已不在远端目录里（上游下架了 `performance`/`qmodel`/
         * `qmodel_latest` 等旧条目），补回分支原先写死 `name: id`，于是界面上
         * 直接显示内部编码。兜底表对这些旧 id 仍有本地化名，故问它即可。
         */
        const nameOf = (id: string): string => catalogSource?.displayNameFor?.(id) ?? id
        /**
         * ⚠️ **幽灵 id 不得补回**（2026-11-01 用户报障：MiniMax 面板出现
         * `MiniMax-M2.7-highspeed`，远端早已下架）：黑名单里的 id 若**同时**
         * 不在「全量目录」与「dead 表」里，说明它只是历史遗留的黑名单键 ——
         * 上游下架后目录快照换了、dead 表也没它（dead 表记录的是「插件曾见过
         * 后来失效的」，而黑名单键可以在目录更新前就存在）。把它补进目录会让
         * 面板出现一条点进去推理必 404 的可选模型。
         *
         * 判据用「dead 表认识它」：认识 → 补回（有恢复路径，客户端灰显 +
         * `model.clearDead`）；只有黑名单认识 → 丢弃（键留着无害）。
         */
        const deadIds = deadModelIdsFor(req.provider)
        let catalog: Array<{ id: string; name: string; isFree?: boolean }>
        if (all !== undefined) {
          catalog = [...all]
          // 黑名单命中且缺失者：dead 表认识才补（见上方幽灵 id 说明）。
          const known = new Set(catalog.map((model) => model.id))
          for (const id of Object.keys(disabledMap)) {
            if (disabledMap[id] === true && !known.has(id) && deadIds.has(id)) {
              catalog.push({ id, name: nameOf(id) })
            }
          }
        } else {
          const listedIds = new Set(models.map((model) => model.id))
          const filteredOut = Object.keys(disabledMap)
            .filter((id) => disabledMap[id] === true && !listedIds.has(id))
          catalog = [
            ...models.map((model) => ({ id: model.id, name: model.name })),
            // 这些模型已被适配器过滤掉，拿不到原始 name，尽力用适配器的友好名补齐。
            ...filteredOut.map((id) => ({ id, name: nameOf(id) })),
          ]
        }
        // ⚠️⚠️ 「已失效模型」必须**显式列出且可恢复**（2026-10-06 复审 !66 实测）。
        //
        // 背景：`withDeadModelPruning` 会把已失效模型从 `listModels` / `listAllModels`
        // 两侧剔除，于是它既不在 `all` 里、也不在 `disabledMap` 里 —— 上面的两条
        // 补回路径都救不回它。结果是**模型从设置页彻底消失，连开关都摸不着**，
        // 用户永远无法自行恢复（这正是本段注释在 `:3370-3375` 列为必须避免的根因：
        // 「用户再也无法重新打开」）。
        //
        // ⇒ 这里把 dead 表里的 id 补回目录，并带上 `dead: true` 让客户端灰显 +
        // 提供「重新显示」入口（`model.clearDead`）。**方向必须与黑名单相反**：
        // 失效模型**永远**列出（哪怕被用户关着），否则用户没有恢复路径。
        // （deadIds 已在上方幽灵 id 过滤处取过，直接复用。）
        if (deadIds.size > 0) {
          const known = new Set(catalog.map((model) => model.id))
          for (const id of deadIds) {
            if (!known.has(id)) catalog.push({ id, name: nameOf(id) })
          }
        }
        const value: RpcModelListResponse = {
          models: catalog.map((model) => ({
            id: model.id,
            name: model.name,
            disabled: disabledMap[model.id] === true,
            // ⚠️ **照实透传**：缺失即 false，**不推导**（黑名单命中也算用户主动关的，
            // 不是失效）。客户端据它灰显并显示「重新显示」按钮。
            dead: deadIds.has(model.id),
            // ⚠️ 免费标记**照原样透传，缺失就不写**（不编造 `false`）：Channel Pack 的
            // 模型列表按「计费/来源」分组，把「适配器没报」当成「按量计费」是
            // 保守归组，但字段本身仍保持「未知」语义（与全仓约定一致）。
            ...model.isFree === undefined ? {} : { isFree: model.isFree },
            // 余量标签（用户 2026-10-27 要求用绿色标签显示各模型剩余额度）。
            // 同样**缺失不写**：不按模型分账的渠道不该有这项。
            // 额度状态：结构化透传，文案由前端 i18n 渲染。
            ...(() => {
              const quota = catalogSource?.quotaFor?.(model.id)
              return quota === undefined ? {} : { quota }
            })(),
          })),
        }
        return { ok: true, value }
      }

      /**
       * **强制重新拉取远端模型目录**（Channel Pack 模型列表里的「重新获取模型」）。
       *
       * 用户 2026-10-26 的要求：模型列表 / 倍率 / 思考档位都应以**远端**为准，
       * 而不是本地兜底表；定时刷新之外还要有一个「现在就要」的入口。
       *
       * 语义：
       * - 拉成功 → `refreshed: true`，并广播目录变更让界面立即重取；
       * - 拉失败 / 该渠道没有远端目录 → `refreshed: false`，**保留原有列表**
       *   （与定时刷新同一失败策略：网络抖一下不该让模型全没了）。
       */
      case 'model.refresh': {
        const req = payload as { provider?: unknown }
        if (typeof req.provider !== 'string' || req.provider.length === 0) {
          return { ok: false, error: { code: 'bad-request', message: 'provider 必填' } }
        }
        const source = ownEntry(modelAdapters, String(req.provider ?? ''))
        if (source?.refreshCatalog === undefined) {
          return {
            ok: false,
            error: {
              code: 'bad-request',
              message: `渠道 ${req.provider} 暂不支持从远端获取模型列表`,
            },
          }
        }
        let refreshed = false
        try {
          refreshed = await source.refreshCatalog()
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error)
          return { ok: false, error: { code: 'bad-request', message: `获取模型列表失败：${reason}` } }
        }
        if (refreshed) broadcastCatalogChanged(ctx)
        ctx.logger.info(
          `[channel-pack] 重新获取模型目录：${req.provider} ${refreshed ? '成功' : '未获得新数据（保留原列表）'}`,
        )
        return { ok: true, value: { provider: req.provider, refreshed } }
      }

      // 打开/关闭某个模型。写入后**不重建适配器**：适配器的 listModels 每次
      // 都直接读账号池的黑名单，因此下一次调用即返回新目录。
      //
      // ⚠️ 但「适配器立刻返回新目录」**不等于**「界面立刻更新」—— 客户端把
      // `modelCatalog` 的响应缓存在带 `status === 'ready'` 短路的 store 里，
      // 只在转发事件上失效（详见下方 emit 的注释）。不广播就等于开关只写进了
      // 磁盘、界面一直显示旧目录。
      case 'model.setDisabled': {
        const req = payload as RpcModelSetDisabledRequest
        if (typeof req.provider !== 'string' || typeof req.modelId !== 'string' || req.modelId.length === 0) {
          return { ok: false, error: { code: 'bad-request', message: 'provider 与 modelId 必填' } }
        }
        await pool.setModelDisabled(req.provider, req.modelId, req.disabled === true)
        ctx.logger.info(
          `[channel-pack] ${req.disabled === true ? '关闭' : '打开'}模型 ${req.provider}/${req.modelId}`,
        )
        // 必须广播：否则开关只写进磁盘、界面一直显示旧目录（成因见该函数注释）。
        broadcastCatalogChanged(ctx)
        const value: RpcModelSetDisabledResponse = {
          provider: req.provider,
          disabledModels: pool.listDisabledModels(req.provider),
        }
        return { ok: true, value }
      }

      /**
       * 把模型从「已失效」表里移除，让它重新出现在目录中。
       *
       * ## 为什么必须有这个端点（2026-10-06 复审 !66 确认）
       *
       * 失效记录的唯一自愈路径是 TTL 过期（默认 30 天）—— 因为模型被剔除后用户
       * **选不到**，不可能靠「再成功一次」触发清除。所以**误判一次 = 该模型被
       * 藏 30 天且用户毫无办法**，这与 Channel Pack 已有的模型开关完全不对等
       * （用户能一键关，却不能一键复活）。
       *
       * ⚠️ **不动黑名单**：`disabledModels` 是用户主动选择，失效表是系统推断，
       * 两者必须分开清除 —— 否则「重新显示」会顺带打开用户特意关着的模型。
       *
       * ⚠️ `modelId` **没有默认值**：传 `""`/非字符串一律拒绝（避免字段名写错
       * 导致「静默清空全表」）。省略该字段才是「清空该 provider 全部」。
       */
      case 'model.clearDead': {
        const req = payload as RpcModelClearDeadRequest
        if (typeof req.provider !== 'string' || req.provider.length === 0) {
          return { ok: false, error: { code: 'bad-request', message: 'provider 必填' } }
        }
        if (req.modelId !== undefined && (typeof req.modelId !== 'string' || req.modelId.length === 0)) {
          return {
            ok: false,
            error: { code: 'bad-request', message: 'modelId 必须是非空字符串，或省略以恢复全部' },
          }
        }
        const removed = clearDeadModels(req.provider, req.modelId)
        // 必须广播：与三个开关端点同约定，否则客户端目录（`llm/adapters-updated`
        // 三个触发源之一）不复位，用户点了「重新显示」界面却不动。
        broadcastCatalogChanged(ctx)
        ctx.logger.info(
          `[channel-pack] 恢复 ${removed} 个失效模型：${req.provider}`
          + `${req.modelId === undefined ? '' : `/${req.modelId}`}`,
        )
        const value: RpcModelClearDeadResponse = {
          provider: req.provider,
          deadModels: [...deadModelIdsFor(req.provider)],
        }
        return { ok: true, value }
      }

      /**
       * 批量打开/关闭**指定的一批**模型（Channel Pack 模型列表里「按分组」的
       * 本组全开 / 本组全关）。
       *
       * ⚠️ **不能复用 `model.setAllDisabled`**：那个的范围是「该 provider 的
       * 全部模型」，且打开方向会清空整张黑名单（含用户特意关着的其它组）。
       * 分组开关只动本组的 id，故服务端需要一个「按子集清除」的路径
       * （`AccountPool.clearModelsDisabled`）。
       *
       * 与另外两个开关端点同约定：`disabled` 不做默认值猜测、只落盘一次、
       * 只广播一次（逐条调用会写 N 次文档、广播 N 次）。
       */
      case 'model.setDisabledMany': {
        const req = payload as RpcModelSetDisabledManyRequest
        if (
          typeof req.provider !== 'string' || req.provider.length === 0
          || !Array.isArray(req.modelIds)
          || typeof req.disabled !== 'boolean'
        ) {
          return {
            ok: false,
            error: { code: 'bad-request', message: 'provider、modelIds（数组）与 disabled（布尔）必填' },
          }
        }
        // 去重 + 剔除非字符串/空串：前端按组传 id，重复项或脏值只会白写一次文档。
        const ids = [...new Set(req.modelIds.filter((id): id is string => typeof id === 'string' && id.length > 0))]
        if (ids.length === 0) {
          return { ok: false, error: { code: 'bad-request', message: 'modelIds 不能为空' } }
        }
        if (req.disabled) await pool.setModelsDisabled(req.provider, ids)
        else await pool.clearModelsDisabled(req.provider, ids)
        ctx.logger.info(
          `[channel-pack] ${req.disabled ? '关闭' : '打开'} ${req.provider} 的 ${ids.length} 个模型（按分组）`,
        )
        // 与其它开关端点一致：必须广播，否则界面一直显示旧目录。
        broadcastCatalogChanged(ctx)
        const value: RpcModelSetDisabledManyResponse = {
          provider: req.provider,
          disabledModels: pool.listDisabledModels(req.provider),
        }
        return { ok: true, value }
      }

      /**
       * 批量打开/关闭某 provider 的全部模型（Channel Pack 模型列表的
       * 「打开全部 / 关闭全部」）。
       *
       * 两个方向的语义**刻意不对称**（需求明确规定）：
       *
       * - `disabled: true`（关闭全部）：按**当前目录**逐项加入黑名单，故需要读
       *   模型目录。目录优先取适配器的 `listAllModels()`（不套黑名单的全量目录，
       *   与 `model.list` 同源），缺失时退化为 `llm.listModels()`。
       * - `disabled: false`（打开全部）：直接清空该 provider 的黑名单条目，
       *   **不读目录** —— 这样「曾被关闭、后来从服务端目录里下线」的历史遗留键
       *   才能被清掉（按目录删的话它们永远留在配置里）。
       *
       * 为什么不做成前端循环调用 `model.setDisabled`：那会发 N 次请求、写 N 次
       * 完整文档、广播 N 次 `llm/adapters-updated`，且中途失败会留下「关了一半」
       * 的黑名单。批量端点只落盘一次、只广播一次。
       */
      case 'model.setAllDisabled': {
        const req = payload as RpcModelSetAllDisabledRequest
        // ⚠️ `disabled` **不做默认值猜测**：缺失或非布尔一律拒绝。默认成 true 会
        // 让一次字段名写错的前端改动静默关闭用户全部模型；默认成 false 则反向
        // 静默打开 —— 两个方向都是灾难性且难察觉的。
        if (typeof req.provider !== 'string' || typeof req.disabled !== 'boolean') {
          return {
            ok: false,
            error: { code: 'bad-request', message: 'provider 与 disabled（布尔）必填' },
          }
        }
        if (req.disabled) {
          // 关闭全部：先取全量目录，再一次性写入黑名单。
          // 目录读取的三条分支（适配器 → llm → 失败即拒绝）与「关闭供应商」
          // 完全一致，故共用 fullCatalogIds；⚠️ 失败时**不落盘** ——
          // 否则会写入一个不完整的黑名单，用户看到「关了一半」且无从判断原因。
          const catalog = await fullCatalogIds(ctx, modelAdapters, req.provider)
          if ('error' in catalog) {
            return { ok: false, error: { code: 'bad-request', message: catalog.error } }
          }
          await pool.setModelsDisabled(req.provider, catalog.ids)
          ctx.logger.info(`[channel-pack] 关闭 ${req.provider} 的全部 ${catalog.ids.length} 个模型`)
        } else {
          // 打开全部：纯本地操作，不读目录 —— 目录故障时用户仍应能把开关全打开。
          await pool.clearDisabledModels(req.provider)
          ctx.logger.info(`[channel-pack] 打开 ${req.provider} 的全部模型`)
        }
        // 只广播一次：批量不等于逐条广播。
        broadcastCatalogChanged(ctx)
        const value: RpcModelSetAllDisabledResponse = {
          provider: req.provider,
          disabledModels: pool.listDisabledModels(req.provider),
        }
        return { ok: true, value }
      }

      /**
       * 读取多个供应商的汇总状态（Channel Pack 左侧导航分组 + 一键开关据此渲染）。
       *
       * 为什么一次取全部：8 个供应商若逐个查，就是 16 次往返，且每次都要走
       * 异步凭据解析。这里**全程只用同步的内存副本**，不产生任何网络请求：
       * - 模型目录用 `ownEntry(modelAdapters, provider)?.listAllModels()`（同步；它内部
       *   在冷缓存时会**后台**补拉，但不阻塞本次返回）；
       * - 账号用 `pool.listAccountsByProvider()`（同步读内存）。
       *
       * ⚠️ **不得**改用 `pool.listAccounts()` —— 那个方法会对每个账号调
       * `credentials.describe()`（异步 IO），8 个供应商逐个解析凭据会明显
       * 拖慢设置页首屏，而我们**只需要计数**，不需要凭据状态。
       *
       * 适配器缺失（外部/旧适配器）时 `total = 0`、`closed = false`：
       * 保守判为「未关闭」，让用户可以尝试操作，而不是误报成已关闭。
       */
      case 'provider.status': {
        const req = payload as RpcProviderStatusRequest
        if (!Array.isArray(req.providers) || req.providers.some((id) => typeof id !== 'string')) {
          return { ok: false, error: { code: 'bad-request', message: 'providers 必须是字符串数组' } }
        }
        const statuses: Record<string, ProviderStatus> = {}
        for (const provider of req.providers) {
          // 空 id 不进结果：它不可能对应任何 provider，留着只会让前端多一个
          // 无意义的键（前端按 PROVIDERS 取，多出来的键会被忽略，但脏数据不该产生）。
          if (provider.length === 0) continue
          // ⚠️ 先给「有远端目录」的适配器一次预热机会，否则设置页显示的是兜底表条数，
          // 与对话框（走 listModels → 远端）对不上（用户报障：设置页 1 条、对话框 3 条）。
          const adapter = modelAdapters?.[provider] as
            | { listAllModels(): readonly { id: string; name: string; isFree?: boolean }[]; warmCatalog?: () => Promise<void> }
            | undefined
          if (typeof adapter?.warmCatalog === 'function') {
            await adapter.warmCatalog().catch(() => {})
          }
          const catalog = adapter?.listAllModels()
          const total = catalog?.length ?? 0
          // ⚠️ `listAllModels()` **不带 disabled 字段**，故必须另取黑名单再按 id 计数。
          const disabledMap = pool.listDisabledModels(provider)
          let disabled = 0
          if (catalog !== undefined) {
            for (const model of catalog) {
              // 与 `disabledModelsFor` 的判定对齐：只有显式 true 才算已关闭。
              if (disabledMap[model.id] === true) disabled++
            }
          }
          const entries = pool.listAccountsByProvider(provider)
          statuses[provider] = {
            models: { total, disabled },
            accounts: {
              total: entries.length,
              // 与适配器一致的判据：`enabled !== false` 视为启用
              //（老文档可能缺该字段，缺省语义等同启用）。
              enabled: entries.filter((entry) => entry.enabled !== false).length,
            },
            closed: total > 0 && disabled === total,
          }
        }
        const value: RpcProviderStatusResponse = { statuses }
        return { ok: true, value }
      }

      /**
       * 供应商级一键开关（Channel Pack 左侧每个供应商行尾的开关）。
       *
       * ## 语义（用户已确认）
       *
       * - `enabled: false`（关闭）= **关闭它的全部模型** + **停用它的全部账号**；
       * - `enabled: true`（打开）= 清空它的模型黑名单 + 启用它的全部账号。
       *
       * ## ⚠️ 关闭方向的顺序不可颠倒：先关模型，再停账号
       *
       * 「是否已关闭」的判据是**模型是否全关**（见 `provider.status` 的 `closed`）。
       * 先关模型可保证：即使随后停账号失败，状态判定依然自洽（该供应商确实已关闭），
       * 用户重试一次即可补齐账号。反过来先停账号、再关模型，中途失败会留下
       * 「账号全停用但模型仍可见」的中间态 —— 用户在对话框里还能选到它的模型，
       * 却没有任何可用账号，这正是本次要消除的落差。
       *
       * ## ⚠️ 「不关闭模型就不关闭供应商」
       *
       * 关闭方向必须拿到模型目录：读失败、或目录**为空**时**整个操作失败**，
       * 既不落盘也不广播。绝不能「关不掉模型就只停账号」—— 那会让供应商
       * 显示成已关闭而模型其实还在，用户按关闭的预期却仍能选到它。
       *
       * ## 打开方向不读目录
       *
       * 与 `model.setAllDisabled` 的「打开全部」同理：直接清空黑名单，这样
       * 「曾被关闭、后来从服务端目录下线」的历史遗留键才能被清掉；且目录故障时
       * 用户仍应能把开关全打开。
       */
      case 'provider.setEnabled': {
        const req = payload as RpcProviderSetEnabledRequest
        // ⚠️ `enabled` 不做默认值猜测：缺失或非布尔一律拒绝。默认成 true 会静默
        // 打开用户特意关闭的供应商；默认成 false 则反向静默关闭 —— 两个方向都是
        // 灾难性且难察觉的（与 model.setAllDisabled 同约定）。
        if (typeof req.provider !== 'string' || req.provider.length === 0 || typeof req.enabled !== 'boolean') {
          return {
            ok: false,
            error: { code: 'bad-request', message: 'provider 与非空布尔 enabled 必填' },
          }
        }
        let modelCount = 0
        if (req.enabled) {
          // 打开：清空黑名单（返回被清掉的条目数，供提示）。null 表示本就无关闭项。
          const cleared = pool.listDisabledModels(req.provider)
          await pool.clearDisabledModels(req.provider)
          modelCount = Object.keys(cleared).length
        } else {
          const catalog = await fullCatalogIds(ctx, modelAdapters, req.provider)
          if ('error' in catalog) {
            // 目录读不出来 → 整个关闭操作失败，**不落盘、不广播**。
            return { ok: false, error: { code: 'bad-request', message: catalog.error } }
          }
          if (catalog.ids.length === 0) {
            // 「不关闭模型就不关闭供应商」的落点。
            return {
              ok: false,
              error: { code: 'bad-request', message: '该供应商没有可关闭的模型，未做任何变更' },
            }
          }
          await pool.setModelsDisabled(req.provider, catalog.ids)
          modelCount = catalog.ids.length
        }
        // 账号状态**在模型之后**处理（顺序理由见上）。返回实际变更数，
        // 已是目标状态的账号不计入，避免提示夸大成「已停用 N 个」。
        const accountCount = await pool.setAccountsEnabled(req.provider, req.enabled)
        // 两个方向都改变 listModels 的结果（关/开黑名单），**必须广播**，
        // 否则对话框的模型选择器要重启才更新（成因见 broadcastCatalogChanged）。
        broadcastCatalogChanged(ctx)
        ctx.logger.info(
          `[channel-pack] ${req.enabled ? '打开' : '关闭'}供应商 ${req.provider}：`
          + `${req.enabled ? '清空' : '写入'} ${modelCount} 个模型、`
          + `${req.enabled ? '启用' : '停用'} ${accountCount} 个账号`,
        )
        const value: RpcProviderSetEnabledResponse = {
          provider: req.provider,
          enabled: req.enabled,
          models: modelCount,
          accounts: accountCount,
        }
        return { ok: true, value }
      }

      // ── 本机 OpenAI 网关（`src/openai-gateway/`）──
      // （终审 A6 清理：原「供应商自定义显示顺序」注释下从未有过对应 case——
      // providerOrder/setProviderOrder 无 RPC 入口，方法已随死代码清理移除。）
      case 'gateway.getEnabled': {
        // ⚠️ **每个字段独立降级**：这里是设置页唯一的网关状态来源，任何一个附属
        // 字段采集失败都不该让**整个面板变空白**（开关、地址、密钥全看不到），
        // 更不该把用户挡在「关掉网关」这条自救路径之外。
        // 失败一律降级为 null / []，并在 logger 里带上是哪一步失败的。
        const degrade = async <T,>(step: string, run: () => T | Promise<T>, fallback: T): Promise<T> => {
          try {
            return await run()
          } catch (error) {
            ctx.logger.warn(
              `[channel-pack] gateway.getEnabled 的「${step}」读取失败，该字段降级为默认值：${String(error)}`,
            )
            return fallback
          }
        }
        const blockedByEnv = await degrade('env 开关', () => !isGatewayEnabled(process.env), true)
        const apiKey = await degrade('API Key', () => gatewayApiKey(), null)
        const address = await degrade('监听地址', () => (blockedByEnv ? null : gatewayAddress() ?? null), null)
        const llm = llmServiceOf(ctx)
        const listed = llm?.listProviders !== undefined
          ? (() => {
            try {
              const value = llm.listProviders!()
              return Array.isArray(value) && value.length > 0 ? value : undefined
            } catch { return undefined }
          })()
          : undefined
        // provider 清单复用 providerIdsOf（:813）：此前这里内联重写了
        // 同一套 llm→adapters 兜底逻辑，两处会漂移（2026-11-06 审计）。
        const providers = providerIdsOf(llm, modelAdapters)
        // 目录来源要让**空状态能自解释**：用户看到空清单时必须能分辨「我没登录」
        // 与「宿主没给出任何可枚举的 provider」。
        // 2026-11-06 全码审查修复（t2-C2）：判据必须是「listProviders 真的
        // 给出了非空清单」，不是「宿主有 listProviders 这个方法」。否则宿主
        // 返回空数组/抛错、实际走 adapters 兜底时，会错标成 'catalog'。
        const modelsSource: RpcGatewayStatusResponse['modelsSource'] =
          listed !== undefined ? 'catalog' : (providers !== undefined ? 'adapters' : 'none')
        const value: RpcGatewayStatusResponse = {
          enabled: await degrade('开关状态', () => pool.gatewayEnabled(), true),
          running: await degrade('运行态', () => isGatewayRunning(), false),
          blockedByEnv,
          // 被 env 停用时即使 `enabled` 为真也不会监听，此时**不**回显地址，
          // 否则设置页会显示一个根本连不上的 URL。
          address,
          // ⚠️ 明文凭据：只用于设置页展示与复制，**不进日志**。
          apiKey: apiKey === null
            ? null
            : { value: apiKey.value, fromEnv: apiKey.fromEnv, path: apiKey.path },
          // 有些 agent（如 ZCode）不会主动扫目录，要靠用户手工填 ID，
          // 故这里把目录一并回传，让设置页内嵌展示。
          models: await degrade('模型目录', async () => {
            if (providers === undefined) {
              // ⚠️ 不能静默返回空：那会让用户以为是自己没登录，而真实原因是
              // 宿主根本没给出任何可枚举的 provider。modelsSource 会把这件事
              // 如实带到 UI 上。
              ctx.logger.warn('[channel-pack] gateway.getEnabled：既取不到 llm.listProviders，也没有任何已注册适配器可作兜底，模型清单为空')
              return [] as RpcGatewayModel[]
            }
            return collectGatewayCatalog(llm, providers, (provider, error) => {
              ctx.logger.warn(`[channel-pack] ${provider} 模型目录读取失败，已从网关列表跳过：${String(error)}`)
            })
          }, [] as RpcGatewayModel[]),
          modelsSource,
        }
        return { ok: true, value }
      }

      case 'gateway.setEnabled': {
        const req = payload as RpcGatewaySetEnabledRequest
        // ⚠️ 不做默认值猜测，与 `provider.setEnabled` 同约定：
        // 默认成 true 会静默打开用户特意关闭的网关。
        if (typeof req.enabled !== 'boolean') {
          return { ok: false, error: { code: 'bad-request', message: '非空布尔 enabled 必填' } }
        }
        // 先落盘再启停：启停失败（端口冲突）不该让已写入的开关回滚成
        // 「看起来没生效」——状态与运行态分开，由 status 的 running 字段区分。
        await pool.setGatewayEnabled(req.enabled)
        setGatewayDesiredEnabled(req.enabled)
        await applyGatewayDesiredState()
        const blockedByEnv = !isGatewayEnabled(process.env)
        ctx.logger.info(
          `[channel-pack] ${req.enabled ? '打开' : '关闭'}本机 OpenAI 网关`
          + `${blockedByEnv ? '（已被 DSH_OPENAI_GATEWAY_ENABLED 阻止）' : isGatewayRunning() ? '' : '（未在监听）'}`,
        )
        // 开关切换会创建/销毁实例，密钥随之可能从「尚无」变成「已生成」。
        const key = gatewayApiKey()
        const llm = llmServiceOf(ctx)
        // 刚打开网关 ⇒ 目录可能刚从空变成有值，必须重新采集。
        // ⚠️ 同样不让目录采集拖垮整个响应：它只是回传的附加值。
        const providers = req.enabled ? providerIdsOf(llm, modelAdapters) : undefined
        const modelsSource: RpcGatewayStatusResponse['modelsSource'] = !req.enabled
          ? 'none'
          : (llm?.listProviders !== undefined ? 'catalog' : (Object.keys(modelAdapters ?? {}).length > 0 ? 'adapters' : 'none'))
        const models = providers === undefined
          ? []
          : await collectGatewayCatalog(llm, providers, (provider, error) => {
            ctx.logger.warn(`[channel-pack] ${provider} 模型目录读取失败，已从网关列表跳过：${String(error)}`)
          }).catch((error: unknown) => {
            ctx.logger.warn(`[channel-pack] gateway.setEnabled 的模型目录刷新失败：${String(error)}`)
            return [] as RpcGatewayModel[]
          })
        const value: RpcGatewayStatusResponse = {
          enabled: req.enabled,
          running: isGatewayRunning(),
          blockedByEnv,
          address: blockedByEnv ? null : gatewayAddress() ?? null,
          apiKey: key === null ? null : { value: key.value, fromEnv: key.fromEnv, path: key.path },
          models,
          modelsSource,
        }
        return { ok: true, value }
      }

      // ── 内部 captcha 载体（二期）──
      //
      // 这两条是**客户端驱动**的通道：DSH 的 `connection.fetch` 只有
      // `client-request` / `server-response` 两种消息（server 无法反向要求 GUI 干活），
      // 所以「server 要 param」只能被表达成一个**需求位**，由 GUI 轮询着读，
      // 产出来再 POST 回这条 contribute。语义与取舍见 `src/captcha-supply.ts` 文件头。
      //
      // ⚠ web 版：GUI 里没有 `dshDesktop.browser` ⇒ 没人读需求位、也没人贡献
      //   ⇒ 槽长期为空 ⇒ 载体链直接退回既有 chromium 路径，行为不变。


      // ── 账号备份（导出 / 导入）──
      //
      // 目的：更换 DSH 版本时迁移账号凭据。备份文件是**自包含**的 JSON
      // （账号索引 + 凭据原文 + 模型黑名单，见 src/backup.ts），与 DSH 版本
      // 无关 —— 导入时按**当前版本**的存储契约重建，天然跨版本。
      //
      // 安全事实（2026-11-08 终审 H1 修正，原"浏览器侧 PBKDF2+AES-GCM 加密"表述失实）：
      // 导出载荷为**明文凭据**（access_token/refresh_token/DPoP 私钥全量），
      // RPC 只接收/返回明文载荷；明文 JSON 不经过本层持久化与日志。
      // 前端负责提示保存到可信位置（channels.mjs「请保存在可信的本地位置」）——
      // 当前没有任何加密层，导入端见 backup.import 的 ref 白名单防护。
      case 'backup.export': {
        const result = await exportBackup(pool, ctx.credentials)
        const value: RpcBackupExportResponse = {
          payload: result.payload,
          warnings: result.warnings,
        }
        return { ok: true, value }
      }

      // 导入 = 整体替换（还原快照，不是合并）。写入顺序刻意「先凭据、后账号池」：
      // 账号池整体替换成功后，门控（hasLoggedInAccount）与黑名单立即反映新状态；
      // 若凭据写入中途失败（非法 ref 等），只跳过该条、不中断整体。
      case 'backup.import': {
        const req = payload as RpcBackupImportRequest
        const result = await importBackup(ctx.credentials, pool, req.payload)
        // 导入会改变账号集合（门控依赖 hasLoggedInAccount）与模型黑名单，
        // 必须广播目录变更，否则界面仍显示旧目录。
        broadcastCatalogChanged(ctx)
        const value: RpcBackupImportResponse = {
          credentialsImported: result.credentialsImported,
          accountsImported: result.accountsImported,
          skipped: result.skipped,
          expiredAccounts: result.expiredAccounts,
          missingCredentials: result.missingCredentials,
        }
        return { ok: true, value }
      }

      // 账号池统计（导入前的覆盖提示用）：缺 expiresAt 的条目疑似 DSH 版本
      // 切换后自动恢复的产物（反推不读凭据值，故无有效期）。前端据此在
      // 确认导入前提示用户「有 N 个自动恢复的账号将被整体覆盖」。
      case 'backup.status': {
        const state = pool.getStateSnapshot()
        const value: RpcBackupStatusResponse = {
          accounts: state.accounts.length,
          withoutExpiry: state.accounts.filter((entry) => entry.expiresAt === undefined).length,
        }
        return { ok: true, value }
      }

      /**
       * 用量徽标读数（会话输入区、模型选择器旁那枚）。
       *
       * ## 与 `credits.balances` 的关系
       *
       * 读数是**同一份**（本分支内部直接复用 `credits.balances` 的实现，见
       * `usageBadge` 的装配注释），差别只有三处：
       * 1. 只返回**启用**账号，并给出 `disabledCount`（停用账号不进合计）；
       * 2. 多带一份订阅读数（窗口 / 套餐），判定表在 `src/badge-subscription.ts`；
       * 3. 带**宿主侧 TTL 缓存**（`cached` 标出来）—— 徽标按分钟轮询，而余额是
       *    逐账号顺序打上游的（`collectCreditBalances` 的「顺序查询，避免并发
       *    触发风控」），不缓存会让上游请求数随轮询线性放大。
       *
       * ⚠️ 未知 provider 的 `bad-request` 由内层 `credits.balances` 给出（那里
       * 已有 12 条分派与 `unsupported provider` 的统一文案），本分支**原样透传**，
       * 不另立一份 provider 名单 —— 两份名单必然漂移。
       *
       * ⚠️ `force: true` = 绕过缓存（手动刷新、签到之后）。
       */
      case 'usage.badge': {
        const req = payload as RpcUsageBadgeRequest
        const provider = typeof req.provider === 'string' ? req.provider.trim() : ''
        if (provider.length === 0) {
          return { ok: false, error: { code: 'bad-request', message: 'provider 不能为空' } }
        }
        const value = await usageBadge.read(provider, req.force === true ? { force: true } : {})
        // `read()` 返回的就是本端点的响应信封（`{ ok, value|error }`），直接透传。
        return value
      }

      /**
       * **Token 账本**快照（「Token 用量」面板）。
       *
       * 纯内存读（`readTokenLedger`），不打上游、不做任何 I/O —— 面板可以
       * 随意刷新。数据在重启后为空是**既定行为**（第 1 期不持久化），UI 负责
       * 把「进程内存账本」这一事实讲清楚。
       *
       * ⚠️ 这里**不**做渠道/provider 过滤：账本条数上限 500，全量下发即可，
       * 过滤维度（渠道、provider、模型）都由 UI 在聚合树上展开，避免为每个
       * 维度各造一个 RPC 端点。
       */
      case 'usage.tokenLedger': {
        const req = payload as RpcUsageTokenLedgerRequest
        const snapshot = readTokenLedger(
          typeof req?.limit === 'number' && Number.isFinite(req.limit) && req.limit > 0
            ? { limit: Math.trunc(req.limit) }
            : {},
        )
        /**
         * 模型 id → 展示名（与 `usage.tokenLedgerHistory` 同一口径）。
         *
         * ⚠️ **这里此前漏了映射**（真实缺陷，2026-10-27 用户报障「插件内多出
         * qfmodel / dfmodel」）：数据看板的主表读的是本端点，而台账的
         * `model` 字段是请求里的 `model` 参数 —— Qoder 的历史记录里既有
         * `dfmodel`（内部 id）也有 `DeepSeek-Flash`（展示名），不映射就会
         * 把内部编码直接摊在界面上。
         *
         * 同一模型的两种 key 各自成行是**台账本来的语义**（它们确实是
         * 两次不同写法的请求），这里只负责把 id 翻译成人读名。
         */
        /**
         * 归一化到**纯模型名**（去掉倍率后缀）再合并。
         *
         * ⚠️ 这是合并能生效的关键：台账里的历史值有两种形态 ——
         * 内部 id（`dfmodel`）与旧展示名（`DeepSeek-Flash`，不带倍率）。
         * 若直接用 `displayNameFor` 的结果（`DeepSeek-Flash · x0.1`）做 key，
         * 两者仍然对不上，等于没合并。
         *
         * 故先把映射结果里的 ` · …` 后缀剥掉，只留模型名做归并键；
         * 展示时用**当前**展示名（含倍率），信息不丢。
         */
        const baseName = (value: string): string => value.split(' · ')[0].trim()
        // 2026-11-06 审计：目录按 provider 缓存一次（原实现每次 find 都重调
        // listAllModels()，账本 500 行 × 每行最多 3 次 = O(n²)）；并补上与
        // usage.tokenLedgerHistory 相同的「已是展示名则短路」判断（两套映射
        // 曾漂移：旧展示名行在这里会被二次映射，靠 baseName 兜住）。
        const catalogByProvider = new Map<string, readonly { id: string; name: string }[]>()
        const catalogFor = (provider: string) => {
          let list = catalogByProvider.get(provider)
          if (list === undefined) {
            list = ownEntry(modelAdapters, provider)?.listAllModels() ?? []
            catalogByProvider.set(provider, list)
          }
          return list
        }
        const labelOf = (raw: string): string => {
          const slash = raw.indexOf('/')
          if (slash <= 0) return raw
          const provider = raw.slice(0, slash)
          const modelId = raw.slice(slash + 1)
          const catalog = catalogFor(provider)
          if (catalog.some((m) => m.name === modelId)) return raw
          const named = modelAdapters?.[provider]?.displayNameFor?.(modelId)
            ?? catalog.find((m) => m.id === modelId)?.name
            ?? catalog.find((m) => baseName(m.name) === modelId)?.name
          return named === undefined || named === '' ? raw : `${provider}/${named}`
        }
        /** 归并键：`provider/纯模型名`（不含倍率），用于判定「是否同一模型」。 */
        const mergeKeyOf = (raw: string): string => {
          const label = labelOf(raw)
          const slash = label.indexOf('/')
          if (slash <= 0) return label
          return `${label.slice(0, slash)}/${baseName(label.slice(slash + 1))}`
        }
        /**
         * 把同一模型的两种写法**合并成一行**。
         *
         * 台账里 `dfmodel` 与 `DeepSeek-Flash` 是同一模型的两条历史记录
         * （写入侧不同时期用了不同写法）。只做重命名会得到两行同名数据，
         * 统计被拆散、看着像重复项 —— 故按展示名合并。
         *
         * ⚠️ 平均值不能相加：`avgTtftMs` / `avgTps` 是「每笔请求的算术平均」，
         * 合并后必须按**有实测值的请求数**重新加权，否则 1 笔 5000ms 与
         * 100 笔 100ms 会被平均成 2550ms。
         */
        const mergeModels = (rows: readonly TokenLedgerModelRow[]): TokenLedgerModelRow[] => {
          const merged = new Map<string, { row: TokenLedgerModelRow; ttftN: number; tpsN: number }>()
          for (const row of rows) {
            const label = labelOf(row.model)
            // 用「纯模型名」做归并键：id 与旧展示名才会落到同一桶。
            const key = mergeKeyOf(row.model)
            const bucket = merged.get(key)
            if (bucket === undefined) {
              merged.set(key, {
                row: { ...row, model: label },
                // 该行有实测值才计入权重（缺省 = 该模型没有可测请求）。
                ttftN: row.avgTtftMs === undefined ? 0 : row.requests,
                tpsN: row.avgTps === undefined ? 0 : row.requests,
              })
              continue
            }
            const into = bucket.row
            into.requests += row.requests
            into.reportedRequests += row.reportedRequests
            into.inputTokens += row.inputTokens
            into.outputTokens += row.outputTokens
            into.cacheReadTokens += row.cacheReadTokens
            into.cacheWriteTokens += row.cacheWriteTokens
            into.reasoningTokens += row.reasoningTokens
            into.errors += row.errors
            // 加权平均：权重 = 有实测值的请求数。
            if (row.avgTtftMs !== undefined) {
              const prevN = bucket.ttftN
              const nextN = prevN + row.requests
              into.avgTtftMs = nextN === 0 ? row.avgTtftMs
                : ((into.avgTtftMs ?? 0) * prevN + row.avgTtftMs * row.requests) / nextN
              bucket.ttftN = nextN
            }
            if (row.avgTps !== undefined) {
              const prevN = bucket.tpsN
              const nextN = prevN + row.requests
              into.avgTps = nextN === 0 ? row.avgTps
                : ((into.avgTps ?? 0) * prevN + row.avgTps * row.requests) / nextN
              bucket.tpsN = nextN
            }
          }
          return [...merged.values()].map((entry) => entry.row)
        }
        // ⚠️ 参数类型不能窄化成 `{ models: ... }`：spread 保留字段没问题，但
        // TS 对「窄化形参 + 展开」的推断会**丢掉其余字段的类型身份**（TS2322，
        // 2026-10-31 门禁）。用泛型 `T` 保留完整行类型，结构逐字不变。
        const renameModels = <T extends { models: readonly TokenLedgerModelRow[] }>(accounts: readonly T[]): T[] =>
          accounts.map((account) => ({ ...account, models: mergeModels(account.models) }))
        const value: RpcUsageTokenLedgerResponse = {
          snapshot: {
            ...snapshot,
            channels: snapshot.channels.map((channel) => ({
              ...channel,
              providers: channel.providers.map((provider) => ({
                ...provider,
                accounts: renameModels(provider.accounts),
              })),
            })),
          },
        }
        return { ok: true, value }
      }

      /**
       * **历史日聚合**（第 4 期 · 「Token 用量」弹窗的历史视图）。
       *
       * 数据源是落盘的日聚合表（`token-ledger.json`，重启保留）—— 纯内存
       * 计算（Map 树 → 数组），不打上游、不做额外 I/O。
       *
       * ⚠️ `sinceDays` 钳制在 `[1, TOKEN_LEDGER_HISTORY_MAX_DAYS]`：0/负数
       * 按「仅今日」处理（省略 = 全部历史），超过上限裁到上限 —— 落盘本身
       * 只保留 90 天，更大的窗口只会白算。
       */
      case 'usage.tokenLedgerHistory': {
        const req = payload as RpcUsageTokenLedgerHistoryRequest
        const raw = req?.sinceDays
        const sinceDays = typeof raw === 'number' && Number.isFinite(raw)
          ? Math.min(Math.max(Math.trunc(raw), 1), TOKEN_LEDGER_HISTORY_MAX_DAYS)
          : undefined
        const result = readTokenLedgerHistory(readTokenLedgerDayMap(), { sinceDays })
        /**
         * 把 `provider/modelId` 里的**模型 id 换成人读展示名**。
         *
         * ⚠️ 台账记的是请求里的 `model` 字段（Qoder 的 `dfmodel`、
         * `qmodel_38max` 这类内部编码），直接显示会出现 `dfmodel`
         * （用户 2026-10-27 报障：数据看板与异常汇总都出现这个）。
         *
         * 查不到时**原样保留 id** —— 模型可能已下架，但「有编码可看」
         * 仍好过把这一行藏起来（用量数据本身是真实的）。
         */
        const modelLabel = (raw: string): string => {
          const slash = raw.indexOf('/')
          if (slash <= 0) return raw
          const provider = raw.slice(0, slash)
          const modelId = raw.slice(slash + 1)
          /**
           * ⚠️ 先判断**是不是已经是展示名**（含 ` · ` 后缀，或与某个目录条目
           * 的 name 完全相同）—— 新记录从写入侧就存展示名（见
           * `wrapAdapterWithTokenLedger` 的注释），再映射一次会把
           * `DeepSeek-Flash · x0.1` 当 id 去查，查不到就原样返回（无害但白跑）。
           */
          const catalog = ownEntry(modelAdapters, provider)?.listAllModels() ?? []
          if (catalog.some((m) => m.name === modelId)) return raw
          const named = modelAdapters?.[provider]?.displayNameFor?.(modelId)
            ?? catalog.find((m) => m.id === modelId)?.name
          return named === undefined || named === '' ? raw : `${provider}/${named}`
        }
        /**
         * 逐层重写模型名。树是 day → channels → providers → accounts → models
         * 四层，只有最内层带 `model` 字段，故只改那一层、其余原样透传
         * （改结构反而容易漏字段，前端按原形消费）。
         */
        // ⚠️ 同上：泛型保留完整行类型，避免窄化形参 + 展开丢字段（2026-10-31 门禁）。
        const renameModels = <T extends { models: readonly { model: string }[] }>(accounts: readonly T[]): T[] =>
          accounts.map((account) => ({
            ...account,
            models: account.models.map((row) => ({ ...row, model: modelLabel(row.model) })),
          }))
        const value: RpcUsageTokenLedgerHistoryResponse = {
          history: result.days.map((day) => ({
            ...day,
            channels: day.channels.map((channel) => ({
              ...channel,
              providers: channel.providers.map((provider) => ({
                ...provider,
                accounts: renameModels(provider.accounts),
              })),
            })),
          })),
          totals: result.totals,
        }
        return { ok: true, value }
      }

      /**
       * 用量徽标的显示偏好（读 / 写，**全局一个**，不分渠道）。
       *
       * ⚠️ `preference` 省略时**只读**（徽标首次渲染与设置面板初始化都用它）；
       * 给出时必须是 `auto` / `subscription` / `credits` 之一。
       *
       * ⚠️ 非法值**拒绝**而不是静默回落：回落会让「设置没生效」看起来像
       * 「保存成功」（用户改完刷新，界面仍按旧口径显示，且没有任何提示）。
       * 磁盘脏数据的容错在 `sanitizeBadgePreference`（那条路径面对的不是用户输入）。
       */
      /**
       * 「每日首次启动自动签到」开关（读 / 写，**全局一个**，不分渠道）。
       *
       * ⚠️ `enabled` 省略时**只读**；给出时必须是布尔值。非法值拒绝而不是静默
       * 回落 —— 理由与 `usage.badgePreference` 完全一致（回落会让「设置没生效」
       * 看起来像「保存成功」）。
       *
       * ⚠️ 写入 `true` 时宿主会**立刻尝试跑一轮**（今天已跑过则由执行体内部拦住）：
       * 否则用户今天打开开关要等到明天才有动作，看起来像没生效。返回值里的
       * `running` 会立刻为 `true`，界面据此显示「进行中」。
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

// ── 自定义接口的 RPC 侧助手 ─────────────────────────────────

/**
 * 接口配置的 **RPC 输出投影**：key 永不出本进程 —— 只回 id/label/尾 4 位
 * （尾 4 位让用户分得清两条 key；整条 key 明文连 label 都不该回传给前端）。
 */
/**
 * save 前的 key 继承（见 `customEndpoints.save` case 内注释）：前端只持有
 * 脱敏视图（label + tail），编辑回传的条目不带明文时按条目 id 并回原明文。
 *
 * 规则：
 * - 条目带**非空明文** `key` → 原样保留（新增 key 或用户重输，以输入为准）；
 * - 条目不带明文、但 id 能对上已有条目 → 注入原明文（label/enabled 以回传
 *   为准，允许不改 key 只改备注/停用）；
 * - 裸字符串 `apiKeys: ['sk-…']` 形态 = 新增 key（normalize 本就支持），不动；
 * - id 对不上又没明文 → 保持原样，交给 normalize 丢弃（前端不会产生这种行）。
 */
function mergeCustomEndpointKeys(
  incoming: Record<string, unknown>,
  previous: CustomEndpoint | undefined,
): Record<string, unknown> {
  if (previous === undefined || previous.apiKeys.length === 0) return incoming
  if (!Array.isArray(incoming.apiKeys)) return incoming
  const previousById = new Map(previous.apiKeys.map((entry) => [entry.id, entry]))
  const merged = incoming.apiKeys.map((item) => {
    if (typeof item !== 'object' || item === null) return item
    const rec = item as Record<string, unknown>
    if (typeof rec.key === 'string' && rec.key.trim() !== '') return item
    if (typeof rec.id !== 'string') return item
    const old = previousById.get(rec.id)
    if (old === undefined) return item
    return { ...rec, key: old.key }
  })
  return { ...incoming, apiKeys: merged }
}

function serializeCustomEndpointForRpc(endpoint: CustomEndpoint): Record<string, unknown> {
  return {
    id: endpoint.id,
    name: endpoint.name,
    baseUrl: endpoint.baseUrl,
    protocol: endpoint.protocol,
    strategy: endpoint.strategy,
    stickyLimit: endpoint.stickyLimit,
    enabled: endpoint.enabled,
    createdAt: endpoint.createdAt,
    models: endpoint.models.map((model) => ({ ...model })),
    apiKeys: endpoint.apiKeys.map((entry) => ({
      id: entry.id,
      label: entry.label,
      enabled: entry.enabled,
      tail: entry.key.length >= 4 ? entry.key.slice(-4) : '****',
    })),
  }
}

/**
 * 对一条接口发**最小请求**验证连通性（供 `customEndpoints.test`）。
 *
 * 用 `GET {baseUrl}/models`（openai 协议）或 `GET {baseUrl}/v1/models`…——
 * 不对：baseUrl 已含版本段（`/v1`），且 Anthropic messages 线没有统一的
 * models 端点。故**统一用一次 1-token completion**：两条 wire 都有该端点，
 * 且它同时验证了「URL 拼接、鉴权头、协议形状」三件事 —— 列表端点通过不代表
 * 推理端点可用。max_tokens 压到 1（Anthropic 必填；openai 侧同样成立），
 * 上游开销最小。
 *
 * @throws Error 携带脱敏后的可读原因（HTTP 状态 + 响应体前 300 字）。
 */
async function probeCustomEndpoint(
  endpoint: CustomEndpoint,
  fetchImpl: typeof fetch | undefined,
): Promise<string> {
  const key = endpoint.apiKeys[0]
  const label = endpoint.protocol === 'openai' ? 'openai 兼容' : 'anthropic messages'
  const url = endpoint.protocol === 'openai'
    ? `${endpoint.baseUrl}/chat/completions`
    : `${endpoint.baseUrl}/messages`
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  const body = endpoint.protocol === 'openai'
    ? {
      model: endpoint.models[0]?.id ?? 'gpt-4o-mini',
      messages: [{ role: 'user', content: 'ping' }],
      max_tokens: 1,
      stream: false,
    }
    : {
      model: endpoint.models[0]?.id ?? 'claude-haiku-4-5',
      messages: [{ role: 'user', content: 'ping' }],
      max_tokens: 1,
      stream: false,
    }
  if (endpoint.protocol === 'openai') headers.authorization = `Bearer ${key.key}`
  else {
    headers['x-api-key'] = key.key
    headers['anthropic-version'] = '2023-06-01'
  }
  const doFetch = fetchImpl ?? fetch
  let response: Response
  try {
    response = await doFetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })
  } catch (error) {
    throw new Error(`无法连接 ${url}（15 秒超时）：${error instanceof Error ? error.message : String(error)}`)
  }
  const text = await response.text().catch(() => '')
  if (!response.ok) {
    throw new Error(`${label} 上游返回 HTTP ${response.status} — ${text.slice(0, 300) || '（无响应体）'}`)
  }
  // 2xx 但 body 不是合法 JSON：网关页 / 反代错误页常见形态，不能当成功。
  try {
    JSON.parse(text)
  } catch {
    throw new Error(`${label} 上游返回 2xx 但响应不是 JSON：${text.slice(0, 120) || '（空响应体）'}`)
  }
  return `${label} 连通正常（HTTP ${response.status}）`
}

/** 供测试使用：探测请求是否真的没把 key 写进任何错误面。 */
export type CustomEndpointProbeKey = CustomEndpointKey
