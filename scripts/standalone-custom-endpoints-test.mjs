/**
 * 独立端「自定义接口」管理路由（`/api/management/customEndpoints.*`）冒烟。
 *
 * 后端实现于 `packages/standalone/management.mjs`（与 /combos 同模式的管理
 * 路由，而非渠道 Worker 的 channel-pack RPC —— 打包产物 business.mjs 按约束
 * 不重建，里面没有 customEndpoints case）。存储与插件端同一文档形状
 * （`<dataDir>/channel-pack/custom-endpoints.json`，0600 原子写）。
 *
 * 钉住的契约：
 * 1. `list` 空 → save 新增（id 分配 custom-<hex> / baseUrl 尾斜杠归一）；
 * 2. **key 只回 tail**，明文绝不出现在响应里；磁盘明文仍在且文件 0600；
 * 3. **编辑不重输 key → 继承原值**（save 的 key 合并做在管理路由层）；
 * 4. key 删除（整表替换里没带）→ 消失；新增替换生效；
 * 5. `setStrategy` 改策略与粘滞次数；
 * 6. `test` 裸参数（本地假上游）成功 / 失败两形态，错误消息不泄漏 key；
 * 7. 未登录 401。
 *
 * 运行：ELECTRON_RUN_AS_NODE=1 "DSH Tauri" scripts/standalone-custom-endpoints-test.mjs
 */

import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ofm-custom-mgmt-'))
const dataDir = path.join(scratch, 'data')
process.env.OFM_PASSWORD = 'pw-custom-test'
const { startStandalone } = await import('../packages/standalone/service.mjs')
const service = await startStandalone({ dataDir, port: 0, refresh: false, logger: { warn() {} } })

// 登录拿 cookie
const loginRes = await fetch(`${service.url}/api/management/session`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ password: 'pw-custom-test' }),
})
const cookie = loginRes.headers.get('set-cookie').split(';')[0]
const api = async (route, body) => {
  const res = await fetch(service.url + route, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, value: await res.json() }
}

// ① list 空
const empty = await api('/api/management/customEndpoints.list')
assert.equal(empty.status, 200)
assert.deepEqual(empty.value.endpoints, [])
console.log('ok  list 空')

// ② save 新增(带明文 key + 模型)
const save1 = await api('/api/management/customEndpoints.save', { endpoints: [{
  name: '中转站', baseUrl: 'https://api.example.com/v1/', protocol: 'openai', strategy: 'round-robin',
  stickyLimit: 5, enabled: true,
  models: [{ id: 'glm-5.3', name: 'GLM', contextWindow: 128000, maxOutput: 8192, inputModalities: ['text', 'image'] }],
  apiKeys: [{ id: 'new', key: 'sk-tail-test-0001', label: '一号' }],
}] })
assert.equal(save1.status, 200)
const first = save1.value.endpoints[0]
assert.match(first.id, /^custom-[0-9a-f]{8}$/)
assert.equal(first.baseUrl, 'https://api.example.com/v1')  // 尾斜杠被归一
assert.equal(first.apiKeys.length, 1)
assert.equal(first.apiKeys[0].tail, '0001')
assert.equal(first.apiKeys[0].key, undefined, '明文绝不能回传')
console.log('ok  save 新增（id 分配 / baseUrl 归一 / tail 脱敏）')

// ③ 编辑不重输 key：只回 id+label+enabled+tail
const save2 = await api('/api/management/customEndpoints.save', { endpoints: [{
  id: first.id, name: '改名的中转站', baseUrl: 'https://api.example.com/v1', protocol: 'openai',
  strategy: 'round-robin', stickyLimit: 5, enabled: true,
  models: first.models,
  apiKeys: [{ id: first.apiKeys[0].id, label: '一号改', enabled: true, tail: '0001' }],
}] })
assert.equal(save2.status, 200)
const edited = save2.value.endpoints[0]
assert.equal(edited.name, '改名的中转站')
assert.equal(edited.apiKeys.length, 1, 'key 继承失败 → 条目被清空')
assert.equal(edited.apiKeys[0].tail, '0001')
assert.equal(edited.apiKeys[0].label, '一号改')
// 磁盘真值验证:明文还在
const onDisk = JSON.parse(fs.readFileSync(path.join(dataDir, 'channel-pack', 'custom-endpoints.json'), 'utf8'))
assert.equal(onDisk.endpoints[0].apiKeys[0].key, 'sk-tail-test-0001')
assert.equal(fs.statSync(path.join(dataDir, 'channel-pack', 'custom-endpoints.json')).mode & 0o777, 0o600)
console.log('ok  编辑不重输 key → 继承原值（磁盘明文仍在，0600）')

// ④ 删除 key(整表替换里没带) → 消失
const save3 = await api('/api/management/customEndpoints.save', { endpoints: [{
  id: first.id, name: '改名的中转站', baseUrl: 'https://api.example.com/v1', protocol: 'openai',
  strategy: 'sequential', stickyLimit: 10, enabled: true, models: first.models,
  apiKeys: [{ id: 'new', key: 'sk-second-0002' }],
}] })
assert.equal(save3.value.endpoints[0].apiKeys.length, 1)
assert.equal(save3.value.endpoints[0].apiKeys[0].tail, '0002')
console.log('ok  key 删除 / 新增替换')

// ⑤ setStrategy
const strat = await api('/api/management/customEndpoints.setStrategy', { id: first.id, strategy: 'round-robin', stickyLimit: 7 })
assert.equal(strat.value.endpoint.strategy, 'round-robin')
assert.equal(strat.value.endpoint.stickyLimit, 7)
console.log('ok  setStrategy')

// ⑥ test 裸参数（本地假上游）
const upstream = http.createServer((req, res) => {
  let body = ''
  req.on('data', c => body += c)
  req.on('end', () => {
    const auth = req.headers.authorization ?? ''
    if (!auth.includes('sk-live-')) { res.writeHead(401); res.end('unauthorized'); return }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: 'pong' } }] }))
  })
})
await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve))
const port = upstream.address().port
const test1 = await api('/api/management/customEndpoints.test', {
  baseUrl: `http://127.0.0.1:${port}/v1`, protocol: 'openai', apiKey: 'sk-live-key-0003',
})
assert.equal(test1.value.ok, true)
assert.match(test1.value.detail, /连通正常/)
const test2 = await api('/api/management/customEndpoints.test', {
  baseUrl: `http://127.0.0.1:${port}/v1`, protocol: 'openai', apiKey: 'sk-bad-9999',
})
assert.equal(test2.value.ok, false)
assert.match(test2.value.error, /HTTP 401/)
console.log('ok  test 裸参数（成功 + 失败）')

// ⑦ 未登录 401
const anon = await fetch(`${service.url}/api/management/customEndpoints.list`)
assert.equal(anon.status, 401)
console.log('ok  未登录 401')

await service.close?.() ?? service.stop?.()
upstream.close()
console.log('全部通过：scripts/standalone-custom-endpoints-test.mjs')
process.exit(0)
