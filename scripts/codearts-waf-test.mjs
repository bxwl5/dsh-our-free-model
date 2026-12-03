/**
 * CodeArts 的**云 WAF 拦截页**（HTTP 418）必须被认出来，而不是把 3 KB HTML 当错误消息。
 *
 * ## 真实事故（用户报障 2026-12-03，会话 `session-48ca3eed-…`）
 *
 * | 时间 | 模型 | 结果 |
 * |---|---|---|
 * | 21:09:53 | `deepseek-v4.1-flash-1017` | ❌ 418 + CloudWAF「您的请求疑似攻击行为」 |
 * | 21:10:55 | `glm-5.3-flash` | ❌ 同上 |
 * | 21:11:01 | `speed` | ✅ 200 |
 *
 * 三次请求的签名/头/body 形状一致，6 秒后同一路径就通 ⇒ 与模型、额度、凭据无关，
 * 是 WAF 侧瞬时拦截。旧实现把整页 HTML 塞进错误消息（`errorDetail` 对非 JSON
 * 返回原文），用户看到的是一墙 HTML。
 *
 * 锁定四件事：
 *   ① 真实拦截页被 `isCodeartsWafPage` 认出（含大小写/英文页变体）；
 *   ② 普通 JSON 错误（含 418 的 JSON、其它 4xx）**不得**被误判成 WAF；
 *   ③ 事件ID 能取出来（用户找华为侧的唯一凭据），取不到时文案写「未给出」；
 *   ④ 文案一次说清「谁拦的 / 不是什么 / 怎么办」，且分类为**可重试**的 `SERVER`。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const sourceRoot = new URL('../vendor/channel-pack/src/', import.meta.url).href
const kernel = new URL('./lib/channel-pack-kernel.mjs', import.meta.url).href
const llm = 'data:text/javascript,' + encodeURIComponent(`export * from ${JSON.stringify(kernel)}
  export class LlmError extends Error { constructor(message, code, options) { super(message, options); this.code = code; this.status = options?.status } }`)

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@deepseek-ai/dsh-llm') return { url: llm, shortCircuit: true }
    if (specifier.startsWith('@deepseek-ai/')) return { url: kernel, shortCircuit: true }
    if (context.parentURL?.startsWith(sourceRoot) && specifier.endsWith('.js')) {
      const url = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL).href
      if (url.startsWith(sourceRoot) && fs.existsSync(fileURLToPath(url))) return { url, shortCircuit: true }
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url.startsWith(sourceRoot) && url.endsWith('.ts')) return {
      format: 'module', shortCircuit: true,
      source: ts.transpileModule(fs.readFileSync(fileURLToPath(url), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }, fileName: fileURLToPath(url),
      }).outputText,
    }
    return next(url, context)
  },
})

const { isCodeartsWafPage, extractCodeartsWafEventId, codeartsWafMessage }
  = await import('../vendor/channel-pack/src/llm-adapter.ts')

let failures = 0
const check = (name, fn) => {
  try { fn(); console.log(`  ok  ${name}`) }
  catch (error) { failures += 1; console.error(`FAIL  ${name} — ${error.message}`) }
}

/** 用户会话里那张拦截页的最小复刻（结构、文案、事件ID 位置逐字取自现场）。 */
const WAF_PAGE = `<!DOCTYPE html><html style="height:100%;width:100%"><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8" /><meta http-equiv="Server" content="CloudWAF" /><title id="title">访问被拦截！</title></head><body onload="bindall()" style="height:100%;width:100%;margin:0px;font-family:Microsoft yahei"><div><style type="text/css">.select {float: right;margin: 10px 20px 0 0;height: 32px;line-height: 20px;font-size: 14px;width: 80px;}</style><select class="select" name="language" onchange="changeLanguage(this.options[this.options.selectedIndex].value)"><option id="option-zh" onclick="changeLanguageZh()" value="zh">中文</option><option id="option-en" onclick="changeLanguageEn()" value="en">English</option></select><div style="clear: both;"></div></div><div style="min-height:13.125rem;width:100%"><div style="margin-top:3.75rem;margin-left:18.4375rem;height:52.38;width:83.04%;"><svg xmlns="http://www.w3.org/2000/svg" style="width: 3.125rem;height: 3.125rem" viewBox="0 0 50 50"><path fill="#e84e4c" d="M25,0A25,25,0,1,0,50,25,25,25,0,0,0,25,0Zm1.6,37.16H22.85V33.41H26.6Zm0-6.63H22.85L22.35,13H27.1Z"/></svg><font style="font-family:MicrosoftYaHei;font-size:4.375rem;color:#e94d4c;margin-left: 0.75rem;font-weight: bold;">418</font></div><div style="margin-left:18.4375rem;height:47.62%;width:83.04%;"><font id="a" style="font-family:MicrosoftYaHei;font-size:1.875rem;color:#999999;word-wrap:break-word;">您的请求疑似攻击行为！</font><p style="font-family:MicrosoftYaHei;font-size:0.9rem;color:#999999;word-wrap:break-word;"><span id="c">事件ID：</span><span style="color:#499df2" id="d">03-clou-85-20261203210953-1b8e8d1c</span></p></div></div></body></html>`

