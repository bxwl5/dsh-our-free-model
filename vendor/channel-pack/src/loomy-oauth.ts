/**
 * Loomy 短信验证码登录。
 *
 * ## 为什么与其余 7 个 provider 不同
 *
 * 那 7 个都是「返回 loginUrl → 前端 window.open → 轮询 login.poll」。
 * 短信登录**没有 URL 可打开**，故走「发验证码 → 用户输入 → 提交」三步，
 * 由 Channel Pack 渲染表单（见 `loginMode: 'sms'` 契约）。
 *
 * ## 端点与请求体
 *
 * ```
 * POST {accountBase}/login/phone/sendMsgCode   { base, param:{ ccode, phone, expire:300 } }
 * POST {accountBase}/login/phone/checkCode     { base, param:{ ccode, phone, mcode, msgid, expire:1209600 } }
 * ```
 *
 * ⚠️ 认证是 **HMAC-SHA1 签名**（`Authorization: account {ak}:{sig}`），
 * 不是 Bearer。见 `loomy-sign.ts`。
 * ⚠️ body 必须**先序列化成字符串**，签名与发送共用同一个字符串 ——
 * 二次序列化会改变字节（键序/空格）导致签名失效。
 * ⚠️ `ua` 硬编码 `Loomy|Desktop|Electron|macOS`，Windows 上也是这个值。
 */

import { randomUUID } from 'node:crypto'
import { LOOMY_REQUEST_TIMEOUT_MS, parseLoomyEnvelope } from './loomy.js'
import { loomyAuthHeaders } from './loomy-sign.js'
import type { LoomyProduct } from './loomy-product.js'

/** 短信验证码有效期（秒）。 */
export const LOOMY_SMS_CODE_TTL_SECONDS = 300

/**
 * 登录会话有效期（秒）= 14 天。
 *
 * 依据 `account-service.js:391` 的 `expire: 14 * 24 * 3600`。
 * ⚠️ 这只是向服务端**声明**的有效期，响应里不带到期时间戳，
 * 故凭据的 `expires_at` 由本地按此推算。
 */
export const LOOMY_SESSION_TTL_SECONDS = 1_209_600

/** 一次成功登录的结果。 */
export interface LoomyLoginResult {
  /** 32 位小写 hex 的讯飞 session。 */
  session: string
  /** 讯飞用户 id。 */
  userid: string
}

/**
 * 构建账号端点的请求体信封 `{ base, param }`。
 *
 * 依据 `account-service.js:441-450`。`traceid` 每次调用重新生成
 * （去掉连字符的 uuid，32 位 hex）。
 */
export function buildLoomyAccountBody(
  product: LoomyProduct,
  param: Record<string, unknown>,
): Record<string, unknown> {
  return {
    base: {
      appid: product.appId,
      modelid: 'Web',
      version: '1.0.0',
      devid: 'web',
      // ⚠️ 硬编码 macOS：客户端在 Windows 上发的也是这个值，照抄不要改。
      ua: 'Loomy|Desktop|Electron|macOS',
      traceid: randomUUID().replace(/-/g, ''),
    },
    param,
  }
}

/**
 * 发一次账号端点请求并拆信封。
 *
 * ⚠️ body 序列化一次、签名与发送共用 —— 这是签名能通过的前提。
 */
async function postLoomyAccount(
  path: string,
  body: Record<string, unknown>,
  product: LoomyProduct,
  fetcher: typeof fetch,
): Promise<unknown> {
  const serialized = JSON.stringify(body)
  const headers = loomyAuthHeaders({
    accessKeyId: product.accessKeyId,
    accessKeySecret: product.accessKeySecret,
    method: 'POST',
    path,
    body: serialized,
    contentType: 'application/json',
  })

  let response: Response
  try {
    response = await fetcher(`${product.accountBase}${path}`, {
      method: 'POST',
      headers,
      body: serialized,
      signal: AbortSignal.timeout(LOOMY_REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    throw new Error(
      `讯飞账号请求失败（${path}）：${error instanceof Error ? error.message : String(error)}`,
    )
  }

  let parsed: unknown
  try {
    parsed = await response.json()
  } catch {
    throw new Error(`讯飞账号响应不是 JSON（${path}，HTTP ${response.status}）`)
  }

  const envelope = parseLoomyEnvelope<Record<string, unknown>>(parsed)
  if (!envelope.ok) {
    // 账号端点的鉴权错误码与业务端点不同（实测 `020002` 也是登录态问题），
    // 但对本模块而言都是「这次调用失败」，直接透传 desc 即可 ——
    // 上层据文案判断「验证码错误」还是「手机号格式不正确」。
    throw new Error(envelope.message.length > 0 ? envelope.message : `讯飞账号请求失败（${path}）`)
  }
  return envelope.data
}

/**
 * 下发短信验证码。
 *
 * @returns `msgid` —— 提交验证码时必须原样带回。
 * @throws 手机号格式错误、频率限制、网络失败等（消息含服务端 `desc`）。
 */
export async function sendLoomySmsCode(
  phone: string,
  product: LoomyProduct,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const body = buildLoomyAccountBody(product, {
    ccode: '86',
    phone,
    expire: LOOMY_SMS_CODE_TTL_SECONDS,
  })
  const data = await postLoomyAccount('/login/phone/sendMsgCode', body, product, fetcher)
  const msgid = typeof (data as Record<string, unknown> | undefined)?.msgid === 'string'
    ? String((data as Record<string, unknown>).msgid)
    : ''
  if (msgid.length === 0) {
    // 不返回空串：上层会拿它去登录，服务端必然报「msgid 无效」，
    // 用户看到的将是一个与真实原因无关的错误。
    throw new Error('短信验证码响应缺少 msgid')
  }
  return msgid
}

/**
 * 用短信验证码登录。
 *
 * @returns `{ session, userid }`。
 * @throws 验证码错误/过期、缺少字段、网络失败。
 */
export async function loginLoomyBySmsCode(
  phone: string,
  code: string,
  msgid: string,
  product: LoomyProduct,
  fetcher: typeof fetch = fetch,
): Promise<LoomyLoginResult> {
  const body = buildLoomyAccountBody(product, {
    ccode: '86',
    phone,
    mcode: code,
    msgid,
    expire: LOOMY_SESSION_TTL_SECONDS,
  })
  const data = await postLoomyAccount('/login/phone/checkCode', body, product, fetcher)
  const record = (data ?? {}) as Record<string, unknown>
  const session = typeof record.session === 'string' ? record.session : ''
  const userid = typeof record.userid === 'string' ? record.userid : ''
  if (session.length === 0) throw new Error('登录响应缺少 session')
  if (userid.length === 0) throw new Error('登录响应缺少 userid')
  return { session, userid }
}
