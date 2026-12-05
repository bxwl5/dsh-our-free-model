/**
 * 用量账本的写入路径：`editFast` 契约、记账回调的纯构建性、以及落盘合并窗口。
 *
 * 2026-12-05 内存审计的结论之一是：每个上游调用都在为「一份 200 KB 文档的
 * 保护性拷贝」付钱。`recordUsage`/`recordTurn` 的回调本来就重建每一层对象、
 * 从不原地改输入，所以它们改走 `editFast`。这里钉死那个前提 —— 一旦有人让
 * 回调原地修改，测试立刻炸，而不是等线上出现两个请求互相覆盖计数。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  JsonStore, STATS_INITIAL, STATS_KEEP_DAYS, pruneDays, recordTurn, recordUsage,
} from '../src/store.js'
import { createRuntimeStores } from '../src/core/runtime.js'

let checks = 0
function check(name, run) {
  run()
  checks += 1
  console.log(`  ok  ${name}`)
}

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ofm-stats-store-'))
const file = name => path.join(scratch, name)
const usageRecord = {
  at: Date.UTC(2026, 11, 5, 6, 30), model: 'buddy/deepseek-v4.1-flash', ok: true,
  input: 1200, output: 300, reasoning: 40, cacheRead: 0, ttftMs: 900, decodeMs: 1400, decodeTokens: 300,
}

check('edit() 交给回调的是副本，editFast() 交给回调的是活对象', () => {
  const store = new JsonStore(file('probe.json'), { n: 0 })
  const live = store.get()
  let seenByEdit
  let seenByFast
  store.edit(state => { seenByEdit = state; return { ...state, n: 1 } })
  const live2 = store.get()
  store.editFast(state => { seenByFast = state; return { ...state, n: 2 } })
  assert.notEqual(seenByEdit, live)
  assert.equal(seenByFast, live2)
  store.dispose()
})

check('recordUsage 只重建对象、不改传入的旧状态', () => {
  const store = new JsonStore(file('usage.json'), structuredClone(STATS_INITIAL))
  const before = store.get()
  const snapshot = structuredClone(before)
  recordUsage(store, usageRecord)
  recordUsage(store, { ...usageRecord, ok: false, model: 'trae/glm-5.3-flash' })
  // 旧状态必须与快照逐字段一致：回调是纯构建，editFast 没有保护性拷贝。
  assert.deepEqual(before, snapshot)
  const after = store.get()
  assert.notEqual(after, before)
  assert.notEqual(after.days, before.days)
  assert.equal(after.requests, 2)
  assert.equal(after.failedRequests, 1)
  store.dispose()
})

check('recordTurn 同样不改传入的旧状态', () => {
  const store = new JsonStore(file('turns.json'), structuredClone(STATS_INITIAL))
  const before = store.get()
  const snapshot = structuredClone(before)
  recordTurn(store, { at: Date.now(), model: 'buddy/deepseek-v4.1-flash', ok: true, recovered: false })
  recordTurn(store, { at: Date.now(), model: 'trae/glm-5.3-flash', ok: false, recovered: false })
  assert.deepEqual(before, snapshot)
  assert.equal(store.get().logical.turns, 2)
  assert.equal(store.get().logical.failed, 1)
  store.dispose()
})

check('pruneDays 未超限时原样返回同一引用（调用方据此跳过整份拷贝）', () => {
  const state = { days: { '2026-12-05': { total: 1, models: {} } }, requests: 1 }
  assert.equal(pruneDays(state, STATS_KEEP_DAYS), state)
  assert.equal(STATS_KEEP_DAYS, 120)
})

check('pruneDays 超限时只保留最后 keepDays 天', () => {
  const days = {}
  for (let index = 0; index < 5; index += 1) days[`2026-12-0${index + 1}`] = { total: index, models: {} }
  const pruned = pruneDays({ days, requests: 5 }, 3)
  assert.deepEqual(Object.keys(pruned.days), ['2026-12-03', '2026-12-04', '2026-12-05'])
  assert.equal(pruned.requests, 5)
})

check('四份文档都用默认的 800 ms 合并窗口', () => {
  // 曾经试过把用量账本压到 4 秒：省下的只是「每 800 ms 一次 200 KB 序列化」，
  // 而它让「记账后立刻读盘」的端到端断言全部超时（recovery 套件 6 条）。
  // 真正的收益在去掉每次调用的整份 structuredClone，不在落盘频率，故保持默认。
  const dataDir = path.join(scratch, 'home')
  const stores = createRuntimeStores({ dataDir, logger: { warn() {} } })
  try {
    assert.equal(stores.stats.flushDelayMs, 800)
    assert.equal(stores.settings.flushDelayMs, 800)
    assert.equal(stores.availability.flushDelayMs, 800)
    assert.equal(stores.catalogStore.flushDelayMs, 800)
  } finally {
    stores.dispose()
  }
})

check('合并窗口内多次记账只落一次盘，文件里是最后一次的值', () => {
  const store = new JsonStore(file('coalesce.json'), { n: 0 }, { flushDelayMs: 300 })
  store.editFast(state => ({ n: state.n + 1 }))
  store.editFast(state => ({ n: state.n + 1 }))
  store.dispose()
  assert.equal(JSON.parse(fs.readFileSync(file('coalesce.json'), 'utf8')).n, 2)
})

fs.rmSync(scratch, { recursive: true, force: true })
console.log(`${checks} stats-store checks passed`)