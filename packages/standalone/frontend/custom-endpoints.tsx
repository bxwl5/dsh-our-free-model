import { useEffect, useMemo, useState } from 'react'
import { CircleCheck, Plus, ShieldAlert, X } from 'lucide-react'
import { Badge, Button, Card, Input } from './components/ui'
import type { CustomEndpoint, CustomEndpointInput, CustomEndpointModel, Host } from './types'
import './custom-endpoints.css'

/**
 * 「自定义接口」—— 用户自备 Key 的 openai 兼容 / anthropic messages 上游，
 * 逐项对齐插件端 `CustomEndpointsSection` / `CustomEndpointCard` /
 * `CustomEndpointEditor`（2026-11-30）。
 *
 * ## 从插件端照搬的关键决定
 *
 * 1. **不进渠道卡片网格**：固定渠道的卡片是「登录入口」，自定义接口没有
 *    登录流程、模型还是手工填的，混进去只会让人误以为也要「登录」。
 * 2. **key 表的「有新输入才算改」**：`list` 只回 tail 尾 4 位，前端没有明文；
 *    已存条目的输入框初始为空，留空 = 不带明文提交 = 服务端按 id 继承原值；
 *    输入任何字符 = 替换。删除条目 = 该行不回传（整表替换语义）。
 * 3. **测连是 1-token 小请求**：同时验证 URL 拼接、鉴权头、协议形状；
 *    编辑器内用表单裸参数（不落盘），卡片上用已存 id。
 * 4. **路由成员候选**：自定义接口模型不会经宿主渠道目录扫描自动进入
 *    `/combos` 的候选（扫描只认渠道包注册的 provider），Routing 页会自行
 *    并入本表启用接口的模型 —— 两边 id 形状一致（`channel:custom-<id>/<model>`）。
 */

const STICKY_MIN = 1
const STICKY_MAX = 1000

/** 新增 key 行的临时 id（服务端会重新分配正式 id）。 */
const NEW_KEY = 'new'

function tailOf(key: { tail?: string }) {
  return key.tail ?? '****'
}

