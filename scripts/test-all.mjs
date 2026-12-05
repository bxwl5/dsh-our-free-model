/**
 * Run every offline suite in one command.
 *
 *     node scripts/test-all.mjs [--mode all|contributor|release] [--only <name>]
 *
 * These are the checks that need no network and spend no free-lane quota: each
 * one mounts the real module against a local stand-in. The live end-to-end run
 * against the gateway is separate and costs minutes and quota, so it stays a
 * deliberate act: `node scripts/host-selftest.mjs`.
 *
 */
import { spawn } from 'node:child_process'
import { reapProcessGroup } from './lib/reap-process-group.mjs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptsDir = fileURLToPath(new URL('.', import.meta.url))
const options = { mode: 'all', only: null }
for (let index = 2; index < process.argv.length; index += 1) {
  const flag = process.argv[index]
  if (!['--mode', '--only'].includes(flag) || !process.argv[index + 1] || process.argv[index + 1].startsWith('--')) {
    console.error(`usage: node scripts/test-all.mjs [--mode all|contributor|release] [--only <name>] (invalid ${flag})`)
    process.exit(1)
  }
  options[flag.slice(2)] = process.argv[++index]
}
if (!['all', 'contributor', 'release'].includes(options.mode)) {
  console.error(`unknown test mode "${options.mode}"`)
  process.exit(1)
}
const { mode, only } = options
const releaseSuites = new Set(['catalog'])