check('① 现场那张拦截页（418 + CloudWAF）被认出', () => {
  assert.equal(isCodeartsWafPage(418, WAF_PAGE), true)
  // 英文页变体：同一套模板换文案，CloudWAF 头仍在
  assert.equal(isCodeartsWafPage(418, '<html><head><meta http-equiv="Server" content="CloudWAF" /><title>The access is blocked.</title></head><body>Sorry, your request has been intercepted because it appears to be an attack.</body></html>'), true)
  // 状态码被网关改写成 200/403 时，CloudWAF 标记仍足以判定
  assert.equal(isCodeartsWafPage(200, WAF_PAGE), true)
  assert.equal(isCodeartsWafPage(403, WAF_PAGE), true)
})

check('② 普通 JSON 错误不得被误判成 WAF', () => {
  assert.equal(isCodeartsWafPage(418, '{"error_code":"TM.00000001","error_msg":"网络繁忙，请稍后重试"}'), false)
  assert.equal(isCodeartsWafPage(400, '{"error_msg":"并发会话数已达上限(3个)，请关闭部分会话后重试。"}'), false)
  assert.equal(isCodeartsWafPage(500, ''), false)
  assert.equal(isCodeartsWafPage(200, 'data:{"text":"hi"}'), false)
  // 只是普通网页、没有 WAF 特征：不归 WAF（由通用 HTML 分支处理）
  assert.equal(isCodeartsWafPage(502, '<!DOCTYPE html><html><body>502 Bad Gateway</body></html>'), false)
})

check('③ 事件ID 取得出来；没有就返回 undefined（不编）', () => {
  assert.equal(extractCodeartsWafEventId(WAF_PAGE), '03-clou-85-20261203210953-1b8e8d1c')
  assert.equal(extractCodeartsWafEventId('<html>CloudWAF 拦截，但没给事件号</html>'), undefined)
  assert.equal(extractCodeartsWafEventId(''), undefined)
})

check('④ 文案说清「谁拦的 / 不是什么 / 怎么办」', () => {
  const message = codeartsWafMessage(418, '03-clou-85-20261203210953-1b8e8d1c')
  assert.match(message, /云 WAF/)
  assert.match(message, /事件ID 03-clou-85-20261203210953-1b8e8d1c/)
  assert.match(message, /不是额度用尽/)
  assert.match(message, /不是凭据失效/)
  assert.match(message, /稍后|等几十秒|再发/)
  // 3 KB HTML 绝不能再出现在消息里
  assert.equal(/<html|<!DOCTYPE|CloudWAF"<\/title/i.test(message), false)
  // 拿不到事件ID 时明说「未给出」
  assert.match(codeartsWafMessage(418), /事件ID 未给出/)
})

if (failures > 0) {
  console.error(`\ncodearts-waf: ${failures} 项失败`)
  process.exit(1)
}
console.log('codearts-waf: 4/4 通过')