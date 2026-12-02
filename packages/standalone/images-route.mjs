/**
 * 画图 / 改图对外路由（OpenAI 兼容）—— 2026-12-02 方案 A 的最后一块。
 *
 * ## 端点
 *
 * - `POST /v1/images/generations`（JSON）：`{model, prompt, n?, size?}`
 * - `POST /v1/images/edits`（multipart）：`image` 文件 + `prompt` + `model`
 *
 * `model` 形如 `loomy/doubao-seedream-5-lite`（与对话模型同一套 `<provider>/<id>`）。
 *
 * ## 为什么单独一个模块
 *
 * `management.handleRequest` 是**面板**路由（cookie 鉴权），推理接口走的是
 * forward 的 API Key 语义。图片端点和 `/v1/chat/completions` 一样属于推理面，
 * 故用独立 handler 挂在 forward 的 `handleRequest` 链最前面，鉴权口径与
 * forward 保持一致（`settings.forwardKey`）。
 *
 * ## 已知限制
 *
 * 三个现有 Loomy 账号生图实测 `406 当前账号暂不支持图片生成`（权益）。本路由
 * 如实返回 406 与厂商原话，不伪装成功。
 */
import { Readable } from 'node:stream'

/** 两条端点的路径（不含尾部斜杠差异，比较前会归一）。 */
export const IMAGE_GENERATION_PATH = '/v1/images/generations'
export const IMAGE_EDIT_PATH = '/v1/images/edits'

const MAX_BODY_BYTES = 32 * 1024 * 1024

/** 把 Node 的 IncomingMessage 读成 Buffer（带上限）。 */
async function readAll(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('请求体过大'), { statusCode: 413 })
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

/** OpenAI 风格的错误响应。 */
function fail(res, statusCode, message, code = 'invalid_request_error') {
  const body = JSON.stringify({ error: { message, type: statusCode >= 500 ? 'server_error' : 'invalid_request_error', code } })
  res.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(body)
  return true
}

/** 校验 API Key（与 forward 同口径：`Authorization: Bearer <key>` 或 `x-api-key`）。 */
function authorized(req, key) {
  if (typeof key !== 'string' || key.length === 0) return true
  const bearer = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization ?? ''))?.[1]
  const header = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'] : undefined
  return bearer === key || header === key
}

/** `<provider>/<model>` → `{ provider, model }`。 */
function parseModel(raw) {
  const text = typeof raw === 'string' ? raw.trim() : ''
  const slash = text.indexOf('/')
  if (slash <= 0 || slash === text.length - 1) return undefined
  return { provider: text.slice(0, slash), model: text.slice(slash + 1) }
}

/** 解析 multipart（Node 22 的 Request/FormData，零依赖）。 */
async function readMultipart(req) {
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (typeof value === 'string') headers.set(name, value)
    else if (Array.isArray(value)) headers.set(name, value.join(', '))
  }
  const request = new Request('http://127.0.0.1/v1/images/edits', {
    method: 'POST',
    headers,
    body: Readable.toWeb(req),
    duplex: 'half',
  })
  return await request.formData()
}

/**
 * 创建图片路由 handler。
 *
 * @param {object} options
 * @param {() => { forwardKey?: string }} options.config - 读当前设置（API Key）。
 * @param {(call: object) => Promise<{ images: Array<{url?:string; base64?:string}>, pointsConsumed?: number }>} options.image - 转发到渠道 Worker。
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<boolean>}
 */
export function createImageRoute({ config, image }) {
  return async function handleImageRoute(req, res) {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname.replace(/\/+$/, '') || '/'
    if (path !== IMAGE_GENERATION_PATH && path !== IMAGE_EDIT_PATH) return false
    if (req.method !== 'POST') return fail(res, 405, `方法不允许：${req.method}`)

    const settings = config() ?? {}
    if (!authorized(req, settings.forwardKey)) return fail(res, 401, 'missing or invalid API key', 'invalid_api_key')

    let call
    try {
      if (path === IMAGE_GENERATION_PATH) {
        const body = JSON.parse((await readAll(req)).toString('utf8') || '{}')
        call = { kind: 'generate', ...body }
      } else {
        const form = await readMultipart(req)
        const file = form.get('image')
        if (!(file instanceof Blob)) return fail(res, 400, '缺少 image 文件字段')
        call = {
          kind: 'edit',
          model: String(form.get('model') ?? ''),
          prompt: String(form.get('prompt') ?? ''),
          ...form.get('n') === null ? {} : { n: Number(form.get('n')) },
          ...form.get('size') === null ? {} : { size: String(form.get('size')) },
          imageBase64: Buffer.from(await file.arrayBuffer()).toString('base64'),
          ...typeof file.name === 'string' && file.name.length > 0 ? { imageName: file.name } : {},
          ...file.type.length > 0 ? { mimeType: file.type } : {},
        }
      }
    } catch (error) {
      const status = Number(error?.statusCode)
      return fail(res, Number.isInteger(status) && status >= 400 && status <= 599 ? status : 400, String(error?.message ?? error))
    }

    const route = parseModel(call.model)
    if (route === undefined) return fail(res, 400, 'model 必须是 <provider>/<id> 形式')
    if (typeof call.prompt !== 'string' || call.prompt.trim().length === 0) return fail(res, 400, 'prompt 不能为空')

    try {
      const result = await image({ ...call, provider: route.provider, model: route.model })
      const data = (result?.images ?? []).map(entry => ({
        ...typeof entry.url === 'string' ? { url: entry.url } : {},
        ...typeof entry.base64 === 'string' ? { b64_json: entry.base64 } : {},
      }))
      if (data.length === 0) return fail(res, 502, '上游没有返回图片', 'empty_result')
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(JSON.stringify({
        created: Math.floor(Date.now() / 1000),
        data,
        ...typeof result?.pointsConsumed === 'number' ? { points_consumed: result.pointsConsumed } : {},
      }))
      return true
    } catch (error) {
      const status = Number(error?.status) || Number(error?.statusCode) || 502
      const message = String(error?.message ?? error)
      return fail(res, status, message, status === 406 ? 'permission_error' : 'server_error')
    }
  }
}