const suites = [
  // ⚠️ 以下 6 个模块是**纯导出**（只 `export verifyXxx`），由汇总套件 import 调用；
  // 曾经同时列为套件 = **假绿**（直跑零断言、exit 0）。现已从本清单移除，并在各文件里
  // 加了 `exitIfDirectRun` 守卫：单独运行会**明确失败**而不是伪装成通过（2026-10-28）。
  //   channel-credits-rpc / channel-model-actions / channel-image-pricing
  //   → 由 channel-pack-test.mjs（含 --source）调用
  //   standalone-channel-filter / standalone-model-operation
  //   → 由 standalone-frontend-test.mjs 调用
  //   standalone-login-terminal → 由 standalone-management-test.mjs 调用
  ['client-lint', 'client-lint.mjs', []],
  ['heatmap', 'heatmap-test.mjs', []],
  ['trust', 'trust-test.mjs', []],
  ['sanitize', 'sanitize-test.mjs', []],
  ['forward', 'forward-test.mjs', []],
  ['chan-relay', 'chan-relay-test.mjs', []],
  ['channel-pack', 'channel-pack-test.mjs', []],
  ['channel-source', 'channel-pack-test.mjs', ['--source', '--channels-only']],
  ['channel-network', 'channel-network-test.mjs', []],
  // ZCode 每日活动额度的**客户端版本门槛**（2026-10-28 立、2026-11-03 复核）：服务端按
  // app_version 窗口下发 …start-plan 活动包，且窗口会随活动期上移（3.16.3 已出窗，现钉
  // 3.17.2–3.20.x / 兜底 3.20.9）；而凭据里存着登录时的旧值 —— 不钳制就永远「今日没到账」。
  // 同时锁死「领取先裸发、3007 才产 captcha」这条不依赖浏览器的路径。
  ['zcode-app-version', 'zcode-app-version-test.mjs', []],
  // 自动签到的逐渠道记账（2026-10-26）：失败渠道当天可补跑 / coversToday=false
  // 不记日（Qoder 10:00 窗口）/ 重跑上限 / 旧格式兼容。假上游 + 内存 store。
  ['auto-checkin-ledger', 'auto-checkin-ledger-test.mjs', []],
  // 「系统默认浏览器优先」（2026-11-09 用户要求）：候选链顺序 / 只认 Chromium 内核 /
  // 三平台解析器（Linux .desktop、Windows UserChoice、macOS LaunchServices）/
  // 失败静默回落。全部注入式，零子进程。
  ['zcode-default-browser', 'zcode-default-browser-test.mjs', []],
  // 热重载按钮（首页设置）：模块/后端路由/settings 开关/前端按钮 + 202 安全降级
  ['reload-ui', 'reload-ui-test.mjs', []],
  ['reload-rollback', 'reload-rollback-test.mjs', []],
  // 实测成功即清异常标记（2026-11-05）：成功才清、失败/空流/无账号/未注入不清、
  // 用内部 modelId、只清命中项、清风控、幂等。一处覆盖全部 20 渠道。
  ['anomaly-clearing', 'anomaly-clearing-test.mjs', []],
  // 远端模型目录落盘快照（2026-10-27）：用户要求「远端拉取全量覆盖兜底表，
  // 全部渠道都这样」—— 锁死整份覆盖（不是并集）、按渠道分文件、版本/归属校验、
  // 损坏降级、id 去重与 restore 不覆盖。
  ['model-catalog-cache', 'model-catalog-cache-test.mjs', []],
  // ⚠️ `channel-credits-ui-test.mjs` 是**纯导出模块**（只 export verifyChannelCreditsUi），
  // 由 channel-pack-test.mjs --source 调用。此前把它同时列为套件 = **假绿**：
  // `node scripts/channel-credits-ui-test.mjs` 直跑零断言、exit 0。
  // 现已在那个文件里加 exitIfDirectRun 守卫，这里不能再把它当套件跑（否则守卫会判失败）。
  ['channel-account-slice', 'channel-account-slice-test.mjs', []],
  ['artifact-freshness', 'artifact-freshness-test.mjs', []],
  // 空闲内存回收（2026-12-05 线上 OOM 审计）：没有 --expose-gc 必须空转；
  // 只在 RSS 越过 160 MB 时回收一次；失败只记 warn。定时器全部注入，零等待。
  ['memory-trim', 'memory-trim-test.mjs', []],
  // 用量账本写入路径：editFast 不拷贝的前提（回调必须纯构建）、4 秒合并窗口、
  // pruneDays 未超限原样返回。曾是「每个请求 3 份全文档拷贝」的来源。
  ['stats-store', 'stats-store-test.mjs', []],
  // 服务锁陈旧判定：锁写着本进程 PID 就是上一代遗留。容器里服务自己就是
  // PID 1，旧判据 kill(1,0) 永远成功 -> OOM 崩溃后再也起不来（2026-12-05）。
  ['service-lock', 'service-lock-owner-test.mjs', []],
  ['channel-login', 'channel-login-test.mjs', []],
  // 登录方式矩阵的漂移守卫：文档 / client.js 的 login 字段 / ADOPTABLE_CHANNELS 三方一致。
  ['channel-login-methods', 'channel-login-methods-test.mjs', []],
  // 后台登录失败必须上报给 login.poll（静态守卫，防新增分支只写日志）。
  ['login-failure-reporting', 'login-failure-reporting-test.mjs', []],
  // 短信登录的 RPC 驱动端点（login.sms.send / login.sms.verify）：跨进程客户端
  // （Docker 管理接口、聊天机器人）拿得到 flowId 却发不出码的那条缝。
  // 用例全部落在 flow 的**纯校验分支**上，一个字节都不出网、一条短信都不发。
  ['login-sms-rpc', 'login-sms-rpc-test.mjs', []],
  // 浏览器授权回调**粘贴重放**（login.callback）：把用户地址栏里那条打不开的
  // 127.0.0.1 链接交给宿主自己 GET，省掉 SSH 隧道。含 SSRF 边界的拒绝路径。
  ['login-callback-rpc', 'login-callback-rpc-test.mjs', []],
  // 千问办公（qwenwork）：与 Qoder 同族但配置全不同（cosy 1.1.59 / 网关域名 /
  // account-context 昵称 / 无签到）。钉住配置值与解析口径，零上游调用。
  ['qwenwork-channel', 'qwenwork-channel-test.mjs', []],
  // 元测试：只导出 verify* 的测试模块必须有「直接运行即失败」的守卫（防假绿复发）。
  ['test-entrypoint-guard', 'test-entrypoint-guard-test.mjs', []],
  // 守卫：路由候选必须按需重读渠道名册，且不得订阅 llm/adapters-updated
  //（11-04 那次递归把 CPU 打满、桌面端起不来）。
  ['adapter-event-loop-guard', 'adapter-event-loop-guard-test.mjs', []],
  ['codearts-context-remote', 'codearts-context-remote-test.mjs', []],
  ['account-rotation', 'account-rotation-test.mjs', []],
  ['anomaly-expiry', 'anomaly-expiry-test.mjs', []],
  ['open-external', 'open-external-test.mjs', []],
  ['forward-boot', 'forward-boot-test.mjs', []],
  ['standalone', 'standalone-test.mjs', []],
  ['desktop', 'desktop-test.mjs', []],
  ['standalone-page-lifecycle', 'standalone-page-lifecycle-test.mjs', []],
  ['upstream-parity', 'upstream-parity-test.mjs', []],
  ['standalone-combo', 'standalone-combo-test.mjs', []],
  ['standalone-management', 'standalone-management-test.mjs', []],
  ['standalone-lan', 'standalone-lan-test.mjs', []],
  ['standalone-lan-panel', 'standalone-lan-panel-test.mjs', []],
  ['plugin-relay-unchanged', 'plugin-relay-unchanged-test.mjs', []],
  ['cache-input', 'cache-input-test.mjs', []],
  ['standalone-frontend', 'standalone-frontend-test.mjs', []],
  ['standalone-client-regression', 'standalone-client-regression-test.mjs', []],
  ['standalone-settings-host', 'standalone-settings-host-test.mjs', []],
  ['standalone-package', 'standalone-package-test.mjs', ['--sources-only']],
  ['egress', 'egress-test.mjs', []],
  ['effort', 'effort-test.mjs', []],
  ['projection', 'projection-test.mjs', []],
  ['fingerprint', 'fingerprint-test.mjs', []],
  ['opencode-parity', 'opencode-parity-test.mjs', []],
  ['free-lane-wire', 'free-lane-wire-test.mjs', []],
  ['freetier-gate', 'freetier-gate-test.mjs', []],
  ['sniff', 'sniff-test.mjs', []],
  ['stream-failure', 'stream-failure-test.mjs', []],
  ['truncation', 'truncation-test.mjs', []],
  ['recovery', 'recovery-test.mjs', []],
  ['retry-safety', 'retry-safety-test.mjs', []],
  ['usage-sanitize', 'usage-sanitize-test.mjs', []],
  ['channel-usage', 'channel-usage-test.mjs', []],
  // 看板「今日」必须回读落盘日聚合：锁住「DSH 重启后两张表变暂无数据」
  // （2026-10-26 用户报障）。渲染真实 client.js 的 LedgerPage，不靠重启真实宿主。
  ['dashboard-today-history', 'dashboard-today-history-test.mjs', []],
  ['speed-stat', 'speed-stat-test.mjs', []],
  ['picker', 'picker-test.mjs', []],
  ['tui', 'tui-test.mjs', []],
  ['catalog', 'catalog-test.mjs', mode === 'contributor' ? ['--contributor'] : []],
  ['kilo', 'kilo-test.mjs', []],
  ['offline', 'offline-test.mjs', []],
  // The aggregated feature set: the token savers ported from the upstream
  // routers, the provider registry, the failure/chain brain, the Anthropic
  // wire, the local answers, and the aggregate lane driver. Each is a pure
  // module with its own offline suite; `aggregate-wiring` is the one that
  // proves the host actually reaches them.
  ['rtk', 'rtk-test.mjs', []],
  ['rtk-shape', 'rtk-shape-test.mjs', []],
  ['local-optimize', 'local-optimize-test.mjs', []],
  ['route', 'route-test.mjs', []],
  ['channel-catalog', 'channel-catalog-test.mjs', []],
  // 重启后渠道模型上下文掉回兜底值（2026-11-09 报障）：冷启动回灌、完整扫描
  // 写盘、残缺扫描不清空、light 只读不写。用真实 runtime + 真实 catalog.json。
  ['channel-catalog-persistence', 'channel-catalog-persistence-test.mjs', []],
  ['combo-advance', 'combo-advance-test.mjs', []],
  ['chain-channel-config', 'chain-channel-config-test.mjs', []],
  ['chain-channel-controls', 'chain-channel-controls-test.mjs', []],
  ['chain-channel-verdict', 'chain-channel-verdict-test.mjs', []],
  ['prompt-saver', 'prompt-saver-test.mjs', []],
  ['anthropic', 'anthropic-test.mjs', []],
  ['loomy-images', 'loomy-images-test.mjs', []],
  ['images-route', 'images-route-test.mjs', []],
  ['model-test', 'model-test-test.mjs', []],
  ['model-test-probe-race', 'model-test-probe-race-test.mjs', []],
  ['model-test-finish-integration', 'model-test-finish-integration-test.mjs', []],
  ['plugin-bench-ui', 'plugin-bench-ui-test.mjs', []],
  ['codearts-direct-fetch', 'codearts-direct-fetch-test.mjs', []],
  ['codearts-multi-checkin', 'codearts-multi-checkin-test.mjs', []],
  ['codearts-body-too-large', 'codearts-body-too-large-test.mjs', []],
  ['codearts-no-benefit-channel', 'codearts-no-benefit-channel-test.mjs', []],
  ['codearts-waf', 'codearts-waf-test.mjs', []],
  ['buddy-schema-guard', 'buddy-schema-guard-test.mjs', []],
  // 移植 magpie 的两条凭据续期修复（2026-11-26）：workbuddy 的提前续期
  // （剩 10 天就续，1 小时 lead 未改）+ minimax「已花掉 refresh_token → 续期结果」
  // 的进程内缓存（写盘失败后绝不再发旧 token；`invalid_grant` 只在无缓存命中时终态）。
  ['refresh-ahead-minimax-cache', 'refresh-ahead-minimax-cache-test.mjs', []],
  ['trae-trace-relax', 'trae-trace-relax-test.mjs', []],
  ['gateway-source', 'gateway-source-test.mjs', []],
  ['commandcode', 'commandcode-test.mjs', []],
].filter(([name]) => (mode === 'contributor' ? ![].includes(name)
  : mode === 'release' ? releaseSuites.has(name) : true)
  && (only === null || name.startsWith(only)))

