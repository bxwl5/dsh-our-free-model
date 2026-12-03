/** 临时探针：验证 CodeArts 的 418 WAF 拦截是否与 `maas_type: benefit` 头相关。跑完即删。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { registerHooks, createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)
const ts = require('typescript')
const sourceRoot = new URL('../vendor/channel-pack/src/', import.meta.url).href
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ofm-ca-'))
const kernel = path.join(scratch, 'kernel.mjs')
fs.writeFileSync(kernel, `
export class LlmAdapter {}
export class LlmError extends Error { constructor(message, code) { super(message); this.code = code } }
export const ReasoningEffortId = v => v
export const ToolCallId = v => v
export const CONTEXT_WINDOW_EXCEEDED_CODE = 'CONTEXT_WINDOW_EXCEEDED'
export const EMPTY_RESPONSE_CODE = 'EMPTY_RESPONSE'
export const isContextWindowExceededError = () => false
`)
const kernelUrl = pathToFileURL(kernel).href
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/dsh-llm') return { url: kernelUrl, shortCircuit: true }
    if (specifier.startsWith('@deepseek-ai/')) return { url: kernelUrl, shortCircuit: true }
    if (context.parentURL?.startsWith(sourceRoot) && specifier.endsWith('.js')) {
      const url = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL).href
      if (fs.existsSync(fileURLToPath(url))) return { url, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url.startsWith(sourceRoot) && url.endsWith('.ts')) {
      const source = fs.readFileSync(fileURLToPath(url), 'utf8')
      return {
        format: 'module',
        source: ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }, fileName: fileURLToPath(url) }).outputText,
        shortCircuit: true,
      }
    }
    return nextLoad(url, context)
  },
})

const { signRequestHuawei } = await import('../vendor/channel-pack/src/sign.ts')
const yaml = (await import('node:module')).default // unused

const refsFile = '/home/kuye/.dsh/.credentials.yaml'
const raw = fs.readFileSync(refsFile, 'utf8')
// 极简 YAML 取值：只取 refs 段里 CODEARTS_ACCOUNT_* 的单引号 JSON 串。
const cred = (() => {
  const match = /CODEARTS_ACCOUNT_2724407B:\s*'(.+?)'\s*$/m.exec(raw)
  if (match === null) throw new Error('credential not found')
  return JSON.parse(match[1])
})()

const URL_BASE = 'https://snap-access.cn-north-4.myhuaweicloud.com/api/v2/chat/completions'
const CHAT_ID = 'probe-chat-1'
const SESSION_ID = 'probe-session-1'

async function probe(model, benefit) {
  const body = JSON.stringify({
    model,
    messages: [{ role: 'user', content: '你好' }],
    stream: true,
    prompt_cache_key: SESSION_ID,
    include: ['reasoning.encrypted_content'],
    reasoning_summary: 'auto',
    max_tokens: 65536,
    tools: [{ type: 'function', function: { name: 'bash', description: 'Run a shell command', parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] } } }],
  })
  const extra = benefit ? { maas_type: 'benefit' } : undefined
  const signed = await signRequestHuawei(cred.access_key_id, cred.secret_access_key, cred.security_token, 'POST', URL_BASE, new TextEncoder().encode(body), extra)
  const headers = new Headers()
  signed.forEach((value, key) => { if (key !== 'content-type') headers.set(key, value) })
  headers.set('Content-Type', 'application/json')
  headers.set('Chat-Id', CHAT_ID)
  headers.set('Session-Id', SESSION_ID)
  headers.set('lang', 'en')
  const response = await fetch(URL_BASE, { method: 'POST', headers, body })
  const text = await response.text()
  const waf = /CloudWAF|访问被拦截|疑似攻击/.test(text)
  console.log(`model=${model} benefit=${benefit ? 'yes' : 'no '} status=${response.status} waf=${waf ? 'YES' : 'no '} head=${text.replace(/\s+/g, ' ').slice(0, 90)}`)
}

await probe('glm-5.3-flash', true)
await probe('deepseek-v4.1-flash-1017', true)
await probe('speed', false)
fs.rmSync(scratch, { recursive: true, force: true })
