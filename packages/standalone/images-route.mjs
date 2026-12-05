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

/** JSON 分支（/v1/images/generations）的请求体上限。 */
const MAX_BODY_BYTES = 32 * 1024 * 1024
/**
 * multipart 分支（/v1/images/edits）的请求体上限。
 *
 * ★★ 2026-12-06 审查 P1：**原先这一支没有任何上限**。`MAX_BODY_BYTES` 只被
 * `readAll()` 用，而改图走的是 `readMultipart()` —— 整条流直接喂给 undici 的
 * `formData()`，没有任何计数。实测（真实 startStandalone + 独立客户端上传，
 * 采服务端 RSS 峰值）：
 *
 *       上传  8 MB → RSS +63 MB（放大 7.9×）
 *       上传 32 MB → RSS +179 MB（5.6×）
 *       上传 64 MB → RSS +350 MB（5.5×）
 *       上传 100 MB → RSS 破 1 GB
 *
 * 而 `docs/docker.md` 推荐的容器上限是 `--memory 500m` —— **一次普通的改图请求
 * 就能把容器打到 OOM**。这正是 12-05 那次事故的形态，且 `memory-trim` 对此无效
 * （它回收的是垃圾，这里是活引用）。该端点还在 LAN 中继的 `RELAY_PATHS` 里，
 * 所以任何持有 LAN key / forwardKey 的调用方都能触发。
 *
 * 图片本身 8–16 MB 已足够，这里取 20 MB（比单图上限宽松，容纳其它表单字段）。
 */
const MAX_MULTIPART_BYTES = 20 * 1024 * 1024
/** 单张图片的字节上限（转 base64 会再放大 4/3 倍，见下）。 */
const MAX_IMAGE_FILE_BYTES = 16 * 1024 * 1024

/**
 * 把 Node 的 IncomingMessage 读成 Buffer（**带上限**）。
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {number} [limit] 字节上限；超限抛 413
 */
async function readAll(req, limit = MAX_BODY_BYTES) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw Object.assign(new Error('请求体过大'), { statusCode: 413 })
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

/**
 * 解析 multipart（Node 22 的 `Request`/`FormData`，零依赖）。
 *
 * ★★ 2026-12-06 审查 P1：**必须自己数着读**，不能把 `req` 整条流直接交给
 * `formData()`。理由见 {@link MAX_MULTIPART_BYTES} 的实测数据：后者没有任何
 * 上限，100 MB 上传能把 RSS 顶破 1 GB，而容器只给 500 MB。
 *
 * 两道闸：
 * 1. **`content-length` 预检** —— 声明就超限的直接 413，连读都不读（省掉整条
 *    传输的带宽与内存）。声明缺失（chunked）时靠第 2 道兜住。
 * 2. **流式计数** —— 一边读一边累加，超限立刻 `req.destroy()` 并抛 413。
 *    读到的块喂给一个 `ReadableStream`，`formData()` 只看到这些块。
 *
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<FormData>}
 */
async function readMultipart(req) {
  const declared = Number(req.headers['content-length'])
  if (Number.isFinite(declared) && declared > MAX_MULTIPART_BYTES) {
    throw Object.assign(new Error(`请求体过大（${declared} 字节，上限 ${MAX_MULTIPART_BYTES}）`), { statusCode: 413 })
  }
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (typeof value === 'string') headers.set(name, value)
    else if (Array.isArray(value)) headers.set(name, value.join(', '))
  }
  // 声明缺失/撒谎都靠这一道：边读边数，超限即断流。
  let size = 0
  let overlimit = false
  const counted = new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of req) {
          size += chunk.length
          if (size > MAX_MULTIPART_BYTES) {
            overlimit = true
            req.destroy()
            controller.error(Object.assign(new Error(`请求体过大（超过 ${MAX_MULTIPART_BYTES} 字节）`), { statusCode: 413 }))
            return
          }
          controller.enqueue(new Uint8Array(chunk))
        }
        controller.close()
      } catch (error) {
        // 客户端中途断开：把错误交给 formData() 的调用方，别吞掉。
        if (!overlimit) controller.error(error)
      }
    },
  })
  const request = new Request('http://127.0.0.1/v1/images/edits', {
    method: 'POST',
    headers,
    body: counted,
    duplex: 'half',
  })
  try {
    return await request.formData()
  } catch (error) {
    // 超限时 undici 抛的是自己的解析错误，这里换成 413 让上层给出正确状态码。
    if (overlimit) throw Object.assign(new Error(`请求体过大（超过 ${MAX_MULTIPART_BYTES} 字节）`), { statusCode: 413 })
    throw error
  }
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
    /**
     * ★★ 2026-12-06 审查 P1：**总开关必须管到这里**。
     *
     * `service.mjs` 把图片路由排在 `handleRequest` 最前面 ⇒ 它先于
     * `src/forward.js` 里那道 `if (!settings.enabled)` 的门执行。原先这里只判
     * 路径/方法/鉴权，于是用户关掉「推理总开关」后：
     *   - `/v1/chat/completions` → 503（正确）
     *   - `/v1/images/*` → **照样进渠道 worker、照样出网扣额度**（错误）
     * 用户看到聊天变 503 会合理地认为服务已停用，实际还有一条能打上游、
     * 能扣账号额度的路径开着。口径与 forward 完全一致。
     */
    if (settings.enabled === false) {
      return fail(res, 503, 'the image listener is switched off in Our Free Model settings', 'service_unavailable')
    }

    let call
    try {
      if (path === IMAGE_GENERATION_PATH) {
        const body = JSON.parse((await readAll(req)).toString('utf8') || '{}')
        call = { kind: 'generate', ...body }
      } else {
        const form = await readMultipart(req)
        const file = form.get('image')
        if (!(file instanceof Blob)) return fail(res, 400, '缺少 image 文件字段')
        /**
         * 单张图片的大小闸，**必须在转 base64 之前**判。
         *
         * `file.arrayBuffer()` 拿一份原图，`.toString('base64')` 再生成一份
         * 4/3 倍的字符串 —— 8 MB 图 → 约 10.7 MB 常驻，两者同时存活到请求结束。
         * 所以图片字节本身要有独立上限（20 MB 的整体请求上限挡不住「一张 18 MB
         * 的图 + 其它字段」）。
         */
        if (file.size > MAX_IMAGE_FILE_BYTES) {
          return fail(res, 413, `图片过大（${file.size} 字节，上限 ${MAX_IMAGE_FILE_BYTES}）`)
        }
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