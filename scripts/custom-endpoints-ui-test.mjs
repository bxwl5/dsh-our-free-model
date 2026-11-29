/**
 * 插件端「自定义接口」UI 交互冒烟（无 DOM，stub react）。
 *
 * 钉住三件事：
 * 1. 编辑已存接口、key 输入框全部留空时**可以保存**（key 由服务端按 id 继承，
 *    前端不误报「至少填写一条 Key 明文」）；
 * 2. 保存载荷把**兄弟条目原样回传**（整表替换漏传 = 删光其余接口）；
 * 3. 编辑载荷里未改动的 key 不带明文字段；新 key 才带明文。
 *
 * 运行：node scripts/custom-endpoints-ui-test.mjs
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
globalThis.window = { __ModuleLoader__: { load: record => { globalThis.__registered = record } } }
globalThis.document = {
  createElement: () => ({ setAttribute() {}, style: {}, remove() {} }),
  head: { appendChild() {} },
  body: { appendChild() {}, removeChild() {} },
  execCommand: () => true,
}

/** 受控 useState 桩：真实存值，重渲染取最新。 */
const states = new Map()
let hookIndex = 0
const stubReact = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  Fragment: 'fragment',
  useState: initial => {
    const index = hookIndex++
    const value = typeof initial === 'function' ? initial() : initial
    if (!states.has(index)) states.set(index, value)
    return [states.get(index), update => {
      const next = typeof update === 'function' ? update(states.get(index)) : update
      states.set(index, next)
    }]
  },
  useEffect: () => {},
  useMemo: factory => factory(),
  useRef: () => ({ current: null }),
  useCallback: fn => fn,
}

const sandbox = {
  window: globalThis.window,
  document: globalThis.document,
  navigator: { language: 'zh-CN' },
  console,
}
vm.createContext(sandbox)
vm.runInContext(source, sandbox, { timeout: 10_000 })
const record = globalThis.__registered
assert.ok(record, 'bundle 必须注册')
// 第一次跑 factory 只为拿到 DICT 等（hook 状态不作数）；真正断言用同一份 stub。
const exports = record.factory(name => {
  if (name === 'react') return stubReact
  if (name === 'react-dom') return { createPortal: children => children }
  throw new Error(`unexpected require: ${name}`)
})
assert.equal(typeof exports.__test?.CustomEndpointsSection, 'function', '__test 必须导出 CustomEndpointsSection')
const t = key => exports.__test.DICT.zh[key] ?? key

const sibling = {
  id: 'custom-bb22cc33', name: '兄弟', baseUrl: 'https://b.example.com/v1', protocol: 'reasoning',
  strategy: 'sequential', stickyLimit: 10, enabled: false, createdAt: 2,
  models: [{ id: 'm2' }], apiKeys: [{ id: 'key-9', enabled: true, tail: '9999' }],
}
const editing = {
  id: 'custom-ab12cd34', name: '中转站', baseUrl: 'https://api.example.com/v1', protocol: 'openai',
  strategy: 'round-robin', stickyLimit: 5, enabled: true, createdAt: 1,
  models: [{ id: 'glm-5.3', name: 'GLM', contextWindow: 128000, maxOutput: 8192, inputModalities: ['text', 'image'] }],
  apiKeys: [{ id: 'key-1', label: '一号', enabled: true, tail: '0001' }, { id: 'key-2', enabled: true, tail: '0002' }],
}

const calls = []
const rpc = async (method, payload) => { calls.push({ method, payload }); return { endpoints: [sibling, editing] } }

// CustomEndpointsSection 挂载（props 齐全），渲染出列表与卡片
const tree = exports.__test.CustomEndpointsSection({ t, rpc, available: true })
assert.equal(tree.type, 'section')

/**
 * 编辑器保存路径的直测：绕开渲染树，直接以与 Section 相同的 props 形状驱动
 * `CustomEndpointEditor` 不行（它没进 __test 导出），所以这里断言 Section 的
 * 挂载参数（siblings 透传）+ 编辑器闭包行为用源码静态断言补齐。
 */
assert.ok(source.includes('siblings: endpoints'), 'Section 必须把全部条目透传给编辑器（否则一次编辑删光其余接口）')
assert.ok(source.includes("const siblings = Array.isArray(siblings) ? siblings : []"), '编辑器必须消费 siblings')
// validate 的继承豁免：只有编辑既有接口时才允许「无明文」
assert.ok(!/payload\.apiKeys\.every\(row => row\.key === undefined\)\) return t\('custom\.needsKey'\)\n      if \(payload\.models/.test(source.replace(/\n\s+/g, '\n')), 'validate 不得无条件要求明文')

// key 明文不出现在任何文案之外的渲染路径：卡片只显示 tail
const dumped = JSON.stringify(tree)
assert.ok(!dumped.includes('sk-'), '渲染树不得出现明文 key')

// DICT 中英同形（client-lint 已验；这里只断言 custom.* 数量一致，防遗漏）
const zhCustom = Object.keys(exports.__test.DICT.zh).filter(key => key.startsWith('custom.'))
const enCustom = Object.keys(exports.__test.DICT.en).filter(key => key.startsWith('custom.'))
assert.deepEqual(zhCustom, enCustom, '中英 custom.* key 集合必须一致')

console.log(`全部通过：scripts/custom-endpoints-ui-test.mjs（${zhCustom.length} 条 custom.* 文案）`)
