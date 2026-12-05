import * as React from 'react'
import { createRoot } from 'react-dom/client'
import { shared } from 'ofm-shared-client'
import { providers as channelProviders } from 'ofm-provider-list'
import { ChannelBrowser } from './components/channel-browser'
import 'ofm-shared-styles.css'

const { DICT, LedgerPage, LogsPage } = shared
const h = React.createElement
const t = key => DICT.zh[key] ?? key
t.locale = 'zh'
let requestLifetime = new AbortController()
const ctx = {
  connection: { rpc: {
    async call(_base, _method, payload, signal) {
      const lifetime = requestLifetime.signal
      const response = await fetch('/api/management/channels/rpc', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload), signal: AbortSignal.any([signal, lifetime]), credentials: 'same-origin',
      })
      const result = await response.json()
      lifetime.throwIfAborted()
      if (response.status === 401) window.dispatchEvent(new CustomEvent('ofm:unauthorized'))
      if (!response.ok) throw new Error(result.error ?? '渠道请求失败')
      return result
    },
  } },
}
async function rpc(method, payload = {}) {
  const result = await ctx.connection.rpc.call('/api', 'channel-pack', { method, payload }, AbortSignal.timeout(180000))
  if (!result.ok) throw new Error(result.error?.message ?? '渠道操作失败')
  return result.value
}
const lockedProviders = new Set(['buddy', 'workbuddy', 'loomy'])

