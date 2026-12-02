/**
 * Loomy（讯飞）**画图 / 改图**：`POST {apiBase}/images/generations|edits`。
 *
 * ## 来源与实测状态（2026-12-02）
 *
 * - 生图契约来自 magpie 的 `@magpie-community/opencode-loomy-auth`：JSON body
 *   原样透传、`Accept: application/json`（不是 SSE）、回答是普通 JSON。
 * - **改图没有先例**：magpie 明说 `/images/edits` 未实测（它的改图是 multipart，
 *   上游收不收无从得知）。这里按 OpenAI 的 multipart 形态实现，错误一律透传
 *   上游原话，不伪装成功。
 * - ⚠️ 三个现有账号实测 `POST /images/generations` 全部回
 *   `406 当前账号暂不支持图片生成`（权益问题，不是请求体问题）。所以本模块
 *   上线时对这批账号会优雅失败；等账号有生图权益即自动可用。
 *
 * ## 为什么单独一个模块
 *
 * `LlmAdapter` 只有 chat 语义（`DSH` 的 `llm` 服务没有生图接口），所以图片
 * 走自己的入口，复用同一套凭据与错误映射，不把 chat adapter 撑成两副语义。
 *
 * @module vendor/channel-pack/src/loomy-images
 */
import { directFetch } from './direct-fetch.js'
import type { LoomyCredential } from './loomy.js'
import type { LoomyProduct } from './loomy-product.js'

/** 生图端点。 */
export const LOOMY_IMAGE_GENERATIONS_PATH = '/images/generations'
/** 改图端点。 */
export const LOOMY_IMAGE_EDITS_PATH = '/images/edits'

/**
 * 图片端点的请求头。
 *
 * ⚠️ 与 chat 不同：这里**不能**发 `Accept: text/event-stream`（图片是普通 JSON），
 * 且同样带 `charset=utf-8` —— 与 `loomyChatHeaders` 保持同一口径。
 */
export function loomyImageHeaders(token: string): Record<string, string> {
  return {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
    token,
  }
}

/** 一张生成结果。上游给 URL（也兼容 b64）。 */
export interface LoomyImageResult {
  /** 图片地址（`data[].url`）。 */
  url?: string
  /** base64（`data[].b64_json`，若上游返回）。 */
  base64?: string
}

/** 画图/改图的统一返回。 */
export interface LoomyImageResponse {
  images: readonly LoomyImageResult[]
  /** 本次消耗的积分（上游 `points_consumed`，没有就不写）。 */
  pointsConsumed?: number
  /** 上游对模型/尺寸的回显（有则透传，便于排障）。 */
  raw?: Record<string, unknown>
}

/** 调用参数（生图与改图共用）。 */
export interface LoomyImageOptions {
  credential: LoomyCredential
  product: LoomyProduct
  /** 上游模型 id（如 `doubao-seedream-5-lite`）。 */
  model: string
  prompt: string
  /** 张数（上游默认 1）。 */
  n?: number
  /** 尺寸（如 `1024x1024`）。 */
  size?: string
  fetcher?: typeof fetch
  signal?: AbortSignal
}

/** 上游错误 → 可读异常（保留 HTTP 状态与厂商原话）。 */
function toError(status: number, body: string): Error {
  let message = body
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>
    const error = parsed.error as Record<string, unknown> | undefined
    const text = error?.message ?? parsed.message ?? parsed.desc
    if (typeof text === 'string' && text.length > 0) message = text
  } catch {
    // 非 JSON：保留原文（截断，避免把整页 HTML 抛给用户）。
    message = body.slice(0, 300)
  }
  return Object.assign(new Error(`loomy: ${message}`), {
    status,
    // `LlmError` 的 code 由上层映射；这里只保证 `status` 与文案可用。
  })
}

