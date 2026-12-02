/** 画图/改图对外路由：鉴权、形状、错误透传。 */
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { createImageRoute, IMAGE_GENERATION_PATH } from '../packages/standalone/images-route.mjs'

function fakeReq({ method = 'POST', url, headers = {}, body = '' }) {
  const req = Readable.from([Buffer.from(body, 'utf8')])
  req.method = method
  req.url = url
  req.headers = headers
  return req
}

function fakeRes() {
  const state = { status: 0, headers: {}, body: '' }
  return {
    state,
    writeHead(status, headers) { state.status = status; Object.assign(state.headers, headers ?? {}) },
    end(chunk) { if (chunk !== undefined) state.body += String(chunk) },
  }
}

const KEY = 'ofm-test-key'
const config = () => ({ forwardKey: KEY })
const seen = []
const image = async (call) => { seen.push(call); return { images: [{ url: 'https://img/x.png' }], pointsConsumed: 3 } }
const route = createImageRoute({ config, image })

// ① 非图片路径：放行给后面的 handler
{
  const handled = await route(fakeReq({ url: '/v1/chat/completions' }), fakeRes())
  assert.equal(handled, false)
  console.log('ok  非图片路径不接管')
}

// ② 正确 key + JSON → 200，模型拆成 provider/model，points_consumed 透传
{
  const res = fakeRes()
  const handled = await route(fakeReq({
    url: IMAGE_GENERATION_PATH,
    headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'loomy/doubao-seedream-5-lite', prompt: '一只猫', n: 1, size: '1024x1024' }),
  }), res)
  assert.equal(handled, true)
  assert.equal(res.state.status, 200)
  const payload = JSON.parse(res.state.body)
  assert.equal(payload.data[0].url, 'https://img/x.png')
  assert.equal(payload.points_consumed, 3)
  assert.equal(seen.at(-1).provider, 'loomy')
  assert.equal(seen.at(-1).model, 'doubao-seedream-5-lite')
  assert.equal(seen.at(-1).kind, 'generate')
  console.log('ok  JSON 生图：鉴权/拆分 provider/model/points_consumed')
}

// ③ 错误 key → 401
{
  const res = fakeRes()
  await route(fakeReq({ url: IMAGE_GENERATION_PATH, headers: { authorization: 'Bearer bad' }, body: '{}' }), res)
  assert.equal(res.state.status, 401)
  assert.match(JSON.parse(res.state.body).error.code, /invalid_api_key/)
  console.log('ok  错误 API Key → 401 invalid_api_key')
}

// ④ 上游 406 → 路由原样 406 + permission_error + 厂商原话
{
  const boom = createImageRoute({ config, image: async () => { throw Object.assign(new Error('loomy: 当前账号暂不支持图片生成'), { status: 406 }) } })
  const res = fakeRes()
  await boom(fakeReq({
    url: IMAGE_GENERATION_PATH,
    headers: { authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model: 'loomy/doubao-seedream-5-lite', prompt: 'x' }),
  }), res)
  assert.equal(res.state.status, 406)
  const payload = JSON.parse(res.state.body)
  assert.equal(payload.error.code, 'permission_error')
  assert.match(payload.error.message, /当前账号暂不支持图片生成/)
  console.log('ok  上游 406：状态与厂商原话原样透出')
}

// ⑤ 模型名缺 provider / prompt 为空 → 400
{
  const res = fakeReq({ url: IMAGE_GENERATION_PATH, headers: { authorization: `Bearer ${KEY}` }, body: JSON.stringify({ model: 'no-slash', prompt: 'x' }) })
  const out = fakeRes()
  await route(res, out)
  assert.equal(out.state.status, 400)
  const res2 = fakeReq({ url: IMAGE_GENERATION_PATH, headers: { authorization: `Bearer ${KEY}` }, body: JSON.stringify({ model: 'loomy/m', prompt: '  ' }) })
  const out2 = fakeRes()
  await route(res2, out2)
  assert.equal(out2.state.status, 400)
  console.log('ok  模型名/prompt 校验 → 400')
}

console.log('images-route: 5/5 checks passed')