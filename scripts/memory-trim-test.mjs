/**
 * Idle memory trim: the module that hands V8's cached pages back to the kernel.
 *
 * Everything here is injected (`gc`, `memoryUsage`, timers), so the suite never
 * collects garbage for real and never waits a quarter of an hour. What is being
 * pinned is the decision logic, not the collection:
 *
 *   - without `--expose-gc` the module must be *inert*, not an error, because the
 *     desktop host does not let us set that flag;
 *   - below the RSS threshold it must not collect (a full collection is a
 *     stop-the-world pause and an idle small process has nothing to win);
 *   - above it, one collection, one log line, and the released megabytes;
 *   - a failing collection must be reported and swallowed — this runs on a timer
 *     in a long-lived service.
 */
import assert from 'node:assert/strict'
import { MEMORY_TRIM_INTERVAL_MS, MEMORY_TRIM_RSS_THRESHOLD, installMemoryTrim } from '../src/core/memory-trim.js'

let checks = 0
function check(name, run) {
  run()
  checks += 1
  console.log(`  ok  ${name}`)
}

const MB = 1024 * 1024
const usage = (...rssValues) => {
  const queue = [...rssValues]
  let last = queue[0]
  return () => {
    if (queue.length > 0) last = queue.shift()
    return { rss: last, heapUsed: 0 }
  }
}

check('没有 --expose-gc 时完全空转，不注册定时器也不报错', () => {
  let timers = 0
  const trim = installMemoryTrim({ gc: undefined, setTimer: () => { timers += 1 }, clearTimer: () => {} })
  assert.equal(timers, 0)
  assert.equal(trim.trim(), null)
  trim.stop()
})

check('RSS 低于阈值不回收，也不写日志', () => {
  let collections = 0
  const lines = []
  const trim = installMemoryTrim({
    gc: () => { collections += 1 },
    memoryUsage: usage(120 * MB),
    logger: { info: message => lines.push(message) },
    setTimer: () => ({ unref() {} }),
    clearTimer: () => {},
  })
  assert.equal(trim.trim(), null)
  assert.equal(collections, 0)
  assert.deepEqual(lines, [])
  trim.stop()
})

check('RSS 越过阈值触发一次回收，报告释放的 MB', () => {
  let collections = 0
  const lines = []
  const trim = installMemoryTrim({
    gc: () => { collections += 1 },
    // 174 MB 进、133 MB 出 —— 2026-12-05 线上实测的一组数。
    memoryUsage: usage(174 * MB, 133 * MB),
    logger: { info: message => lines.push(message) },
    setTimer: () => ({ unref() {} }),
    clearTimer: () => {},
  })
  assert.equal(trim.trim(), 41)
  assert.equal(collections, 1)
  assert.equal(lines.length, 1)
  assert.match(lines[0], /空闲回收释放 41 MB/)
  assert.match(lines[0], /174 → 133 MB/)
  trim.stop()
})

check('回收没有释放内存时不写日志（避免每 20 分钟一条噪音）', () => {
  const lines = []
  const trim = installMemoryTrim({
    gc: () => {},
    memoryUsage: usage(300 * MB, 300 * MB),
    logger: { info: message => lines.push(message) },
    setTimer: () => ({ unref() {} }),
    clearTimer: () => {},
  })
  assert.equal(trim.trim(), 0)
  assert.deepEqual(lines, [])
  trim.stop()
})

check('回收抛错时只记一条 warn，不把异常抛给定时器', () => {
  const warns = []
  const trim = installMemoryTrim({
    gc: () => { throw new Error('collection failed') },
    memoryUsage: usage(200 * MB),
    logger: { warn: message => warns.push(message) },
    setTimer: () => ({ unref() {} }),
    clearTimer: () => {},
  })
  assert.equal(trim.trim(), null)
  assert.equal(warns.length, 1)
  assert.match(warns[0], /空闲回收失败（collection failed）/)
  trim.stop()
})

check('定时器按 20 分钟注册、自动 unref、stop() 清理', () => {
  const registered = []
  const cleared = []
  const handles = []
  const trim = installMemoryTrim({
    gc: () => {},
    memoryUsage: usage(0),
    setTimer: (callback, intervalMs) => {
      const handle = { unref() { handle.unrefed = true }, callback }
      handles.push(handle)
      registered.push({ callback, intervalMs })
      return handle
    },
    clearTimer: handle => { cleared.push(handle) },
  })
  assert.equal(registered.length, 1)
  assert.equal(registered[0].intervalMs, MEMORY_TRIM_INTERVAL_MS)
  assert.equal(MEMORY_TRIM_INTERVAL_MS, 20 * 60_000)
  assert.equal(MEMORY_TRIM_RSS_THRESHOLD, 160 * MB)
  assert.equal(typeof registered[0].callback, 'function')
  assert.equal(handles[0].unrefed, true)
  trim.stop()
  assert.deepEqual(cleared, [handles[0]])
})

console.log(`${checks} memory-trim checks passed`)