function ChannelTools({ summary }) {
  const [provider, setProvider] = React.useState('buddy')
  const [status, setStatus] = React.useState()
  const [lock, setLock] = React.useState()
  const [busy, setBusy] = React.useState(false)
  const [message, setMessage] = React.useState('')
  const [accounts, setAccounts] = React.useState([])
  /**
   * 余额（与插件端同一数据源 `credits.balances`）。
   *
   * ⚠️ Docker 版此前**完全没有余额展示**：渠道页只有「锁定永久积分」一个控件，
   * 于是同一个账号在插件端显示「剩余积分 3.5K」、在 Docker 端什么都没有 ——
   * 用户以为是 Docker 拿不到数据，其实是这里从来没渲染过。
   */
  const [credits, setCredits] = React.useState()
  const [creditError, setCreditError] = React.useState('')
  const [account, setAccount] = React.useState('')
  const [nickname, setNickname] = React.useState('')
  const file = React.useRef()
  const generation = React.useRef(0)
  const reload = React.useCallback(async () => {
    const started = ++generation.current
    const [statuses, value, nextLock] = await Promise.all([
      rpc('provider.status', { providers: [provider] }),
      rpc('account.list', { provider }),
      lockedProviders.has(provider) ? rpc('credits.permanentLock', { provider }) : undefined,
    ])
    if (started !== generation.current) return
    setStatus(statuses.statuses[provider])
    setAccounts(value.accounts)
    setLock(nextLock)
  }, [provider])

  /**
   * 余额单独取：`credits.balances` 要打上游（每个账号一次），比上面三个只读
   * RPC 慢得多。分开请求就不会因为余额超时把整张卡卡住；失败只显示一行原因。
   */
  const [claimed, setClaimed] = React.useState({})
  const loadCredits = React.useCallback(async () => {
    setCreditError('')
    try {
      const [value, auto] = await Promise.all([
        rpc('credits.balances', { provider }),
        // 今日已领增量：与插件端同一口径（`usage.autoCheckin` 里 outcome=claimed 的
        // amount）。失败不影响余额本身，只是没有 (+N)。
        rpc('usage.autoCheckin').catch(() => undefined),
      ])
      const accounts = value?.accounts ?? []
      setCredits(accounts)
      /**
       * 逐账号「今日已领」——**与插件端 `todayClaimedAmount` 同一套判据**：
       *
       * 1. 优先自动签到的逐账号台账（`usage.autoCheckin().results` 里
       *    `outcome === 'claimed'` 的行）——它记录的是「今天真的领到的」；
       * 2. 没有台账行时回落到渠道自身的 `credits.balances` 里的 `status`
       *    （只有部分渠道会回 `todayCheckedIn` / `todayCredit`）。
       *
       * ⚠️ token 与积分量纲不同，不能混成一个合计（插件端也是分开显示的）。
       */
      const next = {}
      const results = auto?.autoCheckin?.results ?? []
      for (const row of accounts) {
        const hit = results.find(entry => entry?.provider === provider
          && entry?.accountId === row.accountId && entry?.outcome === 'claimed')
        let amount
        let unit = 'credit'
        if (hit !== undefined) {
          amount = Number(hit.amount)
          unit = hit.unit === 'token' ? 'token' : 'credit'
        } else if (row?.status?.todayCheckedIn === true) {
          amount = Number(row.status.todayCredit)
        }
        if (!Number.isFinite(amount) || amount <= 0) continue
        next[row.accountId] = { amount, unit }
      }
      setClaimed(next)
    } catch (error) {
      setCredits(undefined)
      setCreditError(error?.message ?? String(error))
    }
  }, [provider])
  React.useEffect(() => {
    setStatus(undefined); setLock(undefined); setAccounts([]); setAccount(''); setNickname(''); setMessage('')
    let active = true
    void reload().catch(error => { if (active) setMessage(error.message) })
    void loadCredits()
    return () => { active = false; generation.current++ }
  }, [reload])
  const run = async action => {
    setBusy(true); setMessage('')
    try {
      await action()
      await reload()
      window.dispatchEvent(new CustomEvent('ofm:channels'))
      summary.reload?.()
      setMessage('已保存。')
    } catch (error) { setMessage(error.message) }
    finally { setBusy(false) }
  }
  const backup = async () => {
    const value = await rpc('backup.export')
    const blob = new Blob([JSON.stringify(value.payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url; link.download = `ofm-channels-${new Date().toISOString().slice(0, 10)}.json`
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 60000)
  }
  const importFile = async event => {
    const selected = event.target.files[0]
    event.target.value = ''
    if (!selected) return
    if (selected.size > 8 * 1024 * 1024) { setMessage('备份文件不能超过 8MB。'); return }
    /**
     * ⚠️ 文案必须说「整体替换」，不能写「合并」（2026-12-06 审查 P1）。
     *
     * 后端 `backup.import` → `account-pool.ts` 的 `replaceAll` 是
     * `this.cache = sanitizeAccounts(accounts)` —— **整体赋值**，只有
     * `permanentLocks`/`accountStrategy` 走「undefined 保持现值」。所以导入一份
     * 只含 2 个账号的旧备份，会**静默抹掉**现有其余账号（凭据还在 credential
     * store，但账号池条目没了，面板看不见、也不会被选号）。这是不可撤销的数据
     * 操作，而旧文案给的是相反的保证。
     */
    if (!window.confirm(
      '导入会【整体替换】当前的账号池、模型开关与积分锁定设置，不是合并——\n'
      + '备份里没有的账号会从面板上消失（凭据本身仍留在凭据库）。\n\n'
      + '建议先点「导出账号备份」留一份再继续。确认导入吗？',
    )) return
    await run(async () => { await rpc('backup.import', { payload: JSON.parse(await selected.text()) }) })
  }
  return h('section', { className: 'ofm_hero', 'aria-label': '供应商与数据管理' },
    h('h3', null, '供应商与数据管理'),
    h('div', { className: 'ofm_row' },
      h('label', null, '供应商 ', h('select', { value: provider, disabled: busy, onChange: event => setProvider(event.target.value) },
        channelProviders.map(row => h('option', { value: row.id, key: row.id }, row.name)))),
      h('button', { className: 'ofm_btn', disabled: busy || !status, onClick: () => run(() => rpc('provider.setEnabled', { provider, enabled: status.closed === true })) },
        status?.closed ? '启用供应商' : '关闭供应商'),
      lock ? h('label', null, h('input', { type: 'checkbox', checked: lock.locked === true, disabled: busy, onChange: event => run(() => rpc('credits.permanentLock', { provider, locked: event.target.checked })) }), ' 锁定永久积分') : null),
    lock ? h('p', { className: 'ofm_note' }, lock.windowDays ? `锁定后仅使用 ${lock.windowDays} 天内到期的积分；免费模型沿用原有豁免规则。` : '锁定后按原渠道规则保护永久积分。') : null,
    (() => {
      // 余额行：与插件端一致 —— 合计剩余 + 每个账号的明细（悬停可见）
      if (creditError !== '') return h('p', { className: 'ofm_note' }, `余额查询失败：${creditError}`)
      if (credits === undefined) return h('p', { className: 'ofm_note' }, '余额查询中…')
      const rows = credits.filter(row => Number.isFinite(row?.balance?.total))
      if (rows.length === 0) return h('p', { className: 'ofm_note' }, '未返回余额数据')
      const sum = rows.reduce((total, row) => total + Number(row.balance.total), 0)
      const text = sum >= 10000 ? `${(sum / 1000).toFixed(1)}K` : `${Math.round(sum * 100) / 100}`
      // 合计只加**积分**增量（token 量纲不同，混加会得出没意义的数字 —— 插件端同样分开）
      const bonus = Object.values(claimed)
        .filter(item => item.unit !== 'token')
        .reduce((total, item) => total + item.amount, 0)
      const detail = rows.map(row => {
        const plus = claimed[row.accountId]
        const base = `${row.nickname ?? row.accountId}：${Math.round(Number(row.balance.total) * 100) / 100}`
        if (plus === undefined) return base
        return plus.unit === 'token' ? `${base} (+${plus.amount}token)` : `${base} (+${plus.amount})`
      }).join(' · ')
      return h('div', { className: 'ofm_row' },
        h('span', { className: 'ofm_note', title: detail },
          `剩余积分 ${text}`,
          // 「剩余积分 12,345 (+200)」—— 增量跟在余额后面（与插件端同款）
          bonus > 0 ? h('span', { className: 'ofm_creditdelta' }, ` (+${Math.round(bonus * 100) / 100})`) : null),
        h('button', { className: 'ofm_btn', disabled: busy, onClick: () => { void loadCredits() } }, '刷新余额'))
    })(),
    h('div', { className: 'ofm_row' },
      h('label', null, '账号 ', h('select', { value: account, disabled: busy, onChange: event => { setAccount(event.target.value); setNickname(accounts.find(row => row.id === event.target.value)?.nickname ?? '') } },
        h('option', { value: '' }, '选择账号'),
        accounts.map(row => h('option', { value: row.id, key: row.id }, row.nickname ?? row.id)))),
      h('input', { 'aria-label': '账号昵称', value: nickname, placeholder: '账号昵称', disabled: !account || busy, onChange: event => setNickname(event.target.value) }),
      h('button', { className: 'ofm_btn', disabled: !account || busy, onClick: () => run(() => rpc('account.update', { accountId: account, patch: { nickname } })) }, '保存昵称'),
      h('button', { className: 'ofm_btn', disabled: !account || busy, onClick: () => run(() => rpc('account.reorder', { provider, orderedIds: [account, ...accounts.filter(row => row.id !== account).map(row => row.id)] })) }, '优先使用'),
      h('button', { className: 'ofm_btn', disabled: !account || busy, onClick: () => run(() => rpc('account.reset', { accountId: account })) }, '重置限流标记')),
    h('div', { className: 'ofm_row ofm_acts' },
      h('button', { className: 'ofm_btn', disabled: busy, onClick: () => run(backup) }, '导出账号备份'),
      h('button', { className: 'ofm_btn', disabled: busy, onClick: () => file.current.click() }, '导入账号备份'),
      h('input', { ref: file, type: 'file', hidden: true, accept: '.json,application/json', onChange: importFile })),
    h('p', { className: 'ofm_note' }, '备份包含登录凭据，请保存在可信的本地位置。插件导出的原格式备份也可以手动导入。'),
    message ? h('p', { role: 'status', className: 'ofm_note' }, message) : null)
}


function ChannelConsole({ summary }) {
  const [page, setPage] = React.useState('accounts')
  return h(React.Fragment, null,
    h('header', { className: 'dashboard-heading' },
      h('div', null, h('div', { className: 'heading-eyebrow' }, 'WORKSPACE / CHANNELS'),
        h('h1', null, '免费账号渠道'), h('p', null, '连接你的账号，把各家的免费额度汇集到一个 API。'))),
    h('div', { className: 'ofm_seg', role: 'tablist', 'aria-label': '渠道管理页面' },
      [['accounts', '登录与账号池'], ['ledger', '渠道用量'], ['logs', '请求日志'], ['tools', '供应商与备份']].map(([id, name]) =>
        h('button', { key: id, role: 'tab', 'aria-selected': page === id, onClick: () => setPage(id) }, name))),
    page === 'accounts' ? h(ChannelBrowser, { rpc, summary })
      : page === 'ledger' ? h(LedgerPage, { t, ctx, summary })
        : page === 'logs' ? h(LogsPage, { t, ctx, summary })
          : h(ChannelTools, { summary }))
}

let root
export function show(kind, summary) {
  if (!root) {
    requestLifetime = new AbortController()
    root = createRoot(document.getElementById('channel-root'))
  }
  root.render(h(ChannelConsole, { t, ctx, summary }))
}
export function hide() {
  requestLifetime.abort()
  if (root) { root.unmount(); root = undefined }
}
