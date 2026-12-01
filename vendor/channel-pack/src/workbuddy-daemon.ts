/**
 * WorkBuddy 任务守护进程（vendored magpie 插件，完整功能 + 它自带的打卡看板）。
 *
 * ## 设计
 *
 * 引擎与看板**原样**用 `vendor/workbuddy-tasks`（magpie-workbuddy-tasks@0.4.7，
 * MIT）。本文件只做三件事：
 *
 * 1. **外部条件**：把本仓库的 WorkBuddy 国内版（provider `buddy`）账号导出成
 *    magpie 认的 `plugin-auth.json`（引擎只读那份文档）。
 * 2. **起进程**：用 `node vendor/workbuddy-tasks/daemon.mjs --cfg … --state … --port 4390`
 *    起它自己的 daemon（它自带看板，所以「抄 UI」等于「把它的网页跑起来」）。
 * 3. **生命周期**：跟随宿主 `ctx.effect`，宿主卸载时 kill 掉；起不来只 warn，
 *    绝不影响插件其它功能（任务面板是非关键路径）。
 *
 * ⚠️ 端口 4390 是 magpie 的默认端口，用户明确要求「你也一样的监听这个端口」。
 *    若被占用，daemon 自己会顺延并写进 `state/daemon.json` —— 日志里会给出实际地址。
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Context } from '@deepseek-ai/cordis'

import { credentialRef } from '@deepseek-ai/dsh-credentials'
import type { AccountPool } from './account-pool.js'

/** magpie 的 `expires` 是毫秒时间戳。 */
function toMs(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? Math.round(value * 1000) : Math.round(value)
  const text = String(value ?? '').trim()
  if (text === '') return 0
  const numeric = Number(text)
  if (Number.isFinite(numeric) && numeric > 0) return numeric < 1e12 ? Math.round(numeric * 1000) : Math.round(numeric)
  const parsed = Date.parse(text)
  return Number.isFinite(parsed) ? parsed : 0
}

/** daemon 相对本模块的候选路径（源码树 / 打包后的插件目录）。 */
const DAEMON_CANDIDATES = [
  '../../workbuddy-tasks/daemon.mjs',
  '../workbuddy-tasks/daemon.mjs',
]

function resolveDaemonModule(): string | undefined {
  // `import.meta.url` 在打包后指向 pack.js 所在目录；源码树里指向 src/。
  // 两种落点都要试，否则插件版本永远起不来而 Docker 里却正常（或反之）。
  const base = import.meta.url
  for (const relative of DAEMON_CANDIDATES) {
    try {
      const url = new URL(relative, base)
      const file = decodeURIComponent(url.pathname)
      if (existsSync(file)) return file
    } catch { /* 换下一个 */ }
  }
  return undefined
}

export interface WorkbuddyDaemonHandle {
  stop(): void
  /** 实际使用的配置/状态目录（排障用）。 */
  dirs: { config: string; state: string }
}

/**
 * 导出 `plugin-auth.json`（本仓库 → magpie 形状）。
 *
 * ⚠️ **单向**：本仓库是凭据真相源；引擎刷新后回写它自己那份文件，不回灌我们 ——
 * 两边互相整体重写是本项目已经吃过的亏。
 */
export async function exportWorkbuddyAuth(
  ctx: Context,
  pool: AccountPool,
  configDir: string,
): Promise<number> {
  const doc: Record<string, unknown> = {}
  for (const entry of pool.listAccountsByProvider('buddy')) {
    let resolved
    try {
      resolved = await ctx.credentials.resolve(credentialRef(entry.credentialRef))
    } catch { continue }
    if (resolved === undefined) continue
    let credential: Record<string, unknown>
    try { credential = JSON.parse(resolved.value) as Record<string, unknown> } catch { continue }
    const access = String(credential.access_token ?? '')
    if (access === '') continue
    const suffix = String(entry.id).replace(/^buddy-/, '').slice(-8)
    doc[`workbuddy#${suffix}`] = {
      access,
      refresh: String(credential.refresh_token ?? ''),
      expires: toMs(credential.expires_at),
      domain: String(credential.domain ?? '').trim() || 'copilot.tencent.com',
      tokenType: 'Bearer',
      nickname: String(entry.nickname ?? entry.id),
      disabled: entry.enabled === false,
    }
  }
  mkdirSync(configDir, { recursive: true })
  const file = join(configDir, 'plugin-auth.json')
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(doc, null, 2), { encoding: 'utf8', mode: 0o600 })
  renameSync(tmp, file)
  return Object.keys(doc).length
}

/**
 * 起守护进程（返回句柄；起不来返回 undefined）。
 *
 * @param home 插件数据目录（`$DSH_HOME`），配置/状态都放它下面
 */
export async function startWorkbuddyDaemon(
  ctx: Context,
  pool: AccountPool,
  home: string,
  options: { port?: number } = {},
): Promise<WorkbuddyDaemonHandle | undefined> {
  const daemonFile = resolveDaemonModule()
  if (daemonFile === undefined) {
    ctx.logger?.warn?.('[channel-pack] 未找到 WorkBuddy 任务引擎（vendor/workbuddy-tasks），任务看板不启动')
    return undefined
  }
  const configDir = join(home, 'wb-cfg')
  const stateDir = join(home, 'wb-state')
  mkdirSync(configDir, { recursive: true })
  mkdirSync(stateDir, { recursive: true })
  try {
    const exported = await exportWorkbuddyAuth(ctx, pool, configDir)
    ctx.logger?.info?.(`[channel-pack] WorkBuddy 任务看板：已导出 ${exported} 个国内版账号`)
  } catch (error) {
    ctx.logger?.warn?.(`[channel-pack] WorkBuddy 凭据导出失败：${String(error)}`)
  }

  const port = String(options.port ?? 4390)
  let child: ChildProcess | undefined
  try {
    child = spawn(process.execPath, [daemonFile, '--cfg', configDir, '--state', stateDir, '--port', port], {
      env: {
        ...process.env,
        // 用户明确要求监听 0.0.0.0（远程也能打开看板）。
        WB_DAEMON_ADDR: '0.0.0.0',
        WB_CONFIG_DIR: configDir,
        WB_STATE_DIR: stateDir,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: false,
    })
  } catch (error) {
    ctx.logger?.warn?.(`[channel-pack] WorkBuddy 任务看板启动失败：${String(error)}`)
    return undefined
  }
  child.stdout?.on('data', (chunk: Buffer) => {
    const line = chunk.toString('utf8').trim()
    if (line !== '') ctx.logger?.info?.(`[workbuddy-tasks] ${line.slice(0, 300)}`)
  })
  child.stderr?.on('data', (chunk: Buffer) => {
    const line = chunk.toString('utf8').trim()
    if (line !== '') ctx.logger?.warn?.(`[workbuddy-tasks] ${line.slice(0, 300)}`)
  })
  child.on('exit', (code) => {
    ctx.logger?.warn?.(`[channel-pack] WorkBuddy 任务看板进程退出（code=${String(code)}）`)
  })
  ctx.logger?.info?.(`[channel-pack] WorkBuddy 任务看板已启动：http://0.0.0.0:${port}/`)
  return {
    dirs: { config: configDir, state: stateDir },
    stop() {
      try { child?.kill() } catch { /* 已退出 */ }
    },
  }
}