/** 把上游响应解成统一形状。 */
function toResponse(payload: unknown): LoomyImageResponse {
  const record = typeof payload === 'object' && payload !== null
    ? payload as Record<string, unknown>
    : {}
  const data = Array.isArray(record.data) ? record.data : []
  const images: LoomyImageResult[] = []
  for (const item of data) {
    if (typeof item !== 'object' || item === null) continue
    const entry = item as Record<string, unknown>
    const url = typeof entry.url === 'string' && entry.url.length > 0 ? entry.url : undefined
    const base64 = typeof entry.b64_json === 'string' && entry.b64_json.length > 0 ? entry.b64_json : undefined
    if (url === undefined && base64 === undefined) continue
    images.push({ ...url === undefined ? {} : { url }, ...base64 === undefined ? {} : { base64 } })
  }
  const points = record.points_consumed
  return {
    images,
    ...typeof points === 'number' ? { pointsConsumed: points } : {},
    raw: record,
  }
}

/** 文生图。 */
export async function generateLoomyImage(options: LoomyImageOptions): Promise<LoomyImageResponse> {
  const fetcher = options.fetcher ?? directFetch
  const body = {
    model: options.model,
    prompt: options.prompt,
    ...options.n === undefined ? {} : { n: options.n },
    ...options.size === undefined ? {} : { size: options.size },
  }
  const response = await fetcher(
    `${options.product.apiBase}${LOOMY_IMAGE_GENERATIONS_PATH}`,
    {
      method: 'POST',
      headers: {
        ...loomyImageHeaders(options.credential.access_token),
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify(body),
      ...options.signal === undefined ? {} : { signal: options.signal },
    },
  )
  const text = await response.text()
  if (!response.ok) throw toError(response.status, text)
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error(`loomy: 生图响应不是 JSON（HTTP ${response.status}）`)
  }
  return toResponse(parsed)
}

/**
 * 改图（图生图）。
 *
 * ⚠️ 上游契约**未实测**（magpie 也没做）。按 OpenAI multipart 形态发送：
 * `image`（文件）+ `prompt` + `model`。若上游不认，会原样抛出它的错误文案，
 * 调用方据此提示，而不是返回一张「假成功」的图。
 */
export async function editLoomyImage(
  options: LoomyImageOptions & { image: Blob | Uint8Array; imageName?: string; mimeType?: string },
): Promise<LoomyImageResponse> {
  const fetcher = options.fetcher ?? directFetch
  const form = new FormData()
  form.set('model', options.model)
  form.set('prompt', options.prompt)
  if (options.n !== undefined) form.set('n', String(options.n))
  if (options.size !== undefined) form.set('size', options.size)
  // ⚠️ `Uint8Array<ArrayBufferLike>` 不能直接当 `BlobPart`（可能落在
  // SharedArrayBuffer 上）—— 切出独立的 ArrayBuffer 再交给 Blob。
  const blob = options.image instanceof Blob
    ? options.image
    : new Blob(
        [options.image.buffer.slice(
          options.image.byteOffset,
          options.image.byteOffset + options.image.byteLength,
        ) as ArrayBuffer],
        { type: options.mimeType ?? 'image/png' },
      )
  form.set('image', blob, options.imageName ?? 'image.png')

  const response = await fetcher(
    `${options.product.apiBase}${LOOMY_IMAGE_EDITS_PATH}`,
    {
      method: 'POST',
      // ⚠️ 不手动设 Content-Type：multipart 的 boundary 必须由运行时生成。
      headers: loomyImageHeaders(options.credential.access_token),
      body: form,
      ...options.signal === undefined ? {} : { signal: options.signal },
    },
  )
  const text = await response.text()
  if (!response.ok) throw toError(response.status, text)
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error(`loomy: 改图响应不是 JSON（HTTP ${response.status}）`)
  }
  return toResponse(parsed)
}

/** 供上层把上游错误映射成 `LlmError`（与 chat 同口径）。 */
export function loomyImageErrorCode(status: number): string {
  if (status === 401 || status === 403) return 'AUTH'
  if (status === 406) return 'UNSUPPORTED'
  if (status === 402) return 'QUOTA_EXCEEDED'
  if (status === 429) return 'RATE_LIMIT'
  if (status >= 500) return 'SERVER'
  return 'BAD_REQUEST'
}