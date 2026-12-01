/**
 * WorkBuddy 任务自动化的**独立状态文件**。
 *
 * ## 为什么单独一个文件，不写 `state.json`
 *
 * `channel-pack/state.json`（账号池）是**同机多 profile 共享**的文档，写入方式是
 * 整体重写 —— 任何一个版本不认识别的版本加的键，重写一遍就会把它抹掉。本项目
 * 已经在「Docker 与插件共用同一份 state.json」上踩过一次（凭据/账号被静默丢弃）。
 * 任务自动化的状态（排程设置、冻结表、执行日志、每日幂等账本）与账号池
 * **生命周期完全不同**，所以单独一份 `workbuddy.tasks.json`。
 *
 * ## 写入纪律
 *
 * - 原子写：先写 `*.tmp` 再 `rename`，避免进程在写一半时被杀留下半截 JSON；
 * - 权限 0600：日志里会出现账号昵称与上游报文片段，不该让同机其他用户读到；
 * - 读入一律 `normalize`：磁盘上的旧版本可能缺字段、字段类型也可能被手改坏，
 *   读取路径绝不能因此抛错（任务自动化不该因为一个坏字段整天不干活）。
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** 允许启用的任务腿。P1 只有 streak / travel；其余是给后续分期预留的合法值。 */
export const WORKBUDDY_TASK_LEGS = ['streak', 'travel', 'growth', 'mp', 'campaign', 'night', 'buddy'] as const
export type WorkbuddyTaskLeg = (typeof WORKBUDDY_TASK_LEGS)[number]

/** P1 真正实现了的腿（UI 与校验都用这一份，避免「设置里能勾、跑起来不认」）。 */
export const WORKBUDDY_TASK_IMPLEMENTED_LEGS: readonly WorkbuddyTaskLeg[] = ['streak', 'travel']

/** 上游最小调用间隔的**硬下限**（毫秒）。用户只能调得更保守，不能更快。 */
export const WORKBUDDY_TASK_MIN_GAP_MS = 1000

export interface WorkbuddyTasksSettings {
  /** 是否开启排程。**默认 false** —— 自动化有真实副作用，必须用户显式开。 */
  scheduler: boolean
  /** 参与排程的任务腿。 */
  legs: WorkbuddyTaskLeg[]
  /** 各腿允许执行的北京时间小时（0-23；空数组 = 不限）。 */
  hours: Record<WorkbuddyTaskLeg, number[]>
  /** 两次上游调用之间的最小间隔（毫秒），不得低于 {@link WORKBUDDY_TASK_MIN_GAP_MS}。 */
  gapMs: number
  /** 排程抖动区间（毫秒），避免整点同时打上游。 */
  jitterMs: [number, number]
}

export interface WorkbuddyTasksAccountState {
  /** 是否已冻结（403 / 11140 风控）。冻结后所有腿跳过该账号，需手动解冻。 */
  frozen: boolean
  frozenAt: number
  frozenReason: string
  /** 上次成功跑完一轮的时间（毫秒）。 */
  lastRunAt: number
  /** 上次一轮的人读结论（面板直接显示，不再二次加工）。 */
  lastResult: string
}

export interface WorkbuddyTasksRunLog {
  at: number
  accountId: string
  leg: string
  ok: boolean
  message: string
}

export interface WorkbuddyTasksState {
  settings: WorkbuddyTasksSettings
  accounts: Record<string, WorkbuddyTasksAccountState>
  /** 每日幂等账本：`uid` → 北京日键（每日活跃等只发一次的动作靠它）。 */
  dailyActivity: Record<string, string>
  /** 最近 200 条执行日志（最新的在末尾）。 */
  runs: WorkbuddyTasksRunLog[]
}

/** 日志上限：面板只展示最近这些，多了就是占磁盘。 */
export const WORKBUDDY_TASK_LOG_LIMIT = 200

function defaultHours(): Record<WorkbuddyTaskLeg, number[]> {
  const hours = {} as Record<WorkbuddyTaskLeg, number[]>
  for (const leg of WORKBUDDY_TASK_LEGS) hours[leg] = []
  return hours
}