export function CustomEndpoints({ host, active }: { host: Host; active: boolean }) {
  const [endpoints, setEndpoints] = useState<CustomEndpoint[] | undefined>(undefined)
  const [draft, setDraft] = useState<CustomEndpointInput | undefined>(undefined)
  const [editingId, setEditingId] = useState('')
  const [confirmId, setConfirmId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const reload = async () => {
    try {
      const value = await host.listCustomEndpoints()
      setEndpoints(value.endpoints ?? [])
      setError('')
    } catch (reason) { setError(reason instanceof Error ? reason.message : '无法读取自定义接口') }
  }
  useEffect(() => { if (active) void reload() }, [active])

  const run = async (action: () => Promise<void>, message = '') => {
    setBusy(true); setError(''); setNotice('')
    try { await action(); if (message) setNotice(message) }
    catch (reason) { setError(reason instanceof Error ? reason.message : '操作失败') }
    finally { setBusy(false) }
  }

  /** 整表替换的通用写路径：其余条目原样回传（key 不带明文 → 服务端继承）。 */
  const toInput = (row: CustomEndpoint): CustomEndpointInput => ({
    ...row,
    apiKeys: row.apiKeys.map(key => ({ id: key.id, label: key.label, enabled: key.enabled })),
  })

  const write = async (rows: CustomEndpointInput[], message: string) => {
    const answer = await host.saveCustomEndpoints(rows)
    setEndpoints(answer.endpoints ?? [])
    await reload()
    setDraft(undefined); setEditingId(''); setConfirmId('')
    setNotice(message)
  }

  const blank = (): CustomEndpointInput => ({
    id: '', name: '', baseUrl: '', protocol: 'openai', strategy: 'sequential',
    stickyLimit: 10, enabled: true, models: [], apiKeys: [],
  })

  if (!active) return null

  return <div className="custom-browser" data-testid="custom-ready">
    <header className="dashboard-heading"><div>
      <div className="heading-eyebrow">CUSTOM / BRING-YOUR-OWN-KEY</div>
      <h1>自定义接口</h1>
      <p>接入自备 Key 的 OpenAI 兼容 / Anthropic 上游：模型手工维护，Key 明文只存本机（0600 文档），列表与测连永不回传完整密钥。</p>
    </div>
    <Badge>{endpoints?.length ?? 0} 条接口</Badge></header>

    {notice && <p className="connection-feedback" role="status"><CircleCheck size={15} />{notice}</p>}
    {error && <p className="connection-error" role="alert"><ShieldAlert size={16} />{error}</p>}

    {endpoints === undefined
      ? <Card className="custom-card"><p className="footnote">正在读取…</p></Card>
      : draft !== undefined
        ? <CustomEditor
          key={editingId === '' ? 'new' : editingId}
          draft={draft} editing={editingId !== '' ? (endpoints ?? []).find(row => row.id === editingId) : undefined}
          rows={endpoints ?? []} busy={busy} host={host}
          onCancel={() => { setDraft(undefined); setEditingId(''); setNotice('') }}
          onSave={row => void run(async () => {
            const rest = (endpoints ?? []).filter(entry => entry.id !== editingId).map(toInput)
            await write([...rest, row], editingId === '' ? '接口已新增。' : '接口已保存。')
          })}
        />
        : <Card className="custom-card">
          <div className="connection-card-heading"><div>
            <h2>已存接口</h2>
            <p>每条接口一个路由 provider（custom-&lt;id&gt;）；启用的接口模型会进入「路由」页的成员候选。</p></div>
            <Button onClick={() => { setDraft(blank()); setEditingId('') }} disabled={busy}><Plus size={15} />新增接口</Button>
          </div>

          {endpoints.length === 0
            ? <p className="footnote">还没有自定义接口。填一个 Base URL 和 API Key，就能把自备的上游接进路由。</p>
            : <ul className="custom-list">{endpoints.map(row => {
              const enabled = row.enabled !== false
              return <li key={row.id} className="custom-row">
                <div className="custom-row-head">
                  <div><strong>{row.name}</strong><code>{row.id}</code></div>
                  <div className="custom-row-badges">
                    <Badge tone={enabled ? 'success' : 'warning'}>{enabled ? '已启用' : '已停用'}</Badge>
                    <Badge tone="blue">{row.protocol === 'reasoning' ? 'Anthropic messages' : 'OpenAI 兼容'}</Badge>
                    <Badge>{row.strategy === 'round-robin' ? `轮询 · ${row.stickyLimit}` : '顺序降级'}</Badge>
                    <Badge>{row.models.length} 个模型</Badge>
                  </div>
                  <label className="custom-toggle">
                    <input type="checkbox" checked={enabled} disabled={busy}
                      onChange={() => void run(async () => {
                        const next = (endpoints ?? []).map(entry => entry.id === row.id ? { ...entry, enabled: !enabled } : entry)
                        await write(next.map(toInput), enabled ? '接口已停用。' : '接口已启用。')
                      })} />
                    <span>启用</span>
                  </label>
                </div>
                <p className="custom-row-meta"><code>{row.baseUrl}</code></p>
                <div className="custom-row-keys">
                  <span className="field-label">Keys（{row.apiKeys.length}）</span>
                  {row.apiKeys.length === 0
                    ? <span className="footnote">没有 Key —— 调用会直接失败。</span>
                    : row.apiKeys.map(key => <Badge key={key.id} title={key.label ?? ''}>
                      {key.label ? `${key.label} ` : ''}…{tailOf(key)}{key.enabled === false ? '（停用）' : ''}
                    </Badge>)}
                </div>
                {row.models.length > 0 && <div className="custom-row-models">
                  <span className="field-label">模型</span>
                  {row.models.slice(0, 8).map(model => <Badge key={model.id}>{model.name ?? model.id}</Badge>)}
                  {row.models.length > 8 && <Badge>+{row.models.length - 8}</Badge>}
                </div>}
                <CustomTestRow host={host} endpoint={row} busy={busy} />
                <div className="custom-row-actions">
                  <Button variant="outline" disabled={busy}
                    onClick={() => { setDraft(toInput(row)); setEditingId(row.id) }}>编辑</Button>
                  <Button variant="outline" className="cx-danger-btn" disabled={busy}
                    onClick={() => {
                      if (confirmId !== row.id) { setConfirmId(row.id); return }
                      void run(async () => {
                        await write((endpoints ?? []).filter(entry => entry.id !== row.id).map(toInput), '接口已删除。')
                      })
                    }}>{confirmId === row.id ? '确认删除' : '删除'}</Button>
                </div>
              </li>
            })}</ul>}
          {confirmId !== '' && <p className="footnote">删除立即生效：该接口的模型 ID 从路由消失，正在引用它的客户端会拿到错误。</p>}
        </Card>}
  </div>
}

/** 卡片上的测连行：用已存 id 测（key 由服务端取第一条 enabled）。 */
function CustomTestRow({ host, endpoint, busy }: { host: Host; endpoint: CustomEndpoint; busy: boolean }) {
  const [state, setState] = useState<{ running?: boolean; ok?: boolean; message?: string } | undefined>(undefined)
  const run = async () => {
    setState({ running: true })
    try {
      const value = await host.testCustomEndpoint({ id: endpoint.id })
      setState(value.ok === true ? { ok: true, message: value.detail ?? '' } : { ok: false, message: value.error ?? '' })
    } catch (reason) { setState({ ok: false, message: reason instanceof Error ? reason.message : '测连失败' }) }
  }
  return <div className="custom-test-row">
    <Button variant="ghost" disabled={busy || state?.running === true} onClick={() => void run()}>
      {state?.running === true ? '测连中…' : '测连'}
    </Button>
    {state?.running !== true && state?.message !== undefined && state.message !== '' && <span
      className={`footnote${state.ok ? ' custom-test-ok' : ' custom-test-fail'}`}
      title={state.message}>
      {state.ok ? '连通正常' : '测连失败'}：{state.message.slice(0, 120)}
    </span>}
  </div>
}

/** 内联编辑器：名称 / baseUrl / 协议 / 策略+粘滞 / 模型表 / key 表 / 测连 / 保存取消。 */
function CustomEditor({ draft, editing, rows, busy, host, onSave, onCancel }: {
  draft: CustomEndpointInput
  editing?: CustomEndpoint
  rows: CustomEndpoint[]
  busy: boolean
  host: Host
  onSave: (row: CustomEndpointInput) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(editing?.name ?? draft.name ?? '')
  const [baseUrl, setBaseUrl] = useState(editing?.baseUrl ?? draft.baseUrl ?? '')
  const [protocol, setProtocol] = useState<'openai' | 'reasoning'>(editing?.protocol ?? draft.protocol ?? 'openai')
  const [strategy, setStrategy] = useState<'sequential' | 'round-robin'>(editing?.strategy ?? draft.strategy ?? 'sequential')
  const [stickyLimit, setStickyLimit] = useState(String(editing?.stickyLimit ?? draft.stickyLimit ?? 10))
  const [enabled, setEnabled] = useState((editing ?? draft).enabled !== false)
  const [models, setModels] = useState<CustomEndpointModel[]>(
    (editing?.models ?? draft.models ?? []).map(row => ({ ...row })))
  // key 行的 input === undefined ⇒ 未改动（不带明文提交，服务端按 id 继承）。
  const [keys, setKeys] = useState<Array<{ id: string; label: string; tail?: string; input?: string }>>(
    (editing?.apiKeys ?? []).map(key => ({ id: key.id, label: key.label ?? '', tail: key.tail })))
  const [test, setTest] = useState<{ running?: boolean; ok?: boolean; message?: string } | undefined>(undefined)
  const [error, setError] = useState('')

  const updateModel = (index: number, patch: Partial<CustomEndpointModel>) =>
    setModels(current => current.map((row, at) => at === index ? { ...row, ...patch } : row))
  const updateKey = (index: number, patch: Partial<{ id: string; label: string; tail?: string; input?: string }>) =>
    setKeys(current => current.map((row, at) => at === index ? { ...row, ...patch } : row))
  const addModel = () => setModels(current => [...current, { id: '' }])
  const addKey = () => setKeys(current => [...current, { id: `${NEW_KEY}-${current.length}`, label: '', input: '' }])

  const sticky = Math.max(STICKY_MIN, Math.min(STICKY_MAX, Math.trunc(Number(stickyLimit)) || 10))

  /** 组装保存载荷：模型剪掉空 id；key 行 input 为空 ⇒ 不带明文字段（继承原值）。 */
  const payload = (): CustomEndpointInput | string => {
    const cleanModels = models.map(row => {
      const clean: CustomEndpointModel = { id: String(row.id ?? '').trim() }
      if (String(row.name ?? '').trim() !== '') clean.name = String(row.name).trim()
      const context = Number(row.contextWindow)
      if (Number.isFinite(context) && context > 0) clean.contextWindow = Math.trunc(context)
      const output = Number(row.maxOutput)
      if (Number.isFinite(output) && output > 0) clean.maxOutput = Math.trunc(output)
      const image = Array.isArray(row.inputModalities) && row.inputModalities.includes('image')
      if (image) clean.inputModalities = ['text', 'image']
      return clean
    }).filter(row => row.id !== '')
    const cleanKeys = keys.map(row => {
      const entry: { id: string; key?: string; label?: string; enabled?: boolean } = { id: row.id }
      if (row.label.trim() !== '') entry.label = row.label.trim()
      entry.enabled = true
      if (typeof row.input === 'string' && row.input.trim() !== '') entry.key = row.input.trim()
      return entry
    })
    if (!/^https?:\/\//.test(baseUrl.trim())) return 'Base URL 必须是可解析的 http(s) 地址。'
    if (cleanKeys.every(row => row.key === undefined)) return '至少填写一条 Key 明文。'
    if (cleanModels.length === 0) return '至少填写一个模型 ID。'
    return {
      id: editing?.id !== undefined && editing.id !== '' ? editing.id : '',
      name: name.trim() || '未命名接口',
      baseUrl: baseUrl.trim(),
      protocol, strategy, stickyLimit: sticky, enabled,
      models: cleanModels,
      apiKeys: cleanKeys,
    }
  }

  /** 编辑器内测连：表单裸参数直接测（不落盘）。取第一条非空输入。 */
  const runTest = async () => {
    const firstKey = keys.map(row => (typeof row.input === 'string' && row.input.trim() !== '') ? row.input.trim() : undefined)
      .find(value => value !== undefined)
    if (firstKey === undefined) { setTest({ ok: false, message: '测连需要至少一条 Key 明文。' }); return }
    setTest({ running: true })
    try {
      const value = await host.testCustomEndpoint({ baseUrl: baseUrl.trim(), protocol, apiKey: firstKey })
      setTest(value.ok === true ? { ok: true, message: value.detail ?? '' } : { ok: false, message: value.error ?? '' })
    } catch (reason) { setTest({ ok: false, message: reason instanceof Error ? reason.message : '测连失败' }) }
  }

  const invalid = payload()
  const canSave = typeof invalid === 'object'

  return <Card className="custom-card custom-editor">
    <div className="connection-card-heading"><div>
      <h2>{editing === undefined ? '新增接口' : '编辑接口'}</h2>
      <p>{protocol === 'openai'
        ? '请求发往 {base}/chat/completions（Bearer 头）。'
        : '请求发往 {base}/messages（x-api-key 头）。'}尾斜杠自动去掉。</p></div></div>

    <div className="custom-fields">
      <div className="custom-field custom-field-grow">
        <label className="field-label" htmlFor="custom-name">名称</label>
        <Input id="custom-name" value={name} placeholder="例如：我的中转站" disabled={busy}
          onChange={event => setName(event.target.value)} />
      </div>
      <div className="custom-field custom-field-grow">
        <label className="field-label" htmlFor="custom-base">Base URL</label>
        <Input id="custom-base" value={baseUrl} placeholder="https://api.example.com/v1" disabled={busy}
          onChange={event => setBaseUrl(event.target.value)} />
        <span className="footnote">openai 协议在其后拼 /chat/completions；anthropic 协议拼 /messages。</span>
      </div>
      <div className="custom-field">
        <span className="field-label">协议</span>
        <div className="custom-seg" role="group">
          {([['openai', 'OpenAI 兼容'], ['reasoning', 'Anthropic messages']] as const).map(([value, label]) =>
            <button key={value} type="button" disabled={busy} aria-pressed={protocol === value}
              className={`custom-seg-btn${protocol === value ? ' is-active' : ''}`}
              onClick={() => { if (!busy) setProtocol(value) }}>{label}</button>)}
        </div>
      </div>
      <div className="custom-field">
        <span className="field-label">Key 策略</span>
        <div className="custom-seg" role="group">
          {([['sequential', '顺序降级'], ['round-robin', '轮询']] as const).map(([value, label]) =>
            <button key={value} type="button" disabled={busy} aria-pressed={strategy === value}
              className={`custom-seg-btn${strategy === value ? ' is-active' : ''}`}
              onClick={() => { if (!busy) setStrategy(value) }}>{label}</button>)}
        </div>
      </div>
      {strategy === 'round-robin' && <div className="custom-field custom-field-num">
        <label className="field-label" htmlFor="custom-sticky">粘滞次数</label>
        <Input id="custom-sticky" type="number" min={STICKY_MIN} max={STICKY_MAX} className="custom-num" disabled={busy}
          value={stickyLimit} onChange={event => setStickyLimit(event.target.value)} />
        <span className="footnote">同一个 Key 连续用满 N 次再换下一个。</span>
      </div>}
      <label className="custom-toggle">
        <input type="checkbox" checked={enabled} disabled={busy} onChange={() => setEnabled(value => !value)} />
        <span>启用</span>
      </label>
    </div>

    <div className="custom-table-head">
      <span className="field-label">模型表（手工维护，至少一条）</span>
      <span className="footnote">{models.length} 个模型</span>
    </div>
    {models.length === 0
      ? <p className="footnote">还没有模型 —— 自定义接口的模型目录是手工维护的，至少填一条才能被路由选中。</p>
      : <div className="custom-table">{models.map((row, index) =>
        <div key={`${row.id}#${index}`} className="custom-table-row">
          <Input aria-label="模型 ID" value={row.id ?? ''} placeholder="模型 ID" disabled={busy}
            onChange={event => updateModel(index, { id: event.target.value })} />
          <Input aria-label="显示名" value={row.name ?? ''} placeholder="显示名" disabled={busy}
            onChange={event => updateModel(index, { name: event.target.value })} />
          <Input aria-label="上下文" type="number" min={1} value={row.contextWindow ?? ''} placeholder="上下文" disabled={busy}
            onChange={event => updateModel(index, { contextWindow: event.target.value === '' ? undefined : Number(event.target.value) })} />
          <Input aria-label="最长输出" type="number" min={1} value={row.maxOutput ?? ''} placeholder="最长输出" disabled={busy}
            onChange={event => updateModel(index, { maxOutput: event.target.value === '' ? undefined : Number(event.target.value) })} />
          <label className="custom-check">
            <input type="checkbox" aria-label="支持图像"
              checked={Array.isArray(row.inputModalities) && row.inputModalities.includes('image')} disabled={busy}
              onChange={event => updateModel(index, {
                inputModalities: event.target.checked ? ['text', 'image'] : ['text'],
              })} />
            <span>图像</span>
          </label>
          <Button variant="ghost" aria-label="移除模型" title="移除" disabled={busy}
            onClick={() => setModels(current => current.filter((_, at) => at !== index))}><X size={14} /></Button>
        </div>)}</div>}
    <div className="custom-table-add">
      <Button variant="outline" disabled={busy} onClick={addModel}><Plus size={15} />加一个模型</Button>
    </div>

    <div className="custom-table-head">
      <span className="field-label">API Keys（至少一条明文）</span>
      <span className="footnote">{keys.length} 条 Key</span>
    </div>
    {keys.length === 0
      ? <p className="footnote">还没有 Key —— 至少要有一条 Key 才能调用。</p>
      : <div className="custom-table">{keys.map((row, index) =>
        <div key={`${row.id}#${index}`} className="custom-table-row custom-key-row">
          <Input aria-label="备注" value={row.label} placeholder="备注" disabled={busy}
            onChange={event => updateKey(index, { label: event.target.value })} />
          <Input aria-label="Key（明文）" type="password" autoComplete="off" className="custom-key-input"
            value={typeof row.input === 'string' ? row.input : ''}
            placeholder={row.tail !== undefined
              ? `粘贴新 Key 留空保持原值（…${row.tail}）`
              : 'Key（明文）'} disabled={busy}
            onChange={event => updateKey(index, { input: event.target.value })} />
          <Badge>{row.tail !== undefined ? `尾号 ${row.tail}` : '新 Key'}</Badge>
          <Button variant="ghost" aria-label="移除 Key" title="移除" disabled={busy}
            onClick={() => setKeys(current => current.filter((_, at) => at !== index))}><X size={14} /></Button>
        </div>)}</div>}
    <div className="custom-table-add">
      <Button variant="outline" disabled={busy} onClick={addKey}><Plus size={15} />加一个 Key</Button>
      <span className="footnote">已存 Key 的输入框留空 = 保持原值；输入任何字符 = 替换。</span>
    </div>

    <div className="custom-foot">
      <Button disabled={busy || !canSave} onClick={() => {
        const row = payload()
        if (typeof row !== 'object') { setError(row); return }
        setError('')
        onSave(row)
      }}><Plus size={15} />保存</Button>
      <Button variant="outline" disabled={busy || test?.running === true} onClick={() => void runTest()}>
        {test?.running === true ? '测连中…' : '测连'}
      </Button>
      <button type="button" className="text-button" disabled={busy} onClick={onCancel}>取消</button>
      {test?.running !== true && test?.message !== undefined && test.message !== '' && <span
        className={`footnote${test.ok ? ' custom-test-ok' : ' custom-test-fail'}`} title={test.message}>
        {test.ok ? '连通正常' : '测连失败'}：{test.message.slice(0, 120)}
      </span>}
      <span className="footnote">测连发送一次 1-token 的小请求验证 URL、协议与鉴权（约 15 秒超时）。</span>
    </div>
    {error !== '' && <p className="connection-error" role="alert"><ShieldAlert size={16} />{error}</p>}
    <p className="footnote">保存后接口模型会进入「路由」页的成员候选（{rows.length > 0 ? '其余条目原样保留' : '当前还没有其他条目'}）。</p>
  </Card>
}
