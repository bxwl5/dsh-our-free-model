/**
 * Loomy 画图 / 改图模块（`loomy-images.ts`）—— 上游契约与错误透传。
 *
 * 不触网：全部用假 fetch 断言「发出去的请求长什么样」与「回来的 JSON 怎么解」。
 * 上游对现有账号一律 406（权益），真实调用由部署环境验证。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'

const sourceRoot = new URL('../vendor/channel-pack/src/', import.meta.url).href
const kernel = new URL('./lib/channel-pack-kernel.mjs', import.meta.url).href
const ts = (await import('typescript')).default
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ofm-loomy-images-'))
process.env.DSH_HOME = scratch
process.env.DSH_CHANNEL_PACK_STATE_DIR = scratch

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@deepseek-ai/')) return { url: kernel, shortCircuit: true }
    if (context.parentURL?.startsWith(sourceRoot) && specifier.startsWith('.') && specifier.endsWith('.js')) {
      const url = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL).href
      if (fs.existsSync(fileURLToPath(url))) return { url, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url.startsWith(sourceRoot) && url.endsWith('.ts')) {
      return {
        format: 'module',
        shortCircuit: true,
        source: ts.transpileModule(fs.readFileSync(fileURLToPath(url), 'utf8'), {
          compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
          fileName: fileURLToPath(url),
        }).outputText,
      }
    }
    return nextLoad(url, context)
  },
})

const {
  generateLoomyImage, editLoomyImage, loomyImageHeaders,
  LOOMY_IMAGE_GENERATIONS_PATH, LOOMY_IMAGE_EDITS_PATH, loomyImageErrorCode,
} = await import('../vendor/channel-pack/src/loomy-images.ts')

const product = { apiBase: 'https://loomyad.xunfei.cn/api/v1' }
const credential = { access_token: 'tok-123', userid: 'u1', phone: '16689531671', expires_at: 0 }

/** 记录请求并回一个可控响应。 */
function fakeFetch(response) {
  const calls = []
  const fetcher = async (url, init) => {
    calls.push({ url, init })
    return {
      ok: response.status >= 200 && response.status < 300,
      status: response.status,
      text: async () => response.body,
      headers: new Headers({ 'content-type': 'application/json' }),
    }
  }
  return { fetcher, calls }
}

// ① 请求头：图片端点不能发 SSE 的 Accept，且必须带 Bearer + token 两个头
const headers = loomyImageHeaders('abc')
assert.equal(headers.Accept, 'application/json')
assert.equal(headers.Authorization, 'Bearer abc')
assert.equal(headers.token, 'abc')

// ② 生图：URL / JSON body / charset / 解析 data[].url + points_consumed
{
  const ok = { status: 200, body: JSON.stringify({ data: [{ url: 'https://img/x.png' }], points_consumed: 7 }) }
  const { fetcher, calls } = fakeFetch(ok)
  const out = await generateLoomyImage({ credential, product, model: 'doubao-seedream-5-lite', prompt: '一只猫', n: 1, size: '1024x1024', fetcher })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, product.apiBase + LOOMY_IMAGE_GENERATIONS_PATH)
  assert.equal(calls[0].init.method, 'POST')
  assert.match(calls[0].init.headers['Content-Type'], /charset=utf-8/)
  assert.equal(calls[0].init.headers.Accept, 'application/json')
  const body = JSON.parse(calls[0].init.body)
  assert.equal(body.model, 'doubao-seedream-5-lite')
  assert.equal(body.prompt, '一只猫')
  assert.equal(body.n, 1)
  assert.equal(body.size, '1024x1024')
  assert.equal(out.images.length, 1)
  assert.equal(out.images[0].url, 'https://img/x.png')
  assert.equal(out.pointsConsumed, 7)
  console.log('ok  生图：URL/JSON/charset/解析 data[].url + points_consumed')
}

// ③ 406（权益）：把厂商原话透出来，并保留 status
{
  const body = JSON.stringify({ error: { code: 406, message: '当前账号暂不支持图片生成', type: 'permission_error' } })
  const { fetcher } = fakeFetch({ status: 406, body })
  await assert.rejects(
    () => generateLoomyImage({ credential, product, model: 'doubao-seedream-5-lite', prompt: 'x', fetcher }),
    (error) => {
      assert.match(error.message, /当前账号暂不支持图片生成/)
      assert.equal(error.status, 406)
      assert.equal(loomyImageErrorCode(error.status), 'UNSUPPORTED')
      return true
    },
  )
  console.log('ok  406 权益错误：厂商原话透传 + status 保留')
}

// ④ 改图：multipart，model/prompt/image 三件套，不手写 Content-Type
{
  const ok = { status: 200, body: JSON.stringify({ data: [{ b64_json: 'AA==' }] }) }
  const { fetcher, calls } = fakeFetch(ok)
  const out = await editLoomyImage({
    credential, product, model: 'doubao-seedream-5-lite', prompt: '把背景改成雪景',
    image: new Uint8Array([1, 2, 3]), mimeType: 'image/png', fetcher,
  })
  assert.equal(calls[0].url, product.apiBase + LOOMY_IMAGE_EDITS_PATH)
  assert.ok(calls[0].init.body instanceof FormData, '改图必须发 multipart')
  assert.equal(calls[0].init.headers['Content-Type'], undefined, '不能手写 Content-Type（boundary 由运行时给）')
  const form = calls[0].init.body
  assert.equal(form.get('model'), 'doubao-seedream-5-lite')
  assert.equal(form.get('prompt'), '把背景改成雪景')
  assert.ok(form.get('image') instanceof Blob, 'image 必须是文件块')
  assert.equal(out.images[0].base64, 'AA==')
  console.log('ok  改图：multipart（model/prompt/image，不手写 Content-Type）')
}

// ⑤ 非 JSON 响应不伪装成功
{
  const { fetcher } = fakeFetch({ status: 200, body: '<html>bad gateway</html>' })
  await assert.rejects(
    () => generateLoomyImage({ credential, product, model: 'm', prompt: 'x', fetcher }),
    /不是 JSON/,
  )
  console.log('ok  非 JSON 响应：明确报错而不是返回空图')
}

console.log('loomy-images: 5/5 checks passed')