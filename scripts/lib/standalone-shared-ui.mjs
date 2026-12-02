/** 仅转换独立端承载；渠道业务仍来自原插件页面。 */
import fs from 'node:fs'
import vm from 'node:vm'
let source = fs.readFileSync(new URL('../../client.js', import.meta.url), 'utf8')
function replaceOnce(from, to) {
  if (source.split(from).length !== 2) throw new Error(`共享页面替换位置改变：${from.slice(0, 90)}`)
  source = source.replace(from, to)
}
const anchor = '    exports.apply = apply'
if (source.split(anchor).length !== 2) throw new Error('共享页面导出位置改变')
source = source.replace(anchor, "    exports.standalone = { ChannelsPage, ChannelCard, DICT, CSS, Tank, CHANNEL_PROVIDERS, LedgerPage, LogsPage, AnomalyPanel, CheckinPanel }\n" + anchor)
const api = "try { return new URL('api/our-free-model', document.baseURI).pathname } catch { return '/api/our-free-model' }"
if (source.split(api).length !== 2) throw new Error('共享页面 API 位置改变')
source = source.replace(api, "return '/api/management'")
// 原页面 POST 空 body；独立管理接口要求 JSON 对象。
replaceOnce("...body === undefined ? {} : { body: JSON.stringify(body) },", "body: JSON.stringify(body ?? {}),")
/**
 * 内嵌短信登录（AutoClaw / Loomy）改走管理面。
 *
 * 插件端那两条 `/api/channel-pack/login/<provider>/send|verify` 是
 * `connection.fetch.register` 挂出来的，**独立端没有**：面板带 cookie 打过去
 * 落到推理网关鉴权层（401 missing or invalid API key），带 API Key 打过去是
 * 404 no route —— 表现就是「发送验证码」永远收不到短信。
 *
 * 独立端为此在 `management.mjs` 补了同形的
 * `POST /api/management/channel-login/<provider>/send|verify`（面板会话鉴权，
 * 内部转 `login.sms.send` / `login.sms.verify` RPC，与插件端共用同一份 flow）。
 * 这里只把页面上写死的前缀换过去，请求体与返回形状完全一致
 * （`{phone}` / `{code}` → `{ok, message}`），页面逻辑一行都不改。
 */
replaceOnce("'/api/channel-pack/login/loomy' : '/api/channel-pack/login/autoclaw'",
  "'/api/management/channel-login/loomy' : '/api/management/channel-login/autoclaw'")
// PageHero 主文件已直接传 {title, sub}（2026-11-01 修复台账页空标题），
// 这里不再需要 replaceOnce 补丁。
// 独立端把「页面永远拿不到明文」换成「导出备份包含凭据」的如实说明：
// 独立端没有宿主凭据库，凭据随它的数据文件一起导出，措辞必须与事实一致。
replaceOnce("'chan.sub': '登录凭据只存本机凭据库',",
  "'chan.sub': '登录凭据只存本机凭据库，导出备份含凭据。',")
let record
vm.runInNewContext(source, { window: { __ModuleLoader__: { load: value => { record = value } } } })
const shared = record.factory(() => ({})).standalone
const css = shared.CSS + `
.ofm_root{
 max-width:none;
}
.ofm_root button,.ofm_root input,.ofm_root select{font-family:inherit}
.ofm_root img{max-width:100%}
.ofm_root input,.ofm_root select{max-width:100%;padding:7px 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:white;color:inherit}
.ofm_root input[type=checkbox]{padding:0}
`

export function standaloneSharedUi() {
  return { name: '独立端共享渠道',
    resolveId(id) {
      if (id === 'ofm-shared-client' || id === 'ofm-provider-list') return '\0' + id
      if (id === 'ofm-shared-styles.css') return '\0' + id
    },
    load(id) {
      if (id === '\0ofm-shared-client') return `import * as React from 'react'; export const shared = (${record.factory.toString()})(() => React).standalone;`
      if (id === '\0ofm-shared-styles.css') return css
      if (id === '\0ofm-provider-list') return `export const providers = ${JSON.stringify(shared.CHANNEL_PROVIDERS)}`
    },
  }
}
