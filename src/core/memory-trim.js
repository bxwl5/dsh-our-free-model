/**
 * Idle memory trim: hand V8's cached pages back to the kernel.
 *
 * ## Why this exists
 *
 * V8 only collects when its own heap heuristics say so, and its lazily computed
 * heap ceiling on a small host is measured in gigabytes. Between collections the
 * process accumulates garbage from streaming buffers, JSON parsing and the
 * per-turn bookkeeping rewrites, and every page a collection frees stays mapped
 * by V8 for reuse instead of going back to the kernel. On a container whose
 * cgroup ceiling is set in hundreds of megabytes that reads as "memory keeps
 * growing": measured on the Docker deployment (2026-12-05) the RSS ratcheted
 * 145 MB → 174 MB under traffic and only a forced full collection brought it
 * back to 137 MB, dropping 41 MB of anonymous pages and 153 mapped 256 KB V8
 * pages. The same ceiling then OOM-killed the process mid-stream.
 *
 * So: every {@link MEMORY_TRIM_INTERVAL_MS} the process checks whether RSS has
 * climbed past {@link MEMORY_TRIM_RSS_THRESHOLD} and, when it has, runs one full
 * collection. Below the threshold nothing happens — the collection is not free
 * (a stop-the-world pause proportional to the live set, tens of milliseconds at
 * the sizes this process carries), and an idle process below the threshold has
 * nothing worth collecting.
 *
 * ## Requirements and limits
 *
 * `globalThis.gc` only exists when Node started with `--expose-gc`; the Docker
 * image sets it through `NODE_OPTIONS`. Without the flag this module is inert
 * (it returns a no-op handle) rather than throwing, so the same entry point
 * runs unchanged on the desktop host, where the flag is not ours to set.
 */

/** Trim once RSS is above this. Well over the ~140 MB steady state, far under a 500 MB cgroup ceiling. */
export const MEMORY_TRIM_RSS_THRESHOLD = 160 * 1024 * 1024

/** How often the check runs. A quarter of an hour is sparse enough to stay out of the way. */
export const MEMORY_TRIM_INTERVAL_MS = 20 * 60_000

/**
 * Install the periodic trim.
 *
 * @param {object} [options]
 * @param {() => void} [options.gc] - full collection; defaults to `globalThis.gc`.
 * @param {number} [options.intervalMs] - check period.
 * @param {number} [options.rssThreshold] - RSS above which a collection is worth it.
 * @param {() => {rss: number, heapUsed: number}} [options.memoryUsage]
 * @param {{info?: Function, warn?: Function}} [options.logger] - reports one line per trim.
 * @param {string} [options.label] - which isolate this is ("main", "channel-worker").
 * @param {Function} [options.setTimer] - injected for tests.
 * @param {Function} [options.clearTimer] - injected for tests.
 * @returns {{stop: () => void, trim: () => number|null}} `trim()` runs the check now and
 *   returns the megabytes released, or `null` when nothing was done.
 */
export function installMemoryTrim({
  gc = globalThis.gc,
  intervalMs = MEMORY_TRIM_INTERVAL_MS,
  rssThreshold = MEMORY_TRIM_RSS_THRESHOLD,
  memoryUsage = () => process.memoryUsage(),
  logger,
  label = 'main',
  setTimer = setInterval,
  clearTimer = clearInterval,
} = {}) {
  if (typeof gc !== 'function') {
    // No --expose-gc in this host: nothing to schedule, and nothing to warn about —
    // that is the supported default for the desktop plugin, not a fault.
    return { stop() {}, trim: () => null }
  }
  const trim = () => {
    let before
    try {
      before = memoryUsage()
      if (before.rss < rssThreshold) return null
      gc()
      const after = memoryUsage()
      const freedMb = Math.round((before.rss - after.rss) / (1024 * 1024))
      if (freedMb > 0) logger?.info?.(`our-free-model ${label}: 空闲回收释放 ${freedMb} MB（RSS ${mb(before.rss)} → ${mb(after.rss)} MB）`)
      return freedMb
    } catch (error) {
      logger?.warn?.(`our-free-model ${label}: 空闲回收失败（${error?.message ?? error}）`)
      return null
    }
  }
  const timer = setTimer(trim, intervalMs)
  // Telemetry must never hold the process open.
  timer?.unref?.()
  return {
    stop() { clearTimer(timer) },
    trim,
  }
}

function mb(bytes) {
  return Math.round(bytes / (1024 * 1024))
}