if (only !== null && suites.length === 0) {
  console.error(`--only "${only}" selected no suite`)
  process.exit(1)
}

/**
 * A suite that hangs must leave enough output to identify where it stopped.
 *
 * One of these bound a fixed port, lost the race to a suite running beside it, and
 * then sat in a `fetch` whose socket nobody answered — three minutes of the
 * runner's own ceiling, after which it printed six `ok` lines as the "failure
 * detail" because buffered child output was unavailable. The deadline is well
 * above the slowest suite, and live output now identifies the last check seen.
 */
const SUITE_TIMEOUT_MS = 60_000

/**
 * Run a suite while forwarding its output as it arrives. Keeping the output
 * live is important here: a timeout kills the child before a buffered pipe can
 * be read, which used to erase the last check printed by recovery-test.mjs.
 */
function runSuite(script, args) {
  return new Promise(resolve => {
    /**
     * `detached: true` 让套件成为**新进程组的组长**（pgid = 它的 pid）。
     *
     * 这是扫尾的前提：它派生的所有子孙默认继承该组，套件结束时可对整组
     * SIGKILL，把浏览器、CLI、子服务等**任何**孤儿一并收掉 —— 而不是按
     * 进程名去猜「哪个是浏览器」（第一版就是这么做的，范围太窄）。
     *
     * ⚠️ `detached` 在 POSIX 上等价于子进程内 setsid()：它不再收到终端的
     *    Ctrl-C，故超时/中断路径必须靠下面的 reapProcessGroup 收尸。
     */
    const child = spawn(process.execPath, [path.join(scriptsDir, script), ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let forceKillTimer
    let spawnError = null
    const started = Date.now()
    const forward = (stream, chunk) => {
      const text = chunk.toString()
      stream === 'stdout' ? stdout += text : stderr += text
      process[stream].write(text)
    }
    child.stdout.on('data', chunk => forward('stdout', chunk))
    child.stderr.on('data', chunk => forward('stderr', chunk))
    /**
     * 超时先礼后兵，但**两级都必须打整组**。
     *
     * ⚠️ 只 `child.kill()` 只杀到组长：它派生的浏览器/子服务会变成孤儿继续跑
     *    （2026-11-17 那棵 Chrome 树就是这么活下来的）。组内全杀才是真的收工。
     */
    const killGroup = signal => {
      const pid = child.pid ?? 0
      if (pid <= 1) return
      try {
        // 负 pid = 杀整个进程组（POSIX）；Windows 无进程组语义，退回单 pid
        if (process.platform === 'win32') child.kill(signal)
        else process.kill(-pid, signal)
      } catch { /* 组已空/已退出：忽略 */ }
    }
    const deadline = setTimeout(() => {
      if (child.exitCode !== null || child.signalCode !== null) return
      timedOut = true
      killGroup('SIGTERM')
      forceKillTimer = setTimeout(() => killGroup('SIGKILL'), 500)
    }, SUITE_TIMEOUT_MS)
    child.once('error', error => {
      spawnError = error
    })
    child.once('close', (status, signal) => {
      clearTimeout(deadline)
      if (forceKillTimer !== undefined) clearTimeout(forceKillTimer)
      /**
       * 孤儿进程扫尾（2026-11-20）。
       *
       * 事故：2026-11-17 的回归测试留下一棵无头 Chrome 树，挂了 2 天 8 小时、
       * 累计吃掉约 3 小时 CPU。被测代码的 `dispose()` 是完整的，但**任何提前
       * throw / 断言失败 / 超时被 SIGKILL 的路径都会跳过它**。
       *
       * 故收尸放在这里，以**进程组**为单位（`detached` 启动 ⇒ 组内全是本套件的
       * 子孙），不按进程名猜：测出来的孤儿不只是浏览器，还有 CLI、子服务、
       * 本地 HTTP 服务等。
       *
       * ⚠️ 只影响本套件新建的组：用户自己的浏览器、别的会话、系统服务都不在组里。
       * ⚠️ 失败绝不影响测试结果：扫尾是卫生工作，不是断言。
       */
      try {
        const reaped = reapProcessGroup(child.pid ?? 0)
        const n = reaped.killed.length
        if (n > 0) process.stdout.write(`      (reaped ${n} leftover process(es) from this suite)\n`)
      } catch { /* 扫尾失败不改变套件结论 */ }
      resolve({ error: spawnError, signal, status, stdout, stderr, ms: Date.now() - started, timedOut })
    })
  })
}

const results = []
console.log(`test mode: ${mode}${mode === 'contributor' ? ' — code checks only; release readiness is checked separately' : ''}`)
for (const [name, script, args] of suites) {
  const run = await runSuite(script, args)
  const output = `${run.stdout}${run.stderr}`.trimEnd().split('\n')
  const hung = run.timedOut || run.error !== null || run.signal !== null
  const ok = !hung && run.status === 0
  results.push({ name, ok, ms: run.ms, output })
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(14)} ${String(run.ms).padStart(5)} ms`)
  if (!ok) {
    if (run.timedOut) console.log(`       killed at the ${SUITE_TIMEOUT_MS / 1000}s deadline — the live output above is the last diagnostic from the suite`)
    else if (hung) console.log(`       never finished (${run.error?.message ?? `signal ${run.signal}`})`)
    const detail = output.filter(line => /^(FAIL|✗|Error|error:)/.test(line.trim())).slice(0, 6)
    for (const line of (detail.length > 0 ? detail : output.slice(-12))) console.log(`       ${line}`)
  }
}

const failed = results.filter(result => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} suites passed${failed.length > 0 ? ` — ${failed.map(f => f.name).join(', ')} failed` : ''}`)
process.exitCode = failed.length === 0 ? 0 : 1