export function defaultWorkbuddyTasksState(): WorkbuddyTasksState {
  return {
    settings: {
      scheduler: false,
      legs: ['streak', 'travel'],
      hours: defaultHours(),
      gapMs: WORKBUDDY_TASK_MIN_GAP_MS,
      jitterMs: [2000, 5000],
    },
    accounts: {},
    dailyActivity: {},
    runs: [],
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** 小时数组归一：只保留 0-23 的整数并去重排序；非法值丢弃（不抛错）。 */
function normalizeHours(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  const set = new Set<number>()
  for (const item of value) {
    const n = Number(item)
    if (!Number.isInteger(n) || n < 0 || n > 23) continue
    set.add(n)
  }
  return [...set].sort((a, b) => a - b)
}

/**
 * 状态归一：**永不抛错**。
 *
 * 磁盘上的值可能来自旧版本、也可能被手工改坏。这里逐字段兜底，宁可回默认值也
 * 不让读取路径炸掉 —— 任务自动化最怕「一个坏字段让整个面板打不开」。
 */
export function normalizeWorkbuddyTasksState(raw: unknown): WorkbuddyTasksState {
  const base = defaultWorkbuddyTasksState()
  if (!isRecord(raw)) return base
  const settings = isRecord(raw.settings) ? raw.settings : {}
  // 去重也是归一的一部分：重复的腿会让同一轮跑两遍（多发一倍请求 = 更易触发风控）。
  const legs = Array.isArray(settings.legs)
    ? [...new Set(settings.legs.filter((leg): leg is WorkbuddyTaskLeg =>
      typeof leg === 'string' && (WORKBUDDY_TASK_LEGS as readonly string[]).includes(leg)))]
    : base.settings.legs
  const hoursRaw = isRecord(settings.hours) ? settings.hours : {}
  const hours = defaultHours()
  for (const leg of WORKBUDDY_TASK_LEGS) hours[leg] = normalizeHours((hoursRaw as Record<string, unknown>)[leg])
  const gap = Number(settings.gapMs)
  const jitter = Array.isArray(settings.jitterMs) ? settings.jitterMs.map(Number) : []
  const jitterMin = Number.isFinite(jitter[0]) && jitter[0]! >= 0 ? jitter[0]! : base.settings.jitterMs[0]
  const jitterMax = Number.isFinite(jitter[1]) && jitter[1]! >= jitterMin ? jitter[1]! : Math.max(jitterMin, base.settings.jitterMs[1])

  const accounts: Record<string, WorkbuddyTasksAccountState> = {}
  if (isRecord(raw.accounts)) {
    for (const [id, value] of Object.entries(raw.accounts)) {
      if (!isRecord(value)) continue
      accounts[id] = {
        frozen: value.frozen === true,
        frozenAt: Number.isFinite(Number(value.frozenAt)) ? Number(value.frozenAt) : 0,
        frozenReason: typeof value.frozenReason === 'string' ? value.frozenReason : '',
        lastRunAt: Number.isFinite(Number(value.lastRunAt)) ? Number(value.lastRunAt) : 0,
        lastResult: typeof value.lastResult === 'string' ? value.lastResult : '',
      }
    }
  }

  const dailyActivity: Record<string, string> = {}
  if (isRecord(raw.dailyActivity)) {
    for (const [uid, key] of Object.entries(raw.dailyActivity)) {
      if (typeof key === 'string' && key !== '') dailyActivity[uid] = key
    }
  }

  const runs: WorkbuddyTasksRunLog[] = []
  if (Array.isArray(raw.runs)) {
    for (const row of raw.runs.slice(-WORKBUDDY_TASK_LOG_LIMIT)) {
      if (!isRecord(row)) continue
      runs.push({
        at: Number.isFinite(Number(row.at)) ? Number(row.at) : 0,
        accountId: typeof row.accountId === 'string' ? row.accountId : '',
        leg: typeof row.leg === 'string' ? row.leg : '',
        ok: row.ok === true,
        message: typeof row.message === 'string' ? row.message : '',
      })
    }
  }

  return {
    settings: {
      scheduler: settings.scheduler === true,
      legs,
      hours,
      gapMs: Number.isFinite(gap) && gap >= WORKBUDDY_TASK_MIN_GAP_MS ? Math.trunc(gap) : WORKBUDDY_TASK_MIN_GAP_MS,
      jitterMs: [jitterMin, jitterMax],
    },
    accounts,
    dailyActivity,
    runs,
  }
}

export function workbuddyTasksStatePath(home: string): string {
  return join(home, 'channel-pack', 'workbuddy.tasks.json')
}

/** 读状态；文件不存在或损坏都回默认值（损坏时**不覆盖**磁盘，留给用户排查）。 */
export function loadWorkbuddyTasksState(home: string): WorkbuddyTasksState {
  const file = workbuddyTasksStatePath(home)
  if (!existsSync(file)) return defaultWorkbuddyTasksState()
  try {
    return normalizeWorkbuddyTasksState(JSON.parse(readFileSync(file, 'utf8')))
  } catch {
    return defaultWorkbuddyTasksState()
  }
}

/** 原子写状态（tmp + rename，0600）。 */
export function saveWorkbuddyTasksState(home: string, state: WorkbuddyTasksState): void {
  const file = workbuddyTasksStatePath(home)
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 })
  renameSync(tmp, file)
  try { chmodSync(file, 0o600) } catch { /* 某些文件系统不支持，忽略 */ }
}

/** 追加一条执行日志并裁剪到上限（就地修改传入的 state）。 */
export function appendWorkbuddyTaskLog(
  state: WorkbuddyTasksState,
  entry: WorkbuddyTasksRunLog,
): void {
  state.runs.push(entry)
  if (state.runs.length > WORKBUDDY_TASK_LOG_LIMIT) {
    state.runs.splice(0, state.runs.length - WORKBUDDY_TASK_LOG_LIMIT)
  }
}
