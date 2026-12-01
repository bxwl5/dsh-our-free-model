/**
 * Our Free Model — browser half.
 *
 * Contributes three things to the web shell:
 *   1. a settings section (`settings.section` id `our-free-model`) holding the
 *      model roster with live availability, the usage dashboard, the OpenAI
 *      forward listener and the plugin's own switches;
 *   2. a first-run announcement (`settings.onboarding`) that is versioned, so
 *      bumping the copy re-announces once and never nags again;
 *   3. nothing else — no shadowing of the stock model picker, whose grouping by
 *      provider route is exactly the mechanism this plugin uses for its tag.
 *
 * Data is read over the plugin's own same-origin `/api/our-free-model/*` routes
 * rather than a typed Remote binding, because those routes are served by the same
 * host process on every kernel line this plugin targets.
 *
 * Hand-written ModuleLoader bundle: no build step, no dependency beyond the
 * `react` the shell already provides. All colour comes from theme variables so
 * the page survives a scheme switch.
 */
window.__ModuleLoader__.load({
  id: 'dsh-our-free-model',
  factory: require => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const { createElement: h, Fragment, useState, useEffect, useMemo, useRef, useCallback } = React

    const NS = 'settings.ourFreeModel'
    const inject = ['slots', 'locale']


    // ── copy ──────────────────────────────────────────────────────────────────
    const DICT = {
      zh: {
        'meta.title': 'Our Free Model',
        'meta.description': '在 DeepSeek Harness 内直连免费模型：清单随上游更新、地区自动探测、思考强度生效，附 Token 看板与 OpenAI 兼容转发端口。',
        nav: 'Our Free Model',
        title: 'Our Free Model',
        refresh: '刷新清单',
        reprobe: '重新探测可用性',
        probing: '探测中…',
        loading: '正在加载…',
        loadFailed: '无法连接插件后端',
        retry: '重试',
        'state.available': '可用',
        'state.region-blocked': '地区受限',
        'state.unavailable': '暂不可用',
        'state.throttled': '暂不可用',
        'state.unknown': '未探测',
        'state.listed': '已列出 · 未实测',
        'roster.selectable': '免费模型',
        'roster.kilo': 'Kilo 车道',
        'roster.kiloHint': '聚合车道，与免费车道一起作为兜底候选。',
        'hint.listed': '来自渠道目录，未做逐模型推理测试；不代表对话或工具调用成功。',
        'hint.region': '该模型按出口地区放行。开启网络代理后，插件会在下一次探测自动把它移入可用分组。',
        'hint.unknown': '尚未探测，默认保持可达。',
        'hint.hidden': '网关点名了它却不路由它，已从选择器移除；下次探测通过会自动回来。',
        'hint.sharedBudget': '该模型思考不可关闭',
        'tag.vision': '视觉',
        'tag.text': '纯文本',
        'tag.thinking': '可调思考',
        'tag.thinkingShared': '思考不可关',
        'tag.rung': '默认档上限',
        'tag.rungTitle': '各档位实际输出上限：{ladder}。思考与回答共用该额度，不超过最长输出与单次上限。',
        'tag.context': '上下文',
        'tag.output': '最长输出',
        'tag.latency': '首字',
        'tag.new': 'NEW',
        'tag.newTitle': '新上线的模型。',
        'tag.hot': '爆',
        'tag.hotTitle': '当前最热门的免费模型之一。',
        'tag.fast': '高速',
        'tag.fastTitle': '响应快、吞吐高，适合长对话与连续调用。',
        'tag.kiloChannel': 'Kilo 渠道 · 免费池（prompt 可能被上游记录用于改进服务，勿发送敏感内容）',
        'section.models': '模型清单',
        'section.modelsHint': '名称与能力来自上游清单与公开能力表，可用性由本机出口实测得出。',
        'section.forward': '本地转发（OpenAI 兼容）',
        'section.forwardHint': '让其它本地工具用一个 base URL 调用这些模型。',
        'section.egress': '出口代理（订阅分流）',
        'section.egressHint': '把推理与探测请求从代理出口发出，缓解按 IP 的频率限制。',
        'egress.enabled': '启用出口',
        'egress.modeSubscription': '订阅模式（本地 mihomo 自动测速分流）',
        'egress.url': '订阅 / 代理 URL',
        'egress.urlNew': '替换订阅地址',
        'egress.urlPlaceholder': '粘贴新的订阅 / 代理地址（留空则保持当前不变）',
        'egress.urlNone': '未设置',
        'egress.urlClear': '清除',
        'egress.urlClearWarn': '清除本机保存的订阅 / 代理地址，并关闭出口',
        'egress.mihomoPath': 'mihomo 路径',
        'egress.mihomoHint': '订阅模式留空则自动查找本机 mihomo（如 Clash Verge）。',
        'egress.apply': '应用',
        'egress.active': '出口生效中',
        'egress.inactive': '未启用',
        'egress.outlet': '当前出口',
        'egress.node': '当前最佳节点',
        'egress.latency': '访问 opencode',
        'egress.measuring': '测量中…',
        'egress.direct': '关闭时请求直连发出。订阅地址按密钥处理：只存本机，仅点「显示」时读取。',
        'egress.error': '出口启动失败：{message}',
        'section.prefs': '插件设置',
        'section.prefsHint': '改动在下一次加载完全生效。',
        'heat.title': 'Token 热力图',
        'heat.hint': '按天查看消耗密度',
        'curve.hint': '累计 Token 与请求数',
        'heat.legend': '少',
        'heat.legendMore': '多',
        'heat.empty': '还没有用量记录。用一次对话后回来看看。',
        'curve.title': '总量曲线',
        'curve.tokens': 'Token',
        'curve.requests': '请求数',
        'curve.total': '总计',
        'stat.output': '输出 Token',
        'col.reason': '推理',
        'col.output': '输出',
        'last.title': '最近一回合',
        'last.justNow': '刚刚',
        'last.minAgo': '{n} 分钟前',
        'last.hourAgo': '{n} 小时前',
        'last.dayAgo': '{n} 天前',
        'last.input': '输入',
        'last.originChat': '对话',
        'last.originHarness': '桌面',
        'last.originForward': '转发',
        'last.originBench': '测速',
        'speed.title': '速度',
        'speed.modelHint': '每个模型的调用、回合与 Token',
        'speed.tps': '输出速度',
        'speed.ttft': '首帧延迟',
        'speed.model': '模型',
        'speed.calls': '上游请求',
        'speed.failed': '请求失败',
        'speed.turns': '对话回合',
        'speed.turnFailed': '回合失败',
        'speed.recovered': '已恢复',
        'speed.none': '暂无样本',
        'speed.note': '输出速度只统计 {n}/{total} 次可测调用：未流式送出的思考 token 与过短的解码窗口不计入。',
        'unit.tokPerSec': 'tok/s',
        'unit.ms': 'ms',
        'forward.enabled': '启用转发端口',
        'forward.host': '监听地址',
        'forward.port': '端口',
        'forward.apply': '应用',
        'settings.failed': '设置未保存',
        'forward.running': '正在监听',
        'forward.stopped': '未启用',
        'forward.baseUrl': 'Base URL',
        'forward.key': 'API Key',
        'forward.show': '显示',
        'forward.hide': '隐藏',
        'forward.rotate': '重新生成',
        'forward.rotateWarn': '重新生成后，所有使用旧 Key 的工具都会失效。',
        'forward.rotateDone': '已生成新的转发密钥',
        'forward.rotateFail': '重新生成密钥失败',
        'forward.copy': '复制',
        'forward.copied': '已复制',
        'forward.example': '调用示例',
        'forward.error': '启动失败：{message}',
        'forward.notice': '端口提示：{message}',
        'forward.lanTitle': '局域网访问',
        'forward.lanHint': '让同网段其它设备也用此转发端口。默认关闭；开启后中继需单独 Key。',
        'forward.lanEnabled': '允许局域网访问',
        'forward.lanPort': '局域网端口',
        'forward.lanAuto': '0 = 自动分配',
        'forward.lanApply': '应用局域网设置',
        'forward.lanRunning': '局域网中继已监听',
        'forward.lanStopped': '局域网中继未启用',
        'forward.lanError': '局域网中继启动失败：{message}',
        'forward.lanKey': '局域网 Key',
        'forward.lanRotateWarn': '重新生成后，局域网里的设备都要换新 Key；本机工具不受影响。',
        'forward.lanWarn': '开启后，能连到本机的人都能用这个 Key 花掉免费额度。只在可信网络开启。',
        'forward.lanUrl': '局域网地址',
        'forward.lanNoAddress': '没有检测到局域网 IPv4 地址',
        'forward.lanAlso': '其它地址：{list}',
        'pref.enabled': '启用免费模型',
        'pref.exposeRegion': '展示地区受限模型',
        'pref.hideFreeModels': '隐藏匿名与 Kilo 免费模型',
        'visibility.showModel': '在模型选择器中显示',
        'visibility.hidden': '已隐藏',
        'visibility.unlisted': '未公开模型',
        'visibility.groupHidden': '整组已隐藏，请先关闭上方的整组隐藏开关。',
        'visibility.hint': '隐藏仅影响模型选择器和网关清单，不影响历史会话；仍可在这里恢复显示。',
        'routing.capacity': '链路能力交集',
        'routing.capacityUnavailable': '暂时无法读取链路能力交集，请重试。',
        'pref.interval': '自动探测间隔（分钟）',
        'pref.maxTokens': '单次输出上限（token）',
        'pref.egress': '当前出口',
        'pref.probedAt': '最近探测',
        'pref.measuredAt': '最近测量',
        'bench.run': '测一次',
        'bench.running': '测量中…',
        'bench.notSaved': '结果未能保存，请检查数据目录；刷新后可能丢失。',
        'bench.result': '文本响应通过 · 首帧 {ttft}ms · 输出 {tps} tok/s · 推理 {reasoning} tok',
        'reload.done': '插件已热重载（第 {n} 次）。',
        'reload.refresh': '刷新页面',
        'reload.now': '热重载插件',
        'reload.reloading': '重载中…',
        'reload.auto': '文件变化自动热重载',
        'reload.failed': '热重载失败：{reason}',
        'nav.tab.free': '免费模型',
        'nav.tab.channels': '渠道接入',
        'nav.tab.tasks': 'Buddy 任务',
        'tasks.title': 'Buddy 任务',
        'tasks.sub': '连签与猫猫旅行自动化：复用已登录的 WorkBuddy 国内版（buddy）账号，默认不排程、命中风控立即冻结。',
        'tasks.settings': '设置',
        'tasks.settingsHint': '自动化有真实副作用（会打上游接口），所以默认关闭；开了也只在允许的小时内跑。',
        'tasks.scheduler': '开启排程',
        'tasks.schedulerOn': '排程开',
        'tasks.schedulerOff': '排程关',
        'tasks.schedulerHint': '排程由宿主按小时触发；关闭时只能手动点「立即执行」。',
        'tasks.legs': '任务腿',
        'tasks.leg.streak': '连签管家',
        'tasks.leg.travel': '猫猫旅行',
        'tasks.leg.growth': '成长任务',
        'tasks.leg.mp': '小程序链',
        'tasks.leg.campaign': '运营活动',
        'tasks.leg.night': '夜猫子',
        'tasks.leg.buddy': 'Buddy 盲盒',
        'tasks.notYet': '未实现',
        'tasks.hours': '允许的小时（北京时间）',
        'tasks.hoursHint': '逗号分隔的 0-23；留空=不限。',
        'tasks.gap': '调用间隔（毫秒）',
        'tasks.gapHint': '两次上游调用的最小间隔，硬下限 {min}ms（只能调得更保守）。',
        'tasks.run': '立即执行',
        'tasks.running': '执行中…',
        'tasks.runHint': '按已勾选的任务腿串行执行；命中风控会立刻冻结该账号并停止后续腿。',
        'tasks.accounts': '账号',
        'tasks.accountsHint': '只显示 WorkBuddy 国内版（buddy）账号；冻结后需要手动解冻。',
        'tasks.noAccounts': '还没有 WorkBuddy 国内版（buddy）账号，先去「渠道」页登录。',
        'tasks.frozen': '已冻结',
        'tasks.ready': '可用',
        'tasks.unfreeze': '解冻',
        'tasks.never': '从未执行',
        'tasks.logs': '执行日志',
        'tasks.logsHint': '最近 50 条；成功/失败都在这里。',
        'tasks.noLogs': '还没有执行记录。',
        'nav.tab.custom': '自定义接入',
        'free.title': '免费模型',
        'free.sub': '免登录、免 Key、免配置：模型清单跟随上游刷新，可用性由这台机器实测。',
        'free.tankLabel': '免费车道可用度',
        'free.tankNote': '水位 = 当前可用模型占比（{ok}/{total}）',
        'free.tankEmpty': '尚未探测，水位按已声明模型占位。',
        'chan.title': '渠道接入',
        'chan.sub': '登录凭据只存本机凭据库',
        'chan.pack.failed': '渠道包未挂载：{reason}（免费车道不受影响）',
        'chan.pack.hint': '渠道包由本插件内置（vendor/channel-pack），随插件一起升级。',
        'chan.state.on': '已接入',
        'chan.state.off': '未接入',
        'chan.state.closed': '已关闭',
        'chan.meta.accounts': '账号',
        'chan.meta.models': '模型',
        'chan.act.add': '添加账号',
        'chan.zcode.provider': '登录渠道',
        'chan.zcode.bigmodel': 'bigmodel.cn',
        'chan.zcode.zai': 'z.ai 国际版',
        'chan.act.refresh': '续期',
        'chan.act.test': '测试',
        'chan.act.delete': '移除',
        // 2026-10-30（用户要求）：按钮文案由「一键领取」改为「签到」（19536b6）
        'chan.act.claim': '签到',
        'chan.fold.accounts': '账号',
        'chan.fold.models': '模型',
        'chan.noAccount': '还没有账号——点「添加账号」开始登录。',
        'chan.enabled': '已启用',
        'chan.act.enable': '启用',
        'chan.act.disable': '停用',
        'chan.expires.never': '长效',
        'chan.expires.expired': '已到期，请续期',
        'chan.disabled': '已停用',
        'chan.acct.ratelimited': '限流至 {time}',
        'chan.login.title': '登录 {name}',
        'chan.login.step1': '在浏览器中完成登录（若没有自动打开，点下面的按钮）。',
        'chan.login.step2': '登录成功后本页会自动完成，无需复制任何东西。',
        'chan.login.open': '打开登录页',
        'chan.login.embedded.phone': '手机号',
        'chan.login.embedded.phonePlaceholder': '11 位手机号',
        'chan.login.embedded.send': '发送验证码',
        'chan.login.embedded.sent': '已发送（{s} s 后可重发）',
        'chan.login.embedded.code': '验证码',
        'chan.login.embedded.codePlaceholder': '短信验证码',
        'chan.login.embedded.submit': '登录',
        'chan.login.cancel': '取消',
        'chan.login.waiting': '已打开登录页，等待授权…（最长等待 10 分钟）',
        'chan.login.expired': '等待超时，请重新发起登录。',
        'chan.login.done': '账号已添加：{login}',
        'chan.login.failed': '登录未完成：{reason}',
        'chan.test.ok': '连接正常（{ms} ms）',
        'chan.test.failed': '测试失败：{reason}',
        'chan.claim.result': '已领取 {count} 个账号，共 {credit} 积分。',
        /**
         * 账号轮询（渠道内）—— 与**路由轮询**（combo 成员之间）是两套东西，
         * 文案必须点明「同一渠道」与「多个账号」，否则用户会与路由的轮询混淆。
         *
         * ★ 2026-11-04：开关并进顶部卡片的自动签到行，次数固定 10 且不再暴露
         * 输入框（用户要求），`every` / `times` / `everyAria` / `title` 已删除；
         * `sub` 降级为开关的悬停提示（title 属性），仍被引用 —— 别删。
         */
        'chan.strategy.sub': '同一渠道内的多个账号轮流使用，每个账号连续 10 次后切换 · 与「路由」的渠道轮询无关 · 本机设置',
        'chan.strategy.switch': '开启账号轮询（每号连续 10 次）',
        'chan.claim.none': '今天没有可领取的积分。',
        // 2026-11-26：小浣熊的「续期」轮次没有新增额度、只延长到期时间。
        // 没有这一条时它会落到上面那句「今天没有可领取的积分」，与明细表里的
        // 「积分已延期」互相打脸（同一轮里两句话说的是相反的事）。
        'chan.claim.extended': '积分已续期（{count} 个账号）—— 本轮没有新增额度，只延长了到期时间。',
        'chan.model.free': '免费额度',
        'chan.model.dead': '已下架',
        'chan.model.hidden': '已隐藏',
        'chan.model.restore': '恢复显示',
        'chan.model.off': '关闭',
        'chan.model.on': '开启',
        'chan.model.enableAll': '全部开启',
        'chan.model.disableAll': '全部关闭',
        'chan.model.refetch': '刷新模型',
        'chan.model.refetching': '刷新中…',
        'chan.model.refetchHint': '从渠道远端重新拉取模型列表、倍率与思考档位',
        'chan.model.refetchDone': '模型列表已更新',
        'chan.model.refetchNoChange': '远端暂无新数据，已保留原列表',
        'chan.model.enabledCount': '已开启 {enabled}/{total}',
        'chan.model.quotaHint': '该模型的剩余额度',
        'chan.model.quotaExhaustedHint': '该模型的免费额度已用尽',
        // 额度标签的**文案模板**（后端只传结构化数据，见 ModelQuota）。
        'chan.model.quotaRemaining': '剩 {n}',
        'chan.model.quotaRemainingPercent': '剩 {n}%',
        'chan.model.quotaExhausted': '额度用尽',
        // 「异常汇总」板块（渠道列表下方，仅在有模型限流时出现）
        'chan.anomaly.title': '异常汇总',
        'chan.anomaly.rateLimit': '限流',
        'chan.anomaly.riskBlocked': '风控',
        'chan.anomaly.verifyBlocked': '验证受阻',
        'chan.anomaly.verifyHint': '领取需要安全验证，但本机产不出验证参数（通常是没有安装 Chrome/Chromium）。这不是账号被风控，装好浏览器后可再试。',
        'chan.anomaly.allModels': '全部模型',
        'chan.anomaly.col.channel': '渠道',
        'chan.anomaly.col.account': '账号',
        'chan.anomaly.col.kind': '异常类型',
        'chan.anomaly.col.model': '异常模型',
        'chan.anomaly.col.until': '解封时间',
        'chan.anomaly.col.remaining': '剩余时间',
        'chan.anomaly.day': '天',
        'chan.anomaly.hour': '小时',
        'chan.anomaly.minute': '分',
        'chan.anomaly.underMinute': '不到 1 分钟',
        'chan.anomaly.expired': '已解封',
        'chan.model.allScope': '仅操作当前渠道的全部模型',
        'chan.error': '操作失败：{reason}',
        'chan.confirm.delete': '移除账号 {name}？该账号的凭据会一并删除。',
        'chan.rpc.unavailable': '宿主未提供 connection 服务，渠道操作暂不可用。',
        'nav.tab.ledger': '数据看板',
        'nav.tab.logs': '运行日志',
        'nav.tab.gateway': '网关设置',
        'gateway.copy': '复制',
        'gateway.copied': '已复制',
        'chan.titleSingle': '渠道',
        'dash.title': '数据看板',
        'dash.sub': '渠道模型的 Token 消耗与推理指标：输入/输出/思考/缓存逐项统计，账号与模型双维度透视。',
        'dash.today': '今日数据',
        'dash.all': '全部历史',
        'dash.refresh': '刷新',
        'dash.loadFailed': '台账读取失败：{reason}',
        'dash.kpiToday': '今日消耗 Token',
        'dash.kpiScopeAll': '范围内消耗 Token',
        'dash.kpiCumulative': '累计消耗 Token',
        'dash.kpiSpeed': '平均生成速度',
        'dash.kpiCache': '上下文缓存命中率',
        'dash.kpiRequests': '请求数 & 成功率',
        'dash.input': '输入',
        'dash.output': '输出',
        'dash.reasoning': '思考',
        'dash.ttft': '首字',
        'dash.cacheTokens': '缓存命中',
        'dash.cacheRead': '缓存读',
        'dash.successRate': '成功率',
        'dash.failed': '失败',
        'dash.empty': '暂无数据——通过渠道模型发起一次对话后，这里就会开始记录。',
        'dash.accountsTitle': '各账号用量透视与模型消耗分布',
        'dash.accountsHint': '按账号汇总请求数与 Token 细分，附调用量最高的模型。',
        'dash.modelsTitle': '模型性能指标与用量一览',
        'dash.modelsHint': '融合首字延迟、生成速度与 Token 统计 · 用量占比按消耗 Token 计算。',
        'log.time': '时间',
        'log.model': '模型',
        'log.account': '账号',
        'log.via': '通道',
        'log.viaDirect': '对话',
        'log.viaGateway': '网关',
        'log.result': '结果',
        'log.ok': '成功',
        'log.failed': '失败',
        'log.duration': '耗时',
        'log.ttft': '首字',
        'log.speed': '速度',
        'log.input': '输入',
        'log.output': '输出',
        'log.reasoning': '思考',
        'log.cache': '缓存',
        'log.total': '总 token',
        'log.requests': '请求数',
        'log.inputSlash': '输入 / 输出 / 思考',
        'log.cacheHit': '缓存命中率',
        'log.share': '用量占比',
        'log.modelMix': '调用的模型分布',
        'log.unattributed': '未归属',
        'logs.title': '运行日志',
        'logs.sub': '逐条请求明细：结果、耗时、首字、速度与 Token；悬停失败行看原因。',
        'logs.auto': '每 10 秒自动刷新',
        'logs.count': '共 {total} 条 · 本页 {shown} 条',
        'logs.empty': '还没有请求记录。',
        'logs.page': '第 {page} 页 / 共 {pages} 页',
        'logs.windowNote': '逐条日志保留最近窗口；历史只保留按日聚合（约 90 天），数据看板的「全部历史」即来源于此。',
        'gw.title': '网关设置',
        'gw.sub': '把渠道模型以 OpenAI 兼容接口发给本机与局域网工具：端点、密钥与转发端口都在这里。',
        'gw.gatewayTitle': '渠道模型网关（OpenAI 兼容）',
        'gw.gatewayHint': '覆盖全部已接入渠道；Chat Completions 与 Responses 两套接口同时可用。',
        'gw.running': '运行中',
        'gw.stopped': '未运行',
        'gw.envBlocked': '已被环境变量停用',
        'gw.switch': '启用网关',
        'gw.endpoint': '端点',
        'gw.key': 'API Key',
        'gw.show': '显示',
        'gw.hide': '隐藏',
        'gw.keyNote': '明文凭据：只用于客户端配置，请勿外发。',
        'gw.keyNone': '尚未生成',
        'gw.keyNoneHint': '启用一次网关即会自动生成密钥。',
        'gw.models': '可转发模型',
        'gw.portNote': '端口可用环境变量 DSH_OPENAI_GATEWAY_PORT 调整。',
        'gw.relayTitle': '局域网转发（本插件中继）',
        'gw.relayHint': '把网关再暴露到一个可选的地址与端口：调用方用下面的中继密钥，网关自身只监听本机。',
        'gw.relaySwitch': '启用局域网转发',
        'gw.relayBind': '监听地址',
        'gw.bindLocal': '仅本机（127.0.0.1）',
        'gw.bindLan': '局域网（0.0.0.0）',
        'gw.relayPort': '端口',
        'gw.relayUrl': 'Base URL',
        'gw.relayKey': '中继密钥',
        'gw.rotate': '轮换',
        'gw.relayNote': '中继只放行 /v1/* 并要求中继密钥；绑定局域网后同网段设备都能访问该端口。',
        'gw.freeLaneNote': '免费车道（Our Free Model）自己的转发端口在「免费模型」页的「本地转发」分区。',
        'chan.credits.left': '剩余积分',
        'chan.credits.tokens': '剩余 Token',
        'chan.credits.dollars': '剩余余额（USD）',
        'chan.credits.quota': '剩余配额',
        'chan.credits.loaded': '已查询 {count} 个账号',
        'chan.credits.refresh': '刷新余额',
        'chan.credits.loading': '余额查询中…',
        'chan.credits.failed': '余额查询失败：{reason}',
        'chan.credits.partial': '{count} 个账号未能查询余额，请展开账号查看原因并重试。',
        'chan.credits.unavailable': '未返回余额数据',
        'chan.claim.failed': '领取失败：{reason}',
        'chan.auto.title': '每日自动签到',
        'chan.auto.running': '签到进行中…',
        'chan.auto.ran': '今日已自动签到',
        'chan.auto.off': '今日尚未签到',
        'chan.auto.last': '上次结果：{result}',
        // 签到汇总（用户 2026-10-27）：不再只看上一句结果，改为
        // 「今日 N 个渠道 M 个账号领取 xxx分」。
        'chan.auto.summary': '今日 {channels} 个渠道 {accounts} 个账号领取 {amounts}',
        'chan.unit.credit': '分',
        'chan.auto.summaryNone': '今日 {channels} 个渠道签到，未领到积分',
        // 签到结果表格
        'chan.checkin.title': '签到结果',
        'chan.checkin.col.channel': '渠道',
        'chan.checkin.col.account': '账号',
        'chan.checkin.col.amount': '领取',
        'chan.checkin.col.detail': '说明',
        'chan.checkin.claimed': '领取成功',
        'chan.checkin.already': '今日已领',
        'chan.checkin.failed': '领取异常',
        'chan.checkin.skipped': '无可领',
        // ★ 2026-11-19：商汤小浣熊的「签到」不产新积分，只把当天 300 分
        //   从「当日 24:00 失效」续成 7 天。单列一组，绝不用「领取成功」
        //   —— 那会渲染 +300 徽章，而余额一分未增。
        'chan.checkin.extended': '积分已延期',
        'chan.auto.summaryExtended': '，{count} 个积分已延期',
        'nav.tab.saver': '省 Token',
        'nav.tab.routing': '路由',
        'agg.enabled': '启用',
        'agg.disabled': '已停用',
        'saver.title': '省 Token',
        'saver.sub': '请求发出前先压缩：工具输出重编码、提示词瘦身、本地直接应答。',
        'saver.master': '启用 Token 压缩',
        'saver.masterHint': '关掉后所有压缩停止，请求原样发出；下面的设置保留。',
        'saver.rtk': 'RTK 工具输出压缩',
        'saver.rtkWhat': '压缩的是工具结果：git diff / status / log、grep、find、ls、tree、构建日志、带行号的文件转储，以及重复的日志行。',
        'saver.rtkSafety': '安全边界：报错结果原样保留，小体积不碰，仅在新文本更小且非空时替换，压缩结果永不大于原文。',
        'saver.promptTitle': '提示词压缩',
        'saver.promptHint': '在系统提示里追加写作指令。唯一能减少输出 Token 的压缩。',
        'saver.caveman': 'Caveman',
        'saver.cavemanWhat': '电报体回复：去掉客套与重复解释，只留结论与代码。',
        'saver.ponytail': 'Ponytail',
        'saver.ponytailWhat': 'YAGNI 最小实现：只写被要求的那一件事，不主动加抽象、配置与兜底。',
        'saver.voiceWarn': '注意：这两族会改变助手的说话方式，并且会留在你的对话记录里。默认关闭。',
        'saver.localTitle': '本地应答',
        'saver.localHint': '这五类请求的答案就在请求体里，不必转发上游。',
        'saver.local.enabled': '启用本地应答',
        'saver.local.quota': '额度探测',
        'saver.local.quotaHint': '回答「额度检查」这类探针，返回一句固定答复。',
        'saver.local.prefix': '命令前缀',
        'saver.local.prefixHint': '回答权限提示要的命令前缀，从 shell 命令里解析。',
        'saver.local.title': '会话标题',
        'saver.local.titleHint': '回答标题生成请求，返回固定标题。',
        'saver.local.suggestion': '建议模式',
        'saver.local.suggestionHint': '回答建议模式的空转回合，不产生上游请求。',
        'saver.local.filepath': '文件路径提取',
        'saver.local.filepathHint': '从命令与输出里解析出文件路径，返回结构化结果。',
        'saver.dashTitle': '节省统计',
        'saver.dashHint': '按字节统计本机实际发生的压缩，只写入本机。',
        'saver.bytesBefore': '压缩前',
        'saver.bytesAfter': '压缩后',
        'saver.bytesSaved': '节省字节',
        'saver.percent': '节省比例',
        'saver.blocks': '压缩块数',
        'saver.calls': '统计调用',
        'saver.promptCalls': '提示词注入',
        'saver.noData': '还没有请求。发起一次对话后显示真实压缩字节数。',
        'saver.report': '统计口径',
        'saver.saved': '已保存',
        'saver.savedBody': 'Token 压缩设置已保存。',
        'saver.failed': '保存失败',
        'saver.loadFailed': '无法读取 Token 压缩设置',
        'saver.level.off': '关闭',
        'saver.level.lite': '轻',
        'saver.level.full': '全',
        'saver.level.ultra': '极',
        'saver.level.wenyanLite': '文言·轻',
        'saver.level.wenyan': '文言',
        'saver.level.wenyanUltra': '文言·极',
        'routing.title': '路由',
        'routing.sub': '把多个模型串成降级链：前一个失败就换下一个，调用方只看到一个模型 ID。',
        'routing.chains': '已存链路',
        'routing.chainsHint': '链路按输入顺序保存；引用当前不可用模型的链路会原样保留，车道恢复后自己回来。',
        'routing.empty': '还没有降级链',
        'routing.emptyHint': '一条链即一个虚拟模型：选中后按顺序尝试链上每个真实模型，用来兜住车道临时不可用。',
        'routing.newChain': '新建链路',
        'routing.name': '名称',
        'routing.namePlaceholder': '例如：主力线路',
        'routing.customId': '自定义 ID（可选）',
        'routing.customIdPlaceholder': '例如：main-chain',
        'routing.customIdHint': '留空则由名称自动生成；允许小写字母、数字、点、连字符',
        'routing.renamedBody': '模型 ID 已改为 {id}，请更新调用方配置（旧 ID 已失效）。',
        'routing.strategy': '策略',
        'routing.strategy.fallback': '顺序降级',
        'routing.strategy.roundRobin': '轮询',
        'routing.stickyLimit': '轮询粘滞次数',
        'routing.stickyHint': '轮询时同一个模型连续用多少次再换下一个。',
        'routing.members': '成员（按顺序）',
        'routing.addMember': '添加成员',
        'routing.pickClose': '✕ 收起',
        'routing.pickQuotaLoading': '余额查询中',
        'routing.pickQuotaHint': '该渠道剩余额度；链路的失败多半是这一家额度打光，先看这里再挑成员。',
        'routing.memberEmpty': '还没有成员——点「添加成员」从清单里挑一个。',
        'routing.moveUp': '上移',
        'routing.moveDown': '下移',
        'routing.removeMember': '移除',
        'routing.pickModel': '选择模型',
        'routing.searchModel': '搜索模型 ID 或名称',
        'routing.noModel': '没有匹配的模型。',
        'routing.usable': '可用',
        'routing.notUsable': '当前不可用',
        'routing.missing': '不在清单中的成员：{ids}',
        'routing.notUsableWhy': '链路原样保存，不因车道关闭而改写；ID 回到清单即自动恢复。拼写错误请编辑链路。',
        'routing.resolved': '解析为',
        'routing.memberCount': '{n} 个成员',
        'routing.save': '保存链路',
        'routing.saved': '已保存',
        'routing.savedBody': '链路已保存。',
        'routing.failed': '保存失败',
        'routing.loadFailed': '无法读取链路设置',
        'routing.cancel': '取消',
        'routing.edit': '编辑',
        'routing.delete': '删除',
        'routing.deleteConfirm': '确认删除',
        'routing.deleteWarn': '删除后这个模型 ID 立即从清单消失，正在引用它的客户端会拿到 404。',
        'routing.enabled': '启用',
        'routing.channel.free': '免费车道',
        'routing.channel.kilo': 'Kilo',
        'routing.channel.combo': '链路',
        'routing.pickGroup': '{provider}（{n}）',
        'routing.pickNoChannels': '还没有可路由的渠道模型：请先在渠道页登录账号并启用模型。',
        'routing.pickFilterAll': '全部',
        'routing.pickFilterLabel': '按供应商筛选',
        'routing.pickThisModel': '点击加入链路',
        'routing.unpickModel': '再点一次移出链路',
        'routing.picked': '已加入',
        // ── 自定义接口（渠道页独立分区，2026-11-30）─────────────────────────
        'custom.title': '自定义接入',
        'custom.sub': '接入自备 Key 的 OpenAI 兼容 / Anthropic 上游：模型手工维护，Key 明文只存本机，列表与测连永不回传完整密钥。',
        'custom.add': '新增接口',
        'custom.empty': '还没有自定义接口。填一个 base URL 和 API Key，就能把自备的上游接进本插件的路由。',
        'custom.loadFailed': '无法读取自定义接口',
        'custom.name': '名称',
        'custom.namePlaceholder': '例如：我的中转站',
        'custom.baseUrl': 'Base URL',
        'custom.baseUrlPlaceholder': 'https://api.example.com/v1',
        'custom.baseUrlHint': 'openai 协议在其后拼 /chat/completions；anthropic 协议拼 /messages。尾斜杠会自动去掉。',
        'custom.protocol': '协议',
        'custom.protocol.openai': 'OpenAI 兼容',
        'custom.protocol.reasoning': 'Anthropic messages',
        'custom.strategy': 'Key 策略',
        'custom.strategy.sequential': '顺序降级',
        'custom.strategy.roundRobin': '轮询',
        'custom.stickyLimit': '粘滞次数',
        'custom.stickyHint': '轮询时同一个 Key 连续用满 N 次再换下一个。',
        'custom.enabled': '启用',
        'custom.models': '模型表',
        'custom.modelEmpty': '还没有模型——自定义接口的模型目录是手工维护的，至少填一条才能被路由选中。',
        'custom.model.id': '模型 ID',
        'custom.model.name': '显示名',
        'custom.model.context': '上下文',
        'custom.model.output': '最长输出',
        'custom.model.image': '支持图像',
        'custom.modelAdd': '加一个模型',
        'custom.keys': 'API Keys',
        'custom.keyEmpty': '还没有 Key——至少要有一条 Key 才能调用。',
        'custom.key.label': '备注',
        'custom.key.value': 'Key（明文）',
        'custom.key.valueNew': '粘贴新 Key（留空保持原值）',
        'custom.key.tail': '尾号 {tail}',
        'custom.keyAdd': '加一个 Key',
        'custom.test': '测连',
        'custom.testing': '测连中…',
        'custom.testHint': '发送一次 1-token 的小请求验证 URL、协议与鉴权（约 15 秒超时）。',
        'custom.testOk': '连通正常',
        'custom.testFailed': '测连失败',
        'custom.testNeedForm': '测连需要 Base URL 与至少一条 Key。',
        'custom.save': '保存',
        'custom.saved': '已保存',
        'custom.savedBody': '自定义接口已保存，路由已重建。',
        'custom.failed': '保存失败',
        'custom.cancel': '取消',
        'custom.edit': '编辑',
        'custom.delete': '删除',
        'custom.deleteConfirm': '确认删除',
        'custom.deleteWarn': '删除立即生效：该接口的模型 ID 从路由消失，正在引用它的客户端会拿到错误。',
        'custom.endpointCount': '{n} 条接口',
        'custom.keyCount': '{n} 条 Key',
        'custom.modelCount': '{n} 个模型',
        'custom.needsBaseUrl': 'Base URL 必须是可解析的 http(s) 地址。',
        'custom.needsKey': '至少填写一条 Key 明文。',
        'custom.needsModel': '至少填写一个模型 ID。',
        'custom.keyTailOf': '…{tail}',
        'custom.keyUntouched': '未改动',
        'gw.clientsTitle': '接入客户端',
        'gw.clientsHint': '免费车道转发端口的接入配方：地址与 Key 按实际绑定端口与真实密钥生成。',
        'gw.clientsOff': '转发端口未启用',
        'gw.clientsOffHint': '先到「免费模型」页的「本地转发」打开端口，这里才会给出可用的地址与配方。',
        'gw.clientsModels': '可转发模型 {n} 个',
      },
      en: {
        'meta.title': 'Our Free Model',
        'meta.description': 'Free no-key models inside DeepSeek Harness: a roster that follows upstream, live regional availability, genuinely enforced thinking levels, a token dashboard and an OpenAI-compatible local forward port.',
        nav: 'Our Free Model',
        title: 'Our Free Model',
        refresh: 'Refresh roster',
        reprobe: 'Re-probe availability',
        probing: 'Probing…',
        loading: 'Loading…',
        loadFailed: 'Cannot reach the plugin backend',
        retry: 'Retry',
        'state.available': 'Available',
        'state.region-blocked': 'Region-limited',
        'state.unavailable': 'Unavailable',
        'state.throttled': 'Temporarily unavailable',
        'state.unknown': 'Not probed',
        'state.listed': 'Listed · not tested',
        'roster.selectable': 'Free models',
        'roster.kilo': 'Kilo lane',
        'roster.kiloHint': 'Aggregate lane, kept as a fallback beside the free lane.',
        'hint.listed': 'Listed by the channel; inference has not been tested. This does not confirm chat or tool use.',
        'hint.region': 'This model is gated by egress country. Once a proxy changes your egress, the next probe moves it into the available group by itself.',
        'hint.unknown': 'Not probed yet, so it stays reachable.',
        'hint.hidden': 'The gateway names it but refuses to route it, so it is out of the model picker. It returns by itself as soon as a probe gets through.',
        'hint.sharedBudget': 'Thinking cannot be switched off on this model.',
        'tag.vision': 'Vision',
        'tag.text': 'Text only',
        'tag.thinking': 'Tunable thinking',
        'tag.thinkingShared': 'Thinking always on',
        'tag.rung': 'Default ceiling',
        'tag.rungTitle': 'What each rung actually sends: {ladder}. A rung is one ceiling shared by thinking and the answer, and it never exceeds the max output above or the per-call ceiling in settings.',
        'tag.context': 'Context',
        'tag.output': 'Max output',
        'tag.latency': 'First token',
        'tag.new': 'NEW',
        'tag.newTitle': 'Just added.',
        'tag.hot': '爆',
        'tag.hotTitle': 'One of the most requested free models right now.',
        'tag.fast': 'Fast',
        'tag.fastTitle': 'Quick first token and high throughput — good for long or back-to-back turns.',
        'tag.kiloChannel': 'Kilo channel · free pool (prompts may be logged by the upstream provider — never send sensitive content)',
        'section.models': 'Model roster',
        'section.modelsHint': 'Names and capacities come from the upstream roster and published capability tables; availability is measured from this machine.',
        'section.forward': 'Local forward (OpenAI compatible)',
        'section.forwardHint': 'Let other local tools reach these models through one base URL.',
        'section.egress': 'Egress outlet (subscription routing)',
        'section.egressHint': 'Send inference and probe traffic through a proxy outlet to ease per-IP rate limits.',
        'egress.enabled': 'Enable outlet',
        'egress.modeSubscription': 'Subscription mode (local mihomo picks the fastest node)',
        'egress.url': 'Subscription / proxy URL',
        'egress.urlNew': 'Replace the address',
        'egress.urlPlaceholder': 'Paste a new subscription / proxy URL (leave empty to keep the current one)',
        'egress.urlNone': 'not set',
        'egress.urlClear': 'Clear',
        'egress.urlClearWarn': 'Clear the stored subscription / proxy address and turn the outlet off',
        'egress.mihomoPath': 'mihomo path',
        'egress.mihomoHint': 'Leave empty in subscription mode to auto-locate a local mihomo (e.g. Clash Verge).',
        'egress.apply': 'Apply',
        'egress.active': 'Outlet active',
        'egress.inactive': 'Not enabled',
        'egress.outlet': 'Current outlet',
        'egress.node': 'Best node',
        'egress.latency': 'opencode access',
        'egress.measuring': 'measuring…',
        'egress.direct': 'While off, requests go direct; the address is treated as a credential — kept in this machine\'s settings only, never sent down with the regular API payloads, readable only through the reveal button, masked here by default.',
        'egress.error': 'The outlet failed to start: {message}',
        'section.prefs': 'Plugin settings',
        'section.prefsHint': 'Changes take full effect on the next load.',
        'heat.title': 'Token heatmap',
        'heat.hint': 'Daily spend density',
        'curve.hint': 'Cumulative tokens and requests',
        'heat.legend': 'Less',
        'heat.legendMore': 'More',
        'heat.empty': 'No usage yet. Have one conversation and come back.',
        'curve.title': 'Cumulative tokens',
        'curve.tokens': 'Tokens',
        'curve.requests': 'Requests',
        'curve.total': 'Total',
        'stat.output': 'Output tokens',
        'col.reason': 'reason',
        'col.output': 'output',
        'last.title': 'Last turn',
        'last.justNow': 'just now',
        'last.minAgo': '{n} min ago',
        'last.hourAgo': '{n} h ago',
        'last.dayAgo': '{n} d ago',
        'last.input': 'input',
        'last.originChat': 'chat',
        'last.originHarness': 'desktop',
        'last.originForward': 'forward',
        'last.originBench': 'bench',
        'speed.title': 'Speed',
        'speed.modelHint': 'Calls, turns and tokens per model',
        'speed.tps': 'Output speed',
        'speed.ttft': 'First frame',
        'speed.model': 'Model',
        'speed.calls': 'Upstream requests',
        'speed.failed': 'Request failures',
        'speed.turns': 'Conversation turns',
        'speed.turnFailed': 'Turn failures',
        'speed.recovered': 'Recovered',
        'speed.none': 'No samples yet',
        'speed.note': 'Output speed covers the {n}/{total} calls it could measure: tokens never streamed out are left out of the numerator, and windows too short to time are dropped.',
        'unit.tokPerSec': 'tok/s',
        'unit.ms': 'ms',
        'forward.enabled': 'Enable the forward port',
        'forward.host': 'Bind address',
        'forward.port': 'Port',
        'forward.apply': 'Apply',
        'settings.failed': 'Settings not saved',
        'forward.running': 'Listening',
        'forward.stopped': 'Off',
        'forward.baseUrl': 'Base URL',
        'forward.key': 'API key',
        'forward.show': 'Show',
        'forward.hide': 'Hide',
        'forward.rotate': 'Regenerate',
        'forward.rotateWarn': 'Regenerating invalidates the old key for every tool using it.',
        'forward.rotateDone': 'New forward key generated',
        'forward.rotateFail': 'Failed to regenerate the forward key',
        'forward.copy': 'Copy',
        'forward.copied': 'Copied',
        'forward.example': 'Example',
        'forward.error': 'Could not start: {message}',
        'forward.notice': 'Port notice: {message}',
        'forward.lanTitle': 'Network access',
        'forward.lanHint': 'Let other devices on the same network use this forward port too. Off by default; the relay demands a key of its own.',
        'forward.lanEnabled': 'Allow network access',
        'forward.lanPort': 'Network port',
        'forward.lanAuto': '0 = pick one automatically',
        'forward.lanApply': 'Apply network settings',
        'forward.lanRunning': 'Network relay listening',
        'forward.lanStopped': 'Network relay off',
        'forward.lanError': 'Could not start the network relay: {message}',
        'forward.lanKey': 'Network key',
        'forward.lanRotateWarn': 'Regenerating makes every device on the network switch keys; tools on this machine are unaffected.',
        'forward.lanWarn': 'While this is on, anyone who can reach this machine can spend its free quota with that key. Enable it only on a network you trust, and narrow the sources with a firewall if you can.',
        'forward.lanUrl': 'Network URL',
        'forward.lanNoAddress': 'No network IPv4 address was detected',
        'forward.lanAlso': 'Also reachable at {list}',
        'pref.enabled': 'Enable free models',
        'pref.exposeRegion': 'Show region-limited models',
        'pref.hideFreeModels': 'Hide anonymous and Kilo free models',
        'visibility.showModel': 'Show in model picker',
        'visibility.hidden': 'Hidden',
        'visibility.unlisted': 'Unlisted models',
        'visibility.groupHidden': 'This group is hidden. Turn off the group switch above first.',
        'visibility.hint': 'Hiding affects the model picker and gateway listing only. Existing sessions keep working; restore visibility here.',
        'routing.capacity': 'Chain capability intersection',
        'routing.capacityUnavailable': 'Cannot load chain capacities right now. Please retry.',
        'pref.interval': 'Auto-probe interval (minutes)',
        'pref.maxTokens': 'Output ceiling per call (tokens)',
        'pref.egress': 'Current egress',
        'pref.probedAt': 'Last probe',
        'pref.measuredAt': 'Last measurement',
        'bench.run': 'Run once',
        'bench.running': 'Measuring…',
        'bench.notSaved': 'The result could not be saved. Check the data directory; it may be lost after refresh.',
        'bench.result': 'Text response passed · first frame {ttft}ms · {tps} tok/s · {reasoning} reasoning tokens',
        'reload.done': 'Plugin hot-reloaded (#{n}).',
        'reload.refresh': 'Reload page',
        'reload.now': 'Hot-reload plugin',
        'reload.reloading': 'Reloading…',
        'reload.auto': 'Hot-reload on file change',
        'reload.failed': 'Hot reload failed: {reason}',
        'nav.tab.free': 'Free models',
        'nav.tab.channels': 'Channels',
        'nav.tab.tasks': 'Buddy tasks',
        'tasks.title': 'Buddy tasks',
        'tasks.sub': 'Streak and cat-travel automation on top of your signed-in WorkBuddy (CN) accounts. Off by default; freezes an account the moment upstream rate-limits it.',
        'tasks.settings': 'Settings',
        'tasks.settingsHint': 'These tasks really call upstream, so scheduling is off until you turn it on.',
        'tasks.scheduler': 'Enable scheduler',
        'tasks.schedulerOn': 'scheduler on',
        'tasks.schedulerOff': 'scheduler off',
        'tasks.schedulerHint': 'Runs on the allowed hours only; leave it off to run manually.',
        'tasks.legs': 'Legs',
        'tasks.leg.streak': 'Streak steward',
        'tasks.leg.travel': 'Cat travel',
        'tasks.leg.growth': 'Growth tasks',
        'tasks.leg.mp': 'Mini-program chain',
        'tasks.leg.campaign': 'Campaigns',
        'tasks.leg.night': 'Night owl',
        'tasks.leg.buddy': 'Buddy loot boxes',
        'tasks.notYet': 'not yet',
        'tasks.hours': 'Allowed hours (UTC+8)',
        'tasks.hoursHint': 'Comma-separated 0-23; empty means any hour.',
        'tasks.gap': 'Call gap (ms)',
        'tasks.gapHint': 'Minimum gap between upstream calls; hard floor {min}ms.',
        'tasks.run': 'Run now',
        'tasks.running': 'Running…',
        'tasks.runHint': 'Runs the selected legs serially; a rate-limit freezes the account immediately.',
        'tasks.accounts': 'Accounts',
        'tasks.accountsHint': 'WorkBuddy (CN) accounts only; a frozen account needs a manual unfreeze.',
        'tasks.noAccounts': 'No WorkBuddy (CN) account yet — sign in from the Channels page.',
        'tasks.frozen': 'frozen',
        'tasks.ready': 'ready',
        'tasks.unfreeze': 'Unfreeze',
        'tasks.never': 'never run',
        'tasks.logs': 'Run log',
        'tasks.logsHint': 'Last 50 entries.',
        'tasks.noLogs': 'Nothing has run yet.',
        'nav.tab.custom': 'Custom access',
        'free.title': 'Free models',
        'free.sub': 'No login, no key, no setup: the roster follows upstream, availability is measured from this machine.',
        'free.tankLabel': 'Free-lane availability',
        'free.tankNote': 'Water level = share of reachable models ({ok}/{total})',
        'free.tankEmpty': 'Not probed yet; the level stands at the declared roster.',
        'chan.title': 'Channel access',
        'chan.sub': 'Credentials stay in this machine\'s credential store',
        'chan.pack.failed': 'Channel pack not mounted: {reason} (the free lane is unaffected)',
        'chan.pack.hint': 'The pack ships inside this plugin (vendor/channel-pack) and upgrades with it.',
        'chan.state.on': 'Connected',
        'chan.state.off': 'Not connected',
        'chan.state.closed': 'Turned off',
        'chan.meta.accounts': 'Accounts',
        'chan.meta.models': 'Models',
        'chan.act.add': 'Add account',
        'chan.zcode.provider': 'Sign-in route',
        'chan.zcode.bigmodel': 'bigmodel.cn',
        'chan.zcode.zai': 'z.ai international',
        'chan.act.refresh': 'Refresh',
        'chan.act.test': 'Test',
        'chan.act.delete': 'Remove',
        'chan.act.claim': 'Check in',
        'chan.fold.accounts': 'Accounts',
        'chan.fold.models': 'Models',
        'chan.noAccount': 'No account yet — press “Add account” to sign in.',
        'chan.enabled': 'Enabled',
        'chan.act.enable': 'Enable',
        'chan.act.disable': 'Disable',
        'chan.expires.never': 'Long-lived',
        'chan.expires.expired': 'Expired — refresh needed',
        'chan.disabled': 'Disabled',
        'chan.acct.ratelimited': 'Rate-limited until {time}',
        'chan.login.title': 'Sign in to {name}',
        'chan.login.step1': 'Finish the sign-in in your browser (if it did not open, use the button below).',
        'chan.login.step2': 'This page completes by itself once the browser flow does — nothing to copy.',
        'chan.login.open': 'Open sign-in page',
        'chan.login.embedded.phone': 'Phone',
        'chan.login.embedded.phonePlaceholder': '11-digit phone number',
        'chan.login.embedded.send': 'Send code',
        'chan.login.embedded.sent': 'Sent ({s} s to resend)',
        'chan.login.embedded.code': 'Code',
        'chan.login.embedded.codePlaceholder': 'SMS code',
        'chan.login.embedded.submit': 'Sign in',
        'chan.login.cancel': 'Cancel',
        'chan.login.waiting': 'Sign-in page opened; waiting for authorization… (up to 10 minutes)',
        'chan.login.expired': 'Timed out — please start the sign-in again.',
        'chan.login.done': 'Account added: {login}',
        'chan.login.failed': 'Sign-in did not complete: {reason}',
        'chan.test.ok': 'Connection healthy ({ms} ms)',
        'chan.test.failed': 'Test failed: {reason}',
        'chan.claim.result': 'Claimed for {count} account(s), {credit} credits in total.',
        'chan.strategy.sub': 'Rotate between accounts inside one channel, 10 requests per account · unrelated to route rotation between channels · per device',
        'chan.strategy.switch': 'Enable account rotation (10 per account)',
        'chan.claim.none': 'Nothing to claim today.',
        'chan.claim.extended': 'Points extended for {count} account(s) — no new credit this round, only the expiry date moved.',
        'chan.model.free': 'Free quota',
        'chan.model.dead': 'Retired',
        'chan.model.hidden': 'Hidden',
        'chan.model.restore': 'Restore visibility',
        'chan.model.off': 'Hide',
        'chan.model.on': 'Show',
        'chan.model.enableAll': 'Show all',
        'chan.model.disableAll': 'Hide all',
        'chan.model.refetch': 'Refresh models',
        'chan.model.refetching': 'Refreshing…',
        'chan.model.refetchHint': 'Pull the model list, rates and reasoning levels from the channel again',
        'chan.model.refetchDone': 'Model list updated',
        'chan.model.refetchNoChange': 'Upstream returned no new data; kept the current list',
        'chan.model.enabledCount': 'Shown {enabled}/{total}',
        'chan.model.quotaHint': 'Remaining quota for this model',
        'chan.model.quotaExhaustedHint': 'Free quota for this model is used up',
        'chan.model.quotaRemaining': '{n} left',
        'chan.model.quotaRemainingPercent': '{n}% left',
        'chan.model.quotaExhausted': 'Quota used up',
        'chan.anomaly.title': 'Limits',
        'chan.anomaly.rateLimit': 'Rate limited',
        'chan.anomaly.riskBlocked': 'Risk blocked',
        'chan.anomaly.verifyBlocked': 'Verification blocked',
        'chan.anomaly.verifyHint': 'Claiming needs a security check, but this machine cannot produce a verification param (usually no Chrome/Chromium installed). The account is not penalised — install a browser and retry.',
        'chan.anomaly.allModels': 'All models',
        'chan.anomaly.col.channel': 'Channel',
        'chan.anomaly.col.account': 'Account',
        'chan.anomaly.col.kind': 'Type',
        'chan.anomaly.col.model': 'Model',
        'chan.anomaly.col.until': 'Until',
        'chan.anomaly.col.remaining': 'Remaining',
        'chan.anomaly.day': 'd',
        'chan.anomaly.hour': 'h',
        'chan.anomaly.minute': 'm',
        'chan.anomaly.underMinute': '<1 min',
        'chan.anomaly.expired': 'Cleared',
        'chan.model.allScope': 'Apply to all models in this channel only',
        'chan.error': 'Action failed: {reason}',
        'chan.confirm.delete': 'Remove account {name}? Its credential is deleted with it.',
        'chan.rpc.unavailable': 'This host exposes no connection service, so channel actions are unavailable.',
        'nav.tab.ledger': 'Dashboard',
        'nav.tab.logs': 'Request log',
        'nav.tab.gateway': 'Gateway',
        'gateway.copy': 'Copy',
        'gateway.copied': 'Copied',
        'chan.titleSingle': 'Channel',
        'dash.title': 'Usage dashboard',
        'dash.sub': 'Token spend and inference metrics for the channel models: input/output/reasoning/cache, pivoted by account and by model.',
        'dash.today': 'Today',
        'dash.all': 'All time',
        'dash.refresh': 'Refresh',
        'dash.loadFailed': 'Ledger failed to load: {reason}',
        'dash.kpiToday': 'Tokens today',
        'dash.kpiScopeAll': 'Tokens in scope',
        'dash.kpiCumulative': 'Tokens all time',
        'dash.kpiSpeed': 'Average speed',
        'dash.kpiCache': 'Context cache hit rate',
        'dash.kpiRequests': 'Requests & success rate',
        'dash.input': 'Input',
        'dash.output': 'Output',
        'dash.reasoning': 'Reasoning',
        'dash.ttft': 'TTFT',
        'dash.cacheTokens': 'Cache hits',
        'dash.cacheRead': 'Cache read',
        'dash.successRate': 'Success',
        'dash.failed': 'Failed',
        'dash.empty': 'Nothing yet — one conversation through a channel model starts the record.',
        'dash.accountsTitle': 'Per-account usage & model mix',
        'dash.accountsHint': 'Requests and token breakdown per account, with the most-used models.',
        'dash.modelsTitle': 'Model performance & usage',
        'dash.modelsHint': 'TTFT, speed and token statistics per model · usage share is by tokens spent.',
        'log.time': 'Time',
        'log.model': 'Model',
        'log.account': 'Account',
        'log.via': 'Via',
        'log.viaDirect': 'Chat',
        'log.viaGateway': 'Gateway',
        'log.result': 'Result',
        'log.ok': 'OK',
        'log.failed': 'Failed',
        'log.duration': 'Duration',
        'log.ttft': 'TTFT',
        'log.speed': 'Speed',
        'log.input': 'Input',
        'log.output': 'Output',
        'log.reasoning': 'Reasoning',
        'log.cache': 'Cache',
        'log.total': 'Total tok',
        'log.requests': 'Requests',
        'log.inputSlash': 'Input / Output / Reasoning',
        'log.cacheHit': 'Cache hit',
        'log.share': 'Share',
        'log.modelMix': 'Model mix',
        'log.unattributed': 'Unattributed',
        'logs.title': 'Request log',
        'logs.sub': 'Every request in detail: result, duration, TTFT, speed and the token breakdown; hover a failed row for the reason.',
        'logs.auto': 'Refresh every 10 s',
        'logs.count': '{total} entries · {shown} on this page',
        'logs.empty': 'No requests recorded yet.',
        'logs.page': 'Page {page} of {pages}',
        'logs.windowNote': 'Per-request rows cover a recent window only; history is kept as daily aggregates (~90 days) — the dashboard\'s "All time" reads those.',
        'gw.title': 'Gateway settings',
        'gw.sub': 'Serve the channel models over an OpenAI-compatible API to this machine and the LAN: endpoint, key and relay port live here.',
        'gw.gatewayTitle': 'Channel gateway (OpenAI compatible)',
        'gw.gatewayHint': 'Covers every connected channel; Chat Completions and Responses are both served.',
        'gw.running': 'Running',
        'gw.stopped': 'Not running',
        'gw.envBlocked': 'Disabled by environment',
        'gw.switch': 'Enable gateway',
        'gw.endpoint': 'Endpoint',
        'gw.key': 'API Key',
        'gw.show': 'Show',
        'gw.hide': 'Hide',
        'gw.keyNote': 'A plaintext credential for client configuration — handle with care.',
        'gw.keyNone': 'Not generated yet',
        'gw.keyNoneHint': 'Enabling the gateway once mints a key automatically.',
        'gw.models': 'Servable models',
        'gw.portNote': 'The port can be moved with the DSH_OPENAI_GATEWAY_PORT environment variable.',
        'gw.relayTitle': 'LAN relay (this plugin\'s)',
        'gw.relayHint': 'Re-expose the gateway on an address and port you choose: callers use the relay key below, and the gateway itself stays on the loopback.',
        'gw.relaySwitch': 'Enable LAN relay',
        'gw.relayBind': 'Bind address',
        'gw.bindLocal': 'This machine only (127.0.0.1)',
        'gw.bindLan': 'LAN (0.0.0.0)',
        'gw.relayPort': 'Port',
        'gw.relayUrl': 'Base URL',
        'gw.relayKey': 'Relay key',
        'gw.rotate': 'Rotate',
        'gw.relayNote': 'The relay forwards only the model routes (/v1/*) and demands the relay key; binding to the LAN means every device on the network can reach that port.',
        'gw.freeLaneNote': 'The free lane (Our Free Model) has its own forward port under "Local forward" on the Free models page.',
        'chan.credits.left': 'Credits left',
        'chan.credits.tokens': 'Tokens left',
        'chan.credits.dollars': 'Balance left (USD)',
        'chan.credits.quota': 'Quota left',
        'chan.credits.loaded': '{count} accounts queried',
        'chan.credits.refresh': 'Refresh balance',
        'chan.credits.loading': 'Querying balance…',
        'chan.credits.failed': 'Balance query failed: {reason}',
        'chan.credits.partial': 'Could not query {count} accounts. Expand accounts to see the reasons and retry.',
        'chan.credits.unavailable': 'No balance data returned',
        'chan.claim.failed': 'Claim failed: {reason}',
        'chan.auto.title': 'Daily auto check-in',
        'chan.auto.running': 'Check-in running…',
        'chan.auto.ran': 'Checked in today',
        'chan.auto.off': 'Not checked in today',
        'chan.auto.last': 'Last result: {result}',
        'chan.auto.summary': 'Today: {channels} channels, {accounts} accounts claimed {amounts}',
        'chan.unit.credit': 'pts',
        'chan.auto.summaryNone': 'Today: {channels} channels checked in, nothing claimed',
        'chan.checkin.title': 'Check-in results',
        'chan.checkin.col.channel': 'Channel',
        'chan.checkin.col.account': 'Account',
        'chan.checkin.col.amount': 'Claimed',
        'chan.checkin.col.detail': 'Detail',
        'chan.checkin.claimed': 'Claimed',
        'chan.checkin.already': 'Already claimed',
        'chan.checkin.failed': 'Failed',
        'chan.checkin.skipped': 'Nothing to claim',
        'chan.checkin.extended': 'Points extended',
        'chan.auto.summaryExtended': ', {count} extended',
        'nav.tab.saver': 'Token savers',
        'nav.tab.routing': 'Routing',
        'agg.enabled': 'Enabled',
        'agg.disabled': 'Disabled',
        'saver.title': 'Token savers',
        'saver.sub': 'Compact a request before it leaves this machine: tool output re-encoded, the prompt slimmed, and five answers produced locally without an upstream call.',
        'saver.master': 'Enable token compaction',
        'saver.masterHint': 'Turning this off stops every saver at once and sends requests as written; the settings below are kept.',
        'saver.rtk': 'RTK tool-output compaction',
        'saver.rtkWhat': 'What it compacts: tool results — git diff / status / log, grep, find, ls, tree, build logs, numbered file dumps and duplicate log lines.',
        'saver.rtkSafety': 'Safety rules: an error result is left untouched, small bodies are not touched, and a blob is replaced only when the new text is non-empty and strictly smaller — a compacted result is never larger than the original.',
        'saver.promptTitle': 'Prompt shaping',
        'saver.promptHint': 'Appends a writing instruction to the system prompt. It is the only saver that can cut output tokens, because it changes what the model writes.',
        'saver.caveman': 'Caveman',
        'saver.cavemanWhat': 'Terse replies: pleasantries and repeated explanation dropped, conclusions and code kept.',
        'saver.ponytail': 'Ponytail',
        'saver.ponytailWhat': 'YAGNI-minimal replies: only the one thing that was asked for, no unrequested abstraction, config or fallback.',
        'saver.voiceWarn': 'Heads-up: both families change how the assistant talks, and that lands in your transcript. Off by default.',
        'saver.localTitle': 'Local answers',
        'saver.localHint': 'The answer to these five requests is already in the request body; forwarding one spends a round trip and upstream quota on a question with one right answer.',
        'saver.local.enabled': 'Enable local answers',
        'saver.local.quota': 'Quota probe',
        'saver.local.quotaHint': 'Answers a "quota check" probe with a fixed line.',
        'saver.local.prefix': 'Command prefix',
        'saver.local.prefixHint': 'Answers the command prefix behind a permission prompt, parsed from the shell command.',
        'saver.local.title': 'Session title',
        'saver.local.titleHint': 'Answers a title-generation request with a fixed title.',
        'saver.local.suggestion': 'Suggestion mode',
        'saver.local.suggestionHint': 'Answers a suggestion-mode turn without producing an upstream request.',
        'saver.local.filepath': 'Filepath extraction',
        'saver.local.filepathHint': 'Parses the file paths out of a command and its output, and returns them structured.',
        'saver.dashTitle': 'Savings',
        'saver.dashHint': 'Bytes actually compacted on this machine, written locally only.',
        'saver.bytesBefore': 'Before',
        'saver.bytesAfter': 'After',
        'saver.bytesSaved': 'Bytes saved',
        'saver.percent': 'Saved',
        'saver.blocks': 'Blocks compacted',
        'saver.calls': 'Calls measured',
        'saver.promptCalls': 'Prompts shaped',
        'saver.noData': 'No request measured yet. One conversation later, this shows real compacted bytes rather than an estimate.',
        'saver.report': 'Reported as',
        'saver.saved': 'Saved',
        'saver.savedBody': 'The token-saver settings are saved.',
        'saver.failed': 'Not saved',
        'saver.loadFailed': 'Cannot read the token-saver settings',
        'saver.level.off': 'Off',
        'saver.level.lite': 'Lite',
        'saver.level.full': 'Full',
        'saver.level.ultra': 'Ultra',
        'saver.level.wenyanLite': 'Classical · lite',
        'saver.level.wenyan': 'Classical',
        'saver.level.wenyanUltra': 'Classical · ultra',
        'routing.title': 'Routing',
        'routing.sub': 'Chain several models into one fallback chain: when a link refuses, the next one answers, and the caller still sees a single model id.',
        'routing.chains': 'Stored chains',
        'routing.chainsHint': 'Chains are stored in the order you entered them; a chain that references a model which is unavailable right now is kept as written and comes back by itself when the lane does.',
        'routing.empty': 'No fallback chain yet',
        'routing.emptyHint': 'A chain is a virtual model: pick it in the model picker and the request tries each real model on the chain in order. Use one to cover the hours when a lane is down.',
        'routing.newChain': 'New chain',
        'routing.name': 'Name',
        'routing.namePlaceholder': 'e.g. primary lane',
        'routing.customId': 'Custom ID (optional)',
        'routing.customIdPlaceholder': 'e.g. main-chain',
        'routing.customIdHint': 'Leave empty to derive from the name; lowercase letters, digits, dots and hyphens only',
        'routing.renamedBody': 'Model id changed to {id}; update your callers (the old id is gone).',
        'routing.strategy': 'Strategy',
        'routing.strategy.fallback': 'Fallback',
        'routing.strategy.roundRobin': 'Round-robin',
        'routing.stickyLimit': 'Round-robin sticky limit',
        'routing.stickyHint': 'How many calls in a row one model serves before the rotation moves on.',
        'routing.members': 'Members (in order)',
        'routing.addMember': 'Add member',
        'routing.pickClose': '✕ Close',
        'routing.pickQuotaLoading': 'Checking balance',
        'routing.pickQuotaHint': 'What this channel has left. Most chain failures are a spent quota here, so read this before picking.',
        'routing.memberEmpty': 'No member yet — press "Add member" to pick one from the roster.',
        'routing.moveUp': 'Move up',
        'routing.moveDown': 'Move down',
        'routing.removeMember': 'Remove',
        'routing.pickModel': 'Pick a model',
        'routing.searchModel': 'Search model id or name',
        'routing.noModel': 'No model matches.',
        'routing.usable': 'Usable',
        'routing.notUsable': 'Not usable now',
        'routing.missing': 'Members not in the roster: {ids}',
        'routing.notUsableWhy': 'The chain is stored as written and is never rewritten because a lane is closed today; it comes back by itself once those ids are in the roster again. If an id is a typo, edit the chain and fix it.',
        'routing.resolved': 'Resolves to',
        'routing.memberCount': '{n} members',
        'routing.save': 'Save chain',
        'routing.saved': 'Saved',
        'routing.savedBody': 'The chain is saved.',
        'routing.failed': 'Not saved',
        'routing.loadFailed': 'Cannot read the chain settings',
        'routing.cancel': 'Cancel',
        'routing.edit': 'Edit',
        'routing.delete': 'Delete',
        'routing.deleteConfirm': 'Confirm delete',
        'routing.deleteWarn': 'Deleting it drops this model id from the roster immediately; a client still pointing at it gets a 404.',
        'routing.enabled': 'Enabled',
        'routing.channel.free': 'Free lane',
                'routing.channel.kilo': 'Kilo',
        'routing.pickGroup': '{provider} ({n})',
        'routing.pickNoChannels': 'No routable channel models yet: sign in on the Channels page and enable models first.',
        'routing.pickFilterAll': 'All',
        'routing.pickFilterLabel': 'Filter by provider',
        'routing.pickThisModel': 'Click to add to the chain',
        'routing.unpickModel': 'Click again to remove from the chain',
        'routing.picked': 'Added',
        'routing.channel.combo': 'Chain',
        'custom.title': 'Custom access',
        'custom.sub': 'Bring-your-own-key OpenAI-compatible / Anthropic upstreams: the model roster is hand-maintained, keys stay on this machine, and the list or a connectivity test never returns a full key.',
        'custom.add': 'Add endpoint',
        'custom.empty': 'No custom endpoints yet. Enter a base URL and an API key to wire your own upstream into this plugin\'s routing.',
        'custom.loadFailed': 'Cannot read the custom endpoints',
        'custom.name': 'Name',
        'custom.namePlaceholder': 'e.g. My relay',
        'custom.baseUrl': 'Base URL',
        'custom.baseUrlPlaceholder': 'https://api.example.com/v1',
        'custom.baseUrlHint': 'openai protocol appends /chat/completions; the anthropic protocol appends /messages. Trailing slashes are stripped.',
        'custom.protocol': 'Protocol',
        'custom.protocol.openai': 'OpenAI compatible',
        'custom.protocol.reasoning': 'Anthropic messages',
        'custom.strategy': 'Key strategy',
        'custom.strategy.sequential': 'Sequential',
        'custom.strategy.roundRobin': 'Round-robin',
        'custom.stickyLimit': 'Sticky count',
        'custom.stickyHint': 'How many consecutive turns one key serves before rotating to the next.',
        'custom.enabled': 'Enabled',
        'custom.models': 'Models',
        'custom.modelEmpty': 'No models yet — the roster is hand-maintained and a custom endpoint needs at least one model to be routable.',
        'custom.model.id': 'Model ID',
        'custom.model.name': 'Display name',
        'custom.model.context': 'Context',
        'custom.model.output': 'Max output',
        'custom.model.image': 'Vision',
        'custom.modelAdd': 'Add a model',
        'custom.keys': 'API keys',
        'custom.keyEmpty': 'No keys yet — at least one key is required to call anything.',
        'custom.key.label': 'Label',
        'custom.key.value': 'Key (plaintext)',
        'custom.key.valueNew': 'Paste a new key (leave empty to keep the stored one)',
        'custom.key.tail': 'tail {tail}',
        'custom.keyAdd': 'Add a key',
        'custom.test': 'Test',
        'custom.testing': 'Testing…',
        'custom.testHint': 'Sends one 1-token request to verify the URL, protocol and auth (about 15s timeout).',
        'custom.testOk': 'Reachable',
        'custom.testFailed': 'Test failed',
        'custom.testNeedForm': 'Testing needs a base URL and at least one key.',
        'custom.save': 'Save',
        'custom.saved': 'Saved',
        'custom.savedBody': 'Custom endpoints saved; routing rebuilt.',
        'custom.failed': 'Save failed',
        'custom.cancel': 'Cancel',
        'custom.edit': 'Edit',
        'custom.delete': 'Delete',
        'custom.deleteConfirm': 'Confirm delete',
        'custom.deleteWarn': 'Deleting takes effect immediately: the endpoint\'s model IDs leave routing and clients referencing them get errors.',
        'custom.endpointCount': '{n} endpoints',
        'custom.keyCount': '{n} keys',
        'custom.modelCount': '{n} models',
        'custom.needsBaseUrl': 'Base URL must be a parseable http(s) address.',
        'custom.needsKey': 'Enter at least one key plaintext.',
        'custom.needsModel': 'Enter at least one model ID.',
        'custom.keyTailOf': '…{tail}',
        'custom.keyUntouched': 'unchanged',
        'gw.clientsTitle': 'Connect a client',
        'gw.clientsHint': 'How the free lane\'s forward port (enabled under "Local forward" on the Free models page) plugs into each client: addresses and keys below are generated from the port that actually bound and the real key.',
        'gw.clientsOff': 'The forward port is off',
        'gw.clientsOffHint': 'Enable it under "Local forward" on the Free models page first; only then does this section have a usable address and recipes.',
        'gw.clientsModels': '{n} servable models',
      },
    }

    // ── styles ────────────────────────────────────────────────────────────────
    // Two theme variables are not defined by every shell — measured in the web
    // shell this plugin ships against, `--dsw-alias-state-warning-primary` and
    // `--dsw-alias-label-on-accent` resolve to nothing. A declaration whose
    // var() is invalid at computed-value time is dropped *whole*, so without a
    // fallback every warning-coloured surface disappears: the pool tank's water
    // (level "busy") rendered as an empty box, the region-limited badge lost its
    // colour, callouts lost their border. Every use of those two names carries a
    // fallback for exactly that reason.
    const CSS = `
/* ═══════════════════════════════════════════════════════════════════════
   Our Free Model — visual system
   统一令牌：所有色值取自宿主 --dsw-alias-* 变量，昼夜由宿主切换。
   层级约定：layer-3 凹槽/页面底 · layer-2 面板 · layer-1 浮起元素。
   动效约定：transform/opacity 优先；常规 150–300ms、覆盖层 300–400ms。
   ═══════════════════════════════════════════════════════════════════════ */
.ofm_root{--ease-instrument:cubic-bezier(.16,1,.3,1);--ease-settle:cubic-bezier(.34,1.4,.4,1);--gap:14px;display:flex;flex-direction:column;gap:calc(var(--gap)*1.4);max-width:1080px;font-size:13px;line-height:1.55;color:var(--dsw-alias-label-primary);-webkit-font-smoothing:antialiased}
.ofm_root::before{content:"";position:fixed;inset:0;z-index:0;pointer-events:none;opacity:.022;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='180' height='180' filter='url(%23n)'/%3E%3C/svg%3E")}
.ofm_root>*{position:relative;z-index:1}
.ofm_root *{box-sizing:border-box}
.ofm_root ::-webkit-scrollbar{width:10px;height:10px}
.ofm_root ::-webkit-scrollbar-track{background:transparent}
.ofm_root ::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--dsw-alias-label-tertiary) 32%,transparent);border-radius:99px;border:2.5px solid transparent;background-clip:padding-box}
.ofm_root ::-webkit-scrollbar-thumb:hover{background:color-mix(in srgb,var(--dsw-alias-label-tertiary) 52%,transparent);background-clip:padding-box;border:2.5px solid transparent}
.ofm_root{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-tertiary) 32%,transparent) transparent}

.ofm_root ::selection{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 24%,transparent)}
/* ── 键盘可达性：只给键盘聚焦画聚焦环，鼠标点击不出现 ─────────────────── */
.ofm_root :focus-visible{outline:2px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 78%,transparent);outline-offset:2px;box-shadow:0 0 0 4px color-mix(in srgb,var(--dsw-alias-state-business-primary) 13%,transparent)}
/* ══ 页头 hero ═════════════════════════════════════════════════════════ */
.ofm_hero{position:relative;display:flex;flex-direction:column;gap:9px;padding:14px 18px;border-radius:16px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l2) 78%,transparent);background:linear-gradient(165deg,color-mix(in srgb,var(--dsw-alias-bg-layer-3) 88%,transparent),color-mix(in srgb,var(--dsw-alias-bg-layer-1) 82%,transparent));overflow:hidden}
.ofm_hero::before{content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(120% 150% at 12% -20%,color-mix(in srgb,var(--dsw-alias-state-business-primary) 13%,transparent),transparent 58%),radial-gradient(90% 120% at 88% 130%,color-mix(in srgb,var(--dsw-alias-state-success-primary) 7%,transparent),transparent 60%)}
.ofm_hero>*{position:relative}
.ofm_pagehead{display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap}
.ofm_pagetitle{display:flex;flex-direction:column;gap:6px;min-width:0}
.ofm_pagetitle h2{margin:0;font-size:23px;font-weight:760;letter-spacing:-.6px;line-height:1.2;background:linear-gradient(120deg,var(--dsw-alias-label-primary) 20%,color-mix(in srgb,var(--dsw-alias-label-primary) 55%,var(--dsw-alias-state-business-primary)));-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent}
.ofm_pagesub{margin:0;font-size:12.5px;color:var(--dsw-alias-label-secondary);max-width:70ch}
/* 渠道页（2026-11-07 用户定稿）：副标题文案左对齐，统计胶囊**贴右**；
   ⚠ 只作用渠道页的专用 class —— 全局 .ofm_hero .ofm_pagetitle 会破坏
   数据看板/运行日志等页（它们 pagetitle 有兄弟 pills 靠 auto margin 贴右）。 */
.ofm_pagetitle.ofm_pagetitle_chan{flex:1;min-width:0}
/* Loomy 卡片内嵌二维码（2026-11-07）：居中显示 + 手机号绑定表单区域。 */

.ofm_subrow{display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-width:0;width:100%}
.ofm_subrow .ofm_pagesub{max-width:none}
.ofm_subpills{display:flex;gap:6px;margin-left:auto;flex-shrink:0;justify-content:flex-end}
/* 自动签到行两端分布：只给第 2 个子元素（状态 pill）一个 auto margin，
   把它连同后面的汇总/轮询整组推到右；其余元素紧随，不再各自分摊空间。 */
.ofm_autorow > :nth-child(2){margin-left:auto}
/* ── 账号轮询（渠道内，全局）────────────────────────────────────────────
   2026-11-04 起**并入顶部卡片的自动签到那一行**（用户要求），不再单独成块。
   与「路由轮询」（combo 成员之间，通常就是不同渠道）是两套独立机制。

   次数固定 10，没有输入框 —— 用户明确「轮询次数固定 10，不再显示了设置
   轮询次数了」，故原先那套独立设置块的样式一并删除（保留了带分隔线的开关容器）。 */
/* ⚠️ 2026-11-04 用户反馈「前面多了一个竖线」「按钮对齐别扭」：
   原先这里用 ::before 画了一道 1px 分隔线，而 align-self:stretch 让它随行高
   （含 Pill 的 padding）一起变长，看起来就是一根突兀的竖杠 —— 直接删除。
   对齐改用统一的行内盒高（见 .ofm_row 的 min-height）。
   ⚠️ 本段位于模板字符串内：注释里**不能出现反引号**，否则会提前截断字符串。 */
.ofm_autostrategy{display:inline-flex;align-items:center;gap:6px;min-width:0}
.ofm_pagehead .ofm_pills{margin-left:auto}
.ofm_pills{display:flex;gap:6px;flex-wrap:wrap;margin-left:auto}
.ofm_pill{display:inline-flex;align-items:center;gap:6px;min-height:20px;padding:0 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 78%,transparent);box-shadow:inset 0 1px 0 rgb(255 255 255 / 4%);font-size:11.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap;transition:border-color .16s ease,color .16s ease}
.ofm_pill.strong{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l2)}
.ofm_dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-label-tertiary);flex:none}
@keyframes ofm-dot-breathe{0%,100%{opacity:1}50%{opacity:.55}}
.ofm_dot.ok{background:var(--dsw-alias-state-success-primary);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-success-primary) 18%,transparent);animation:ofm-dot-breathe 2.6s ease-in-out infinite}
.ofm_dot.warn{background:var(--dsw-alias-state-warning-primary,#f0a441);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-warning-primary,#f0a441) 18%,transparent)}
.ofm_dot.err{background:var(--dsw-alias-state-error-primary);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-error-primary) 18%,transparent)}
/* ══ 区块与分节 ════════════════════════════════════════════════════════ */
.ofm_sec{display:flex;flex-direction:column;gap:10px}
.ofm_sechead{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;padding-bottom:6px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.ofm_sec_title{font-size:14px;font-weight:680;letter-spacing:-.2px}
.ofm_sec_hint{font-size:11.5px;color:var(--dsw-alias-label-tertiary);margin-left:auto}
.ofm_secheadtoggle{display:flex;align-items:baseline;gap:10px;width:100%;font:inherit;text-align:left;padding:0 0 6px;border:0;border-bottom:1px solid var(--dsw-alias-border-l1);background:none;color:inherit;cursor:pointer}
.ofm_secheadtoggle:hover .ofm_sec_title{color:var(--dsw-alias-state-business-primary)}
.ofm_seccaret{font-size:10px;color:var(--dsw-alias-label-tertiary);flex:none}
.ofm_grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:8px}
.ofm_grid1{grid-template-columns:1fr}
/* ══ 卡片（双层 bezel：hairline 边框 + 顶部内高光 + 柔和外阴影） ═══════ */
.ofm_card{position:relative;display:flex;flex-direction:column;gap:3px;padding:7px 9px;border-radius:10px;border:1px solid var(--dsw-alias-border-l2);background:color-mix(in srgb,var(--dsw-alias-bg-layer-3) 80%,transparent);box-shadow:inset 0 1px 0 rgb(255 255 255 / 6%),0 1px 2px color-mix(in srgb,var(--dsw-alias-state-business-primary) 7%,transparent),0 3px 10px color-mix(in srgb,var(--dsw-alias-state-business-primary) 4%,transparent);transition:transform .2s cubic-bezier(.32,.72,0,1),box-shadow .24s ease,border-color .18s ease}
.ofm_card:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 66%,var(--dsw-alias-border-l2));box-shadow:inset 0 1px 0 rgb(255 255 255 / 9%),0 16px 34px color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,transparent)}
.ofm_card.dim{opacity:.68}
.ofm_cardhead{display:flex;align-items:center;gap:6px;line-height:1.25}
.ofm_cardname{font-size:12px;font-weight:650;letter-spacing:-.1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ofm_badge{margin-left:auto;font-size:10px;font-weight:600;line-height:1.5;padding:0 7px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 60%,transparent);white-space:nowrap}
.ofm_badge.available{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 10%,transparent)}
.ofm_badge.region-blocked{color:var(--dsw-alias-state-warning-primary,#f0a441);border-color:color-mix(in srgb,var(--dsw-alias-state-warning-primary,#f0a441) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-warning-primary,#f0a441) 10%,transparent)}
.ofm_badge.throttled,.ofm_badge.unavailable{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent)}
.ofm_badge.unknown{color:var(--dsw-alias-label-tertiary)}
.ofm_id{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10.5px;line-height:1.2;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ofm_tags{display:flex;gap:4px;flex-wrap:wrap}
.ofm_tag{font-size:9.5px;line-height:1.5;padding:0 6px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 70%,transparent);border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary)}
.ofm_chantag{font-size:10px;font-weight:650;padding:2px 8px;border-radius:999px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 50%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 9%,transparent);color:var(--dsw-alias-state-business-primary);white-space:nowrap}
/* ══ 新品/热门徽标与高速标签（置顶的 opencode 免费模型） ═════════════════ */
.ofm_newtag{flex:none;font-size:9.5px;font-weight:750;letter-spacing:.4px;padding:2px 7px;border-radius:999px;color:#fff;background:var(--dsw-alias-state-error-primary);box-shadow:0 1px 4px color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent);white-space:nowrap;text-transform:uppercase}
.ofm_hottag{flex:none;font-size:10px;font-weight:700;line-height:1;padding:2px 6px;border-radius:999px;color:#fff;background:var(--dsw-alias-state-error-primary);box-shadow:0 1px 4px color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent);white-space:nowrap}
.ofm_tag.fast{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 10%,transparent);font-weight:650}
.ofm_card.pinned{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 42%,var(--dsw-alias-border-l2));box-shadow:inset 0 1px 0 rgb(255 255 255 / 6%),0 2px 6px color-mix(in srgb,var(--dsw-alias-state-error-primary) 14%,transparent),0 6px 18px color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,transparent)}
.ofm_card.pinned:hover{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 62%,var(--dsw-alias-border-l2))}
.ofm_metrics{display:flex;gap:10px;font-size:10.5px;line-height:1.3;color:var(--dsw-alias-label-tertiary);flex-wrap:wrap}
.ofm_metrics b{color:var(--dsw-alias-label-secondary);font-weight:600;font-variant-numeric:tabular-nums}
.ofm_note{font-size:10.5px;color:var(--dsw-alias-label-tertiary);line-height:1.38}
/* ══ 面板 ══════════════════════════════════════════════════════════════ */
.ofm_forward{gap:6px;padding:9px 12px}
.ofm_forward .ofm_row{gap:6px}
.ofm_forward pre{max-height:110px;margin:0;padding:5px 8px;font-size:10px;line-height:1.42}
.ofm_panel{padding:10px 12px;border-radius:12px;border:1px solid var(--dsw-alias-border-l2);background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 82%,transparent);box-shadow:inset 0 1px 0 rgb(255 255 255 / 5%),0 2px 6px rgb(0 0 0 / 4%);display:flex;flex-direction:column;gap:7px}
.ofm_paneltitle{font-size:12px;font-weight:680;letter-spacing:.2px;color:var(--dsw-alias-label-secondary);display:flex;align-items:center;gap:8px}
.ofm_paneltitle .ofm_sec_hint{font-weight:400;letter-spacing:0}
/* ★ 2026-11-04：行内控件（开关按钮、胶囊、说明文字）高度不一时，align-items:center
   会让它们各自按自身盒高居中 —— 看起来就是「按钮没对齐」。这里给整行定一个
   最小行高，开关与胶囊的视觉中心才落在同一条线上。
   ⚠️ 本段在模板字符串内：注释里不能出现反引号。 */
.ofm_row{display:flex;gap:7px;align-items:center;flex-wrap:wrap;min-height:24px}
.ofm_row > *{flex-shrink:0}
/*
 * 模型列表的三个批量按钮：「全部开启 / 全部关闭 / 刷新模型」并列等宽。
 *
 * 用户 2026-10-27 要求三者并列且大小一致 —— 此前刷新按钮是实心主按钮
 * （无 ghost 类），在视觉上比另外两个重、也比它们宽，看起来像「太大了」。
 * 现在统一为 ghost，并用 flex 均分宽度、固定最小宽度防换行挤压。
 */
.ofm_modelactions{width:100%;flex-wrap:nowrap;gap:8px}
.ofm_modelactions_count{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ofm_modelactions .ofm_actionbtn{flex:0 0 auto;min-width:84px;padding:6px 12px;font-size:12px;
  text-align:center;white-space:nowrap}
@media (max-width: 420px) {
  /* 窄屏放不下三个时允许换行，但保持等宽观感。 */
  .ofm_modelactions{flex-wrap:wrap}
  .ofm_modelactions_count{flex:1 1 100%}
  .ofm_modelactions .ofm_actionbtn{flex:1 1 0;min-width:0}
}
/* ══ 请求热度图 ════════════════════════════════════════════════════════ */
.ofm_heat{display:grid;grid-auto-flow:column;grid-auto-columns:12px;grid-template-rows:repeat(7,12px);justify-content:start;gap:2px;overflow-x:auto;padding:2px 0 6px}
.ofm_cell{width:12px;height:12px;border-radius:3.5px;background:var(--dsw-alias-bg-layer-1);outline:1px solid var(--dsw-alias-border-l1);outline-offset:-1px;transition:transform .14s ease,background .3s ease}
.ofm_cell:hover{transform:scale(1.25)}
.ofm_cell.l1{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 24%,transparent);outline-color:transparent}
.ofm_cell.l2{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent);outline-color:transparent}
.ofm_cell.l3{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 68%,transparent);outline-color:transparent}
.ofm_cell.l4{background:var(--dsw-alias-state-business-primary);outline-color:transparent}
.ofm_scale{display:flex;align-items:center;gap:4px;font-size:10.5px;color:var(--dsw-alias-label-tertiary);margin-left:auto}
.ofm_scale .ofm_cell{width:10px;height:10px}
/* ══ 分段选择器 ════════════════════════════════════════════════════════ */
.ofm_seg{display:inline-flex;padding:3px;border-radius:10px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);gap:2px;box-shadow:inset 0 1px 2px rgb(0 0 0 / 5%)}
.ofm_seg button{border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11.5px;font-weight:550;padding:3px 11px;border-radius:8px;cursor:pointer;transition:color .16s ease,background .16s ease,box-shadow .16s ease}
.ofm_seg button:hover{color:var(--dsw-alias-label-primary)}
.ofm_seg button[aria-pressed="true"]{background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-primary);box-shadow:0 1px 3px rgb(0 0 0 / 12%),inset 0 1px 0 rgb(255 255 255 / 6%)}
.ofm_svg{display:block;width:100%;height:auto;overflow:visible}
/* ══ 筛选 chips ════════════════════════════════════════════════════════ */
.ofm_chips{display:flex;gap:6px;flex-wrap:wrap}
.ofm_chip{display:inline-flex;align-items:center;gap:6px;font-size:11px;padding:3px 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 72%,transparent);cursor:pointer;color:var(--dsw-alias-label-secondary);transition:border-color .16s ease,color .16s ease,background .16s ease}
.ofm_chip:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l2)}
.ofm_chip[aria-pressed="true"]{border-color:color-mix(in srgb,currentColor 55%,transparent);background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 70%,transparent)}
.ofm_swatch{width:8px;height:8px;border-radius:3px;flex:none}
/* ══ 数据表格 ══════════════════════════════════════════════════════════ */
.ofm_table{width:100%;min-width:760px;border-collapse:collapse;font-size:11.5px}
.ofm_tablewrap{overflow-x:auto;max-width:100%}
.ofm_table th{text-align:left;font-weight:560;font-size:10.5px;letter-spacing:.4px;text-transform:uppercase;color:var(--dsw-alias-label-tertiary);padding:0 10px 8px;border-bottom:1px solid var(--dsw-alias-border-l1);white-space:nowrap}
.ofm_table td{padding:7px 10px;border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 62%,transparent);font-variant-numeric:tabular-nums}
.ofm_table td:first-child{font-weight:600}
.ofm_table tbody tr{transition:background .15s ease}
.ofm_table tbody tr:hover td{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 5%,transparent)}
.ofm_table tr:last-child td{border-bottom:0}
.ofm_num{text-align:right}
/* ══ 按钮（分层状态） ══════════════════════════════════════════════════ */
.ofm_btn{font:inherit;font-size:12px;font-weight:580;padding:4px 12px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:color-mix(in srgb,var(--dsw-alias-bg-layer-3) 84%,transparent);box-shadow:inset 0 1px 0 rgb(255 255 255 / 5%),0 1px 2px rgb(0 0 0 / 6%);color:var(--dsw-alias-label-primary);cursor:pointer;transition:transform .18s var(--ease-instrument),border-color .2s var(--ease-instrument),background .2s var(--ease-instrument),box-shadow .22s var(--ease-instrument),opacity .16s ease}
.ofm_btn:hover:not(:disabled){border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 62%,var(--dsw-alias-border-l2));background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 7%,var(--dsw-alias-bg-layer-3));transform:translateY(-1px);box-shadow:inset 0 1px 0 rgb(255 255 255 / 7%),0 3px 8px rgb(0 0 0 / 9%)}
.ofm_btn:active:not(:disabled){transform:scale(.985);transition-duration:.1s;box-shadow:inset 0 1px 0 rgb(255 255 255 / 4%)}
.ofm_btn:disabled{opacity:.45;cursor:default;box-shadow:none;transform:none}
.ofm_btn.primary{background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-state-business-primary) 88%,#fff),var(--dsw-alias-state-business-primary));border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 82%,#000);color:var(--dsw-alias-label-on-accent,#fff);box-shadow:inset 0 1px 0 rgb(255 255 255 / 18%),0 2px 8px color-mix(in srgb,var(--dsw-alias-state-business-primary) 32%,transparent)}
.ofm_btn.primary:hover:not(:disabled){background:linear-gradient(180deg,var(--dsw-alias-state-business-primary),color-mix(in srgb,var(--dsw-alias-state-business-primary) 88%,#000));border-color:var(--dsw-alias-state-business-primary);box-shadow:inset 0 1px 0 rgb(255 255 255 / 20%),0 4px 14px color-mix(in srgb,var(--dsw-alias-state-business-primary) 42%,transparent)}
.ofm_btn.ghost{background:transparent;box-shadow:none;border-color:transparent;color:var(--dsw-alias-label-secondary)}
.ofm_btn.ghost:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 80%,transparent);border-color:var(--dsw-alias-border-l1);color:var(--dsw-alias-label-primary)}
.ofm_textbtn{font:inherit;font-size:11.5px;padding:3px 6px;border:0;border-radius:7px;background:none;color:var(--dsw-alias-label-tertiary);cursor:pointer;transition:color .16s ease,background .16s ease}
.ofm_textbtn:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 70%,transparent);text-decoration:underline}
.ofm_textbtn:disabled{opacity:.45;cursor:default}
.ofm_minibtn{font:inherit;font-size:11px;font-weight:540;padding:3px 9px;border-radius:8px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l2) 85%,transparent);background:color-mix(in srgb,var(--dsw-alias-bg-layer-3) 70%,transparent);color:var(--dsw-alias-label-secondary);cursor:pointer;transition:transform .12s ease,border-color .16s ease,color .16s ease,background .16s ease,opacity .16s ease}
.ofm_minibtn:hover:not(:disabled){border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 60%,transparent);color:var(--dsw-alias-label-primary);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 7%,transparent);transform:translateY(-1px)}
.ofm_minibtn:active:not(:disabled){transform:scale(.96)}
.ofm_minibtn:disabled{opacity:.45;cursor:default;transform:none}
.ofm_minibtn.danger:hover:not(:disabled){border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 60%,transparent);color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 7%,transparent)}
/* ══ 表单 ══════════════════════════════════════════════════════════════ */
.ofm_field{display:flex;flex-direction:column;gap:2px;min-width:120px}
.ofm_field>span{font-size:11px;color:var(--dsw-alias-label-tertiary)}
.ofm_input{font:inherit;font-size:12px;padding:4px 9px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);box-shadow:inset 0 1px 2px rgb(0 0 0 / 5%);color:var(--dsw-alias-label-primary);min-width:0;width:100%;transition:border-color .16s ease,box-shadow .16s ease}
.ofm_input::placeholder{color:var(--dsw-alias-label-tertiary)}
.ofm_input:hover{border-color:color-mix(in srgb,var(--dsw-alias-border-l2) 60%,var(--dsw-alias-label-tertiary))}
.ofm_input:focus{outline:none;border-color:var(--dsw-alias-state-business-primary);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 20%,transparent)}
/* ══ 开关（spring 滑块） ═══════════════════════════════════════════════ */
.ofm_switch{display:inline-flex;align-items:center;min-height:20px;gap:9px;cursor:pointer;user-select:none;-webkit-tap-highlight-color:transparent;appearance:none;background:transparent;border:0;padding:0;font:inherit;color:inherit}
.ofm_switch i{width:32px;height:18px;border-radius:999px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);box-shadow:inset 0 1px 3px rgb(0 0 0 / 8%);position:relative;transition:background .2s ease,border-color .2s ease,box-shadow .2s ease;flex:none}
.ofm_switch:hover i{filter:brightness(1.05)}
.ofm_switch[aria-checked="true"]:hover i{filter:brightness(1.08)}
.ofm_switch i::after{content:"";position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;background:var(--dsw-alias-label-secondary);box-shadow:0 1px 3px rgb(0 0 0 / 22%);transition:transform .26s cubic-bezier(.34,1.3,.64,1),background .2s ease,width .16s ease}
.ofm_switch:active i::after{width:17px}
.ofm_switch[aria-checked="true"] i{background:var(--dsw-alias-state-business-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 85%,#000);box-shadow:inset 0 1px 3px rgb(0 0 0 / 12%)}
.ofm_switch[aria-checked="true"] i::after{transform:translateX(14px);background:#fff}
.ofm_switch[aria-checked="true"]:active i::after{transform:translateX(13px)}
.ofm_switch:focus-visible i{box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 22%,transparent)}
.ofm_mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;padding:7px 10px;border-radius:9px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);overflow-x:auto;white-space:pre;color:var(--dsw-alias-label-secondary)}
/* ══ 提示条 ════════════════════════════════════════════════════════════ */
.ofm_callout{display:flex;gap:9px;padding:10px 12px;border-radius:11px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-warning-primary,#f0a441) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-warning-primary,#f0a441) 9%,transparent);font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-primary)}
.ofm_error{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 9%,transparent)}
/* ══ 小组件统计 ════════════════════════════════════════════════════════ */
.ofm_stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(112px,1fr));gap:8px}
.ofm_stat{padding:7px 10px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 78%,transparent);border:1px solid var(--dsw-alias-border-l1);box-shadow:inset 0 1px 0 rgb(255 255 255 / 4%)}
.ofm_stat b{display:block;font-size:16px;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:-.3px}
.ofm_stat span{font-size:10.5px;color:var(--dsw-alias-label-tertiary)}
/* ══ 公告（首次引导） ══════════════════════════════════════════════════ */
    /* The onboarding slot is mounted inside the shell, but Announcement portals its
       scrim into document.body so third-party sidebar stacking contexts cannot trap
       the fixed overlay. Mask colour, blur and z-index mirror the Modal layer of the
       shell so this reads as first-party. */
@keyframes ofm-fadein{from{opacity:0}to{opacity:1}}
@keyframes ofm-popin{from{opacity:0;transform:translateY(16px) scale(.965)}to{opacity:1;transform:none}}
/* ══ 公告中心 ══════════════════════════════════════════════════════════ */
/* ══ 进度条 ════════════════════════════════════════════════════════════ */
/* ══ Toast（fixed 到视口，浮在所有层之上） ════════════════════════════ */
.ofm_toasts{position:fixed;right:18px;bottom:18px;z-index:1200;display:flex;flex-direction:column;gap:10px;max-width:min(380px,calc(100vw - 36px));font-family:inherit}
.ofm_toast{position:relative;display:flex;flex-direction:column;gap:6px;padding:12px 14px 12px 16px;border-radius:13px;border:1px solid var(--dsw-alias-border-l2);background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 94%,transparent);backdrop-filter:blur(14px) saturate(150%);-webkit-backdrop-filter:blur(14px) saturate(150%);box-shadow:inset 0 1px 0 rgb(255 255 255 / 7%),0 14px 40px rgb(0 0 0 / 26%);font-size:12.5px;line-height:1.5;color:var(--dsw-alias-label-primary);animation:ofm-toast-rise .32s cubic-bezier(.16,1,.3,1);overflow:hidden}
.ofm_toast{transform-origin:bottom right;will-change:transform}
.ofm_toast::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--dsw-alias-state-business-primary)}
.ofm_toast.warn::before{background:var(--dsw-alias-state-warning-primary,#f0a441)}
.ofm_toast.urgent::before{background:var(--dsw-alias-state-error-primary)}
.ofm_toast.warn{border-color:color-mix(in srgb,var(--dsw-alias-state-warning-primary,#f0a441) 42%,var(--dsw-alias-border-l2))}
.ofm_toast.urgent{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 42%,var(--dsw-alias-border-l2))}
.ofm_toast .ofm_toasttitle{font-weight:660;font-size:12.5px;display:flex;align-items:center;gap:7px}
.ofm_toast .ofm_toastbody{color:var(--dsw-alias-label-secondary);max-height:180px;overflow:auto;overflow-wrap:anywhere}
.ofm_toast .ofm_toastbody p{margin:0 0 5px}
.ofm_toast .ofm_toastbody p:last-child{margin-bottom:0}
.ofm_toast .ofm_toastbody img{max-width:100%}
.ofm_toastactions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.ofm_toastclose{margin-left:auto;background:transparent;border:0;color:var(--dsw-alias-label-tertiary);cursor:pointer;font:inherit;font-size:13px;padding:0 2px;transition:color .14s ease}
.ofm_toastclose:hover{color:var(--dsw-alias-label-primary)}
@keyframes ofm-toast-rise{from{opacity:0;transform:translateY(14px) scale(.97)}to{opacity:1;transform:none}}
/* ══ 模态 ══════════════════════════════════════════════════════════════ */
@media (max-width:720px){.ofm_sec_hint{margin-left:0;width:100%}.ofm_pills{margin-left:0;width:100%}}
/* ══ 鱼缸（品牌装饰：玻璃缸 + 水位 + 波光 + 鱼群） ════════════════════ */
.ofm_tank{position:relative;width:206px;height:128px;border-radius:16px;overflow:hidden;flex:none;background:linear-gradient(180deg,rgba(127,166,255,.10),rgba(127,166,255,.03));box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l1)}
.ofm_tankwater{position:absolute;left:0;right:0;bottom:0;height:var(--lvl,0%);transition:height 1.4s cubic-bezier(.22,.61,.36,1)}
.ofm_tank.ok .ofm_tankwater{background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-state-business-primary) 72%,transparent),var(--dsw-alias-state-business-primary))}
.ofm_tank.busy .ofm_tankwater{background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-state-warning-primary,#f0a441) 72%,transparent),var(--dsw-alias-state-warning-primary,#f0a441))}
.ofm_tank.over .ofm_tankwater{background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-state-error-primary) 72%,transparent),var(--dsw-alias-state-error-primary))}
.ofm_tankdeep{position:absolute;inset:0;overflow:hidden}
.ofm_wave{position:absolute;left:0;top:-6px;width:200%;height:7px;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 8' preserveAspectRatio='none'%3E%3Cpath d='M0 4 Q15 0 30 4 T60 4 T90 4 T120 4 V8 H0Z' fill='rgba(255,255,255,.45)'/%3E%3C/svg%3E") repeat-x;background-size:60px 7px;animation:ofmwave 5.5s linear infinite}
.ofm_wave.w2{top:-4px;opacity:.45;animation-duration:8.5s;animation-direction:reverse}
@keyframes ofmwave{to{transform:translateX(60px)}}
.ofm_bubble{position:absolute;bottom:-8px;width:5px;height:5px;border-radius:50%;background:rgba(255,255,255,.5);opacity:0;animation:ofmbub 7s ease-in infinite}
.ofm_bubble.b1{left:14%;animation-delay:0s}
.ofm_bubble.b2{left:32%;width:3px;height:3px;animation-delay:2.2s;animation-duration:9s}
.ofm_bubble.b3{left:55%;animation-delay:4.1s}
.ofm_bubble.b4{left:71%;width:7px;height:7px;animation-delay:1.3s;animation-duration:8s}
.ofm_bubble.b5{left:86%;width:4px;height:4px;animation-delay:5.4s;animation-duration:10s}
@keyframes ofmbub{0%{transform:translateY(0);opacity:0}12%{opacity:.75}100%{transform:translateY(-136px);opacity:0}}
.ofm_fish{position:absolute;left:-34px;width:26px;height:13px;animation:ofmswim 12s linear infinite;will-change:transform;filter:drop-shadow(0 1px 2px rgb(0 0 0 / 18%))}
.ofm_fish.f1{bottom:14px}
.ofm_fish.f1 svg,.ofm_fish.f3 svg{transform:scaleX(-1)}
.ofm_fish.f2{bottom:44px;animation-duration:16s;animation-delay:-7s;animation-name:ofmswimrev}
.ofm_fish.f3{bottom:68px;width:19px;height:10px;animation-duration:9.5s;animation-delay:-3.5s}
.ofm_fish svg{display:block;width:100%;height:100%;fill:rgba(255,255,255,.82)}
@keyframes ofmswim{0%{transform:translateX(0)}100%{transform:translateX(270px)}}
@keyframes ofmswimrev{0%{transform:translateX(270px)}100%{transform:translateX(0)}}
.ofm_tankglass{position:absolute;inset:0;pointer-events:none;border-radius:16px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.16),inset 0 18px 32px rgba(255,255,255,.06),inset 0 -12px 24px rgba(0,0,0,.10)}
.ofm_tankrays{position:absolute;inset:-30% -12%;pointer-events:none;opacity:.5;background:repeating-linear-gradient(104deg,rgb(255 255 255 / 7%) 0 9px,transparent 9px 30px);mix-blend-mode:soft-light;animation:ofmrays 11s ease-in-out infinite alternate}
@keyframes ofmrays{from{transform:translateX(-14px) rotate(-.4deg)}to{transform:translateX(14px) rotate(.4deg)}}
.ofm_tankshine{position:absolute;inset:0;pointer-events:none;background:linear-gradient(196deg,rgb(255 255 255 / 13%) 0%,transparent 32%)}
@media (prefers-reduced-motion:reduce){.ofm_wave,.ofm_bubble,.ofm_fish,.ofm_tankrays{animation:none}}
/* ══ 三页外壳：极光底 · 毛玻璃导航 · 页过渡 ═════════════════════════════
   The aurora is a fixed layer *inside* our root: a flat shell background gives
   backdrop-filter nothing to sample, so every glass surface would read as a
   plain translucent box. It sits at z-index:-1 with isolation:isolate on the
   shell, which keeps it behind our content and above the app background without
   ever escaping into the shell's own stacking order. */
.ofm_shell{position:relative;display:flex;flex-direction:column;gap:18px;max-width:1120px;isolation:isolate}
.ofm_aurora{position:fixed;inset:0;z-index:-1;pointer-events:none;overflow:hidden}
.ofm_aurora i{position:absolute;display:block;border-radius:50%;filter:blur(70px);opacity:.42;animation:ofmdrift 44s ease-in-out infinite alternate}
.ofm_aurora i:nth-child(1){width:46vw;height:46vw;left:-12vw;top:-14vw;background:radial-gradient(circle,color-mix(in srgb,var(--dsw-alias-state-business-primary) 62%,transparent),transparent 68%)}
.ofm_aurora i:nth-child(2){width:38vw;height:38vw;right:-10vw;top:4vh;background:radial-gradient(circle,rgba(62,207,160,.42),transparent 70%);animation-duration:56s;animation-delay:-12s}
.ofm_aurora i:nth-child(3){width:42vw;height:42vw;left:22vw;bottom:-18vw;background:radial-gradient(circle,rgba(227,106,166,.34),transparent 70%);animation-duration:64s;animation-delay:-26s}
@keyframes ofmdrift{0%{transform:translate3d(0,0,0) scale(1)}50%{transform:translate3d(3vw,2vh,0) scale(1.09)}100%{transform:translate3d(-3vw,-2vh,0) scale(.96)}}
.ofm_nav{position:sticky;top:0;z-index:30;display:grid;grid-template-columns:1fr auto;align-items:center;gap:8px 12px;padding:10px 12px;border-radius:16px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l2) 82%,transparent);background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 62%,transparent);backdrop-filter:blur(20px) saturate(160%);-webkit-backdrop-filter:blur(20px) saturate(160%);box-shadow:inset 0 1px 0 rgb(255 255 255 / 7%),0 8px 26px rgb(0 0 0 / 10%)}
.ofm_navbrand{display:flex;align-items:center;gap:9px;font-weight:700;font-size:14px;letter-spacing:-.2px;white-space:nowrap}
.ofm_navmark{width:26px;height:26px;border-radius:9px;display:grid;place-items:center;flex:none;background:linear-gradient(145deg,var(--dsw-alias-state-business-primary),color-mix(in srgb,var(--dsw-alias-state-business-primary) 42%,#3ECFA0));box-shadow:0 4px 12px color-mix(in srgb,var(--dsw-alias-state-business-primary) 40%,transparent),inset 0 1px 0 rgb(255 255 255 / 22%)}
.ofm_navmark svg{width:16px;height:16px;fill:#fff}
.ofm_tabs{position:relative;grid-column:1 / -1;display:flex;flex-wrap:wrap;gap:2px;padding:3px;border-radius:13px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 80%,transparent);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 62%,transparent);box-shadow:inset 0 1px 2px rgb(0 0 0 / 4%)}
.ofm_tabglider{position:absolute;top:0;left:0;border-radius:10px;background:linear-gradient(150deg,color-mix(in srgb,var(--dsw-alias-bg-layer-3) 92%,transparent),color-mix(in srgb,var(--dsw-alias-bg-layer-2) 88%,transparent));box-shadow:0 3px 10px rgb(0 0 0 / 14%),inset 0 1px 0 rgb(255 255 255 / 9%);transition:transform .34s cubic-bezier(.22,.61,.36,1),width .34s cubic-bezier(.22,.61,.36,1),height .34s cubic-bezier(.22,.61,.36,1);pointer-events:none}
.ofm_tab{position:relative;z-index:1;font:inherit;font-size:12px;font-weight:600;padding:6px 13px;border-radius:10px;border:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;white-space:nowrap;transition:color .2s ease}
.ofm_tab[data-on="true"]{color:var(--dsw-alias-label-primary)}
.ofm_tab:hover{color:var(--dsw-alias-label-primary)}
.ofm_tab .ofm_navspacer{display:none}
.ofm_tabnum{font-variant-numeric:tabular-nums;font-weight:600;color:var(--dsw-alias-label-tertiary);margin-left:6px;font-size:11px}
/* The star belongs beside the brand: grid auto-placement would push it below
   the tabs row (they come first in the DOM) and stretch it across the row. */
.ofm_page{display:flex;flex-direction:column;gap:20px;animation:ofmpagein .4s cubic-bezier(.16,1,.3,1)}
@keyframes ofmpagein{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
/* ── 毛玻璃表面：只给大块面用 backdrop-filter，小卡片用半透明叠层，滚动更顺 */
.ofm_glass{background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 68%,transparent);backdrop-filter:blur(16px) saturate(150%);-webkit-backdrop-filter:blur(16px) saturate(150%);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l2) 78%,transparent);box-shadow:inset 0 1px 0 rgb(255 255 255 / 6%),0 12px 34px rgb(0 0 0 / 9%)}
.ofm_scrim{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;background:var(--dsw-alias-bg-mask-1, rgb(0 0 0 / 32%));backdrop-filter:var(--dsw-mask-blur, blur(8px)) saturate(140%);-webkit-backdrop-filter:var(--dsw-mask-blur, blur(8px)) saturate(140%);animation:ofm-fadein .24s ease}
.ofm_modal{width:min(520px,92vw);max-height:min(80vh,600px);border-radius:18px;border:1px solid var(--dsw-alias-border-l2);background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 95%,transparent);box-shadow:inset 0 1px 0 rgb(255 255 255 / 8%),0 28px 80px rgb(0 0 0 / 42%);display:flex;flex-direction:column;overflow:hidden;animation:ofm-popin .34s cubic-bezier(.16,1,.3,1)}
.ofm_modalhead{padding:17px 20px 11px;display:flex;align-items:center;gap:10px;font-size:15px;font-weight:720;letter-spacing:-.2px}
.ofm_modalbody{padding:4px 20px 16px;overflow:auto;font-size:12.5px;line-height:1.7;color:var(--dsw-alias-label-secondary)}
.ofm_modalbody p{margin:0 0 6px}
.ofm_modalfoot{display:flex;justify-content:flex-end;gap:8px;padding:12px 20px;border-top:1px solid var(--dsw-alias-border-l1);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 72%,transparent)}
.ofm_root .ofm_hero,.ofm_root .ofm_panel,.ofm_root .ofm_modal{background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 70%,transparent);backdrop-filter:blur(18px) saturate(155%);-webkit-backdrop-filter:blur(18px) saturate(155%);box-shadow:inset 0 1px 0 rgb(255 255 255 / 7%),0 14px 40px rgb(0 0 0 / 10%)}
/* ══ 鱼缸加大版（页头） ════════════════════════════════════════════════ */
.ofm_tankrow{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.ofm_tankside{flex:1;min-width:236px;display:flex;flex-direction:column;gap:7px;justify-content:center}
.ofm_tank.xl{width:264px;height:148px;border-radius:20px;box-shadow:inset 0 0 0 1px rgb(255 255 255 / 12%),0 16px 40px rgb(0 0 0 / 14%)}
.ofm_tank.xl .ofm_tankglass{border-radius:20px}
/* ══ 渠道接入页 ════════════════════════════════════════════════════════ */
/* 「异常汇总」表格（放在 15 个渠道卡片下方，仅在有限流时出现） */
/*
 * 渠道卡片 → 异常汇总 → 签到结果：三者间距统一 14px（用户 2026-10-28）。
 *
 * 做法是给这三块套一个 ofm_chanstack（flex + gap:14px），并把面板自身的
 * margin-top 归零。此前面板带 margin-top:14px、父级 ofm_page 又是 flex + gap:20px，
 * 两者相加变成 34px —— 比卡片之间的 14px 宽了一倍多，看起来「隔得太远」。
 */
.ofm_chanstack{display:flex;flex-direction:column;gap:14px}
.ofm_anomaly{margin-top:0;border:1px solid var(--dsw-alias-border-l2);
  border-radius:12px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}
.ofm_anomalyhead{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;
  padding:10px 14px;font:inherit;font-size:12.5px;font-weight:600;color:inherit;background:none;border:0;
  cursor:pointer;text-align:left}
.ofm_anomalytitle{display:inline-flex;align-items:center;gap:8px}
.ofm_anomalydot{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-warning-primary,#f0a441);flex:0 0 auto}
.ofm_anomalycount{font-size:11px;font-weight:700;padding:1px 7px;border-radius:999px;
  color:var(--dsw-alias-state-warning-primary,#f0a441);
  background:color-mix(in srgb,var(--dsw-alias-state-warning-primary,#f0a441) 14%,transparent)}
.ofm_anomalychev{font-size:11px;opacity:.6}
/* 表格：窄屏横向滚动，不挤压列宽（列多，硬换行会读不出来） */
.ofm_anomalyscroll{overflow-x:auto;border-top:1px solid var(--dsw-alias-border-l2)}
/*
 * 列布局照「免费模型」页的模型表：**grid + minmax(fr) + 固定 gap**，
 * 而不是 table + 百分比（用户 2026-10-27 截图对比后指出列宽分配不均）。
 *
 * 为什么不用 table：table 的列宽由内容与百分比共同决定，账号列容易被长昵称
 * 撑开、时间列被压缩，视觉上就是「中间留白很大、两边挤」。
 * grid 的 fr 比例只受声明控制，与内容长度无关，六列才会稳定均分。
 */
.ofm_anomalyheadrow,.ofm_anomalyrow{
  display:grid;
  grid-template-columns:
    minmax(104px,1.25fr) /* 渠道：「WorkBuddy 国际版」要完整 */
    minmax(80px,.68fr)   /* 账号：昵称本身就短，不值得多占 */
    minmax(72px,.5fr)    /* 异常类型：只放一个「限流」徽标 */
    minmax(184px,3.4fr)  /* 异常模型：长名（DeepSeek-V4.1-Flash · x0.25）必须完整 */
    minmax(88px,.9fr)    /* 解封时间 */
    minmax(74px,.75fr);  /* 剩余时间 */
  gap:16px;padding:9px 16px;align-items:center}
.ofm_anomalyheadrow{position:sticky;top:0;z-index:2;
  font-size:11px;font-weight:600;letter-spacing:.045em;
  color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);
  /* 表头下线略深（与参考页的 md-line 同档）：它是表头与数据的分界。 */
  border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-border-l2) 78%,transparent);
  /* 内高光：参考页表头有 inset 白线，白底上让表头有轻微隆起感。 */
  box-shadow:inset 0 1px 0 rgb(255 255 255 / 55%)}
.ofm_anomalybody .ofm_anomalyrow{
  font-size:12px;font-variant-numeric:tabular-nums;
  /*
   * 数据行之间的分隔线要**比表头线更淡**：参考页用的是两档色
   * （表头 md-line #e9e4db、行间 md-line-soft #f1ece3）。同一条线会让
   * 表头显得过重（用户 2026-10-27 对比截图后指出）。
   */
  border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-border-l2) 30%,transparent)}
.ofm_anomalybody .ofm_anomalyrow:last-child{border-bottom:0}
.ofm_anomalybody .ofm_anomalyrow:hover{background:color-mix(in srgb,var(--dsw-alias-bg-layer-3) 45%,transparent)}
/* 单元格统一单行省略：长展示名换行会把该行撑高，与相邻列错位。 */
.ofm_anomalycell{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:1.6}
.ofm_anomalycell.channel{color:var(--dsw-alias-label-secondary);font-size:11.5px}
.ofm_anomalycell.account{font-weight:580}
.ofm_anomalycell.model{font-variant-numeric:tabular-nums}
.ofm_anomalycell.allmodels{font-weight:600;color:var(--dsw-alias-state-warning-primary,#f0a441)}
.ofm_anomalycell.until,.ofm_anomalycell.remaining{font-size:11.5px}
.ofm_anomalycell.until{color:var(--dsw-alias-label-secondary)}
.ofm_anomalycell.remaining{font-weight:600}
/*
 * 窄屏收紧间隙：六列的 minmax 下限相加约 602px，加上 5×16 gap 与左右内边距
 * 需要 714px；820px 以下的容器装不下就会冒出横向滚动条（用户 2026-10-28
 * 的桌面截图是宽的，但侧边栏收起时容器会变窄）。此处把 gap 降到 12px、
 * 内边距降到 12px，同样内容只需 686px —— 常见的窄侧栏也能一屏放下。
 */
@media (max-width:860px){
  .ofm_anomalyheadrow,.ofm_anomalyrow{gap:12px;padding:9px 12px}
}
.ofm_anomalykind{display:inline-block;font-size:10.5px;font-weight:600;padding:1px 7px;border-radius:999px;white-space:nowrap;
  color:var(--dsw-alias-state-warning-primary,#f0a441);
  background:color-mix(in srgb,var(--dsw-alias-state-warning-primary,#f0a441) 14%,transparent)}
/* 风控（3012）与限流（橙色）必须**分色**（用户 2026-11-03）：限流等就行，
 * 风控再点会升级封禁 —— 红色是唯一能传达「别再碰它」的颜色。 */
.ofm_anomalykind.risk{color:var(--dsw-alias-state-error-primary);
  background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 14%,transparent)}
/* 「验证受阻」= 我们这侧缺件（没装 chromium / 验证冷却），不是账号被罚。
 * 用中性蓝而不是红：红色在这种语境下会让人以为账号要被封，从而不敢再试；
 * 而这条的正确动作恰恰是「装好浏览器再试」。 */
.ofm_anomalykind.verify{color:var(--dsw-alias-state-business-primary,#3b82f6);
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#3b82f6) 14%,transparent)}
/*
 * 签到结果表格（用户 2026-10-27）。与异常汇总共用同一套视觉语言：白底、
 * 灰框、可折叠、表头内高光 —— 它俩在页面上紧挨着，样式必须同源。
 *
 * 列布局用 grid + minmax(fr) 而不是 table + 百分比：table 的列宽会被内容
 * 撑开（账号昵称长短不一），grid 的 fr 只受声明控制。这是异常汇总那轮
 * 用户对比截图后得出的同一条教训。
 */
.ofm_checkin{margin-top:0;border:1px solid var(--dsw-alias-border-l2);
  border-radius:12px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}
.ofm_checkinhead{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;
  padding:10px 14px;font:inherit;font-size:12.5px;font-weight:600;color:inherit;background:none;border:0;
  cursor:pointer;text-align:left}
.ofm_checkintitle{display:inline-flex;align-items:center;gap:8px}
.ofm_checkindot{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-success-primary,#22a06b);flex:0 0 auto}
.ofm_checkincount{font-size:11px;font-weight:700;padding:1px 7px;border-radius:999px;
  color:var(--dsw-alias-state-success-primary,#22a06b);
  background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#22a06b) 14%,transparent)}
.ofm_checkinchev{font-size:11px;opacity:.6}
.ofm_checkinscroll{overflow-x:auto;border-top:1px solid var(--dsw-alias-border-l2)}
.ofm_checkinheadrow,.ofm_checkinrow{
  display:grid;
  grid-template-columns:
    minmax(76px,.9fr)    /* 结果分组标签 */
    minmax(100px,1.2fr)  /* 渠道 */
    minmax(130px,1.6fr)  /* 账号 */
    minmax(96px,1.1fr)   /* 领取数量 */
    minmax(120px,1.5fr); /* 说明 */
  gap:16px;padding:9px 16px;align-items:center}
.ofm_checkinheadrow{position:sticky;top:0;z-index:2;
  font-size:11px;font-weight:600;letter-spacing:.045em;
  color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);
  border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-border-l2) 78%,transparent);
  box-shadow:inset 0 1px 0 rgb(255 255 255 / 55%)}
.ofm_checkinbody .ofm_checkinrow{
  font-size:12px;font-variant-numeric:tabular-nums;
  border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-border-l2) 30%,transparent)}
.ofm_checkinbody .ofm_checkinrow:last-child{border-bottom:0}
.ofm_checkinbody .ofm_checkinrow:hover{background:color-mix(in srgb,var(--dsw-alias-bg-layer-3) 45%,transparent)}
.ofm_checkincell{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:1.6}
.ofm_checkincell.channel{color:var(--dsw-alias-label-secondary);font-size:11.5px}
.ofm_checkincell.account{font-weight:580}
.ofm_checkincell.detail{font-size:11.5px;color:var(--dsw-alias-label-secondary)}
.ofm_checkinkind{display:inline-block;font-size:10.5px;font-weight:600;padding:1px 7px;border-radius:999px;white-space:nowrap}
.ofm_checkinkind.claimed{color:var(--dsw-alias-state-success-primary,#22a06b);
  background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#22a06b) 14%,transparent)}
.ofm_checkinkind.already{color:var(--dsw-alias-label-secondary);
  background:color-mix(in srgb,var(--dsw-alias-border-l2) 55%,transparent)}
.ofm_checkinkind.failed{color:var(--dsw-alias-state-danger-primary,#d93025);
  background:color-mix(in srgb,var(--dsw-alias-state-danger-primary,#d93025) 12%,transparent)}
.ofm_checkinkind.skipped{color:var(--dsw-alias-label-secondary);opacity:.75;
  background:color-mix(in srgb,var(--dsw-alias-border-l2) 40%,transparent)}
.ofm_chanwrap{display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:14px}
.ofm_chan{position:relative;display:flex;flex-direction:column;gap:12px;padding:16px 17px 15px;border-radius:16px;border:1px solid var(--dsw-alias-border-l2);background:color-mix(in srgb,var(--dsw-alias-bg-layer-3) 78%,transparent);box-shadow:inset 0 1px 0 rgb(255 255 255 / 5%),0 1px 2px rgb(0 0 0 / 5%);overflow:hidden;transition:transform .22s cubic-bezier(.32,.72,0,1),box-shadow .24s ease,border-color .2s ease}
.ofm_chan::before{content:"";position:absolute;left:0;right:0;top:0;height:2px;background:linear-gradient(90deg,var(--chan-accent,var(--dsw-alias-state-business-primary)),transparent 78%);opacity:.95}
.ofm_chan:hover{transform:translateY(-3px);box-shadow:inset 0 1px 0 rgb(255 255 255 / 8%),0 18px 40px rgb(0 0 0 / 15%);border-color:color-mix(in srgb,var(--chan-accent,var(--dsw-alias-state-business-primary)) 55%,transparent)}
.ofm_chan.off{opacity:.62}
.ofm_chanhead{display:flex;align-items:center;gap:11px}
.ofm_chanlogo{width:38px;height:38px;border-radius:12px;display:grid;place-items:center;flex:none;font-weight:800;font-size:13px;color:#fff;letter-spacing:-.3px;background:linear-gradient(150deg,var(--chan-accent,var(--dsw-alias-state-business-primary)),color-mix(in srgb,var(--chan-accent,var(--dsw-alias-state-business-primary)) 45%,#101828));box-shadow:0 6px 16px color-mix(in srgb,var(--chan-accent,var(--dsw-alias-state-business-primary)) 34%,transparent),inset 0 1px 0 rgb(255 255 255 / 22%)}
.ofm_chan:hover .ofm_chanlogo{transform:scale(1.06) rotate(-3deg);transition:transform .35s cubic-bezier(.34,1.56,.64,1)}
.ofm_chanlogo{transition:transform .35s cubic-bezier(.34,1.56,.64,1)}
.ofm_chanid{display:flex;flex-direction:column;gap:2px;min-width:0}
.ofm_chanid b{font-size:14px;font-weight:700;letter-spacing:-.2px}
.ofm_chanid span{font-size:11px;color:var(--dsw-alias-label-tertiary)}
.ofm_chanstate{margin-left:auto;display:inline-flex;align-items:center;gap:6px;font-size:11px;color:var(--dsw-alias-label-secondary);padding:3px 10px;border-radius:999px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 90%,transparent);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 70%,transparent);white-space:nowrap}
.ofm_chanmeta{display:flex;gap:14px;flex-wrap:wrap;font-size:11.5px;color:var(--dsw-alias-label-tertiary)}
.ofm_chanmeta b{color:var(--dsw-alias-label-secondary);font-weight:650;font-variant-numeric:tabular-nums}
.ofm_chanacts{display:flex;gap:5px;flex-wrap:wrap;align-items:center}
/*
 * 渠道卡片操作按钮（用户 2026-10-27：太丑、样式不统一、太大把「账号/模型」挤走）。
 *
 * 上一版同一行混用两种类：ofm_btn（实心 + 阴影 + hover 上浮 1px）与
 * ofm_btn ghost（全透明无边框），四个按钮看起来像三套设计。
 *
 * 现在统一成一种**紧凑的次级按钮**：等内高、等圆角、只用描边区分层级，
 * 且**不做位移**动画 —— 一行四个按钮同时上浮会让整块区域抖动。
 * 比 ofm_btn 小一圈：左右内边距 14px→10px、字号 12→11.5、圆角 9→7。
 */
.ofm_actbtn{display:inline-flex;align-items:center;justify-content:center;gap:5px;
  font:inherit;font-size:11.5px;font-weight:560;line-height:1;
  /* 2026-10-30（用户：这一排太宽）：左右内边距 10→7px，行内 gap 6→5px。 */
  padding:6px 7px;border-radius:7px;white-space:nowrap;
  border:1px solid color-mix(in srgb,var(--dsw-alias-border-l2) 82%,transparent);
  background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 55%,transparent);
  color:var(--dsw-alias-label-secondary);cursor:pointer;
  transition:color .16s ease,background .16s ease,border-color .16s ease,opacity .16s ease}
.ofm_actbtn:hover:not(:disabled){color:var(--dsw-alias-label-primary);
  border-color:color-mix(in srgb,var(--chan-accent,var(--dsw-alias-state-business-primary)) 46%,var(--dsw-alias-border-l2));
  background:color-mix(in srgb,var(--chan-accent,var(--dsw-alias-state-business-primary)) 7%,transparent)}
.ofm_actbtn:active:not(:disabled){background:color-mix(in srgb,var(--chan-accent,var(--dsw-alias-state-business-primary)) 13%,transparent)}
.ofm_actbtn:disabled{opacity:.42;cursor:default}
/* 主操作（还没有账号时的「添加账号」/ 粘贴提交）：同尺寸，只提高对比度，不做成实心大块 */
.ofm_actbtn.accent{color:var(--chan-accent,var(--dsw-alias-state-business-primary));font-weight:620;
  border-color:color-mix(in srgb,var(--chan-accent,var(--dsw-alias-state-business-primary)) 52%,transparent);
  background:color-mix(in srgb,var(--chan-accent,var(--dsw-alias-state-business-primary)) 10%,transparent)}
.ofm_actbtn.accent:hover:not(:disabled){background:color-mix(in srgb,var(--chan-accent,var(--dsw-alias-state-business-primary)) 17%,transparent);
  border-color:var(--chan-accent,var(--dsw-alias-state-business-primary));color:var(--dsw-alias-label-primary)}
/* 折叠开关（账号 / 模型）：与操作按钮同行、排在行尾。
   2026-10-30 用户要求从「独立成行 + 分隔线」改为同行内联。 */
.ofm_chanfolds{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-left:auto}
.ofm_acctlist{display:flex;flex-direction:column;gap:6px}
.ofm_acct{display:flex;align-items:center;flex-wrap:wrap;gap:9px;padding:7px 10px;border-radius:11px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 82%,transparent);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 62%,transparent);font-size:12px;transition:border-color .16s ease,background .16s ease}
.ofm_acct:hover{border-color:var(--dsw-alias-border-l2);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 88%,transparent)}
.ofm_acct.pending{border-style:dashed}
.ofm_acctname{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:180px}
.ofm_acctmeta{font-size:10.5px;color:var(--dsw-alias-label-tertiary);white-space:nowrap}
/* 账号行的限流角标（2026-11-05 轮询透明度）：一眼看出「为什么一直同一号」。 */
.ofm_acctlimit{color:var(--dsw-alias-state-warn,#8a6215)}
.ofm_balanceerror{flex-basis:100%;overflow-wrap:anywhere;color:var(--dsw-alias-state-error-primary);font-size:11px}
.ofm_acctacts{margin-left:auto;display:flex;gap:5px;flex-wrap:wrap}
.ofm_modellist{display:flex;flex-direction:column;gap:4px;max-height:238px;overflow:auto;padding-right:2px}
.ofm_modelrow{display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:9px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 55%,transparent);font-size:11.5px;transition:background .15s ease}
.ofm_modelrow:hover{background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 85%,transparent)}
.ofm_modelrow.off{opacity:.5}
.ofm_modelrow .ofm_id{flex:1;min-width:0}
.ofm_tagpill{font-size:10px;font-weight:560;padding:1px 8px;border-radius:999px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 90%,transparent);color:var(--dsw-alias-label-tertiary);white-space:nowrap}
.ofm_tagpill.free{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 55%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 8%,transparent)}
.ofm_tagpill.dead{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 55%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,transparent)}
.ofm_chanfold{border-top:1px dashed color-mix(in srgb,var(--dsw-alias-border-l1) 85%,transparent);padding-top:10px;display:flex;flex-direction:column;gap:8px}
.ofm_foldtoggle{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;color:var(--dsw-alias-label-secondary);background:transparent;border:0;cursor:pointer;font-family:inherit;padding:0;transition:color .15s ease}
.ofm_foldtoggle svg{transition:transform .3s cubic-bezier(.32,.72,0,1)}
.ofm_foldtoggle:hover svg{transform:translateY(1px)}
.ofm_foldtoggle:hover{color:var(--dsw-alias-label-primary)}
.ofm_foldtoggle svg{width:10px;height:10px;fill:currentColor;transition:transform .22s ease}
.ofm_foldtoggle[data-open="true"] svg{transform:rotate(90deg)}
/* ══ 骨架屏 ════════════════════════════════════════════════════════════ */
.ofm_skel{position:relative;overflow:hidden;border-radius:12px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 60%,transparent);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 60%,transparent);min-height:96px;animation:ofmpulse 1.8s ease-in-out infinite}
.ofm_skel::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(100deg,transparent 30%,color-mix(in srgb,var(--dsw-alias-bg-layer-1) 55%,transparent) 50%,transparent 70%);transform:translateX(-100%);animation:ofm-skel-shine 1.8s ease-in-out infinite}
@keyframes ofm-skel-shine{0%{transform:translateX(-100%)}60%,100%{transform:translateX(100%)}}
.ofm_skel::after{content:"";position:absolute;inset:0;background:linear-gradient(100deg,transparent,rgb(255 255 255 / 8%) 42%,transparent 74%);animation:ofmshine 1.5s ease-in-out infinite}
@keyframes ofmshine{from{transform:translateX(-100%)}to{transform:translateX(100%)}}
@keyframes ofmpulse{0%,100%{opacity:1}50%{opacity:.55}}
/* ══ 卡片内嵌登录（autoclaw 短信，2026-10-30）══════════════ */
.ofm_embedlogin{display:flex;flex-direction:column;align-items:center;gap:10px;padding:4px 0}
.ofm_field{display:flex;flex-direction:column;gap:5px;align-self:stretch}
.ofm_fieldlabel{font-size:11.5px;color:var(--dsw-alias-label-secondary)}
.ofm_fieldrow{display:flex;gap:8px;align-items:flex-end;align-self:stretch}
.ofm_fieldrow .ofm_grow{flex:1}
/* ⚠ 输入框样式复用面板既有的 .ofm_input（1164 行起，dsw-alias-* 主题感知）——
   不要在这里再定义一份：硬编码浅色 fallback 会覆盖主题变量，
   深色模式下表现为「白底白字」（2026-10-30 用户实测）。 */
.ofm_field .ofm_input{font-size:13px;padding:8px 10px}
.ofm_embedmsg{font-size:12px;color:var(--dsw-alias-state-danger-primary,#d93025);text-align:center;align-self:stretch}

/* ══ 登录引导 ══════════════════════════════════════════════════════════ */
.ofm_loginbody{display:flex;flex-direction:column;gap:14px}
.ofm_loginstep{display:flex;gap:11px;align-items:flex-start;font-size:12.5px;line-height:1.6;color:var(--dsw-alias-label-secondary)}
.ofm_loginstep b{flex:none;width:21px;height:21px;border-radius:50%;display:grid;place-items:center;font-size:11px;font-weight:650;background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 14%,transparent);border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 35%,transparent);color:var(--dsw-alias-state-business-primary)}
.ofm_scanline{animation:ofmscan 2.2s ease-in-out infinite}
@keyframes ofmscan{0%,100%{opacity:.35}50%{opacity:.85}}
/* ══ 数据看板 KPI ══════════════════════════════════════════════════════ */
.ofm_kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}
.ofm_kpi{display:flex;flex-direction:column;gap:6px;padding:15px 17px;border-radius:16px;border:1px solid var(--dsw-alias-border-l2);background:color-mix(in srgb,var(--dsw-alias-bg-layer-3) 78%,transparent);box-shadow:inset 0 1px 0 rgb(255 255 255 / 5%),0 1px 2px rgb(0 0 0 / 5%);transition:transform .22s cubic-bezier(.32,.72,0,1),box-shadow .24s ease,border-color .2s ease}
.ofm_kpi:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,var(--dsw-alias-border-l2));box-shadow:inset 0 1px 0 rgb(255 255 255 / 8%),0 16px 36px rgb(0 0 0 / 13%)}
.ofm_kpilabel{font-size:11px;font-weight:560;letter-spacing:.4px;text-transform:uppercase;color:var(--dsw-alias-label-tertiary)}
.ofm_kpivalue{font-size:25px;font-weight:760;letter-spacing:-.7px;line-height:1.15;font-variant-numeric:tabular-nums;background:linear-gradient(120deg,var(--dsw-alias-label-primary),color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,var(--dsw-alias-label-primary)));-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent}
.ofm_kpi:hover .ofm_kpivalue{transform:translateY(-1px);transition:transform .3s cubic-bezier(.34,1.56,.64,1)}
.ofm_kpivalue{transition:transform .3s cubic-bezier(.34,1.56,.64,1);display:inline-block}
.ofm_kpisub{font-size:11px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.ofm_kpi.warn .ofm_kpivalue{-webkit-text-fill-color:var(--dsw-alias-state-warning-primary,#f0a441);background:none}
.ofm_logfailed td{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 5%,transparent)}
/* ══ 真实图标与积分展示 ════════════════════════════════════════════════ */
.ofm_navmark img,.ofm_chanlogo img{width:100%;height:100%;object-fit:cover;border-radius:inherit;display:block}
.ofm_chanlogo{padding:0;overflow:hidden}
.ofm_credittotal b{color:var(--dsw-alias-state-success-primary);font-variant-numeric:tabular-nums}
/* 余额徽标里的「今日增量」：同色系、略淡，跟在「剩余积分」后面 */
.ofm_creditdelta{font-weight:600;opacity:.75}
.ofm_creditbadge{display:inline-flex;align-items:center;gap:5px;font-size:10.5px;font-weight:600;padding:2px 9px;border-radius:999px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-warning-primary,#f0a441) 50%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-warning-primary,#f0a441) 9%,transparent);color:var(--dsw-alias-state-warning-primary,#f0a441);white-space:nowrap}
.ofm_creditbadge.strong{max-width:100%;white-space:normal;overflow-wrap:anywhere;color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 50%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 9%,transparent)}
/* 模型额度标签：绿色=还剩多少 / 红色=已用尽（用户 2026-10-27 指定）。
   ofm_quotabadge 覆盖 .strong 的 green，exhausted 再改成 danger 色；
   单行不换行，避免长模型名把徽标挤成两行。 */
.ofm_quotabadge{max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ofm_quotabadge.exhausted{color:var(--dsw-alias-state-danger-primary,#d93025);border-color:color-mix(in srgb,var(--dsw-alias-state-danger-primary,#d93025) 50%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-danger-primary,#d93025) 9%,transparent)}
/* ══ 账号池状态 ════════════════════════════════════════════════════════ */
.ofm_pooltop{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.ofm_poolbadge{display:inline-flex;align-items:center;gap:8px;padding:6px 14px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 72%,transparent);box-shadow:inset 0 1px 0 rgb(255 255 255 / 4%);font-size:12.5px;font-weight:650;white-space:nowrap}
.ofm_pooldot{width:8px;height:8px;border-radius:50%;flex:none;background:var(--dsw-alias-label-tertiary)}
.ofm_poolbadge.ok{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 40%,transparent)}
.ofm_poolbadge.ok .ofm_pooldot{background:var(--dsw-alias-state-success-primary);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-success-primary) 18%,transparent)}
.ofm_poolbadge.busy{color:var(--dsw-alias-state-warning-primary,#f0a441);border-color:color-mix(in srgb,var(--dsw-alias-state-warning-primary,#f0a441) 40%,transparent)}
.ofm_poolbadge.busy .ofm_pooldot{background:var(--dsw-alias-state-warning-primary,#f0a441);animation:ofmpulse 1.4s ease-in-out infinite}
.ofm_poolbadge.over{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 40%,transparent)}
.ofm_poolbadge.over .ofm_pooldot{background:var(--dsw-alias-state-error-primary);animation:ofmpulse .8s ease-in-out infinite}
.ofm_poolstats{display:flex;gap:22px;flex-wrap:wrap}
.ofm_poolstats .ofm_stat b{font-size:17px}
.ofm_poolstats .ofm_stat.hot b{color:var(--dsw-alias-state-error-primary)}
.ofm_poolmeta{display:flex;gap:8px 18px;align-items:baseline;flex-wrap:wrap;justify-content:space-between}
@media (max-width:760px){.ofm_tank.xl{width:100%;max-width:340px}.ofm_tab{flex:1 1 auto;text-align:center}}
/* ══ 动效降级：用户系统开启"减少动态效果"时全部收敛 ═══════════════════ */
/* —— 交互锚点增强：激活态 / 状态色 / 加载态（additive，不改既有规则） —— */
/* tab：激活项在滑块底衬之上再补一道品牌下划线，选中更明确 */
.ofm_tab[aria-selected="true"]{color:var(--dsw-alias-label-primary)}
.ofm_tab[aria-selected="true"]::after{content:"";position:absolute;left:12px;right:12px;bottom:3px;height:2px;border-radius:2px;background:var(--dsw-alias-state-business-primary);opacity:.85;transition:opacity .18s cubic-bezier(.32,.72,0,1)}
/* 渠道卡：随接入状态着色顶部 hairline 与外发光（已接入=品牌色、关闭=灰、待接入=琥珀弱化） */
.ofm_chan[data-state="on"]::before{background:linear-gradient(90deg,var(--chan-accent,var(--dsw-alias-state-business-primary)),color-mix(in srgb,var(--chan-accent,var(--dsw-alias-state-business-primary)) 30%,transparent));opacity:1}
.ofm_chan[data-state="on"]{border-color:color-mix(in srgb,var(--chan-accent,var(--dsw-alias-state-business-primary)) 34%,var(--dsw-alias-border-l2))}
.ofm_chan[data-state="idle"]::before{background:linear-gradient(90deg,var(--dsw-alias-state-warning-primary,#f0a441),transparent);opacity:.6}
.ofm_chan[data-state="off"]::before{background:linear-gradient(90deg,var(--dsw-alias-label-tertiary),transparent);opacity:.5}
/* 按钮：异步进行中显示内联 spinner（aria-busy 锚点，文字仍保留占位避免布局跳动） */
.ofm_btn[aria-busy="true"]{position:relative;color:transparent !important;pointer-events:none}
.ofm_btn[aria-busy="true"]::after{content:"";position:absolute;left:50%;top:50%;width:13px;height:13px;margin:-6.5px 0 0 -6.5px;border-radius:50%;border:2px solid color-mix(in srgb,currentColor 30%,var(--dsw-alias-label-secondary));border-top-color:var(--dsw-alias-label-primary);animation:ofm-btn-spin .7s linear infinite}
@keyframes ofm-btn-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.ofm_root *,.ofm_root *::before,.ofm_root *::after{animation-duration:.01ms !important;animation-iteration-count:1 !important;transition-duration:.01ms !important}}
/* ═══ 精密仪器精修层（世界观：原厂仪器手感）：颜色听宿主，质感在阻尼。曲线 --ease-instrument 冲得快落得稳，--ease-settle 极轻过冲。退场比进场快。 ═══ */
.ofm_glass{transition:border-color .22s var(--ease-instrument),box-shadow .26s var(--ease-instrument),transform .22s var(--ease-instrument),background .22s var(--ease-instrument)}
.ofm_glass:hover{border-color:color-mix(in srgb,var(--dsw-alias-border-l2) 92%,var(--dsw-alias-state-business-primary));box-shadow:0 1px 2px rgb(0 0 0 / 5%),0 10px 28px -14px color-mix(in srgb,var(--dsw-alias-state-business-primary) 18%,transparent)}
.ofm_kpi{transition:border-color .22s var(--ease-instrument),transform .22s var(--ease-instrument),box-shadow .26s var(--ease-instrument)}
.ofm_kpi:hover{transform:translateY(-1px)}
.ofm_kpivalue{transition:transform .3s var(--ease-settle),color .2s var(--ease-instrument);display:inline-block}
.ofm_kpi:hover .ofm_kpivalue{transform:translateY(-1px) scale(1.015);color:var(--dsw-alias-label-primary)}
.ofm_table tbody tr{transition:background .14s var(--ease-instrument)}
.ofm_seg button,.ofm_chip{transition:background .2s var(--ease-instrument),color .2s var(--ease-instrument),border-color .2s var(--ease-instrument),box-shadow .22s var(--ease-settle)}
.ofm_minibtn{transition:transform .14s var(--ease-instrument),border-color .18s var(--ease-instrument),color .18s var(--ease-instrument),background .18s var(--ease-instrument)}
.ofm_minibtn:active:not(:disabled){transform:scale(.98);transition-duration:.09s}
.ofm_root input,.ofm_root select,.ofm_root textarea{transition:border-color .18s var(--ease-instrument),box-shadow .2s var(--ease-instrument),background .18s var(--ease-instrument)}
@media (prefers-reduced-motion:reduce){.ofm_glass,.ofm_kpi,.ofm_kpivalue,.ofm_minibtn{transition:none!important}.ofm_kpi:hover,.ofm_kpi:hover .ofm_kpivalue{transform:none}}

/* ==== V5 INSTRUMENT START ==== */
/* 精密仪器·样板间覆盖层：1px细边+内高光，无外投影；颜色全部听宿主 var(--dsw-alias-*)。
   夜(暗)高光更刃、纹理更显；昼(亮)高光收敛、纹理近乎哑。reduced-motion 去位移留状态。 */

/* ── ① 面板卡片 .ofm_panel / .ofm_card ─────────────────────────── */
/* 双基底：拉丝细纹(repeating-linear-gradient)垫底，实体色覆盖在上，从边缘隐约透出拉丝感 */
.ofm_root .ofm_panel{
  background:
    repeating-linear-gradient(115deg, rgb(255 255 255 / 4.5%) 0 1px, transparent 1px 2.5px) padding-box,
    color-mix(in srgb, var(--dsw-alias-bg-layer-2) 86%, transparent) !important;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 7%), inset 0 -14px 28px -18px rgb(0 0 0 / 16%) !important;
  transition: border-color .22s var(--ease-instrument), box-shadow .26s var(--ease-instrument), transform .22s var(--ease-instrument) !important;
}
.ofm_root .ofm_card{
  background:
    repeating-linear-gradient(115deg, rgb(255 255 255 / 4.5%) 0 1px, transparent 1px 2.5px) padding-box,
    color-mix(in srgb, var(--dsw-alias-bg-layer-3) 84%, transparent) !important;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 8%), inset 0 -12px 24px -16px rgb(0 0 0 / 14%) !important;
  transition: transform .22s var(--ease-instrument), box-shadow .26s var(--ease-instrument), border-color .2s var(--ease-instrument) !important;
}
/* hover：kinetic tension —— 位移压浅(-1px)，去掉外投影，靠边色提亮+高光增强传递"浮起" */
.ofm_root .ofm_card:hover{
  transform: translateY(-1px) !important;
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 58%, var(--dsw-alias-border-l2)) !important;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 11%), inset 0 -12px 24px -16px rgb(0 0 0 / 10%) !important;
}

/* ── ② 按钮 .ofm_btn ─────────────────────────── */
/* kinetic tension：外壳 active 陷落(scale .985)，内部 ::after 扫光条反向滑过形成"外陷内顶" */
.ofm_root .ofm_btn{
  position: relative !important;
  overflow: hidden !important;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 7%) !important;
  transition: transform .16s var(--ease-settle), border-color .2s var(--ease-instrument), background .2s var(--ease-instrument), box-shadow .2s var(--ease-instrument), opacity .16s var(--ease-instrument) !important;
}
.ofm_root .ofm_btn::after{
  content: "" !important;
  position: absolute !important;
  top: 0 !important; bottom: 0 !important;
  left: -60% !important; width: 42% !important;
  background: linear-gradient(100deg, transparent, rgb(255 255 255 / 14%), transparent) !important;
  transform: skewX(-18deg) !important;
  transition: left .5s var(--ease-instrument) !important;
  pointer-events: none !important;
}
/* hover：扫光滑过（exit slower than press）；去掉原外投影，仅留顶部高光 */
.ofm_root .ofm_btn:hover:not(:disabled){
  transform: translateY(-1px) !important;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 10%) !important;
}
.ofm_root .ofm_btn:hover:not(:disabled)::after{
  left: 118% !important;
}
/* active：快速陷落(.09s) + 内阴影加深=物理按压；松开靠 --ease-settle 回弹 */
.ofm_root .ofm_btn:active:not(:disabled){
  transform: scale(.985) !important;
  transition-duration: .09s !important;
  box-shadow: inset 0 2px 5px rgb(0 0 0 / 14%), inset 0 1px 0 rgb(255 255 255 / 3%) !important;
}
/* primary 按钮保留主色渐变，仅把外投影换成更克制的内高光+轻凹槽 */
.ofm_root .ofm_btn.primary{
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 22%), inset 0 -10px 18px -12px rgb(0 0 0 / 24%) !important;
}
.ofm_root .ofm_btn.primary:hover:not(:disabled){
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 26%), inset 0 -10px 18px -12px rgb(0 0 0 / 18%) !important;
}

/* ── ③ 表格行 hover .ofm_table tbody tr ─────────────────────────── */
/* 行首 2px 主色竖条用 transform:scaleY 展开(不触发布局)；exit(.12s) 比 entrance(.16s) 快 */
.ofm_root .ofm_table tbody tr{
  transition: background .16s var(--ease-instrument) !important;
}
.ofm_root .ofm_table tbody tr td:first-child{
  position: relative !important;
}
.ofm_root .ofm_table tbody tr td:first-child::before{
  content: "" !important;
  position: absolute !important;
  left: 0 !important; top: 6px !important; bottom: 6px !important;
  width: 2px !important; border-radius: 2px !important;
  background: var(--dsw-alias-state-business-primary) !important;
  transform: scaleY(0) !important;
  transform-origin: center !important;
  opacity: 0 !important;
  transition: transform .16s var(--ease-instrument), opacity .12s var(--ease-instrument) !important;
  pointer-events: none !important;
}
.ofm_root .ofm_table tbody tr:hover td:first-child::before{
  transform: scaleY(1) !important;
  opacity: 1 !important;
}
/* 数字列表针走格感：tabular-nums + pl5-tick 机械顿挫(steps) */
.ofm_root .ofm_table td{
  font-variant-numeric: tabular-nums !important;
}
/* 表针走格：离散百分比快照模拟 steps 顿挫——同值连帧=停格，瞬间跳格=机械感；@keyframes 里用不了 steps() 函数，用帧堆出来 */
@keyframes pl5-tick{
  0%,24%{ transform: translateY(0); }
  25%,54%{ transform: translateY(-1.5px); }
  55%,79%{ transform: translateY(-.75px); }
  80%,100%{ transform: translateY(0); }
}

/* ── 昼(not-dark)收敛：整块为 ① 块与批改② 的逐字重复（2026-11-06 审计程序化
   级联验证 background/shadow 有效值均由后份决定），删除语义等价。 ── */
/* ── reduced-motion 降级：去位移/回弹/扫光/顿挫，保留颜色与不透明度反馈 ── */
@media (prefers-reduced-motion: reduce){
  /* 统一过渡降级：所有交互件只留颜色/不透明度反馈，去位移 */
  .ofm_root .ofm_card,
  .ofm_root .ofm_panel,
  .ofm_root .ofm_btn,
  .ofm_root .ofm_table tbody tr,
  .ofm_root .ofm_table tbody tr td:first-child::before,
  .ofm_root .ofm_switch i,
  .ofm_root .ofm_switch i::after,
  .ofm_root .ofm_seg button,
  .ofm_root .ofm_stat,
  .ofm_root .ofm_input,
  .ofm_root .ofm_chanlogo{
    transition: border-color .12s ease, background .12s ease, box-shadow .12s ease, opacity .12s ease, color .12s ease !important;
  }
  /* 去位移/回弹/陷落 */
  .ofm_root .ofm_card:hover,
  .ofm_root .ofm_btn:hover:not(:disabled),
  .ofm_root .ofm_btn:active:not(:disabled),
  .ofm_root .ofm_stat:hover,
  .ofm_root .ofm_seg button:active:not([aria-pressed="true"]),
  .ofm_root .ofm_chan:hover .ofm_chanlogo{
    transform: none !important;
  }
  /* 开关捏扁还原 */
  .ofm_root .ofm_switch:active i::after{
    width: 14px !important;
  }
  /* 扫光条砍掉 */
  .ofm_root .ofm_btn::after{
    content: none !important;
  }
  /* 呼吸灯停跳，但保留颜色状态 */
  .ofm_root .ofm_dot.ok{
    animation: none !important;
    opacity: 1 !important;
  }
  /* 表针走格动画停走，但保留数字本身 */
  .ofm_root .ofm_kpi:hover .ofm_kpivalue,
  .ofm_root .ofm_stat:hover b{
    animation: none !important;
  }
}

/* ── ④ 输入框 .ofm_input：仪器凹槽手感 ─────────────────────────── */
/* 常态凹槽(inset 顶高光+底内阴影)；focus 时凹槽不动，只换边色+外发光，像仪器被点亮 */
.ofm_root .ofm_input{
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 6%), inset 0 2px 6px -2px rgb(0 0 0 / 10%) !important;
  transition: border-color .18s var(--ease-instrument), box-shadow .2s var(--ease-instrument), background .18s var(--ease-instrument) !important;
}
.ofm_root .ofm_input:hover{
  border-color: color-mix(in srgb, var(--dsw-alias-border-l2) 55%, var(--dsw-alias-state-business-primary)) !important;
}
.ofm_root .ofm_input:focus{
  border-color: var(--dsw-alias-state-business-primary) !important;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 6%), inset 0 2px 6px -2px rgb(0 0 0 / 8%), 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-business-primary) 16%, transparent) !important;
}

/* ── ⑤ 开关 .ofm_switch：spring 滑块阻尼 ─────────────────────────── */
/* 滑块用 --ease-settle 带回弹；按下时滑块变宽=被"捏扁"，松开回弹归位 */
.ofm_root .ofm_switch i{
  box-shadow: inset 0 1px 3px rgb(0 0 0 / 10%), inset 0 -1px 0 rgb(255 255 255 / 4%) !important;
  transition: background .22s var(--ease-instrument), border-color .22s var(--ease-instrument), box-shadow .22s var(--ease-instrument) !important;
}
.ofm_root .ofm_switch i::after{
  background: var(--dsw-alias-label-primary) !important;
  box-shadow: 0 1px 3px rgb(0 0 0 / 28%), inset 0 1px 0 rgb(255 255 255 / 20%) !important;
  transition: transform .28s var(--ease-settle), background .2s var(--ease-instrument), width .14s var(--ease-instrument) !important;
}
.ofm_root .ofm_switch[aria-checked="true"] i{
  box-shadow: inset 0 1px 3px rgb(0 0 0 / 14%), inset 0 -1px 0 rgb(255 255 255 / 8%) !important;
}
.ofm_root .ofm_switch[aria-checked="true"] i::after{
  background: var(--dsw-alias-label-on-accent, #fff) !important;
}
.ofm_root .ofm_switch:active i::after{
  width: 17px !important;
}

/* ── ⑥ 徽章/药丸/标签 .ofm_badge/.ofm_pill/.ofm_tag/.ofm_chantag/.ofm_chip ── */
/* 统一加顶部发丝高光；状态色只用 color-mix 调透明度，不换色相 */
.ofm_root .ofm_pill,
.ofm_root .ofm_tag,
.ofm_root .ofm_chip,
.ofm_root .ofm_chantag{
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 5%) !important;
  transition: border-color .2s var(--ease-instrument), color .2s var(--ease-instrument), background .2s var(--ease-instrument), transform .18s var(--ease-settle) !important;
}
.ofm_root .ofm_badge{
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 6%) !important;
  transition: border-color .2s var(--ease-instrument), color .2s var(--ease-instrument), background .2s var(--ease-instrument) !important;
}
/* 状态点呼吸灯保留，但改成 pl5- 前缀、机械顿挫更明显的两拍节奏 */
@keyframes pl5-dot-breathe{
  0%,100%{ opacity:1; }
  50%{ opacity:.45; }
}
.ofm_root .ofm_dot.ok{
  animation: pl5-dot-breathe 2.4s cubic-bezier(.4,0,.6,1) infinite !important;
}
/* 分段控件选中块：加顶部高光，按下时微微陷落 */
.ofm_root .ofm_seg button[aria-pressed="true"]{
  box-shadow: 0 1px 3px rgb(0 0 0 / 10%), inset 0 1px 0 rgb(255 255 255 / 8%) !important;
  transition: color .18s var(--ease-instrument), background .18s var(--ease-instrument), box-shadow .2s var(--ease-settle) !important;
}
.ofm_root .ofm_seg button:active:not([aria-pressed="true"]){
  transform: scale(.97) !important;
}

/* ── ⑦ 原生件接管：滚动条 / selection / caret / 聚焦环 ─────────────── */
/* 滚动条：仪器滑轨——thumb 加顶部高光与底部凹槽，hover 时轻微增亮 */
.ofm_root ::-webkit-scrollbar-thumb{
  background: color-mix(in srgb, var(--dsw-alias-label-tertiary) 30%, transparent) !important;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 8%), inset 0 -1px 0 rgb(0 0 0 / 10%) !important;
  transition: background .2s var(--ease-instrument) !important;
}
.ofm_root ::-webkit-scrollbar-thumb:hover{
  background: color-mix(in srgb, var(--dsw-alias-label-tertiary) 48%, transparent) !important;
}
/* 文本选择：主色薄涂，昼模式再淡一点避免刺眼 */
.ofm_root ::selection{
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 20%, transparent) !important;
}
/* 光标：跟随主色 */
.ofm_root input, .ofm_root textarea{
  caret-color: var(--dsw-alias-state-business-primary) !important;
}
/* 聚焦环：仪器刻度环——细环+外晕，用 --ease-instrument 淡入 */
.ofm_root :focus-visible{
  outline: 2px solid color-mix(in srgb, var(--dsw-alias-state-business-primary) 72%, transparent) !important;
  outline-offset: 2px !important;
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--dsw-alias-state-business-primary) 10%, transparent) !important;
  transition: box-shadow .18s var(--ease-instrument), outline-color .18s var(--ease-instrument) !important;
}

/* ── ⑧【师傅批改①】拉丝纹理增强：已与 ① 块基底逐字一致（2026-11-06 审计
   程序化验证 panel/card 两份 background 逐字相同、级联下后份本就赢得空——
   整块删除，语义等价）。────────────────────────────────────────────── */

/* ── ①-not-dark 昼模式基底（panel layer-2 90% / card layer-3 88%）──
   2026-11-06 审计压平时误判重复删除，程序化级联对比发现 card 88% 的有效
   来源在此处，恢复一份（与原值逐字一致）。 */
@media not (prefers-color-scheme: dark){
  .ofm_root .ofm_panel{
    background:
      repeating-linear-gradient(115deg, rgb(255 255 255 / 4%) 0 1px, transparent 1px 2.5px) padding-box,
      color-mix(in srgb, var(--dsw-alias-bg-layer-2) 90%, transparent) !important;
  }
  .ofm_root .ofm_card{
    background:
      repeating-linear-gradient(115deg, rgb(255 255 255 / 4%) 0 1px, transparent 1px 2.5px) padding-box,
      color-mix(in srgb, var(--dsw-alias-bg-layer-3) 88%, transparent) !important;
  }
}

/* ── ⑧【师傅批改②】昼模式高光压暗：45-62% → 30-38%，更克制 ─────────── */
@media not (prefers-color-scheme: dark){
  .ofm_root .ofm_panel{
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 34%), inset 0 -14px 28px -18px rgb(0 0 0 / 6%) !important;
  }
  .ofm_root .ofm_card{
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 38%), inset 0 -12px 24px -16px rgb(0 0 0 / 5%) !important;
  }
  .ofm_root .ofm_card:hover{
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 42%), inset 0 -12px 24px -16px rgb(0 0 0 / 4%) !important;
  }
  .ofm_root .ofm_btn{
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 36%) !important;
  }
  .ofm_root .ofm_btn:hover:not(:disabled){
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 44%) !important;
  }
  .ofm_root .ofm_pill,
  .ofm_root .ofm_tag,
  .ofm_root .ofm_chip,
  .ofm_root .ofm_chantag,
  .ofm_root .ofm_badge{
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 30%) !important;
  }
  .ofm_root .ofm_input{
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 34%), inset 0 2px 6px -2px rgb(0 0 0 / 6%) !important;
  }
}

/* ── ⑧【师傅批改③】表格竖条语言统一：所有表格行 hover 都带主色竖条 ── */
/* 仅给数据表 .ofm_table 统一竖条。
   同时把 .ofm_stat 等"类表格"卡片也纳入 hover 微提亮，保持语言一致 */
.ofm_root .ofm_stat{
  transition: border-color .2s var(--ease-instrument), box-shadow .22s var(--ease-instrument), transform .2s var(--ease-settle) !important;
}
.ofm_root .ofm_stat:hover{
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 38%, var(--dsw-alias-border-l1)) !important;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 7%) !important;
  transform: translateY(-1px) !important;
}

/* ── ⑩【返工·收编租界】导航标/渠道标 全部听宿主变量 ───────────────────── */
/* L1181 .ofm_navmark 混 #3ECFA0 —— 统一改混 label-primary，零品牌色 */
/* 导航标：去掉 #3ECFA0 混色，改混 label-primary；外投影换成内高光+轻凹槽 */
.ofm_root .ofm_navmark{
  background: linear-gradient(145deg, var(--dsw-alias-state-business-primary), color-mix(in srgb, var(--dsw-alias-state-business-primary) 58%, var(--dsw-alias-label-primary))) !important;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 26%), inset 0 -6px 12px -8px rgb(0 0 0 / 20%) !important;
}
.ofm_root .ofm_navmark svg{
  fill: var(--dsw-alias-label-on-accent, #fff) !important;
}
/* 渠道标：--chan-accent 兜底本来就是宿主变量，收编写死的 #fff / #101828，外投影换内高光 */
.ofm_root .ofm_chanlogo{
  color: var(--dsw-alias-label-on-accent, #fff) !important;
  background: linear-gradient(150deg, var(--chan-accent, var(--dsw-alias-state-business-primary)), color-mix(in srgb, var(--chan-accent, var(--dsw-alias-state-business-primary)) 52%, var(--dsw-alias-bg-layer-3))) !important;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 24%), inset 0 -8px 14px -10px rgb(0 0 0 / 22%) !important;
  transition: transform .3s var(--ease-settle) !important;
}
.ofm_root .ofm_chan:hover .ofm_chanlogo{
  transform: scale(1.05) rotate(-2deg) !important;
}

/* ── ⑩【返工·收编 SEASON 落地件】色板/选中 chip/渠道卡顶条 ─────────────── */
/* SEASON 数组在 JS(L1663) 里、靠内联 style 注入，CSS 改不了值；
   收编它落地的元素，让质感听宿主：色板加高光、chip 选中不再花、渠道卡顶条收敛 */
.ofm_root .ofm_swatch{
  border-radius: 3px !important;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 30%), inset 0 -1px 0 rgb(0 0 0 / 16%) !important;
}
/* chip 选中态：JS 注入彩色背景，这里压回宿主语言——主色薄涂+主色边，去掉杂色 */
.ofm_root .ofm_chip[aria-pressed="true"]{
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 14%, transparent) !important;
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 55%, transparent) !important;
  color: var(--dsw-alias-state-business-primary) !important;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 8%) !important;
}
/* 渠道卡顶条(::before 用 --chan-accent)：收敛高度与发光，听宿主凹槽语言 */
.ofm_root .ofm_chan::before{
  height: 2px !important;
  box-shadow: 0 1px 0 rgb(255 255 255 / 6%) !important;
}
.ofm_root .ofm_chan[data-state="on"]{
  border-color: color-mix(in srgb, var(--chan-accent, var(--dsw-alias-state-business-primary)) 30%, var(--dsw-alias-border-l2)) !important;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 7%) !important;
}

/* ── ⑩【返工·接上 pl5-tick】KPI/统计数字获得表针走格感 ─────────────── */
/* 挂到 KPI 大数字与统计卡数字：hover 时数字以机械顿挫走一格，模拟仪表指针跳动 */
.ofm_root .ofm_kpivalue,
.ofm_root .ofm_stat b{
  display: inline-block !important;
}
.ofm_root .ofm_kpi:hover .ofm_kpivalue,
.ofm_root .ofm_stat:hover b{
  animation: pl5-tick .34s var(--ease-instrument) 1 !important;
}
/* ==== V5 INSTRUMENT END ==== */
/* ── 聚合渠道 / 省 Token / 路由：新页面的表面 ─────────────────────────────
   动效一律走 150–250ms 的短过渡，不弹跳；reduced-motion 下由文件末尾的
   媒体查询整体关掉。ofm_rise 用 backwards 而不是 both：动画结束后元素回到
   样式表里的 transform，卡片的 hover 抬升才不会被动画的终态钉死。 */
.ofm_rise{animation:ofmrisein .22s cubic-bezier(.22,.61,.36,1) backwards}
@keyframes ofmrisein{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.ofm_duo{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(272px,100%),1fr));gap:12px;align-items:start}
.ofm_duo>*{min-width:0}
.ofm_picklist{display:block;max-height:330px;overflow:auto;padding:2px}
.ofm_pickrow{display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:8px;text-align:left;font:inherit;padding:6px 9px;border-radius:9px;border:1px solid var(--dsw-alias-border-l1);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 62%,transparent);color:var(--dsw-alias-label-primary);cursor:pointer;transition:border-color .16s ease,background .16s ease,transform .16s ease}
.ofm_pickrow:hover:not(:disabled){border-color:var(--dsw-alias-state-business-primary);transform:translateY(-1px)}
.ofm_pickrow[aria-pressed="true"]{border-color:var(--dsw-alias-state-business-primary);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,transparent)}
.ofm_pickrow:disabled{opacity:.55;cursor:default}
.ofm_pickgroup{display:block;margin-bottom:4px}
.ofm_pickgrouphead{display:flex;align-items:center;gap:6px;width:100%;font:inherit;text-align:left;padding:5px 7px;border-radius:8px;border:1px solid transparent;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 45%,transparent);color:var(--dsw-alias-label-secondary);cursor:pointer}
.ofm_pickgrouphead:hover{border-color:var(--dsw-alias-border-l1);color:var(--dsw-alias-label-primary)}
.ofm_pickcaret{flex:none;font-size:10px;width:10px;color:var(--dsw-alias-label-tertiary)}
.ofm_pickgrouptitle{flex:1;min-width:0;font-size:11px;letter-spacing:.05em;text-transform:uppercase;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* ══ 看板折叠卡网格（FoldCard）══════════════════════════════════════════ */
.ofm_foldgrid{display:flex;flex-direction:column;gap:8px}
.ofm_foldcard{padding:8px 10px;gap:6px}
/* 卡内的图表面板不再另起一张卡（用户 2026-11-03 第 3 项）：折叠卡本身就是
   卡片，里面再套一层带边框和内光的 Panel 就成了「卡中卡」，两层圆角两层
   边线。展开后只要内容贴着卡的内边距即可。 */
.ofm_foldcard>.ofm_panel{padding:0!important;border:0!important;border-radius:0!important;background:none!important;box-shadow:none!important}
.ofm_foldhead{display:flex;align-items:center;gap:6px;width:100%;font:inherit;font-size:11.5px;text-align:left;padding:0;border:0;background:none;color:var(--dsw-alias-label-secondary);cursor:pointer;min-width:0}
.ofm_foldhead:hover .ofm_foldtitle{color:var(--dsw-alias-state-business-primary)}
.ofm_foldtitle{font-weight:640;font-size:11.5px;white-space:nowrap}
.ofm_foldhint{font-size:10.5px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-left:auto;text-align:right}
.ofm_pickquota{flex:none;font-size:10.5px;font-weight:600;padding:1px 7px;border-radius:999px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-success-primary) 42%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 9%,transparent);color:var(--dsw-alias-state-success-primary);white-space:nowrap;font-variant-numeric:tabular-nums}
.ofm_pickquota.low{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 48%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent);color:var(--dsw-alias-state-error-primary)}
.ofm_pickgroupbadge{flex:none;font-size:10px;min-width:16px;text-align:center;padding:0 5px;border-radius:8px;background:var(--dsw-alias-state-business-primary);color:#fff}
.ofm_pickgroupbody{display:grid;grid-template-columns:repeat(auto-fill,minmax(214px,1fr));gap:6px;padding:6px 0 2px 4px}
.ofm_pickhead{display:flex;align-items:center;gap:6px;min-width:0;flex:1}
.ofm_pickhead b{font-size:12px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0}
.ofm_pickcheck{flex:none;font-size:11px;font-weight:700;color:var(--dsw-alias-state-business-primary)}
.ofm_meter{height:9px;border-radius:99px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);overflow:hidden}
.ofm_meter i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,color-mix(in srgb,var(--dsw-alias-state-business-primary) 62%,transparent),var(--dsw-alias-state-business-primary));transition:width .55s cubic-bezier(.22,.61,.36,1)}
.ofm_member{display:flex;align-items:center;gap:8px;padding:6px 9px;border-radius:10px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 82%,transparent);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 58%,transparent);font-size:11.5px;transition:border-color .16s ease,background .16s ease;cursor:grab}
.ofm_member:active{cursor:grabbing}
.ofm_member.dragover{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 62%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 8%,transparent)}
.ofm_member .ofm_id{flex:1;min-width:0}
.ofm_snippet{margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;line-height:1.6;padding:9px 11px;border-radius:10px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);white-space:pre;overflow:auto;max-height:230px}
@media (max-width:600px){.ofm_duo{grid-template-columns:1fr}.ofm_pickgroupbody{grid-template-columns:1fr}.ofm_member{flex-wrap:wrap}}
@media (prefers-reduced-motion:reduce){.ofm_rise,.ofm_page{animation:none}.ofm_pickrow,.ofm_member,.ofm_meter i,.ofm_card,.ofm_kpi,.ofm_chan{transition:none}.ofm_root .ofm_card:hover,.ofm_pickrow:hover:not(:disabled){transform:none}}

/* ── 推荐项目页：两张「去点 Star」的卡片 ─────────────────────────────────
   这一页只有一件事要促成——点开仓库、点下 Star。所以卡片比常规模型卡大一档，
   入场逐张错峰（--i 由调用方给），悬停抬升；主 CTA 是渐变星按钮，带一圈呼吸
   光环与悬停扫光；数字用 count-up 落地。全部只动 transform/opacity/颜色。
   动效降级：文件末尾的 reduced-motion 块统一关掉位移与动画。 */
`

    // ── helpers ───────────────────────────────────────────────────────────────
    // 用页面 base 解析，而不是 origin-absolute 的「/api/...」：DSH 挂在反向代理
    // 子路径下（https://<host>/<prefix>/）时，前导斜杠会把 <prefix> 丢掉，请求
    // 直接打到站点根被前置网关 404，设置面板报「无法连接插件后端」（#54）。
    // 相对路径随页面 base 走，根路径部署下与原值完全一致。解析不了（无 document
    // 的宿主、非常规 base）就退回根路径原值——行为不比修复前差。
    const API = (() => {
      try { return new URL('api/our-free-model', document.baseURI).pathname } catch { return '/api/our-free-model' }
    })()
    const SEASON = ['#4C8DFF', '#3ECFA0', '#F2A65A', '#E36AA6', '#8B7BF0', '#39B8C4', '#D9743E', '#7BB24A']

    /* ── RPC 超时口径表（2026-11-06 审计：收敛散落各处的 magic number）──
     * api() 兜底 8s；慢路由按语义放宽，取值依据：
     * - quick   8s   默认兜底（路由未注册/挂起的探测窗口）
     * - probe   30s  轻量状态读（autoCheckin / anomalies / gateway.getEnabled）
     * - write   60s  写配置/目录刷新/台账批量（可能触发后端串行队列）
     * - heavy   90s  逐账号网络操作（balances / account.refresh / account.test / badge）
     * - bench  180s  一键领取（逐账号顺序签到，单账号可能带 captcha）
     * - long   600s  特例：/bench 真实生成、/update/apply 整包下载（见 api 注释） */
    const RPC_TIMEOUT = { quick: 8_000, probe: 30_000, write: 60_000, heavy: 90_000, bench: 180_000, long: 600_000 }
    async function api(path, options) {
      // 8 秒超时兜底：后端路由未注册/挂起时 fetch 不再永久挂起——此前全部 api 调用
      // （onboarding /announcement、设置页 /announcements /update/status、面板 /summary /stats
      // /forward/key 等）无任何超时，一个不响应端点即可阻塞 settings.onboarding 协调流程
      // 并长期占用同源连接池。超时按 AbortError 抛给调用方，走各自 .catch 降级路径。
      // 慢路由按需放宽（options.timeout，毫秒）：/bench 要等一整段真实生成（本车道
      // 首帧动辄数十秒），/update/apply 要下载+校验+安装整包，/refresh /reprobe 要
      // 跑完一整轮探测——8 秒兜底套在它们身上只会“前端报失败、后端继续烧”，
      // 测速按钮因此几乎必失败而配额照付。
      const { timeout = 8000, ...fetchOptions } = options ?? {}
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), timeout)
      try {
        const response = await fetch(`${API}${path}`, { ...fetchOptions, redirect: 'error', signal: ctrl.signal })
        const text = await response.text()
        let payload
        try { payload = text === '' ? {} : JSON.parse(text) } catch { payload = { error: text.slice(0, 200) } }
        if (!response.ok) throw new Error(payload?.error ?? `HTTP ${response.status}`)
        return payload
      } finally {
        clearTimeout(timer)
      }
    }

    const post = (path, body, timeout) => api(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      ...body === undefined ? {} : { body: JSON.stringify(body) },
      ...timeout === undefined ? {} : { timeout },
    })

    /* useAsync：usePanel 的薄包装（2026-11-06 审计 #27 合一）。差异仅两点：
     * ① reload 软刷新（保旧数据不闪骨架）——5 个调用点全是「操作后刷新/重试」场景，
     *    首态仍是 loading（首载骨架不变）；② 不暴露 patch（调用方未用）。
     * error 语义：失败且无数据 → error（调用方的 retry 按钮/降级路径不变）。 */
    function useAsync(loader, deps) {
      const panel = usePanel(loader, deps)
      return { status: panel.status, data: panel.data, error: panel.error, reload: panel.reload }
    }

    function kilo(value) {
      const n = Math.round(Number(value) || 0)
      if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`
      if (n >= 1000) return `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}K`
      return String(n)
    }

    function ago(ts, locale) {
      if (!ts) return '—'
      const seconds = Math.max(1, Math.round((Date.now() - ts) / 1000))
      const zh = String(locale ?? '').toLowerCase().startsWith('zh')
      if (seconds < 60) return zh ? `${seconds} 秒前` : `${seconds}s ago`
      const minutes = Math.round(seconds / 60)
      if (minutes < 60) return zh ? `${minutes} 分钟前` : `${minutes}m ago`
      const hours = Math.round(minutes / 60)
      if (hours < 24) return zh ? `${hours} 小时前` : `${hours}h ago`
      return zh ? `${Math.round(hours / 24)} 天前` : `${Math.round(hours / 24)}d ago`
    }

    function copy(text, done) {
      const finish = ok => done(ok)
      if (navigator?.clipboard?.writeText !== undefined) {
        navigator.clipboard.writeText(text).then(() => finish(true), () => finish(legacy(text)))
        return
      }
      finish(legacy(text))
    }
    function legacy(text) {
      try {
        const area = document.createElement('textarea')
        area.value = text
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(area)
        return ok
      } catch { return false }
    }

    // ── announcement HTML: strict allowlist, no innerHTML sink ───────────────
    // The feed is authored by the repository owner, but rendering is a trust
    // boundary of its own: the feed URL can be pointed anywhere, and a
    // compromised repository must never become script execution. Nothing here
    // hands a string to the HTML engine — the tokenizer walks the text, drops
    // everything off the allowlist, and builds a virtual tree that both React
    // and plain DOM can materialize. The same parser is exercised headlessly
    // by scripts/sanitize-test.mjs.
    const ALLOWED_TAGS = new Set(['a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'code', 'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 'q', 's', 'small', 'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul'])
    /** Everything these elements contain is dropped, closing tag included. */
    const DROP_CONTENT_TAGS = new Set(['script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template', 'textarea', 'title', 'svg', 'math', 'form', 'input', 'button', 'select', 'option', 'video', 'audio', 'canvas', 'link', 'meta', 'base'])
    const VOID_TAGS = new Set(['br', 'hr', 'img'])
    const MAX_HTML_NODES = 4000
    const ALLOWED_STYLE_PROPS = new Set(['color', 'background-color', 'text-align', 'font-weight', 'font-style', 'text-decoration'])
    const STYLE_CAMEL = { 'background-color': 'backgroundColor', 'text-align': 'textAlign', 'font-weight': 'fontWeight', 'font-style': 'fontStyle', 'text-decoration': 'textDecoration', color: 'color' }

    /** http(s), mailto and in-page fragments only; images additionally accept inline PNG/JPEG/GIF/WebP. */
    function safeUrl(raw, isImage) {
      const value = String(raw ?? '').trim()
      if (value === '' || value.length > 2000) return undefined
      const lower = value.toLowerCase()
      if (/^https?:\/\//.test(lower)) return value
      if (lower.startsWith('mailto:') && /^[^@\s]+@[^@\s]+$/.test(value.slice(7))) return value
      if (lower.startsWith('#')) return value
      if (isImage && /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(value)) return value
      return undefined
    }

    function sanitizeStyle(raw) {
      const out = {}
      for (const decl of String(raw ?? '').split(';')) {
        const idx = decl.indexOf(':')
        if (idx === -1) continue
        const prop = decl.slice(0, idx).trim().toLowerCase()
        const value = decl.slice(idx + 1).trim()
        if (!ALLOWED_STYLE_PROPS.has(prop) || value === '' || value.length > 120) continue
        if (/url\(|expression|javascript:|@|<|>/.test(value.toLowerCase())) continue
        out[STYLE_CAMEL[prop]] = value
      }
      return out
    }

    function sanitizeAttrs(tag, attrText) {
      const props = {}
      const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g
      let match
      while ((match = attrRe.exec(attrText ?? '')) !== null) {
        const key = match[1].toLowerCase()
        const value = match[3] ?? match[4] ?? match[5] ?? ''
        if (key === 'style') {
          const style = sanitizeStyle(value)
          if (Object.keys(style).length > 0) props.style = style
          continue
        }
        if (tag === 'a' && key === 'href') {
          const url = safeUrl(value)
          if (url !== undefined) {
            props.href = url
            props.target = '_blank'
            props.rel = 'noopener noreferrer'
          }
          continue
        }
        if (tag === 'img' && key === 'src') {
          const url = safeUrl(value, true)
          if (url !== undefined) props.src = url
          continue
        }
        if ((tag === 'img' || tag === 'a') && key === 'title') { props.title = value.slice(0, 300); continue }
        if (tag === 'img' && key === 'alt') { props.alt = value.slice(0, 300); continue }
        if ((key === 'width' || key === 'height') && /^\d{1,4}$/.test(value)) { props[key] = Number(value); continue }
      }
      return props
    }

    /**
     * Tokenize announcement HTML into a virtual tree of
     * `{type:'el', tag, props, children}` and `{type:'text', text}` nodes.
     * Disallowed elements are unwrapped (their children survive); the content
     * of raw-text elements such as `<script>` is dropped entirely.
     */
    function parseSafeHtml(html) {
      if (typeof html !== 'string' || html.trim() === '') return []
      const root = { type: 'root', children: [] }
      const stack = [root]
      const top = () => stack[stack.length - 1]
      let nodes = 0
      let skipUntil = null
      const tokenRe = /<!--[\s\S]*?-->|<\/\s*([a-zA-Z][a-zA-Z0-9-]*)\s*>|<\s*([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)/g
      let match
      while ((match = tokenRe.exec(html)) !== null) {
        if (nodes >= MAX_HTML_NODES) break
        if (match[0].startsWith('<!--')) continue
        if (match[4] !== undefined) {
          if (skipUntil === null) {
            const text = match[4]
            if (text.trim() !== '' || (top().children.length > 0 && typeof top().children[top().children.length - 1] !== 'string')) {
              top().children.push(text)
            }
          }
          continue
        }
        const name = (match[1] ?? match[2] ?? '').toLowerCase()
        if (name === '') continue
        if (match[1] !== undefined) {
          // closing tag
          if (skipUntil !== null) {
            if (name === skipUntil) skipUntil = null
            continue
          }
          if (!ALLOWED_TAGS.has(name)) continue
          let depth = stack.length - 1
          while (depth > 0 && stack[depth].tag !== name) depth -= 1
          if (depth === 0) continue
          while (stack.length - 1 > depth) {
            const dropped = stack.pop()
            top().children.push(...dropped.children)
          }
          const frame = stack.pop()
          top().children.push({ type: 'el', tag: frame.tag, props: frame.props, children: frame.children })
          nodes += 1
          continue
        }
        // opening tag
        if (skipUntil !== null) continue
        if (DROP_CONTENT_TAGS.has(name)) { skipUntil = name; continue }
        if (!ALLOWED_TAGS.has(name)) continue
        const props = sanitizeAttrs(name, match[3])
        if (name === 'img' && props.src === undefined) continue
        if (VOID_TAGS.has(name)) {
          top().children.push({ type: 'el', tag: name, props, children: [] })
          nodes += 1
          continue
        }
        stack.push({ tag: name, props, children: [] })
      }
      while (stack.length > 1) {
        const frame = stack.pop()
        top().children.push(...frame.children)
      }
      return root.children
    }

    /** Materialize the virtual tree as DOM nodes (for toasts and modals). */
    function htmlToDom(nodes) {
      return nodes.map(node => {
        if (typeof node === 'string') return document.createTextNode(node)
        const el = document.createElement(node.tag)
        for (const [key, value] of Object.entries(node.props ?? {})) {
          if (key === 'style') { Object.assign(el.style, value); continue }
          el.setAttribute(key, String(value))
        }
        for (const child of htmlToDom(node.children ?? [])) el.appendChild(child)
        return el
      })
    }

    // ── toasts: a vanilla-DOM host so pushes surface on every page ───────────
    // Slot content only exists where the shell mounts it; a toast that lived
    // inside the settings section would be invisible everywhere else. This
    // host attaches to document.body, outside the app root, and needs no
    // react-dom — the body renders through the same allowlist parser.
    function toastHost() {
      let host = document.querySelector('.ofm_toasts')
      if (host === null) {
        host = document.createElement('div')
        host.className = 'ofm_toasts'
        document.body.appendChild(host)
      }
      return host
    }

    function showToast({ title, body, html, tone, actions = [], holdMs = 10000 }) {
      try {
        const host = toastHost()
        const card = document.createElement('div')
        card.className = 'ofm_toast' + (tone === undefined ? '' : ` ${tone}`)
        const head = document.createElement('div')
        head.className = 'ofm_toasttitle'
        head.appendChild(document.createTextNode(title ?? ''))
        const close = document.createElement('button')
        close.type = 'button'
        close.className = 'ofm_toastclose'
        // No locale lookup in here on purpose: showToast also runs from the
        // push subscription before any `t` binding is in scope, and a throw
        // inside this try/catch would silently swallow the whole toast.
        close.setAttribute('aria-label', 'close')
        close.title = '✕'
        close.textContent = '✕'
        close.addEventListener('click', () => card.remove())
        head.appendChild(close)
        card.appendChild(head)
        if (body !== undefined && body !== '') {
          const area = document.createElement('div')
          area.className = 'ofm_toastbody'
          area.textContent = String(body)
          card.appendChild(area)
        } else if (html !== undefined) {
          const area = document.createElement('div')
          area.className = 'ofm_toastbody'
          for (const node of htmlToDom(parseSafeHtml(html))) area.appendChild(node)
          card.appendChild(area)
        }
        if (actions.length > 0) {
          const row = document.createElement('div')
          row.className = 'ofm_toastactions'
          for (const action of actions) {
            const btn = document.createElement('button')
            btn.type = 'button'
            btn.className = 'ofm_btn'
            btn.textContent = action.label
            btn.addEventListener('click', () => { card.remove(); action.onClick?.() })
            row.appendChild(btn)
          }
          card.appendChild(row)
        }
        host.appendChild(card)
        while (host.children.length > 4) host.firstElementChild?.remove()
        if (holdMs > 0) {
          const timer = setTimeout(() => card.remove(), holdMs)
          timer.unref?.()
        }
        return card
      } catch { /* a toast must never break its caller */ }
      return undefined
    }

    const Switch = (props) => h('button', {
      type: 'button',
      className: 'ofm_switch',
      role: 'switch',
      'aria-checked': props.checked ? 'true' : 'false',
      // Several call sites already pass `disabled` (the gateway switch does, while
      // its RPC is in flight) and it was silently dropped, so a switch stayed
      // clickable through a write it could not survive. Passing it through is what
      // those call sites meant.
      disabled: props.disabled === true,
      onClick: props.onChange,
    }, h('i'), props.label === undefined ? null : h('span', null, props.label))

    const Pill = (props) => h('span', { className: `ofm_pill${props.strong ? ' strong' : ''}` },
      props.tone === undefined ? null : h('span', { className: `ofm_dot ${props.tone}` }),
      props.children)

    const Button = props => h('button', {
      type: 'button',
      className: 'ofm_btn' + (props.kind === undefined ? '' : ' ' + props.kind),
      disabled: props.disabled,
      onClick: props.onClick,
      title: props.title,
    }, props.children)

    /**
     * 一页里的一节。
     *
     * `collapsible` 给那几节「平时不看、但占半屏」的内容用：标题本身就是开关，
     * 默认收起。首页的用量看板就是一例 —— 它每次刷新都要算一遍图表，展开时
     * 才需要那几个数字。
     */
    function Section(props) {
      const [open, setOpen] = useState(props.collapsible !== true)
      const head = props.collapsible === true
        ? h('button', {
          type: 'button', className: 'ofm_secheadtoggle', 'aria-expanded': open ? 'true' : 'false',
          onClick: () => setOpen(current => !current),
        },
        h('span', { className: 'ofm_seccaret', 'aria-hidden': 'true' }, open ? '▾' : '▸'),
        h('span', { className: 'ofm_sec_title' }, props.title),
        props.hint === undefined ? null : h('span', { className: 'ofm_sec_hint' }, props.hint))
        : h('div', { className: 'ofm_sechead' },
          h('span', { className: 'ofm_sec_title' }, props.title),
          props.hint === undefined ? null : h('span', { className: 'ofm_sec_hint' }, props.hint))
      return h('section', { className: 'ofm_sec' }, head, open ? props.children : null)
    }

    /**
     * 看板四块的折叠卡（用户 2026-11-03 第 3/4 项）。
     *
     * 之前的四节 Section 竖排下来就是四条又宽又扁的横线：字号 14px 的标题 +
     * 分隔线，收起的东西比展开的东西还占地方，一屏全是"标题条"。现在：
     *   - 折叠态就是一枚普通卡片，里面**只有一行小字**（▸ 标题 · 副题）；
     *   - 四枚卡片**各占一行**（用户 2026-11-03 追加：不要并排 —— 并排时一行
     *     四个小标题把看板压成一条，展开的那块又被挤成半栏）；
     *   - 展开的那枚自己横跨整行，在卡片内部展开完整内容 —— 收起与展开共用
     *     同一张卡，视线不用在"标题条"和"下一块"之间来回找。
     */
    function FoldCard(props) {
      const [open, setOpen] = useState(false)
      return h('div', { className: 'ofm_panel ofm_foldcard' + (open ? ' open' : '') },
        h('button', {
          type: 'button', className: 'ofm_foldhead', 'aria-expanded': open ? 'true' : 'false',
          onClick: () => setOpen(current => !current),
        },
        h('span', { className: 'ofm_seccaret', 'aria-hidden': 'true' }, open ? '▾' : '▸'),
        h('span', { className: 'ofm_foldtitle' }, props.title),
        props.hint === undefined ? null : h('span', { className: 'ofm_foldhint' }, props.hint)),
        open ? props.children : null)
    }

    function Panel(props) {
      return h('div', { className: `ofm_panel${props.className === undefined ? '' : ` ${props.className}`}` },
        props.title === undefined ? null : h('div', { className: 'ofm_paneltitle' }, props.title, props.hint === undefined ? null : h('span', { className: 'ofm_sec_hint' }, props.hint)),
        props.children)
    }

    // ── charts (hand-drawn SVG; the shell ships no plotting primitive) ────────
    function Heatmap(props) {
      const { days, t } = props
      const cells = useMemo(() => buildHeatCells(days), [days])
      const peak = cells.reduce((max, cell) => Math.max(max, cell.total), 0)
      if (cells.length === 0) return h('p', { className: 'ofm_note' }, t('heat.empty'))
      const level = value => value === 0 ? '' : peak === 0 ? '' : value / peak > 0.66 ? 'l4' : value / peak > 0.4 ? 'l3' : value / peak > 0.16 ? 'l2' : 'l1'
      return h(Fragment, null,
        h('div', { className: 'ofm_heat', role: 'img', 'aria-label': t('heat.title') },
          cells.map((cell, index) => h('div', {
            key: `${cell.day}-${index}`,
            className: 'ofm_cell ' + level(cell.total),
            title: `${cell.day} · ${cell.total.toLocaleString()} tokens${cell.models.length ? ` · ${cell.models.join(', ')}` : ''}`,
          }))),
        h('div', { className: 'ofm_scale' }, t('heat.legend'),
          ['l1', 'l2', 'l3', 'l4'].map(cls => h('span', { key: cls, className: `ofm_cell ${cls}` })),
          t('heat.legendMore')))
    }

    /** Column-major local-calendar weeks, from Sunday through today (17 weeks by default). */
    function buildHeatCells(days, span = 119) {
      if (days.length === 0) return []
      const byDay = new Map(days.map(row => [row.day, row]))
      const end = new Date()
      // Noon avoids midnight DST transitions shifting subsequent dates to 01:00.
      end.setHours(12, 0, 0, 0)
      const cells = []
      const start = new Date(end)
      start.setDate(start.getDate() - end.getDay() - (Math.ceil(span / 7) - 1) * 7)
      for (let cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
        const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`
        const row = byDay.get(key)
        cells.push({ day: key, total: row?.total ?? 0, models: (row?.models ?? []).filter(m => m.output > 0).map(m => m.model) })
      }
      return cells
    }

    function TrendChart(props) {
      const { series, metric, mode } = props
      const width = 900
      const height = 168
      const pad = { top: 12, right: 8, bottom: 18, left: 40 }
      const rows = series.length === 0 ? [{ day: '', total: 0 }] : series
      const valueOf = row => mode === 'requests'
        ? row.models.reduce((sum, m) => sum + m.calls, 0)
        : metric === 'total' ? row.total : (row.models.find(m => m.model === metric)?.output ?? 0)
      const points = rows.map((row, index) => ({ x: rows.length === 1 ? width / 2 : pad.left + (index / (rows.length - 1)) * (width - pad.left - pad.right), y: 0, value: valueOf(row), day: row.day }))
      const peak = Math.max(1, ...points.map(p => p.value))
      for (const point of points) point.y = pad.top + (1 - point.value / peak) * (height - pad.top - pad.bottom)
      const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
      const area = `${line} L${points[points.length - 1].x.toFixed(1)},${height - pad.bottom} L${points[0].x.toFixed(1)},${height - pad.bottom} Z`
      const color = metric === 'total' ? 'var(--dsw-alias-state-business-primary)' : (props.color ?? 'var(--dsw-alias-state-business-primary)')
      const ticks = [0, 0.5, 1].map(frac => ({ y: pad.top + frac * (height - pad.top - pad.bottom), label: kilo(peak * (1 - frac)) }))
      return h('svg', { className: 'ofm_svg', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', role: 'img' },
        h('defs', null, h('linearGradient', { id: 'ofmFill', x1: '0', y1: '0', x2: '0', y2: '1' },
          h('stop', { offset: '0%', 'stop-color': color, 'stopOpacity': '0.32' }),
          h('stop', { offset: '100%', 'stop-color': color, 'stopOpacity': '0.02' }))),
        ticks.map(tick => h('g', { key: tick.y },
          h('line', { x1: pad.left, x2: width - pad.right, y1: tick.y, y2: tick.y, stroke: 'var(--dsw-alias-border-l1)', strokeWidth: 1, strokeDasharray: tick.label === '0' ? undefined : '3 4' }),
          h('text', { x: pad.left - 6, y: tick.y + 3.5, textAnchor: 'end', fontSize: 9.5, fill: 'var(--dsw-alias-label-tertiary)' }, tick.label))),
        h('path', { d: area, fill: 'url(#ofmFill)' }),
        h('path', { d: line, fill: 'none', stroke: color, strokeWidth: 1.9, strokeLinejoin: 'round', strokeLinecap: 'round', vectorEffect: 'non-scaling-stroke' }),
        rows.length > 1 ? [rows[0], rows[Math.floor(rows.length / 2)], rows[rows.length - 1]].map((row, i) => h('text', {
          key: `x${i}`,
          x: points[Math.min(points.length - 1, Math.round((i === 0 ? 0 : i === 1 ? (rows.length - 1) / 2 : rows.length - 1)))].x,
          y: height - 4, textAnchor: i === 0 ? 'start' : i === 2 ? 'end' : 'middle', fontSize: 9.5, fill: 'var(--dsw-alias-label-tertiary)',
        }, row.day.slice(5))) : null)
    }

    function Sparkline(props) {
      const values = props.values
      if (values.length < 2) return h('span', { className: 'ofm_note' }, props.t('speed.none'))
      const width = 150
      const height = 30
      const peak = Math.max(...values, 1)
      const floor = Math.min(...values, 0)
      const span = Math.max(1e-6, peak - floor)
      const line = values.map((value, index) => `${index === 0 ? 'M' : 'L'}${(index / (values.length - 1) * width).toFixed(1)},${(height - ((value - floor) / span) * (height - 4) - 2).toFixed(1)}`).join(' ')
      return h('svg', { className: 'ofm_svg', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', style: { height } },
        h('path', { d: line, fill: 'none', stroke: props.color ?? 'var(--dsw-alias-state-business-primary)', strokeWidth: 1.6, strokeLinejoin: 'round', vectorEffect: 'non-scaling-stroke' }))
    }

    // ── model roster ──────────────────────────────────────────────────────────
    function ModelCard(props) {
      const { model: m, t, onBench, bench, onVisibility, busy } = props
      const listed = m.availabilitySource === 'listing'
      const manual = m.availabilitySource === 'manual'
      const stateKey = `state.${m.availability}`
      const dim = !listed && m.availability !== 'available'
      const rung = (m.budgets ?? []).find(row => row.isDefault === true)
      return h('article', { className: 'ofm_card' + (dim ? ' dim' : '') + (m.pinned === true ? ' pinned' : '') },
        h('div', { className: 'ofm_cardhead' },
          m.channel === 'kilo' ? h('span', { className: 'ofm_chantag', title: t('tag.kiloChannel') }, 'Kilo') : null,
          h('span', { className: 'ofm_cardname', title: m.name }, m.name),
          m.isNew === true ? h('span', { className: 'ofm_newtag', title: t('tag.newTitle') }, t('tag.new')) : null,
          m.hot === true ? h('span', { className: 'ofm_hottag', title: t('tag.hotTitle') }, t('tag.hot')) : null,
          h('span', { className: 'ofm_badge ' + (listed ? 'unknown' : m.availability), title: listed ? t('hint.listed') : undefined }, listed ? t('state.listed') : t(stateKey))),
        h('div', { className: 'ofm_id', title: m.id }, m.label ?? m.id),
        h('div', { className: 'ofm_tags' },
          m.hiddenByUser === true ? h('span', { className: 'ofm_tag' }, t('visibility.hidden')) : null,
          m.fast === true ? h('span', { className: 'ofm_tag fast', title: t('tag.fastTitle') }, t('tag.fast')) : null,
          h('span', { className: 'ofm_tag' }, m.vision ? t('tag.vision') : t('tag.text')),
          m.reasoning ? h('span', { className: 'ofm_tag' }, m.canDisableThinking === false ? t('tag.thinkingShared') : t('tag.thinking')) : null,
          h('span', { className: 'ofm_tag' }, `${t('tag.context')} ${kilo(m.contextWindow)}`),
          h('span', { className: 'ofm_tag' }, `${t('tag.output')} ${kilo(m.maxOutput)}`),
          rung === undefined ? null
            : h('span', { className: 'ofm_tag', title: t('tag.rungTitle').replace('{ladder}', m.budgets.map(row => `${row.name} ${kilo(row.tokens)}`).join(' · ')) },
              `${t('tag.rung')} ${kilo(rung.tokens)}`),
          // 「思考档 关闭 / 低 / 中 / 高」不再上卡片（用户 2026-11-03）：
          // 对每个模型都长一样（档位菜单在模型选择器/对话里仍然生效），只是
          // 把卡片垫高了一行。档位详情留在 tag.rung（默认档上限）的悬浮提示里。
          ),
        listed ? h('p', { className: 'ofm_note' }, t('hint.listed'))
          : manual && m.availability !== 'available' ? h('p', { className: 'ofm_note' }, m.detail || t(stateKey))
          : m.availability === 'region-blocked' ? h('p', { className: 'ofm_note' }, t('hint.region'))
          : m.availability === 'unknown' ? h('p', { className: 'ofm_note' }, t('hint.unknown'))
            : m.availability === 'unavailable' ? h('p', { className: 'ofm_note', title: m.detail ?? '' }, t('hint.hidden'))
              : h('div', { className: 'ofm_metrics' },
                m.ttftMs === undefined || m.ttftMs === 0 ? null : h('span', null, t('tag.latency'), ' ', h('b', null, Math.round(m.ttftMs)), ' ms'),
                h('span', null, manual ? t('pref.measuredAt') : t('pref.probedAt'), ' ', h('b', null, ago(m.probedAt, t.locale)))),
        m.canDisableThinking === false ? h('p', { className: 'ofm_note' }, t('hint.sharedBudget')) : null,
        // 开关与测速并成一行：它们都是"对这一行做什么"，分成两行只会让每张
        // 卡片多出十几像素，几十张卡片就是一屏。
        onVisibility === undefined && onBench === undefined ? null : h('div', { className: 'ofm_row' },
          onVisibility === undefined ? null : h(Switch, {
            checked: m.hiddenByUser !== true, label: t('visibility.showModel'),
            disabled: busy || m.hiddenByGroup === true, onChange: () => onVisibility(m),
          }),
          onBench === undefined ? null : h(Button, { disabled: bench?.running === true, onClick: () => onBench(m) }, bench?.running === true ? t('bench.running') : t('bench.run')),
          m.hiddenByGroup === true ? h('span', { className: 'ofm_note' }, t('visibility.groupHidden')) : null,
          bench?.result === undefined ? null : h('span', { className: 'ofm_note' }, bench.result)))
    }

    function Roster(props) {
      const { summary, t, onBench, benches = {}, onApply, busy } = props
      // shows the region-limited entries, the free page everything else.
      // Filtering here (rather than in each page) keeps one definition of what
      // a route group means.
      // ⚠️ 不能按 `route` 分组。宿主要给本插件**所有**模型打同一个 route
      // （`our-free-model`），于是 route 在这里等于没有信息量：渠道模型、
      // Kilo 车道、组合线路全被算进「免费模型」，用户在首页看到的免费清单
      // 里混着一堆 131K 的付费渠道模型。按 `channel` 分才是真实车道。
      // 组合线路也不进首页清单 —— 它有自己的「路由」页。
      const roster = summary.catalog.filter(m => m.channel !== 'combo')
      // Featured rows lead their group: the pinned flag rides the catalog row, so
      // the order is the same on every page, and a row that is not featured keeps
      // its upstream order.
      const lead = list => [...list].sort((a, b) => (b.pinned === true ? 1 : 0) - (a.pinned === true ? 1 : 0))
      const available = lead(roster.filter(m => !m.channel && m.route === 'our-free-model'))
      const limited = lead(roster.filter(m => !m.channel && m.route === 'our-free-model-region'))
      // Kilo 单独一组：它是聚合车道，和"某一家渠道"不是一类东西；混在一列里
      // 时 Kilo 的十八条会把真正的渠道挤到后面，用户找一个渠道要滚很久。
      const kiloRows = lead(roster.filter(m => m.channel === 'kilo'))
      const unlisted = lead(roster.filter(m => !m.channel && m.route !== 'our-free-model' && m.route !== 'our-free-model-region'))
      const toggleModel = onApply === undefined ? undefined : model => {
        const ids = summary.settings.hiddenModelIds ?? []
        return onApply({ hiddenModelIds: ids.includes(model.id) ? ids.filter(id => id !== model.id) : [...ids, model.id] })
      }
      // ⚠️ 「各占一行」指的是**模型名**各占一行（用户 2026-11-03 特别澄清），
      // 不是每个车道各占一行。折叠组（未公开模型、Kilo 车道）内部是单列：
      // 一个模型一行；免费车道仍是默认展开的两列网格 —— 它是这一页的主角。
      const cards = (list, single) => h('div', { className: single ? 'ofm_grid ofm_grid1' : 'ofm_grid' }, list.map(m => h(ModelCard, {
        key: m.id, model: m, t, onBench,
        onVisibility: toggleModel, busy,
        bench: { running: benches[m.id]?.running === true, ...benches[m.id]?.result === undefined ? {} : { result: benches[m.id].result } },
      })))
      const group = (title, list, hint, folded) => list.length === 0 ? null
        : folded
          ? h(FoldCard, { title, hint }, cards(list, true))
          : h('div', { className: 'ofm_sec', style: { gap: 8 } },
            h('div', { className: 'ofm_row' }, h('span', { className: 'ofm_sec_title', style: { fontSize: 12.5 } }, title),
              hint === undefined ? null : h('span', { className: 'ofm_sec_hint' }, hint)),
            cards(list, false))
      return h(Fragment, null,
        onApply === undefined ? null : h('div', { className: 'ofm_sec' },
          h('p', { className: 'ofm_note' }, t('visibility.hint')),
          h(Switch, { checked: summary.settings.hideFreeModels === true, disabled: busy,
            label: t('pref.hideFreeModels'), onChange: () => onApply({ hideFreeModels: summary.settings.hideFreeModels !== true }) })),
        // ⚠️ 首页只列**免费车道**（用户 2026-11-03 第三次指出「渠道模型还是
        // 混在免费模型里」）：渠道模型一行都不出现在这里，它们的开关在「渠道」
        // 页的每个渠道卡里，按供应商分组、带额度与可用性，那才是它们的位置。
        // 首页此前把这些行分组后照样列出来 —— 分组不是隔离，用户翻开「免费
        // 模型」看到的仍然是一屏别人家的模型，这就是「混进来了」。
        //   顺序：未公开（opencode 免费模型）在 Kilo 之前 —— 前者是这条车道的
        //   正主，后者是兜底车道。
        group(t('roster.selectable'), available),
        group(t('visibility.unlisted'), unlisted, undefined, true),
        group(t('roster.kilo'), kiloRows, t('roster.kiloHint'), true),
        group(t('state.region-blocked'), limited, t('hint.region')),
        )
    }

    // ── dashboard ─────────────────────────────────────────────────────────────
    // ── free-lane tank (how much of the roster is reachable) ──────────────────
    // The tank is a *pure visual*: it renders whatever percentage the caller
    // computes and assigns no meaning of its own. The free page feeds it the
    // share of catalog models currently available (see FreePage), so the water
    // level and the counters beside it are the same number. It renders nothing
    // when the share is unknown — a gauge that lies is worse than no gauge.
    const FISH_PATH = 'M1 7c2.5-3.5 7-5 11-3.2L18.5 1v12L12 10.2C8 12 3.5 10.5 1 7zm16.4 0l5.1-3.4v6.8L17.4 7zM8.4 5.6a1 1 0 11-2 0 1 1 0 012 0z'

    /**
     * The aquarium itself: water level, waves, bubbles, three fish and a glass
     * frame. It is deliberately a *pure* visual — every page that shows one
     * decides what the level means (free lane: share of models reachable;
     * changes with the caller is the only way to put the same object at the top
     * of two pages without either one lying about its numbers.
     */
    function Tank(props) {
      const { pct, level = 'ok', size, label } = props
      const fish = ['f1', 'f2', 'f3'].map(name => h('i', { className: `ofm_fish ${name}`, key: name },
        h('svg', { viewBox: '0 0 24 14' }, h('path', { d: FISH_PATH }))))
      const bubbles = ['b1', 'b2', 'b3', 'b4', 'b5'].map(name => h('i', { className: `ofm_bubble ${name}`, key: name }))
      if (pct === null || pct === undefined) return null
      return h('div', {
        className: `ofm_tank ${level}${size === 'xl' ? ' xl' : ''}`,
        role: 'img',
        'aria-label': label ?? `${pct}%`,
        style: { '--lvl': `${Math.max(0, Math.min(100, pct))}%` },
      },
        h('div', { className: 'ofm_tankwater' },
          h('div', { className: 'ofm_tankdeep' }, ...bubbles, ...fish),
          h('i', { className: 'ofm_wave w1' }),
          h('i', { className: 'ofm_wave w2' })),
        h('i', { className: 'ofm_tankrays' }),
        h('i', { className: 'ofm_tankshine' }),
        h('div', { className: 'ofm_tankglass' }))
    }




    function Dashboard(props) {
      const { stats, t } = props
      const days = useMemo(() => [...stats.days].sort((a, b) => a.day.localeCompare(b.day)), [stats.days])
      const recent = [...(stats.samples ?? [])].slice(-40)
      // 「最近一回合」跟着一个轻量轮询走（#26）：看板其余部分仍是页面加载时的
      // 快照，这一行单独刷新，让「刚发完一条消息」的用户不用整页重载就能看到
      // 这一回合的 token 去向。聊天窗属于宿主内核，插件无法在对话流里注入，
      // 这是插件表面能做到的最接近实时的位置。
      // ⚠ 只留 `samples`，不要把整个 `/stats` 载荷塞进 state（2026-11-04 审查）。
      // 这个轮询唯一的消费方是下面的 `lastSample`，而整包里有 days/models/grand
      // 等大数组 —— 每分钟替换一次整份快照，既白占内存又制造「两份 stats 并存」
      // 的错觉（谁也说不清页面上哪个数字来自哪一份）。
      const [freshSamples, setFreshSamples] = useState(null)
      useEffect(() => {
        let alive = true
        const timer = setInterval(() => api('/stats')
          .then(data => { if (alive && Array.isArray(data?.samples)) setFreshSamples(data.samples) })
          .catch(() => {}), 60_000)
        return () => { alive = false; clearInterval(timer) }
      }, [])
      // The host already dropped the windows it could not measure and took out of
      // the numerator the tokens it never streamed. Averaging per-call rates
      // instead let one 1 ms window publish 63 000 tok/s and carry the whole card
      // to 2 493.
      const streamed = recent.filter(sample => sample.decodeMs > 0 && sample.tps !== null)
      const streamMs = streamed.reduce((sum, sample) => sum + sample.decodeMs, 0)
      const weightedTps = streamMs > 0
        ? streamed.reduce((sum, sample) => sum + (sample.decodeTokens ?? 0), 0) / (streamMs / 1000)
        : null
      const latencies = recent.filter(sample => sample.ttftMs !== null && sample.ttftMs !== undefined)
      const models = stats.models ?? []
      const [mode, setMode] = useState('tokens')
      const [metric, setMetric] = useState('total')

      const cumulative = useMemo(() => {
        let tokenRun = 0
        let requestRun = 0
        return days.map(row => {
          tokenRun += row.total
          requestRun += row.models.reduce((sum, m) => sum + m.calls, 0)
          return { ...row, total: mode === 'requests' ? requestRun : tokenRun }
        })
      }, [days, mode])

      const active = metric === 'total' ? undefined : models.find(m => m.model === metric)
      const color = metric === 'total'
        ? 'var(--dsw-alias-state-business-primary)'
        : SEASON[Math.max(0, models.findIndex(m => m.model === metric)) % SEASON.length]

      const heatmap = h(Heatmap, { days, t })

      const legend = h('div', { className: 'ofm_chips' },
        chip(t('curve.total'), metric === 'total', SEASON[0], () => setMetric('total')),
        models.map((m, index) => chip(m.name, metric === m.model, SEASON[index % SEASON.length], () => setMetric(m.model))))

      const curve = h(Fragment, null,
        h('div', { className: 'ofm_row' },
          h('div', { className: 'ofm_seg' },
            segButton(t('curve.tokens'), mode === 'tokens', () => setMode('tokens')),
            segButton(t('curve.requests'), mode === 'requests', () => setMode('requests'))),
          legend),
        h(TrendChart, { series: cumulative, mode, metric, color }),
        active === undefined ? null : h('p', { className: 'ofm_note' },
          active.name, ' · ', String(active.calls), ' ', t('speed.calls'),
          active.tps === null || active.tps === undefined ? null : ' · ',
          active.tps === null || active.tps === undefined ? null : `${active.tps} ${t('unit.tokPerSec')}`))

      // 最近一回合（#26）：取最新一条调用样本，输入/输出 token、首帧、速度，
      // 失败的调用也如实标出。数据源优先用轮询到的新快照，退回页面加载时的。
      const lastSample = (freshSamples ?? stats.samples ?? []).slice(-1)[0] ?? null
      const nameOfModel = id => models.find(m => m.model === id)?.name ?? id
      const agoOf = at => {
        const seconds = Math.max(0, Math.round((Date.now() - at) / 1000))
        if (seconds < 60) return t('last.justNow')
        if (seconds < 3600) return t('last.minAgo').replace('{n}', String(Math.floor(seconds / 60)))
        if (seconds < 86400) return t('last.hourAgo').replace('{n}', String(Math.floor(seconds / 3600)))
        return t('last.dayAgo').replace('{n}', String(Math.floor(seconds / 86400)))
      }
      const originOf = value => ({ chat: t('last.originChat'), harness: t('last.originHarness'), forward: t('last.originForward'), bench: t('last.originBench') })[value] ?? String(value ?? '')
      const lastTurnStrip = lastSample === null ? null : h('div',
        { className: 'ofm_row', style: { flexWrap: 'wrap', gap: 14, alignItems: 'baseline', paddingBottom: 10, marginBottom: 12, borderBottom: '1px solid var(--dsw-alias-border-l1)' } },
        h('b', { style: { fontSize: 13 } }, t('last.title')),
        h('b', { style: { fontSize: 13 } }, nameOfModel(lastSample.model)),
        h('span', { className: 'ofm_note' },
          `${originOf(lastSample.origin)} · ${t('last.input')} ${kilo(lastSample.input)} · ${t('col.output')} ${kilo(lastSample.output)} tok`
          + (lastSample.ttftMs != null ? ` · ${t('speed.ttft')} ${Math.round(lastSample.ttftMs)} ${t('unit.ms')}` : '')
          + (lastSample.tps != null ? ` · ${t('speed.tps')} ${Math.round(lastSample.tps)} ${t('unit.tokPerSec')}` : '')
          + (lastSample.ok === false ? ` · ${t('speed.failed')}` : '')),
        h('span', { className: 'ofm_note', style: { marginLeft: 'auto' } }, agoOf(lastSample.at)))

      const speed = h(Fragment, null,
        recent.length === 0
          ? h('p', { className: 'ofm_note' }, t('speed.none'))
          : h(Fragment, null,
            lastTurnStrip,
            h('div', { className: 'ofm_row', style: { gap: 24 } },
              sparkCell(t('speed.tps'), streamed.map(s => s.tps), SEASON[0], value => Math.round(value) + ' ' + t('unit.tokPerSec'), t, weightedTps),
              sparkCell(t('speed.ttft'), latencies.map(s => s.ttftMs), SEASON[2], value => Math.round(value) + ' ' + t('unit.ms'), t),
              sparkCell(t('stat.output'), recent.map(s => s.output), SEASON[1], value => kilo(value) + ' tok', t)),
            h('p', { className: 'ofm_note' }, t('speed.note')
              .replace('{n}', String(streamed.length))
              .replace('{total}', String(recent.length)))))

      const table = models.length === 0 ? null : h(Fragment, null,
        h('div', { className: 'ofm_tablewrap' }, h('table', { className: 'ofm_table' },
          h('thead', null, h('tr', null,
            h('th', null, t('speed.model')),
            num(t('speed.calls')), num(t('speed.turns')), num(t('speed.recovered')),
            num(t('speed.tps')), num(t('speed.ttft')), num(t('col.reason')),
            num(t('col.output')), num(t('speed.failed')), num(t('speed.turnFailed')))),
          h('tbody', null, [...models].sort((a, b) => b.output - a.output).map(m => h('tr', { key: m.model },
            h('td', { title: m.model }, m.name),
            numTd(m.calls),
            numTd(m.turns),
            numTd(m.recoveredTurns === 0 ? '—' : m.recoveredTurns),
            numTd(m.tps),
            numTd(m.avgTtftMs === null || m.avgTtftMs === undefined ? null : Math.round(m.avgTtftMs)),
            numTd(kilo(m.reasoning)),
            numTd(kilo(m.output)),
            numTd(m.failed === 0 ? '—' : m.failed),
            numTd(m.failedTurns === 0 ? '—' : m.failedTurns)))))))

      // ⚠️ 四块各自折叠 + 横排（用户 2026-11-03 第 2/3/4 项）：折叠态每块只是
      // 卡片里一行小字，四枚排在一条 auto-fit 网格里；展开的那枚横跨整行在
      // 卡内展开完整内容。顺序仍是热力图、总量曲线、速度、模型表 —— 展开的
      // 内容里热力图在上、曲线在下（此前两者并排被压成半栏，反而更难扫）。
      return h(Fragment, null,
        h('div', { className: 'ofm_foldgrid' },
          [h(FoldCard, { key: 'heat', title: t('heat.title'), hint: t('heat.hint') }, heatmap),
            h(FoldCard, { key: 'curve', title: t('curve.title'), hint: t('curve.hint') }, curve),
            h(FoldCard, { key: 'speed', title: t('speed.title'), hint: String(recent.length) + ' ' + t('speed.calls') }, speed),
            ...(table === null ? [] : [h(FoldCard, { key: 'model', title: t('speed.model'), hint: t('speed.modelHint') }, table)])]))
    }

    const sparkCell = (label, values, color, format, t, summary) => {
      const shown = summary !== undefined ? summary : values.length < 2 ? null : avg(values)
      return h('div', { className: 'ofm_sec', style: { gap: 2 } },
        h('span', { className: 'ofm_note' }, label),
        h(Sparkline, { values, color, t }),
        h('b', { style: { fontSize: 15 } }, shown === null ? '—' : format(shown)))
    }

    const stat = (value, label) => h('div', { className: 'ofm_stat' }, h('b', null, value), h('span', null, label))
    const num = label => h('th', { className: 'ofm_num' }, label)
    const numTd = value => h('td', { className: 'ofm_num' }, value === null || value === undefined ? '—' : value)
    const avg = list => list.length === 0 ? 0 : list.reduce((a, b) => a + b, 0) / list.length
    const segButton = (label, on, onClick) => h('button', { type: 'button', 'aria-pressed': on ? 'true' : 'false', onClick }, label)
    const chip = (label, on, color, onClick) => h('button', { type: 'button', className: 'ofm_chip', 'aria-pressed': on ? 'true' : 'false', onClick, style: on ? { color } : undefined },
      h('span', { className: 'ofm_swatch', style: { background: color } }), label)

    // ── forward listener ──────────────────────────────────────────────────────
    function Forward(props) {
      const { settings, t, onApply, busy } = props
      const [draft, setDraft] = useState(settings.forward)
      // ⚠ actualPort 必须在依赖里：端口被占用时后端回写 actualPort ≠ port，
      // 缺了它 Base URL 会一直显示用户填的旧端口（2026-11-06 审计 #28）。
      useEffect(() => setDraft(settings.forward), [settings.forward?.enabled, settings.forward?.host, settings.forward?.port, settings.forward?.actualPort, settings.forward?.lan?.enabled, settings.forward?.lan?.port, settings.forward?.lan?.running])
      const [key, setKey] = useState('')
      const [shown, setShown] = useState(false)
      const [copied, setCopied] = useState('')
      // 示例命令默认收起：它是最高的那一块，只在第一次接入时需要。
      const [showCurl, setShowCurl] = useState(false)
      useEffect(() => {
        if (draft?.running !== true) return
        let alive = true
        api('/forward/key').then(payload => { if (alive) setKey(payload.key ?? '') }).catch(() => {})
        return () => { alive = false }
      }, [draft?.running])
      const port = draft?.actualPort ?? draft?.port ?? 0
      const base = `http://${draft?.host || '127.0.0.1'}:${port}/v1`
      const doCopy = (label, value) => copy(value, ok => {
        if (!ok) return
        setCopied(label)
        setTimeout(() => setCopied(''), 1600)
      })
      const curl = `curl ${base}/chat/completions \\\n  -H "authorization: Bearer ${shown && key !== '' ? key : '<API KEY>'}" \\\n  -H "content-type: application/json" \\\n  -d '{"model":"<model id>","messages":[{"role":"user","content":"hi"}]}'`

      // The relay is a door of its own: its own key, its own liveness, and an
      // address that only exists while it is listening.
      const lan = draft?.lan
      const [lanKey, setLanKey] = useState('')
      const [lanShown, setLanShown] = useState(false)
      useEffect(() => {
        if (lan?.running !== true) return
        let alive = true
        api('/forward/lan/key').then(payload => { if (alive) setLanKey(payload.key ?? '') }).catch(() => {})
        return () => { alive = false }
      }, [lan?.running])
      const lanPort = lan?.actualPort ?? lan?.port ?? 0
      // Which address a peer should dial is a property of this machine's
      // interfaces, and they move under the panel: a laptop that changed networks,
      // woke from sleep, or brought a VPN up holds a different set than it did a
      // minute ago — and the stale one is exactly the one the user copies to the
      // other machine. So while the relay is on this polls the addresses
      // themselves, at the same 15 s cadence the outlet's node reading uses,
      // instead of trusting the snapshot that shipped with the settings.
      const lanLive = useAsync(() => api('/forward/lan/addresses'), [lan?.running])
      const reloadLanAddresses = lanLive.reload
      useEffect(() => {
        if (lan?.running !== true) return undefined
        const timer = setInterval(() => reloadLanAddresses(), 15_000)
        return () => clearInterval(timer)
      }, [lan?.running, reloadLanAddresses])
      const lanHosts = lanLive.data?.addresses ?? lan?.addresses ?? []
      const lanHost = lanHosts[0] ?? ''
      const lanUrl = lanHost === '' ? t('forward.lanNoAddress') : `http://${lanHost}:${lanPort}/v1`
      const lanToggle = current => ({ ...current, lan: { ...(current?.lan ?? {}), enabled: !(current?.lan?.enabled === true) } })

      // `ofm_forward` 只做版式：这一节字段行多，标准面板的行距叠起来能占满一屏，
      // 而这里每一行都是同一种「标签 + 输入框」。
      return h(Panel, { className: 'ofm_forward' },
        h('div', { className: 'ofm_row' },
          h(Switch, { checked: draft?.enabled === true, label: t('forward.enabled'), onChange: () => setDraft(current => ({ ...current, enabled: !(current?.enabled === true) })) }),
          h('span', { className: 'ofm_pill' }, h('span', { className: `ofm_dot ${draft?.running === true ? 'ok' : draft?.error ? 'err' : ''}` }), draft?.running === true ? t('forward.running') : t('forward.stopped'))),
        h('div', { className: 'ofm_row' },
          field(t('forward.host'), h('input', { className: 'ofm_input', style: { maxWidth: 150 }, value: draft?.host ?? '127.0.0.1', onChange: e => setDraft(c => ({ ...c, host: e.target.value })) })),
          field(t('forward.port'), h('input', { className: 'ofm_input', style: { maxWidth: 110 }, inputMode: 'numeric', value: draft?.port ?? '', onChange: e => setDraft(c => ({ ...c, port: Number(e.target.value.replace(/\D/g, '')) || 0 })) })),
          h(Button, { kind: 'primary', disabled: busy || draft?.enabled === undefined, onClick: () => onApply({ forward: { enabled: draft.enabled === true, host: draft.host, port: draft.actualPort ?? draft.port } }) }, t('forward.apply'))),
        draft?.error ? h('div', { className: 'ofm_callout ofm_error' }, t('forward.error').replace('{message}', draft.error)) : null,
        draft?.notice ? h('div', { className: 'ofm_callout' }, t('forward.notice').replace('{message}', draft.notice)) : null,
        draft?.running === true ? h(Fragment, null,
          h('div', { className: 'ofm_row' },
            h('span', { className: 'ofm_note' }, t('forward.baseUrl')),
            h('code', { className: 'ofm_mono', style: { padding: '4px 8px', flex: 1, minWidth: 200 } }, base),
            h(Button, { kind: 'ghost', onClick: () => doCopy('base', base) }, copied === 'base' ? t('forward.copied') : t('forward.copy'))),
          h('div', { className: 'ofm_row' },
            h('span', { className: 'ofm_note' }, t('forward.key')),
            h('code', { className: 'ofm_mono', style: { padding: '4px 8px', flex: 1, minWidth: 200, letterSpacing: shown ? 0 : 1 } }, key === '' ? '…' : shown ? key : '•'.repeat(24)),
            h(Button, { kind: 'ghost', onClick: () => setShown(value => !value) }, shown ? t('forward.hide') : t('forward.show')),
            h(Button, { kind: 'ghost', onClick: () => doCopy('key', key) }, copied === 'key' ? t('forward.copied') : t('forward.copy')),
            h(Button, { kind: 'ghost', title: t('forward.rotateWarn'), onClick: async () => {
              // 失败必须给反馈：api() 超时/后端异常会 reject，不兜底就是
              // unhandled rejection，按钮点了没反应（2026-11-01 审计）。
              try {
                const payload = await post('/forward/rotate')
                setKey(payload.key ?? '')
                setShown(true)
                showToast({ title: t('forward.rotateDone'), tone: 'ok', holdMs: 4000 })
              } catch (error) {
                showToast({ title: t('forward.rotateFail'), body: String(error?.message ?? error).slice(0, 160), tone: 'warn' })
              }
            } }, t('forward.rotate'))),
          h('div', { className: 'ofm_sec', style: { gap: 4 } },
            h('div', { className: 'ofm_row' },
              // 示例命令默认收起：它是这一节里最高的一块，而看的人通常只在第一次
              // 接入时用；复制按钮留在标题行上，收起也点得到。
              h('button', {
                type: 'button', className: 'ofm_secheadtoggle', style: { borderBottom: 0, padding: 0, width: 'auto' },
                'aria-expanded': showCurl ? 'true' : 'false', onClick: () => setShowCurl(current => !current),
              },
              h('span', { className: 'ofm_seccaret', 'aria-hidden': 'true' }, showCurl ? '▾' : '▸'),
              h('span', { className: 'ofm_note' }, t('forward.example'))),
              h(Button, { kind: 'ghost', onClick: () => doCopy('curl', curl) }, copied === 'curl' ? t('forward.copied') : t('forward.copy'))),
            showCurl ? h('pre', { className: 'ofm_mono' }, curl) : null)) : null,
        h('div', { className: 'ofm_sec', style: { gap: 6, marginTop: 12 } },
          h('div', { className: 'ofm_note' }, t('forward.lanTitle')),
          h('div', { className: 'ofm_row' },
            h(Switch, { checked: lan?.enabled === true, label: t('forward.lanEnabled'), onChange: () => setDraft(lanToggle) }),
            h('span', { className: 'ofm_pill' }, h('span', { className: `ofm_dot ${lan?.running === true ? 'ok' : lan?.error ? 'err' : ''}` }), lan?.running === true ? t('forward.lanRunning') : t('forward.lanStopped'))),
          h('div', { className: 'ofm_row' },
            field(t('forward.lanPort'), h('input', { className: 'ofm_input', style: { maxWidth: 110 }, inputMode: 'numeric', value: lan?.port ?? 0, onChange: e => setDraft(c => ({ ...c, lan: { ...(c?.lan ?? {}), port: Number(e.target.value.replace(/\D/g, '')) || 0 } })) })),
            h('span', { className: 'ofm_note' }, t('forward.lanAuto')),
            h(Button, { kind: 'primary', disabled: busy, onClick: () => onApply({ forward: { enabled: draft?.enabled === true, host: draft?.host, port: draft?.port, lan: { enabled: lan?.enabled === true, port: lan?.port ?? 0 } } }) }, t('forward.lanApply'))),
          h('div', { className: 'ofm_callout' }, t('forward.lanWarn')),
          h('div', { className: 'ofm_note' }, t('forward.lanHint')),
          lan?.error ? h('div', { className: 'ofm_callout ofm_error' }, t('forward.lanError').replace('{message}', lan.error)) : null,
          lan?.running === true ? h(Fragment, null,
            h('div', { className: 'ofm_row' },
              h('span', { className: 'ofm_note' }, t('forward.lanUrl')),
              h('code', { className: 'ofm_mono', style: { padding: '4px 8px', flex: 1, minWidth: 200 } }, lanUrl),
              h(Button, { kind: 'ghost', onClick: () => doCopy('lanUrl', lanUrl) }, copied === 'lanUrl' ? t('forward.copied') : t('forward.copy'))),
            lanHosts.length > 1 ? h('div', { className: 'ofm_note' }, t('forward.lanAlso').replace('{list}', lanHosts.slice(1).join('    '))) : null,
            h('div', { className: 'ofm_row' },
              h('span', { className: 'ofm_note' }, t('forward.lanKey')),
              h('code', { className: 'ofm_mono', style: { padding: '4px 8px', flex: 1, minWidth: 200, letterSpacing: lanShown ? 0 : 1 } }, lanKey === '' ? '…' : lanShown ? lanKey : '•'.repeat(24)),
              h(Button, { kind: 'ghost', onClick: () => setLanShown(value => !value) }, lanShown ? t('forward.hide') : t('forward.show')),
              h(Button, { kind: 'ghost', onClick: () => doCopy('lanKey', lanKey) }, copied === 'lanKey' ? t('forward.copied') : t('forward.copy')),
              h(Button, { kind: 'ghost', title: t('forward.lanRotateWarn'), onClick: async () => {
                // ⚠ 与同面板 `/forward/rotate` 对齐（2026-11-04 审查）：那个按钮
                // 2026-11-01 已补 try/catch，这个孪生按钮漏了 —— `api()` 超时/
                // 后端异常会 reject，`onClick` 里没人接就是 unhandled rejection，
                // 用户点了「重新生成」没有任何反应（连错误都看不到）。
                try {
                  const payload = await post('/forward/lan/rotate')
                  setLanKey(payload.key ?? '')
                  setLanShown(true)
                  showToast({ title: t('forward.rotateDone'), tone: 'ok', holdMs: 4000 })
                } catch (error) {
                  showToast({ title: t('forward.rotateFail'), body: String(error?.message ?? error).slice(0, 160), tone: 'warn' })
                }
              } }, t('forward.rotate')))) : null))
    }

    // ── egress outlet ─────────────────────────────────────────────────────────
    // Two ways out: a Clash subscription load-balanced by a spawned mihomo, or
    // one hand-written http/https/socks5 URL. Until this is on AND started,
    // egressFetch sends every request direct — nothing here is load-bearing for
    // plain use. The address is a credential, so it never rides along in the
    // settings payload: this panel shows the masked host and pulls the value
    // itself (`/egress/url`) only when the owner asks to see or copy it.
    function Egress(props) {
      const { settings, t, onApply, busy } = props
      const [draft, setDraft] = useState(settings.egress ?? {})
      useEffect(() => setDraft(settings.egress ?? {}), [settings.egress?.enabled, settings.egress?.mode, settings.egress?.urlLabel, settings.egress?.hasUrl, settings.egress?.active, settings.egress?.error])
      const [urlShown, setUrlShown] = useState(false)
      const [urlValue, setUrlValue] = useState('')
      const [copied, setCopied] = useState('')
      const readUrl = () => api('/egress/url').then(payload => String(payload?.url ?? '')).catch(() => '')
      // Which node url-test is carrying traffic on, and what the last gateway
      // round trip cost. mihomo re-ranks on its own schedule, so while the outlet
      // is on this polls instead of trusting the snapshot that shipped with the
      // settings. `/outlet` reads the controller, so it is only worth calling
      // when an outlet is actually running.
      const live = useAsync(() => api('/outlet'), [settings.egress?.enabled, settings.egress?.active])
      const reloadOutlet = live.reload
      const running = settings.egress?.active === true
      useEffect(() => {
        if (!running) return undefined
        const timer = setInterval(() => reloadOutlet(), 15_000)
        return () => clearInterval(timer)
      }, [running, reloadOutlet])
      const status = running && live.data ? live.data : draft
      const node = typeof status?.node === 'string' ? status.node : ''
      const nodeDelayMs = Number(status?.nodeDelayMs ?? 0)
      const latencyMs = Number(status?.latencyMs ?? 0)
      const subscription = draft?.mode !== 'client'
      const statusLine = text => h('code', { className: 'ofm_mono', style: { padding: '4px 8px', flex: 1, minWidth: 200 } }, text)
      // The stored address is never in the payload this panel was rendered
      // from, so "see it" and "copy it" both cost one on-demand fetch, and the
      // masked form is all this page holds the rest of the time.
      const revealUrl = async () => {
        if (urlShown) { setUrlShown(false); return }
        setUrlValue(await readUrl())
        setUrlShown(true)
      }
      const copyUrl = async () => {
        const value = await readUrl()
        if (value === '') return
        copy(value, ok => {
          if (!ok) return
          setCopied('egressUrl')
          setTimeout(() => setCopied(''), 1600)
        })
      }
      const urlMask = draft?.hasUrl === true ? `${draft?.urlLabel ?? ''}/…` : t('egress.urlNone')
      const apply = () => {
        const patch = { enabled: draft?.enabled === true, mode: subscription ? 'subscription' : 'client', mihomoPath: String(draft?.mihomoPath ?? '') }
        // Empty means "keep the stored address": this panel never received it,
        // so it has nothing to send back, and an empty string would read as
        // "clear it" on the receiving end.
        if (String(draft?.url ?? '') !== '') patch.url = String(draft.url)
        onApply({ egress: patch })
      }
      return h(Panel, null,
        h('div', { className: 'ofm_row' },
          h(Switch, { checked: draft?.enabled === true, label: t('egress.enabled'), onChange: () => setDraft(c => ({ ...c, enabled: !(c?.enabled === true) })) }),
          h('span', { className: 'ofm_pill' }, h('span', { className: `ofm_dot ${draft?.active === true ? 'ok' : draft?.error ? 'err' : ''}` }), draft?.active === true ? t('egress.active') : t('egress.inactive'))),
        h('div', { className: 'ofm_row' },
          h(Switch, { checked: subscription, label: t('egress.modeSubscription'), onChange: () => setDraft(c => ({ ...c, mode: subscription ? 'client' : 'subscription' })) })),
        h('div', { className: 'ofm_row' },
          h('span', { className: 'ofm_note' }, t('egress.url')),
          h('code', { className: 'ofm_mono', style: { padding: '4px 8px', flex: 1, minWidth: 200, letterSpacing: urlShown ? 0 : 1 } },
            urlShown ? (urlValue === '' ? t('egress.urlNone') : urlValue) : urlMask),
          h(Button, { kind: 'ghost', onClick: revealUrl }, urlShown ? t('forward.hide') : t('forward.show')),
          h(Button, { kind: 'ghost', onClick: copyUrl }, copied === 'egressUrl' ? t('forward.copied') : t('forward.copy')),
          // Deleting the address is still a thing the owner may want, and the
          // panel cannot express it by sending back a field it never held — so
          // it says so outright, and the outlet goes down with the credential.
          h(Button, { kind: 'ghost', title: t('egress.urlClearWarn'), disabled: draft?.hasUrl !== true || busy, onClick: () => {
            setUrlShown(false)
            setUrlValue('')
            onApply({ egress: { enabled: false, mode: subscription ? 'subscription' : 'client', mihomoPath: String(draft?.mihomoPath ?? ''), url: '' } })
          } }, t('egress.urlClear'))),
        h('div', { className: 'ofm_row' },
          field(t('egress.urlNew'), h('input', { className: 'ofm_input', style: { flex: 1, minWidth: 260 }, value: draft?.url ?? '', placeholder: t('egress.urlPlaceholder'), onChange: e => setDraft(c => ({ ...c, url: e.target.value })) })),
          h(Button, { kind: 'primary', disabled: busy, onClick: apply }, t('egress.apply'))),
        subscription ? h('div', { className: 'ofm_row' },
          field(t('egress.mihomoPath'), h('input', { className: 'ofm_input', style: { flex: 1, minWidth: 260 }, value: draft?.mihomoPath ?? '', placeholder: 'auto', onChange: e => setDraft(c => ({ ...c, mihomoPath: e.target.value })) })),
          h('span', { className: 'ofm_note' }, t('egress.mihomoHint'))) : null,
        draft?.error ? h('div', { className: 'ofm_callout ofm_error' }, t('egress.error').replace('{message}', draft.error)) : null,
        h('div', { className: 'ofm_note' }, t('egress.direct')),
        running ? h('div', { className: 'ofm_row' },
          h('span', { className: 'ofm_note' }, t('egress.outlet')),
          statusLine(`${draft.outlet ?? ''} · ${draft.mode ?? ''}`)) : null,
        running ? h('div', { className: 'ofm_row' },
          h('span', { className: 'ofm_note' }, t('egress.node')),
          statusLine(node === '' ? t('egress.measuring') : nodeDelayMs > 0 ? `${node} · ${nodeDelayMs}ms` : node)) : null,
        running ? h('div', { className: 'ofm_row' },
          h('span', { className: 'ofm_note' }, t('egress.latency')),
          statusLine(latencyMs > 0 ? `${(latencyMs / 1000).toFixed(2)}s` : t('egress.measuring'))) : null)
    }

    const field = (label, control) => h('label', { className: 'ofm_field' }, h('span', null, label), control)

    // ── preferences ───────────────────────────────────────────────────────────
    function Preferences(props) {
      const { summary, t, onApply, busy } = props
      const settings = summary.settings
      const [draft, setDraft] = useState(settings)
      const [reloading, setReloading] = useState(false)
      const [reloadError, setReloadError] = useState('')
      useEffect(() => setDraft(settings), [summary])
      // ★ 热重载按钮（用户 2026-11-05 要求放回首页插件设置）：本机以前开过
      // 自动重载，NAS 没按钮也不重载，改 pack.js 后只能重启。这里手动触发
      // POST /reload（后端先回 202 再异步换 fiber，不会卡住响应）。
      const hotReload = async () => {
        if (reloading) return
        setReloading(true); setReloadError('')
        try {
          await post('/reload', undefined, 15_000)
          // 重载会 dispose 当前 fiber，本页随后由 SSE 通知提示刷新；
          // 这里只把按钮复位，不做 location.reload（会打断用户操作）。
          setReloading(false)
        } catch (error) {
          setReloading(false)
          setReloadError(t('reload.failed').replace('{reason}', String(error?.message ?? error)))
        }
      }
      return h(Panel, null,
        h('div', { className: 'ofm_row', style: { gap: 20 } },
          h(Switch, { checked: settings.enabled !== false, label: t('pref.enabled'), onChange: () => onApply({ enabled: !(settings.enabled !== false) }) }),
          h(Switch, { checked: settings.exposeRegionModels !== false, label: t('pref.exposeRegion'), onChange: () => onApply({ exposeRegionModels: !(settings.exposeRegionModels !== false) }) })),
        // 「隐藏匿名与 Kilo 免费模型」只在**模型清单**顶部出现一次（用户
        // 2026-11-03）：它改的是清单的显示，放在清单旁边才看得见效果；这里
        // 再放一枚就是同一个开关的两个入口，改一处另一处的状态还要跟着同步。
        h('div', { className: 'ofm_row' },
          field(t('pref.interval'), h('input', { className: 'ofm_input', style: { maxWidth: 100 }, value: draft?.probeIntervalMinutes ?? 15, onChange: e => setDraft(c => ({ ...c, probeIntervalMinutes: Number(e.target.value.replace(/\D/g, '')) || 0 })) })),
          field(t('pref.maxTokens'), h('input', { className: 'ofm_input', style: { maxWidth: 120 }, value: draft?.defaultMaxTokens ?? 524288, onChange: e => setDraft(c => ({ ...c, defaultMaxTokens: Number(e.target.value.replace(/\D/g, '')) || 0 })) })),
          h(Button, { kind: 'primary', disabled: busy, onClick: () => onApply({ probeIntervalMinutes: draft.probeIntervalMinutes, defaultMaxTokens: draft.defaultMaxTokens }) }, t('forward.apply'))),
        // 热重载：手动按钮 + 自动开关（默认关）。开关经 onApply 走
        // POST /settings，后端会同步文件监听（watchPackage）。
        h('div', { className: 'ofm_row', style: { gap: 12, flexWrap: 'wrap' } },
          h(Button, { kind: 'ghost', disabled: reloading || busy, onClick: () => void hotReload() },
            reloading ? t('reload.reloading') : t('reload.now')),
          h(Switch, {
            checked: settings.autoReloadWatch === true,
            label: t('reload.auto'),
            onChange: () => onApply({ autoReloadWatch: !(settings.autoReloadWatch === true) }),
          })),
        reloadError === '' ? null : h('div', { className: 'ofm_note' }, reloadError))
    }




    // ── 渠道接入页 ────────────────────────────────────────────────────────
    // Real channel logos carried over from the upstream Channel Pack client (see
    // vendor/channel-pack/NOTICE.md) — the same artwork users know from those
    // products, embedded so no network fetch is involved. Channels without an
    // entry fall back to their two-letter tile.
    const CHANNEL_ICONS = {
      'antigravity': 'data:image/png;base64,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',
      'codearts': 'data:image/png;base64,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',
      'buddy': 'data:image/png;base64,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',
      'workbuddy': 'data:image/png;base64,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',
      'qodercn': 'data:image/png;base64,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',
      // 千问办公官方图标（用户提供的 600×600 源图，居中裁切缩放到 96×96）。
      'qwenwork': 'data:image/png;base64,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',
      'qoder': 'data:image/png;base64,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',
      'cline': 'data:image/png;base64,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',
      'raccoon': 'data:image/png;base64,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',
      'zcode': 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAgklEQVR42u3XsRGAIAyF4UxgYe0g7j+FpZtgRwN36stLAhruqP+v4ICIdNaybsViy92yCj+CeMW7CO94gwgFRMUrIgFTAPbzgPe/Aa5nAInTAGicAtDE1QBtXAVgxGEAeuIpAFYYArDj81xEoQDLd+A1ID8k3wTkXDDEaDbEcBo1nl/XXoK4yMqvMgAAAABJRU5ErkJggg==',
    }

    /** The plugin's own brand mark (user-supplied artwork, 128px JPEG). */
    const BRAND_ICON = 'data:image/jpeg;base64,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'

    /**
     * The thirteen account channels enabled by OFM. Identity is static (it is
     * the product, not a reading), so the grid renders instantly and only the
     * *state* comes from the pack over RPC. `accent` drives each card's stripe
     * and logo tile; `login` picks the flow the card offers.
     */
    /**
     * ★ 账号轮询的固定切换阈值（用户 2026-11-04：「轮询次数固定 10，不再显示了
     * 设置轮询次数了」）。
     *
     * 固定值而非可配置项：那个输入框只服务一个几乎没人会调的旋钮，却占着顶部卡片
     * 一行、还要求用户先理解「连续 N 次」是什么意思。10 次既够摊薄单账号的抖动，
     * 又不至于让另一个号等太久。
     *
     * ⚠️ 与后端 `ACCOUNT_STRATEGY_STICKY_LIMIT_DEFAULT` 必须是同一个数：前端只在
     * 「用户拨开关」时把它写下去，**不改**已有值（见 `applyStrategy` 的说明）。
     */
    const ACCOUNT_STICKY_LIMIT = 10
    const CHANNEL_PROVIDERS = [
      { id: 'codearts', name: 'CodeArts', org: '华为云', accent: '#C7000B', note: 'DeepSeek · GLM · openPangu，每日免费额度', login: 'browser' },
      { id: 'buddy', name: 'WorkBuddy 国内版', org: '腾讯 · copilot.tencent.com', accent: '#0A7AFF', note: 'CodeBuddy 同一端点：DeepSeek · Kimi · GLM 免费线，每日积分', login: 'browser' },
      { id: 'workbuddy', name: 'WorkBuddy 国际版', org: '腾讯 · workbuddy.ai', accent: '#0B63CE', note: '国际版端点：独立账号与积分体系', login: 'browser' },
      { id: 'qoder', name: 'Qoder', org: '阿里系', accent: '#615CED', note: '每日 100 Credits，加密推理端点', login: 'browser' },
      { id: 'qodercn', name: 'Qoder 中国版', org: '阿里系', accent: '#7A6CF0', note: '中国版端点与模型池', login: 'browser' },
      // 2026-12-01：千问办公（阿里 QwenWork 个人版）。与 Qoder 同一套设备码协议、
      // 同一个 client_id，但域名/cosy 版本/用量端点都不同；**没有**签到与活动端点
      //（上游就没有，别给它加 claim 能力，否则面板会出现永远失败的签到按钮）。
      { id: 'qwenwork', name: '千问办公', org: '阿里系 · QwenWork', accent: '#8B5CF6', note: '设备码登录，模型与倍率以上游目录为准', login: 'browser' },
      { id: 'trae', name: 'TRAE', org: '字节', accent: '#00BFA6', note: '手机号登录', login: 'browser' },
      { id: 'cline', name: 'Cline', org: 'Cline', accent: '#5B5BD6', note: 'Cline 账号免费额度', login: 'browser' },
      // 2026-11-20：扫码链路失效并下线，Loomy 只剩短信验证码登录。
      { id: 'loomy', name: 'Loomy', org: '讯飞', accent: '#2F6BFF', note: '短信验证码登录（余额查询）', login: 'sms' },
      { id: 'raccoon', name: 'Raccoon', org: '商汤', accent: '#00A6A6', note: '手机号登录', login: 'browser' },
      { id: 'minimax', name: 'MiniMax Code', org: 'MiniMax', accent: '#E4007F', note: '设备码 + PKCE，每日签到', login: 'browser' },
      { id: 'zcode', name: 'ZCode', org: '智谱', accent: '#3B6EF6', note: '浏览器登录（需本机可开浏览器）', login: 'browser' },
      // 2026-11-01：接入远端模型目录（fetchAvailableModels，Antigravity 规格），
      // 卡片恢复「刷新模型」按钮；首拉失败时适配器回落静态兜底表。
      { id: 'antigravity', name: 'Antigravity', org: 'Google', accent: '#4285F4', note: 'Google Antigravity 免费线', login: 'browser' },
      { id: 'commandcode', name: 'Command Code', org: 'Command Code', accent: '#111827', note: '浏览器授权，自动回调', login: 'browser' },
      { id: 'officeace', name: 'OfficeAce 果办', org: '华为云', accent: '#C7000B', note: '浏览器授权，自动回调', login: 'browser' },
      { id: 'autoclaw', name: 'AutoClaw', org: '智谱', accent: '#3D5AFE', note: '手机号 + 短信验证码登录，国内站', login: 'browser' },
    ]

    /** 与现有 RPC 的能力对应：余额、每日领取及独立签到状态分别判断。 */
    const CHANNEL_CREDITS = {
      codearts: { claim: true },
      buddy: { claim: true, status: true },
      workbuddy: {},
      qoder: { claim: true },
      qodercn: { claim: true },
      // 千问办公：上游无签到/活动端点（magpie 同样标 checkin:false），能力表留空。
      qwenwork: {},
      trae: { claim: true },
      cline: { unit: 'dollars' },
      // loomy 签到已移除（2026-11-06）：只剩余额查询（credits.balances）。
      loomy: {},
      // 2026-11-19：商汤的「签到」= 把当天 300 分从「当日 24:00 失效」续成
      // 7 天（`GET /office/v3/setting_info`，不产新积分）。此前写 `{}` 是因为
      // 当时判定「无签到端点、服务端自动发放」—— 发放确实无端点，但**续期**有，
      // 不做就等于每天白丢 300 分（用户实测账单：连续 7 天全部当日清零）。
      raccoon: { claim: true },
      minimax: { claim: true, status: true },
      zcode: { claim: true, unit: 'tokens' },
      antigravity: { unit: 'quota', quota: true },
      // 2026-10-24 补齐：这三家有真实的额度/签到接口，只是此前没接进面板。
      commandcode: {},
      // OfficeAce 是**积分制**（上游 `GET /v1/subscription` 的 skus[].quotas
      // 含 officeace_points，另有 bonus_skus：新用户 4000 + 每日签到 100）。
      // 2026-10-25：领取端点已接入（`POST /v1/subscription/bonus/claim`，
      // 上游一次调用把当天所有可领奖励一起发下来，幂等由上游保证）。
      officeace: { claim: true },
      // AutoClaw 是**积分制**：`GET {userapi}/agent-assetmgr/api/v2/wallets`
      // （v1 降级）；签到是「完成客户端任务」通用入口的一个 task_id
      // （`autoclaw-task-complete` + `task_id=daily_signin`），
      // 成功判据是 body 里的 reward_points/success，不能只看 HTTP 200。
      autoclaw: { claim: true },
    }

    /**
     * The host RPC the pack registered at `/api/channel-pack`.
     *
     * The pack's own browser half used the shell's connection service; this page
     * does the same instead of proxying through our JSON API, so channel traffic
     * keeps the connection's admission and the credential store stays the only
     * place a token exists. `connection` is read opportunistically: a shell that
     * explaining itself instead of breaking.
     */
    function sameChannelTransport(left, right) {
      return left === right || (left !== null && right !== null
        && typeof left === 'object' && typeof right === 'object'
        && left.connection === right.connection && left.call === right.call)
    }

    function channelTransport(rpc) {
      return typeof rpc?.transport === 'function' ? rpc.transport() : rpc
    }

    function useChannelRpc(ctx) {
      const ctxRef = useRef(ctx)
      ctxRef.current = ctx
      const readTransport = useCallback(() => {
        const current = ctxRef.current
        let connection
        try { connection = current?.connection } catch { /* service not provided yet */ }
        if (connection === undefined || connection === null) {
          try { connection = current?.get?.('connection') } catch { /* service not provided yet */ }
        }
        try {
          const call = connection?.rpc?.call
          return typeof call === 'function' ? { connection, call } : null
        } catch { return null }
      }, [])
      const [transport, setTransport] = useState(readTransport)
      useEffect(() => {
        let alive = true
        const check = () => {
          if (!alive) return
          const next = readTransport()
          setTransport(previous => sameChannelTransport(previous, next) ? previous : next)
        }
        check()
        const timer = setInterval(check, 500)
        return () => { alive = false; clearInterval(timer) }
      }, [readTransport])
      // Context wrappers do not invalidate readers; actual transport replacement does.
      const rpc = useCallback(async (method, payload, timeoutMs = 60_000) => {
        const latest = readTransport()
        if (latest === null) throw new Error('no-connection')
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), timeoutMs)
        try {
          const result = await latest.call.call(latest.connection.rpc, '/api', 'channel-pack', { method, payload }, controller.signal)
          if (result?.ok === true) return result.value
          if (result?.ok === false) throw new Error(result.error?.message ?? result.error?.code ?? 'rpc-failed')
          return result
        } finally { clearTimeout(timer) }
      }, [readTransport, transport])
      rpc.transport = readTransport
      return { available: transport !== null, rpc }
    }

    const ZCODE_PROVIDER_KEY = 'ofm:zcode:login-provider'
    function closeLoginPopup(popup) {
      try { if (popup && !popup.closed) popup.close() } catch { /* best effort */ }
    }

    /** 未来的毫秒时刻 → 「剩余 x 天/x 小时/x 分钟」人读文本。 */
    function remainingText(ts, locale) {
      const zh = String(locale ?? '').toLowerCase().startsWith('zh')
      const seconds = Math.max(1, Math.round((ts - Date.now()) / 1000))
      if (seconds < 60) return zh ? `${seconds} 秒后到期` : `expires in ${seconds}s`
      const minutes = Math.round(seconds / 60)
      if (minutes < 60) return zh ? `${minutes} 分钟后到期` : `expires in ${minutes}m`
      const hours = Math.round(minutes / 60)
      if (hours < 48) return zh ? `${hours} 小时后到期` : `expires in ${hours}h`
      return zh ? `${Math.round(hours / 24)} 天后到期` : `expires in ${Math.round(hours / 24)}d`
    }

    /** Human text for a millisecond timestamp, or the long-lived marker. */
    function expiryText(entry, t) {
      if (!Number.isFinite(entry?.expiresAt) || entry.expiresAt <= 0) return t('chan.expires.never')
      // expiresAt 是**未来**的到期时刻（凭据 expire_time），不能用 ago()：
      // ago 算 Date.now()-ts 且 Math.max(1,…)，未来时刻差为负 → 恒显示
      // 「1 秒前」（2026-11-01 审计实测）。已过期/临近的按剩余时长展示。
      if (entry.expiresAt <= Date.now()) return t('chan.expires.expired')
      return remainingText(entry.expiresAt, t.locale)
    }

    /**
     * 把 token 数格式化成人读缩写（`3000000` → `3.0M`）。
     *
     * ⚠️ 放在**前端**而不是后端：精度与缩写属于展示决定，
     * 不同屏宽/语言可能想要不同形态。后端只传原始 `amount` + `unit`。
     *
     * ⚠️ 提到 `ChannelCard` **外面**：签到汇总与签到表格也要用它
     * （用户 2026-10-27 加的两处），留在组件内会变成两处重复实现。
     */
    function formatTokens(amount) {
      const n = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0
      if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`
      if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
      if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
      return String(Math.trunc(n))
    }

    /**
     * 一家渠道的余额短标签：把 `usage.badge` 的逐账号读数折成一行看得懂的数。
     *
     * 口径与渠道卡一致：非配额制 = 各账号可用总余额相加；配额制（Antigravity /
     * antigravity 按资源包给 remainingFraction）= **最小**的那一档剩余百分比 —— 链路的
     * 可用性由最紧的一档决定，报合计会让人以为还能用很久。
     */
    function quotaSummaryOf(t, provider, payload) {
      const capability = CHANNEL_CREDITS[provider] ?? {}
      const accounts = Array.isArray(payload?.accounts) ? payload.accounts : []
      if (capability.quota === true) {
        const fractions = accounts.flatMap(row => (row.balance?.packages ?? [])
          .map(pkg => Number(pkg.remaining))
          .filter(value => Number.isFinite(value)))
        if (fractions.length === 0) return null
        return { text: `${Math.min(...fractions)}%`, title: t('chan.credits.quota'), tone: Math.min(...fractions) <= 10 ? 'low' : '' }
      }
      const totals = accounts.map(row => Number(row.balance?.total)).filter(value => Number.isFinite(value))
      if (totals.length === 0) return null
      const sum = totals.reduce((acc, value) => acc + value, 0)
      const text = capability.unit === 'dollars' ? `$${sum.toFixed(sum >= 100 ? 0 : 2)}`
        : capability.unit === 'credits' ? String(Math.trunc(sum))
          : formatTokens(sum)
      return { text, title: t(capability.unit === 'dollars' ? 'chan.credits.dollars' : capability.unit === 'tokens' ? 'chan.credits.tokens' : 'chan.credits.left'), tone: sum <= 0 ? 'low' : '' }
    }

    /**
     * 渠道卡片「登录两阶段」hook（2026-11-06 审计 #22 拆分第一步，行为零变更）：
     * 阶段一 startLogin —— 点击瞬间保留 transient activation，account.create 拿
     *   accountId/loginUrl，popup 导航或 open-external 打开；autoclaw 短信形态
     *   回 flowId 走卡片内嵌表单。
     * 阶段二 poll —— 3s 轮询占位条目，10 分钟超时；成功后刷新账号/积分/余额。
     * busy/notice 由调用方传入（与卡片其余 action 共用同一状态）。
     */
    function useChannelLogin(deps) {
      const { channel, rpc, post, t, onError, channelTransport, notifyChanged, onChanged,
              loadAccounts, loadCredits, loadBalances, flashNotice, setOpen,
              zcodeProvider, busy, setBusy, notice, setNotice } = deps
      const [login, setLogin] = useState(null)
      const loginAttempt = useRef(null)
      const [smsPhone, setSmsPhone] = useState('')
      const [smsCode, setSmsCode] = useState('')
      const [smsSentAt, setSmsSentAt] = useState(0)
      const [smsBusy, setSmsBusy] = useState(false)
      const [smsMessage, setSmsMessage] = useState('')
      // 短信重发倒计时走针（2026-11-06 审计 #29）：smsSentAt 是时间戳，组件不会
      // 因时间流逝而重渲染，需要独立的 1s tick 驱动倒计时文案。
      const [smsTick, setSmsTick] = useState(0)
      useEffect(() => {
        if (smsSentAt === 0) return undefined
        const timer = setInterval(() => setSmsTick(v => v + 1), 1000)
        return () => clearInterval(timer)
      }, [smsSentAt])

      const startLogin = async () => {
        if (loginAttempt.current && !loginAttempt.current.cancelled) return
        const attempt = { popup: null, cancelled: false, transport: channelTransport(rpc) }
        const current = () => !attempt.cancelled && sameChannelTransport(attempt.transport, channelTransport(rpc))
        loginAttempt.current = attempt
        setBusy('add'); setNotice('')
        // Reserve inside the click; a delayed RPC would lose transient activation.
        try {
          attempt.popup = window.open('about:blank', '_blank')
          if (attempt.popup) attempt.popup.opener = null
        } catch { closeLoginPopup(attempt.popup); attempt.popup = null }
        try {
          const value = await rpc('account.create', {
            provider: channel.id,
            ...channel.id === 'zcode' ? { zcodeProvider } : {},
          }, 90_000)
          if (!current()) { attempt.cancelled = true; closeLoginPopup(attempt.popup); return }
          const accountId = value?.accountId
          const url = value?.loginUrl
          if (typeof accountId !== 'string' || accountId === '') throw new Error('bad-answer')
          if (typeof url === 'string' && url !== '') {
            const target = new URL(url)
            if (url.length > 2048 || !['http:', 'https:'].includes(target.protocol) || target.username || target.password) throw new Error('bad-login-url')
            let opened = false
            try {
              if (attempt.popup && !attempt.popup.closed) {
                attempt.popup.location.replace(url)
                opened = true
                attempt.popup = null
              }
            } catch { /* the host can open it instead */ }
            closeLoginPopup(attempt.popup); attempt.popup = null
            if (!opened) {
              try { opened = (await post('/open-external', { url }, 15_000))?.opened === true } catch { /* manual link remains available */ }
            }
            // ⚠ 先判取消再兜底打开（2026-11-06 审计 #32）：await 期间 transport 被
            // 替换时若继续 window.open，用户会看到一个已打开的登录页而卡片无任何提示。
            if (!current()) { attempt.cancelled = true; return }
            if (!opened) {
              try { window.open(url, '_blank', 'noopener') } catch { /* the modal offers the link too */ }
            }
          } else { closeLoginPopup(attempt.popup); attempt.popup = null }
          // 卡片内嵌登录（2026-10-30）：autoclaw 短信不再弹本地页
          //（127.0.0.1 远程浏览器打不开），account.create 直接回 flowId 与二维码，
          // 由本卡片渲染并经 DSH 路由驱动。url 存在与否区分两种形态。
          // 2026-11-20：loomy 改为短信内嵌（扫码链路失效并下线）。
          // 2026-11-20：Loomy 改为短信内嵌（扫码链路已失效并下线），
          // 与 autoclaw 共用同一套两段式表单，仅端点前缀不同。
          const loginKind = value?.loginKind === 'autoclaw-sms' || value?.loginKind === 'loomy-sms'
            ? value.loginKind
            : null
          setLogin({
            accountId,
            url: typeof url === 'string' ? url : '',
            loginKind,
            flowId: loginKind === null ? '' : String(value?.flowId ?? ''),
            startedAt: Date.now(),
          })
          setOpen('accounts')
        } catch (error) {
          closeLoginPopup(attempt.popup)
          if (current()) onError(channel, error)
        } finally {
          if (loginAttempt.current === attempt && !attempt.cancelled) {
            loginAttempt.current = null
            setBusy('')
          }
        }
      }

      // Poll the placeholder until its credential lands. Ten minutes matches the
      // window the pack keeps a pending login link alive for.
// 卡片内嵌形态（autoclaw）另外驱动服务端轮询：
      // 所以它的间隔独立（1.2s 发一次，服务端自己做单飞合并）。

      useEffect(() => {
        if (login === null) return undefined
        let alive = true
        const timer = setInterval(async () => {
          if (Date.now() - login.startedAt > 10 * 60_000) {
            if (alive) { setLogin(null); setNotice(t('chan.login.expired')) }
            return
          }
          try {
            const value = await rpc('login.poll', { accountId: login.accountId, provider: channel.id })
            if (!alive) return
            if (value?.done === true) {
              setLogin(null)
              if (value.success === false) {
                setNotice(t('chan.login.failed').replace('{reason}', value.error ?? '未知原因'))
              } else {
                flashNotice(t('chan.login.done').replace('{login}', value.login ?? ''))
                notifyChanged()
                void loadAccounts()
                void loadCredits()
                void loadBalances(true)
              }
            } else if (typeof value?.error === 'string' && value.error !== '') {
              setLogin(null)
              setNotice(t('chan.login.failed').replace('{reason}', value.error))
            }
          } catch { /* the link may still complete; keep polling */ }
        }, 3000)
        return () => { alive = false; clearInterval(timer) }
      }, [login, rpc, channel.id, t, onChanged, loadAccounts, loadCredits, loadBalances])



      // The pack's login is two-phase: `account.create` returns the URL to open
      // *immediately* (a popup opened after a 30-second await is blocked), then
      // the browser flow finishes in the background and `login.poll` sees the
      // credential appear. The placeholder account is real from the first
      // moment, so the card can poll against it.
      useEffect(() => {
        if (loginAttempt.current?.cancelled) {
          loginAttempt.current = null
          setBusy(value => value === 'add' ? '' : value)
        }
        return () => {
          const attempt = loginAttempt.current
          if (attempt) { attempt.cancelled = true; closeLoginPopup(attempt.popup) }
        }
      }, [channel.id])
      useEffect(() => {
        const attempt = loginAttempt.current
        if (!attempt || sameChannelTransport(attempt.transport, channelTransport(rpc))) return
        attempt.cancelled = true
        closeLoginPopup(attempt.popup)
        loginAttempt.current = null
        setBusy(value => value === 'add' ? '' : value)
      }, [rpc])
      return { login, setLogin, startLogin,
               smsPhone, setSmsPhone, smsCode, setSmsCode, smsSentAt, setSmsSentAt,
               smsBusy, setSmsBusy, smsMessage, setSmsMessage, smsTick }
    }

    function ChannelCard(props) {
      const { channel, status, rpc, t, onError, onChanged, auto, onAutoRefresh, cardIndex = 0 } = props
      // ⚠️ 卡片侧「通知其它组件」的统一出口（2026-11-01 复审）：事件带
      // provider —— 广播原本在页面层且不带载荷，15 张卡全部响应，一次动作
      // 最多 20 个并发 credits.balances（各 90s 超时）。守卫在卡片的
      // ofm:channels 监听器里；无 detail 的旧事件（测试桩）保持全量刷新。
      const notifyChanged = () => {
        onChanged()
        try { window.dispatchEvent(new CustomEvent('ofm:channels', { detail: { provider: channel.id } })) } catch { /* no window */ }
      }
      const [open, setOpen] = useState(null)
      const [accounts, setAccounts] = useState(undefined)
      const [models, setModels] = useState(undefined)
      const [credits, setCredits] = useState(undefined)
      // 实时积分：每个账号的剩余余额（credits.balances），卡片汇总 + 账号行
      // 逐条展示；随账号列表与领积分动作刷新，另有一个慢轮询兜底。
      const [balances, setBalances] = useState(undefined)
      const [busy, setBusy] = useState('')
      const [notice, setNotice] = useState('')
      // 成功类提示必须**自动消失**：旧实现只 setNotice 不清除，于是登录成功后
      // 卡片底部永远挂着一行「已接入：xxx」，与头部状态行重复；用户点「续期」
      // 走 accountAction（内部 setNotice('')）才顺带清掉 —— 表现为「点续期后消失」。
      const noticeTimer = useRef(null)
      useEffect(() => () => { if (noticeTimer.current) clearTimeout(noticeTimer.current) }, [])
      const flashNotice = useCallback((text) => {
        setNotice(text)
        if (noticeTimer.current) clearTimeout(noticeTimer.current)
        noticeTimer.current = setTimeout(() => setNotice(''), 4000)
      }, [])
      const modelBatchPending = useRef(false)
      const [balanceError, setBalanceError] = useState('')
      const [balanceLoading, setBalanceLoading] = useState(false)
      const balancePending = useRef(null)
      const balanceGeneration = useRef(0)
      const claimPending = useRef(false)
      const creditCapability = CHANNEL_CREDITS[channel.id]
      const [zcodeProvider, setZcodeProvider] = useState(() => {
        try { return window.localStorage?.getItem(ZCODE_PROVIDER_KEY) === 'zai' ? 'zai' : 'bigmodel' } catch { return 'bigmodel' }
      })
      const chooseZcodeProvider = value => {
        if (value !== 'bigmodel' && value !== 'zai') return
        setZcodeProvider(value)
        try { window.localStorage?.setItem(ZCODE_PROVIDER_KEY, value) } catch { /* preference still applies this session */ }
      }
      const balanceLabel = creditCapability?.unit === 'tokens' ? t('chan.credits.tokens')
        : creditCapability?.unit === 'dollars' ? t('chan.credits.dollars')
          : creditCapability?.quota ? t('chan.credits.quota') : t('chan.credits.left')

      const accountsCount = status?.accounts?.total ?? 0
      const enabledCount = status?.accounts?.enabled ?? 0
      const modelsTotal = status?.models?.total ?? 0
      const modelsOff = status?.models?.disabled ?? 0
      const connected = enabledCount > 0
      const chanState = status?.closed === true ? 'off' : connected ? 'on' : 'idle'
      const stateText = status?.closed === true ? t('chan.state.closed') : connected ? t('chan.state.on') : t('chan.state.off')

      const loadAccounts = useCallback(async () => {
        try {
          const value = await rpc('account.list', { provider: channel.id })
          setAccounts(value?.accounts ?? [])
        } catch (error) { setAccounts([]); onError(channel, error) }
      }, [rpc, channel.id, onError])
      const loadModels = useCallback(async () => {
        try {
          const value = await rpc('model.list', { provider: channel.id })
          setModels(value?.models ?? [])
        } catch (error) { setModels([]); onError(channel, error) }
      }, [rpc, channel.id, onError])
      const loadCredits = useCallback(async () => {
        if (!CHANNEL_CREDITS[channel.id]?.status) return
        try {
          const value = await rpc('credits.status', { provider: channel.id })
          setCredits(value?.accounts ?? [])
        } catch { setCredits([]) }
      }, [rpc, channel.id])
      const loadBalances = useCallback((afterWrite = false) => {
        // （2026-11-01 复审曾在此加「空对象不发请求」守卫，回退：后端
        // credits.balances 对 workbuddy/raccoon/commandcode 都有真实分支
        // （productById buddy 系 / 4214 / 3934），channel-credits-ui-test
        // 也把它们列为「必须查询余额」的契约面。空对象 `{}` 只表示
        // 无 claim/status 能力，balances 能力在后端分派表里。）
        if (!CHANNEL_CREDITS[channel.id] || !rpc) return Promise.resolve()
        const pending = balancePending.current
        if (!afterWrite && pending?.provider === channel.id && pending.rpc === rpc) return pending.promise
        const generation = ++balanceGeneration.current
        const request = { provider: channel.id, rpc }
        balancePending.current = request
        setBalanceLoading(true); setBalanceError('')
        request.promise = (async () => {
          try {
            const value = await rpc('credits.balances', { provider: channel.id, ...afterWrite ? { force: true } : {} }, RPC_TIMEOUT.heavy)
            if (generation === balanceGeneration.current) setBalances(value?.accounts ?? [])
          } catch (error) {
            if (generation === balanceGeneration.current) {
              setBalances([])
              setBalanceError(String(error?.message ?? error))
            }
          } finally {
            if (generation === balanceGeneration.current) setBalanceLoading(false)
            if (balancePending.current === request) balancePending.current = null
          }
        })()
        return request.promise
      }, [rpc, channel.id])
      // ── 登录两阶段（2026-11-06 审计 #22 拆分第一步）：state/effect 全在 hook 内，行为等价 ──
      const { login, setLogin, startLogin,
              smsPhone, setSmsPhone, smsCode, setSmsCode, smsSentAt, setSmsSentAt,
              smsBusy, setSmsBusy, smsMessage, setSmsMessage, smsTick } =
        useChannelLogin({ channel, rpc, post, t, onError, channelTransport, notifyChanged, onChanged,
                          loadAccounts, loadCredits, loadBalances, flashNotice, setOpen,
                          zcodeProvider, busy, setBusy, notice, setNotice })
      useEffect(() => {
        setBalances(undefined); setBalanceError('')
        void loadBalances()
        return () => { balanceGeneration.current++; balancePending.current = null }
      }, [loadBalances])
      // A slow heartbeat keeps the numbers honest while the page sits open:
      // balances move whenever a model is used elsewhere, and a stale credit
      // count reads as "I have more quota than I do".
      useEffect(() => {
        if (!CHANNEL_CREDITS[channel.id]) return undefined
        // 2026-11-06 审计：15 张卡的无抖动 90s 定时器会同刻惊群（同一秒内 15 个
        // credits.balances 并发打向宿主）。按卡片序号错峰：挂载即查不变（那是
        // useEffect 前一段的事），之后的周期触发错开 (index%12)*7.5s 相位、
        // 周期仍 90s。两个句柄都在 cleanup 里清。
        const phase = (cardIndex % 12) * 7_500
        const first = setTimeout(() => { void loadBalances() }, phase + 90_000)
        const timer = setInterval(() => { void loadBalances() }, 90_000)
        return () => { clearTimeout(first); clearInterval(timer) }
      }, [channel.id, loadBalances])
      const balanceOf = accountId => {
        const row = (balances ?? []).find(entry => entry.accountId === accountId)
        return row?.balance === null || row?.balance === undefined ? null : row.balance
      }
      const balancesTotal = (balances ?? []).reduce((sum, row) => sum + (Number.isFinite(row.balance?.total) ? row.balance.total : 0), 0)
      const balancesKnown = (balances ?? []).some(row => Number.isFinite(row.balance?.total))
      const balanceFailures = (balances ?? []).filter(row => row.error || !Number.isFinite(row.balance?.total)).length

      // Refetch what is on screen whenever the pack reports a change for this
      // channel: an account added in another tab, a completed background login,
      // a claim that moved the numbers.
      useEffect(() => {
        const onEvent = event => {
          // 事件带 provider 时只刷对应卡片；无 provider（兼容旧调用）才全刷。
          const provider = event?.detail?.provider
          if (typeof provider === 'string' && provider !== '' && provider !== channel.id) return
          if (open === 'accounts') { void loadAccounts(); void loadCredits() }
          if (open === 'models') void loadModels()
          void loadBalances()
        }
        window.addEventListener('ofm:channels', onEvent)
        return () => window.removeEventListener('ofm:channels', onEvent)
      }, [open, loadAccounts, loadModels, loadCredits, loadBalances, channel.id])

      const toggle = async fold => {
        if (open === fold) { setOpen(null); return }
        setOpen(fold)
        if (fold === 'accounts') { setAccounts(undefined); await loadAccounts(); void loadCredits(); void loadBalances() }
        if (fold === 'models') { setModels(undefined); await loadModels() }
      }

      /**
       * 提交粘贴的凭据。
       *
       * 走后端 `account.adopt` —— 它用各渠道自己的解析函数做形状校验，
       * 避免「UI 收下了、适配器用不了」的半残凭据。
       */
      /** 账号行显示名：nickname 空串/null 都回退 id（autoclaw 旧凭据 nickname=''）。 */
      const displayNameOf = row => {
        const nickname = typeof row?.nickname === 'string' ? row.nickname.trim() : ''
        return nickname !== '' ? nickname : String(row?.id ?? '')
      }

      const accountAction = async (key, accountId, fn) => {
        setBusy(key); setNotice('')
        try { await fn() } catch (error) { onError(channel, error) } finally { setBusy('') }
      }

      const setAllModels = async disabled => {
        if (busy !== '' || modelBatchPending.current || !rpc || !models?.length) return
        modelBatchPending.current = true
        try {
          await accountAction(disabled ? 'models:hide' : 'models:show', '', async () => {
            await rpc('model.setAllDisabled', { provider: channel.id, disabled })
            await loadModels()
            notifyChanged()
          })
        } finally { modelBatchPending.current = false }
      }

      /**
       * 「重新获取模型」：强制让渠道适配器去**远端**重拉目录（模型列表 + 倍率 +
       * 思考档位），然后重画本卡片。
       *
       * 与上面的全开/全关共用一个 pending 锁：两者都改模型目录，并发点会让
       * 两次 `loadModels` 的结果互相覆盖。
       */
      /**
       * 渲染一个模型的额度标签（绿=还剩多少 / 红=已用尽）。
       *
       * 后端传的是 `{ kind: 'remaining', amount, unit }` 这类结构化数据，
       * 文案与数值格式都在这里决定 —— 换语言或改措辞只动 i18n，不动后端。
       */
      const quotaBadge = model => {
        const quota = model?.quota
        if (!quota || typeof quota !== 'object') return null
        const exhausted = quota.kind === 'exhausted'
        // percent 单位（Antigravity 按模型分桶的 remainingFraction）：显示
        // 「剩 85%」，不走 formatTokens（那会把 85 显示成 token 数）。
        const text = exhausted
          ? t('chan.model.quotaExhausted')
          : quota.unit === 'percent'
            ? t('chan.model.quotaRemainingPercent').replace('{n}', String(quota.amount))
            : t('chan.model.quotaRemaining').replace('{n}', formatTokens(quota.amount))
        if (text === '') return null
        return h('span', {
          className: 'ofm_creditbadge strong ofm_quotabadge' + (exhausted ? ' exhausted' : ''),
          title: exhausted ? t('chan.model.quotaExhaustedHint') : t('chan.model.quotaHint'),
        }, text)
      }

      const refetchModels = async () => {
        if (busy !== '' || modelBatchPending.current || !rpc) return
        modelBatchPending.current = true
        try {
          await accountAction('models:refetch', '', async () => {
            const value = await rpc('model.refresh', { provider: channel.id }, RPC_TIMEOUT.write)
            await loadModels()
            notifyChanged()
            setNotice(value?.refreshed === false
              ? t('chan.model.refetchNoChange')
              : t('chan.model.refetchDone'))
          })
        } finally { modelBatchPending.current = false }
      }

      const removeAccount = async accountId => {
        const entry = (accounts ?? []).find(row => row.id === accountId)
        if (typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(t('chan.confirm.delete').replace('{name}', entry?.nickname ?? accountId))) return
        await accountAction('del:' + accountId, accountId, async () => {
          await rpc('account.delete', { accountId })
          notifyChanged(); await loadAccounts(); void loadBalances(true)
        })
      }

      const claim = async () => {
        if (!creditCapability?.claim || busy !== '' || claimPending.current) return
        claimPending.current = true
        setBusy('claim'); setNotice('')
        try {
          const value = await rpc('credits.claimAll', { provider: channel.id }, RPC_TIMEOUT.bench)
          const summary = value?.summary ?? value
          const claimed = Number(summary?.claimed ?? 0)
          // `extended` 是「今天续了期但没进新额度」的轮次（小浣熊每日签到）。
          // 它不是失败，也不该被当成「无可领」。
          const extended = Number(summary?.extended ?? 0)
          const credit = Number(summary?.totalCredit ?? 0)
          const failed = (value?.results ?? []).filter(row => row.outcome?.kind === 'failed')
          const successText = t('chan.claim.result').replace('{count}', String(claimed)).replace('{credit}', String(credit))
          const failureText = t('chan.claim.failed').replace('{reason}', failed.map(row => row.outcome.message).join('；'))
          const extendedText = t('chan.claim.extended').replace('{count}', String(extended))
          setNotice(failed.length > 0 ? claimed > 0 ? `${successText}；${failureText}` : failureText
            : claimed > 0 ? successText
              : extended > 0 ? extendedText : t('chan.claim.none'))
          // 台账是「今日已领」徽标的唯一来源，领完必须立刻重读，否则徽标要等
          // 下一次 45 秒轮询才出现。
          void loadCredits(); void loadBalances(true); void onAutoRefresh?.()
        } catch (error) { onError(channel, error) } finally { claimPending.current = false; setBusy('') }
      }

      const creditFor = accountId => (credits ?? []).find(row => row.accountId === accountId)?.status ?? null

      /**
       * 某账号**今日已领**的额度（格式化成可直接拼进余额徽标的文本）。
       *
       * 最终形态（2026-10-28 定）：不单独占徽标，作为余额徽标的增量后缀
       * ——「剩余积分 12,345 (+200)」。
       *
       * ⚠️ 数据源是**自动签到的逐账号台账**（`usage.autoCheckin().results`），
       * 不是各渠道自己的 credits API —— 后者只有 `buddy` / `minimax` 会回
       * `today_credit`，其余渠道恒为 0，于是以前只有这两个渠道有徽标。
       * 台账写在 `credits.claimAll` 的统一出口，**手动「签到」与自动签到都写它**
       * （见 `auto-checkin.ts` 的 `recordClaimResult`），所以能覆盖全部可签到渠道。
       *
       * 顺序：台账优先（它记录的是**本插件今天真的领到的**），没有台账行时才回落到
       * 上游自己报的 `todayCredit`（比如领完了才打开插件、或积分是在官网领的）。
       *
       * @returns 例如 `1,000` / `100.0Mtoken`；今天没领到则 `null`。
       */
      const todayClaimedAmount = accountId => {
        const rows = Array.isArray(auto?.results) ? auto.results : []
        const row = rows.find(entry => entry.provider === channel.id
          && entry.accountId === accountId
          && entry.outcome === 'claimed')
        let amount
        let unit
        if (row !== undefined) {
          amount = Number(row.amount)
          unit = row.unit
        } else {
          const upstream = creditFor(accountId)
          if (upstream?.todayCheckedIn !== true) return null
          amount = Number(upstream.todayCredit)
          unit = 'credit'
        }
        if (!Number.isFinite(amount) || amount <= 0) return null
        // token 与积分量纲不同（见 credits.ts 的 totalByUnit 说明），不能混写。
        return unit === 'token' ? `${formatTokens(amount)}token` : `${amount.toLocaleString()}${t('chan.unit.credit')}`
      }

      const card = h('article', {
        className: `ofm_chan ofm_glass${status?.closed === true ? ' off' : ''}`,
        'data-state': chanState,
        style: { '--chan-accent': channel.accent },
      },
        h('div', { className: 'ofm_chanhead' },
          h('span', { className: 'ofm_chanlogo', 'aria-hidden': 'true' },
            CHANNEL_ICONS[channel.id] !== undefined
              ? h('img', { src: CHANNEL_ICONS[channel.id], alt: '' })
              : channel.name.slice(0, 2).toUpperCase()),
          h('span', { className: 'ofm_chanid' },
            h('b', null, channel.name),
            h('span', null, channel.org)),
          h('span', { className: 'ofm_chanstate' },
            h('span', { className: `ofm_dot ${connected ? 'ok' : status?.closed === true ? 'err' : ''}` }),
            stateText)),
        h('p', { className: 'ofm_note' }, channel.note),
        h('div', { className: 'ofm_chanmeta' },
          h('span', null, `${t('chan.meta.accounts')} `, h('b', null, `${enabledCount}/${accountsCount}`)),
          h('span', null, `${t('chan.meta.models')} `, h('b', null, modelsTotal === 0 ? '—' : `${modelsTotal - modelsOff}/${modelsTotal}`)),
          creditCapability ? h('span', { className: 'ofm_credittotal' },
            `${balanceLabel} `,
            h('b', null, balanceLoading ? '…' : balancesKnown
              ? creditCapability.quota ? t('chan.credits.loaded').replace('{count}', String((balances ?? []).filter(row => Number.isFinite(row.balance?.total)).length)) : kilo(balancesTotal)
              : balances === undefined ? '…' : '—')) : null),
        h('div', { className: 'ofm_chanacts' },
          channel.id === 'zcode' ? h('div', { className: 'ofm_seg', role: 'group', 'aria-label': t('chan.zcode.provider') },
            h('button', {
              type: 'button', disabled: busy !== '' || !rpc,
              'aria-pressed': zcodeProvider === 'bigmodel',
              onClick: () => chooseZcodeProvider('bigmodel'),
            }, t('chan.zcode.bigmodel')),
            h('button', {
              type: 'button', disabled: busy !== '' || !rpc,
              'aria-pressed': zcodeProvider === 'zai',
              onClick: () => chooseZcodeProvider('zai'),
            }, t('chan.zcode.zai'))) : null,
          h('button', {
            // 一个账号都没有时是**主操作**（用 accent 强调）；已有账号后降为普通按钮，
            // 免得四五个按钮里它一直抢眼（用户 2026-10-27：样式不统一、太丑）。
            type: 'button', className: enabledCount === 0 && accountsCount === 0 ? 'ofm_actbtn accent' : 'ofm_actbtn',
            disabled: busy !== '' || !rpc,
            'aria-busy': busy === 'add' ? 'true' : undefined,
            onClick: startLogin,
          }, busy === 'add' ? '…' : t('chan.act.add')),
          accountsCount > 0 ? h('button', {
            type: 'button', className: 'ofm_actbtn', disabled: busy !== '' || !rpc, 'aria-busy': busy === 'refreshAll' ? 'true' : undefined,
            onClick: () => accountAction('refreshAll', '', async () => {
              for (const row of accounts ?? await rpc('account.list', { provider: channel.id }).then(v => v?.accounts ?? [])) {
                try { await rpc('account.refresh', { accountId: row.id }, RPC_TIMEOUT.heavy) } catch (error) { onError(channel, error) }
              }
              notifyChanged(); await loadAccounts(); void loadBalances(true)
            }),
          }, busy === 'refreshAll' ? '…' : t('chan.act.refresh')) : null,
          creditCapability ? h('button', {
            type: 'button', className: 'ofm_actbtn', disabled: balanceLoading || busy !== '' || !rpc,
            'aria-busy': balanceLoading ? 'true' : undefined, onClick: () => void loadBalances(true),
          }, balanceLoading ? t('chan.credits.loading') : t('chan.credits.refresh')) : null,
          creditCapability?.claim ? h('button', {
            type: 'button', className: 'ofm_actbtn', disabled: busy !== '' || !rpc, 'aria-busy': busy === 'claim' ? 'true' : undefined,
            onClick: claim,
          }, busy === 'claim' ? '…' : t('chan.act.claim')) : null,
          // 2026-10-30（用户要求）：账号 / 模型两个折叠按钮**与操作按钮同一行**，
          // 排在行尾。原先它们独立成行、顶上有分隔线（现已去掉）。
          h('div', { className: 'ofm_chanfolds' },
            h('button', { type: 'button', className: 'ofm_foldtoggle', 'data-open': open === 'accounts' ? 'true' : 'false', onClick: () => void toggle('accounts') },
              h('svg', { viewBox: '0 0 12 12', 'aria-hidden': 'true' }, h('path', { d: 'M3 1.5l6 4.5-6 4.5z' })),
              t('chan.fold.accounts'), accounts === undefined ? null : ` (${accounts.length})`),
            h('button', { type: 'button', className: 'ofm_foldtoggle', 'data-open': open === 'models' ? 'true' : 'false', onClick: () => void toggle('models') },
              h('svg', { viewBox: '0 0 12 12', 'aria-hidden': 'true' }, h('path', { d: 'M3 1.5l6 4.5-6 4.5z' })),
              t('chan.fold.models'), models === undefined ? null : ` (${models.length})`)),
          ),
        /*
         * 粘贴输入区**移出** `ofm_chanacts`。
         *
         * 它是个多行 textarea，混在按钮 flex 行里会：①被 flex 拉伸/压缩得宽窄不一，
         * ②把整行高度撑乱，导致同一行的按钮错位。独立成块后占满整行宽度。
         */
        notice !== '' ? h('p', { className: 'ofm_note' }, notice) : null,
        balanceError !== '' ? h('p', { className: 'ofm_balanceerror', role: 'alert' },
          t('chan.credits.failed').replace('{reason}', balanceError))
          : balanceFailures > 0 ? h('p', { className: 'ofm_balanceerror', role: 'status' },
            t('chan.credits.partial').replace('{count}', String(balanceFailures))) : null,
        open === 'accounts' ? h('div', { className: 'ofm_chanfold' },
          accounts === undefined ? h('div', { className: 'ofm_skel', style: { minHeight: 44 } })
            : accounts.length === 0 ? h('p', { className: 'ofm_note' }, t('chan.noAccount'))
              : h('div', { className: 'ofm_acctlist' }, accounts.map(row => {
                const pending = row.refreshable !== true && !Number.isFinite(row.expiresAt)
                return h('div', { className: 'ofm_acct' + (pending ? ' pending' : ''), key: row.id },
                  // 2026-11-07（用户报障 autoclaw 不显示账号名）：nickname 可能是空字符串
                  //（旧凭据时代登录的存量账号），空串不是 nullish → 必须显式兜底到 id。
                  h('span', { className: 'ofm_acctname', title: displayNameOf(row) }, displayNameOf(row)),
                  h('span', { className: 'ofm_acctmeta' },
                    row.enabled === false ? t('chan.disabled') : t('chan.enabled'),
                    ' · ',
                    expiryText(row, t),
                    // ★ 轮询透明度（待办 2026-11-04）：账号被限流时用户看不出
                    // 「为什么一直同一号」。条目自带 modelRateLimits（池条目字段），
                    // 这里把仍未过期的标记显示成「限流至 HH:MM」角标。
                    (() => {
                      const limits = row.modelRateLimits ?? {}
                      const soon = Object.values(limits).filter(value => Number(value) > Date.now())
                      if (soon.length === 0) return null
                      const time = new Date(Math.max(...soon))
                      const label = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`
                      return h('span', { className: 'ofm_acctlimit', title: Object.keys(limits).join(', ') },
                        ' · ', t('chan.acct.ratelimited').replace('{time}', label))
                    })()),
                  (() => {
                    const balance = balanceOf(row.id)
                    // 今日已领的增量（可能为 null：今天没领到或还没领）。
                    const bonus = todayClaimedAmount(row.id)
                    if (!creditCapability) return null
                    if (balanceLoading) return h('span', { className: 'ofm_note' }, t('chan.credits.loading'))
                    const result = (balances ?? []).find(entry => entry.accountId === row.id)
                    if (balance === null || !Number.isFinite(balance.total)) return h('span', { className: 'ofm_balanceerror' },
                      balanceError ? t('chan.credits.failed').replace('{reason}', balanceError)
                        : result?.error || t('chan.credits.unavailable'))
                    const reading = creditCapability.quota
                      ? (balance.packages ?? []).map(pkg => `${pkg.name} ${pkg.remaining}%`).join(' · ') || '—'
                      : kilo(balance.total)
                    return h('span', { className: 'ofm_creditbadge strong', title: balanceLabel },
                      `${balanceLabel} ${reading}`,
                      // 「剩余积分 12,345 (+200)」：增量跟在余额后面，不再单占一个徽标
                      // （用户 2026-10-28：「太挤了」）。
                      bonus === null ? null : h('span', { className: 'ofm_creditdelta' }, ` (+${bonus})`))
                  })(),
                  h('span', { className: 'ofm_acctacts' },
                    h('button', {
                      type: 'button', className: 'ofm_minibtn', disabled: busy !== '' || !rpc,
                      onClick: () => accountAction('test:' + row.id, row.id, async () => {
                        const value = await rpc('account.test', { accountId: row.id }, RPC_TIMEOUT.heavy)
                        setNotice(value?.ok === false
                          ? t('chan.test.failed').replace('{reason}', value?.error ?? '')
                          : t('chan.test.ok').replace('{ms}', String(value?.ms ?? value?.latencyMs ?? '—')))
                      }),
                    }, t('chan.act.test')),
                    h('button', {
                      type: 'button', className: 'ofm_minibtn', disabled: busy !== '' || !rpc,
                      onClick: () => accountAction('refresh:' + row.id, row.id, async () => {
                        await rpc('account.refresh', { accountId: row.id }, RPC_TIMEOUT.heavy)
                        notifyChanged(); await loadAccounts(); void loadBalances(true)
                      }),
                    }, t('chan.act.refresh')),
                    h('button', {
                      type: 'button', className: 'ofm_minibtn', disabled: busy !== '' || !rpc,
                      onClick: () => accountAction('toggle:' + row.id, row.id, async () => {
                        await rpc('account.update', { accountId: row.id, patch: { enabled: row.enabled === false } })
                        notifyChanged(); await loadAccounts()
                      }),
                    }, row.enabled === false ? t('chan.act.enable') : t('chan.act.disable')),
                    h('button', {
                      type: 'button', className: 'ofm_minibtn danger', disabled: busy !== '' || !rpc,
                      onClick: () => void removeAccount(row.id),
                    }, t('chan.act.delete'))))
              }))) : null,
        open === 'models' ? h('div', { className: 'ofm_chanfold' },
          models === undefined ? h('div', { className: 'ofm_skel', style: { minHeight: 44 } })
            : models.length === 0 ? h('p', { className: 'ofm_note' }, '—')
              : h(Fragment, null,
                h('div', { className: 'ofm_row ofm_modelactions' },
                  h('span', { className: 'ofm_note ofm_modelactions_count' }, t('chan.model.enabledCount')
                    .replace('{enabled}', String(models.filter(model => model.disabled !== true).length))
                    .replace('{total}', String(models.length))),
                  // 三个按钮**并列、等宽等高**（用户 2026-10-27 要求）。
                  // 统一 ghost 样式：刷新按钮此前是实心主按钮，视觉上比另外两个大。
                  h('button', {
                    type: 'button', className: 'ofm_btn ghost ofm_actionbtn', disabled: busy !== '' || !rpc,
                    title: t('chan.model.allScope'), 'aria-busy': busy === 'models:show' ? 'true' : undefined,
                    onClick: () => void setAllModels(false),
                  }, t('chan.model.enableAll')),
                  h('button', {
                    type: 'button', className: 'ofm_btn ghost ofm_actionbtn', disabled: busy !== '' || !rpc,
                    title: t('chan.model.allScope'), 'aria-busy': busy === 'models:hide' ? 'true' : undefined,
                    onClick: () => void setAllModels(true),
                  }, t('chan.model.disableAll')),
                  // 「刷新模型」只对**有远端目录端点**的渠道显示
                  // （用户 2026-10-27：没有的渠道直接删掉按钮，不要点了才报错）。
                  channel.noRemoteCatalog === true ? null : h('button', {
                    type: 'button', className: 'ofm_btn ghost ofm_actionbtn', disabled: busy !== '' || !rpc,
                    title: t('chan.model.refetchHint'),
                    'aria-busy': busy === 'models:refetch' ? 'true' : undefined,
                    onClick: () => void refetchModels(),
                  }, busy === 'models:refetch' ? t('chan.model.refetching') : t('chan.model.refetch'))),
                h('div', { className: 'ofm_modellist' }, models.map(model => h('div', {
                className: 'ofm_modelrow' + (model.disabled === true ? ' off' : ''),
                key: model.id,
              },
                h('span', { className: 'ofm_id', title: model.id }, model.name ?? model.id),
                // 额度标签：绿=还剩多少 / 红=已用尽（用户 2026-10-27）。
                // 后端只给结构化数据（kind/amount/unit），**文案与格式在这里**，
                // 这样英文界面不漏中文「剩」，精度也由前端决定（见 types.ts ModelQuota）。
                quotaBadge(model),
                model.isFree === true ? h('span', { className: 'ofm_tagpill free' }, t('chan.model.free')) : null,
                model.dead === true ? h('span', { className: 'ofm_tagpill dead' }, t('chan.model.dead')) : null,
                model.disabled === true ? h('span', { className: 'ofm_tagpill' }, t('chan.model.hidden')) : null,
                h('button', {
                  type: 'button', className: 'ofm_minibtn', disabled: busy !== '' || !rpc,
                  onClick: () => accountAction('model:' + model.id, '', async () => {
                    if (model.dead === true) await rpc('model.clearDead', { provider: channel.id, modelId: model.id })
                    else await rpc('model.setDisabled', { provider: channel.id, modelId: model.id, disabled: model.disabled !== true })
                    await loadModels(); notifyChanged()
                  }),
                }, model.dead === true ? t('chan.model.restore') : model.disabled === true ? t('chan.model.on') : t('chan.model.off'))))))) : null)

      // ── 卡片内嵌登录（2026-10-30）：autoclaw 短信表单 ──
      // 这两个渠道不再有 127.0.0.1 本地页（远程浏览器打不开），状态直接渲染在
      // 渠道卡片里；成功/失败仍由 login.poll 收尾（见上方 effect）。
      // 2026-11-08 终审修复：此处原有一段重复的短信倒计时 effect（setInterval
      // 引用未解构的 setSmsTick）——走针逻辑已由 useChannelLogin 内的同款 effect
      // 承担（3403-3408），该残留每秒抛一次未捕获 ReferenceError，已整段删除。

      /**
       * 卡片内嵌短信登录（2026-11-20 起 autoclaw 与 loomy 共用）。
       *
       * ⚠️ Loomy 的微信扫码 UI 已整段移除：扫码链路实测失效，用户明确不要再留。
       *    `loomy-wechat-login.ts` 的后端实现仍在仓库里（将来恢复可切回），
       *    但前端不再有二维码、轮询、绑定手机号表单三件套。
       *
       * 两个渠道的唯一差异是端点前缀（`/login/autoclaw/*` vs `/login/loomy/*`），
       * 表单与交互完全相同，故共用一套，避免两份 UI 漂移。
       */
      const embeddedLogin = login?.loginKind === 'autoclaw-sms' || login?.loginKind === 'loomy-sms'
        ? login
        : null
      /** 内嵌短信路由前缀（按 loginKind 选，其余逻辑共用）。 */
      const smsRouteBase = embeddedLogin?.loginKind === 'loomy-sms' ? '/api/channel-pack/login/loomy' : '/api/channel-pack/login/autoclaw'
      const embeddedBody = (() => {
        if (embeddedLogin === null) return null
        // 两段式短信表单（autoclaw / loomy 共用）
        const waitSeconds = smsSentAt === 0 ? 0 : Math.max(0, 60 - Math.round((Date.now() - smsSentAt) / 1000))
        return h('div', { className: 'ofm_embedlogin' },
          h('label', { className: 'ofm_field' },
            h('span', { className: 'ofm_fieldlabel' }, t('chan.login.embedded.phone')),
            h('input', {
              className: 'ofm_input', type: 'tel', inputMode: 'numeric', maxLength: 14,
              placeholder: t('chan.login.embedded.phonePlaceholder'),
              value: smsPhone, onInput: event => setSmsPhone(event.target.value),
            })),
          h('div', { className: 'ofm_fieldrow' },
            h('label', { className: 'ofm_field ofm_grow' },
              h('span', { className: 'ofm_fieldlabel' }, t('chan.login.embedded.code')),
              h('input', {
                className: 'ofm_input', type: 'text', inputMode: 'numeric', maxLength: 8,
                placeholder: t('chan.login.embedded.codePlaceholder'),
                value: smsCode, onInput: event => setSmsCode(event.target.value),
              })),
            h('button', {
              type: 'button', className: 'ofm_btn', disabled: smsBusy || waitSeconds > 0 || smsPhone.trim() === '',
              onClick: async () => {
                setSmsBusy(true); setSmsMessage('')
                try {
                  // 15s 超时兜底：api() 的 8s 兜底不覆盖这里的裸 fetch，
                  // 挂起会让 smsBusy 永久 true、按钮锁死（2026-11-01 审计）。
                  const response = await fetch(`${smsRouteBase}/send?flow=${encodeURIComponent(embeddedLogin.flowId)}`, {
                    method: 'POST', headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ phone: smsPhone }),
                    signal: AbortSignal.timeout(15_000),
                  })
                  const value = await response.json().catch(() => null)
                  if (value?.ok === true) { setSmsSentAt(Date.now()); setSmsMessage('') }
                  else setSmsMessage(value?.message ?? '发送失败')
                } catch (error) { setSmsMessage(error instanceof Error ? error.message : String(error)) }
                finally { setSmsBusy(false) }
              },
            }, smsBusy ? '…' : waitSeconds > 0 ? t('chan.login.embedded.sent').replace('{s}', String(waitSeconds)) : t('chan.login.embedded.send'))),
          smsMessage === '' ? null : h('div', { className: 'ofm_embedmsg' }, smsMessage),
          h('button', {
            type: 'button', className: 'ofm_btn primary', disabled: smsBusy || smsCode.trim() === '' || smsPhone.trim() === '',
            onClick: async () => {
              setSmsBusy(true); setSmsMessage('')
              try {
                // 同 send：15s 超时兜底，防止按钮永久锁死。
                const response = await fetch(`${smsRouteBase}/verify?flow=${encodeURIComponent(embeddedLogin.flowId)}`, {
                  method: 'POST', headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ code: smsCode }),
                  signal: AbortSignal.timeout(15_000),
                })
                const value = await response.json().catch(() => null)
                if (value?.ok !== true) setSmsMessage(value?.message ?? '登录失败')
              } catch (error) { setSmsMessage(error instanceof Error ? error.message : String(error)) }
              finally { setSmsBusy(false) }
            },
          }, smsBusy ? '…' : t('chan.login.embedded.submit')))
      })()

      const modal = login === null ? null : h('div', { className: 'ofm_scrim' },
        h('div', { className: 'ofm_modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('chan.login.title').replace('{name}', channel.name) },
          h('div', { className: 'ofm_modalhead' }, t('chan.login.title').replace('{name}', channel.name)),
          h('div', { className: 'ofm_modalbody ofm_loginbody' },
            embeddedBody !== null ? embeddedBody : h('div', { className: 'ofm_loginbody' },
              h('div', { className: 'ofm_loginstep' }, h('b', null, '1'), h('span', null, t('chan.login.step1'))),
              h('div', { className: 'ofm_loginstep' }, h('b', null, '2'), h('span', null, t('chan.login.step2'))),
              login.url === '' ? null : h('code', { className: 'ofm_mono', style: { wordBreak: 'break-all', whiteSpace: 'pre-wrap' } }, login.url),
              h('p', { className: 'ofm_note ofm_scanline' }, t('chan.login.waiting')))),
          h('div', { className: 'ofm_modalfoot' },
            embeddedLogin === null && login.url !== '' ? h('a', { className: 'ofm_btn primary', href: login.url, target: '_blank', rel: 'noreferrer noopener' }, t('chan.login.open')) : null,
            h('button', { type: 'button', className: 'ofm_btn ghost', onClick: () => { setLogin(null); setSmsMessage(''); setSmsCode('') } }, t('chan.login.cancel')))))

      return h(Fragment, null, card, modal)
    }

    function ChannelsPage(props) {
      const { t, ctx, summary } = props
      const { available, rpc } = useChannelRpc(ctx)
      // The pack runs a daily auto check-in engine across the credit channels;
      // this page is where it is switched and watched (usage.autoCheckin).
      const [auto, setAuto] = useState(undefined)
      const loadAuto = useCallback(async () => {
        if (!available) return
        try { const value = await rpc('usage.autoCheckin', {}, RPC_TIMEOUT.probe); setAuto(value?.autoCheckin ?? null) } catch { setAuto(null) }
      }, [available, rpc])
      useEffect(() => { void loadAuto() }, [loadAuto])
      /**
       * ★ **账号轮询（渠道内）** —— 全局一项，对全部渠道生效（用户 2026-11-04：
       * 「我想了一下不单独加在账号渠道卡片里面了，加在渠道接入上面的大卡片
       * 里面去，设置对全部渠道生效」）。
       *
       * ⚠️ 与**路由轮询**是两回事，别混：路由（`deepseek-flash（路由）` 这类
       * combo）轮的是**成员之间**、通常就是不同渠道，每成员连续 N 次由
       * combo 自己管；这里轮的是**同一渠道内部的多个账号**。
       */
      const [strategy, setStrategy] = useState(undefined)
      const loadStrategy = useCallback(async () => {
        if (!available) return
        try { setStrategy(await rpc('account.getStrategy', {})) } catch { setStrategy(undefined) }
      }, [available, rpc])
      useEffect(() => { void loadStrategy() }, [loadStrategy])
      /**
       * 提交策略。
       *
       * 写完直接回读：`setAccountStrategy` 会把次数夹到 1..1000、也会在没传
       * 次数时保留原值，前端照自己那份 state 猜会与后端不一致。
       */
      const applyStrategy = useCallback(async (next, stickyLimit) => {
        /**
         * stickyLimit 缺省 = 只切模式（后端保留原值）。
         * ★ 加 catch（审查 2026-11-05）：RPC 失败原先变成 unhandled rejection，
         * 且 finally 的 loadStrategy 拿不到值会把开关整块静默消失。
         */
        try {
          await rpc('account.setStrategy', stickyLimit === undefined
            ? { strategy: next }
            : { strategy: next, stickyLimit })
        } catch (error) {
          // ★ 失败吞进 loadStrategy：重读后端真值，开关保持有效状态而不是消失。
          //   （本组件的 setError 声明在本 hook 之后，此处不可用；告警走控制台。）
          console.warn('[our-free-model] account.setStrategy failed:', String(error?.message ?? error))
        } finally {
          await loadStrategy()
        }
      }, [rpc, loadStrategy])
      const toggleAuto = async () => {
        try { const value = await rpc('usage.autoCheckin', { enabled: auto?.enabled !== true }, RPC_TIMEOUT.write); setAuto(value?.autoCheckin ?? null) } catch { /* the status refresh tells */ }
      }
      const [statuses, setStatuses] = useState(undefined)
      const [error, setError] = useState('')
      const pack = summary?.channels ?? { state: 'pending', error: '' }
      // The pack is what answers this page's RPC, so *the RPC answering* is the
      // readiness signal — the summary's `channels` bit can be a step behind:
      // it is read when the page mounts, while the pack's dynamic import may
      // still be in flight, and a page that trusted it would show an empty grid
      // for as long as that stale read lasted. The summary state is then only
      // the failure *reason* when the probes never come back.
      const [ready, setReady] = useState(pack.state === 'ready')

      const statusGeneration = useRef(0)
      const statusRetry = useRef(null)
      const statusRequest = useRef(0)
      const statusApplied = useRef(0)
      const loadStatus = useCallback(async (attempt = 0, generation = statusGeneration.current) => {
        if (attempt === 0) { clearTimeout(statusRetry.current); statusRetry.current = null }
        if (!available) return
        const request = ++statusRequest.current
        const transport = channelTransport(rpc)
        const current = () => generation === statusGeneration.current && request >= statusApplied.current
          && sameChannelTransport(transport, channelTransport(rpc))
        try {
          const value = await rpc('provider.status', { providers: CHANNEL_PROVIDERS.map(row => row.id) })
          if (!current()) return
          statusApplied.current = request
          setStatuses(value?.statuses ?? {})
          setReady(true)
          setError('')
        } catch (err) {
          if (!current()) return
          // The pack imports asynchronously on a cold start; retry a bounded
          // few times before believing the failure and surfacing the reason.
          if (attempt < 4) {
            clearTimeout(statusRetry.current)
            statusRetry.current = setTimeout(() => { if (current()) void loadStatus(attempt + 1, generation) }, 4000)
            return
          }
          setError(String(err?.message ?? err))
        }
      }, [available, rpc])

      useEffect(() => {
        void loadStatus()
        return () => { statusGeneration.current++; clearTimeout(statusRetry.current); statusRetry.current = null }
      }, [loadStatus])
      // A second poll loop, slow: the pack pushes nothing for accounts changed
      // in another window, and a stale count on this page is the kind of quiet
      // wrongness that reads as a bug. Local actions refresh immediately.
      useEffect(() => {
        if (!available) return undefined
        const timer = setInterval(() => {
          void loadStatus()
          // 同一个节奏顺带重读签到台账：后台自动签到跑完后，账号行上的
          // 「今日已领」徽标最多 45 秒就跟上，不用刷新页面。
          void loadAuto()
        }, 45_000)
        return () => clearInterval(timer)
      }, [available, loadStatus, loadAuto])

      // onChanged 下传给 15 张 ChannelCard；真正的广播在卡片里发（那里才有
      // channel 闭包），且事件带 provider —— 一次登录/领赏只有本渠道卡片响应，
      // 其余 19 张不再各自发起 credits.balances（2026-11-01 复审）。
      const onChanged = useCallback(() => {
        void loadStatus()
      }, [loadStatus])

      const onError = useCallback((channel, err) => {
        const reason = String(err?.message ?? err)
        showToast({ title: t('chan.error').replace('{reason}', reason).slice(0, 120), body: channel.name, tone: 'warn' })
      }, [t])

      const connected = statuses === undefined ? 0 : CHANNEL_PROVIDERS.filter(row => (statuses[row.id]?.accounts?.enabled ?? 0) > 0).length
      const failed = !ready && pack.state === 'failed'

      /**
       * 「异常汇总」：跨渠道拉当前仍在生效的模型限流。
       *
       * 用户的实际场景是 4 账号 × 2 模型交叉限流（a 缺 hy3、b 缺 ds、
       * c 缺 hy3、d 缺 ds）—— 这种二维状态放进账号界面或模型界面都会丢信息，
       * 而 15 个渠道要逐个点开才能发现有谁被限。故单独汇总成一个板块，
       * 放在渠道列表下方。
       */
      const [anomalies, setAnomalies] = useState([])
      const loadAnomalies = useCallback(async () => {
        if (!available) return
        try {
          const value = await rpc('account.anomalies', {}, RPC_TIMEOUT.probe)
          setAnomalies(Array.isArray(value?.anomalies) ? value.anomalies : [])
        } catch { setAnomalies([]) }
      }, [available, rpc])
      useEffect(() => {
        void loadAnomalies()
        // 与状态轮询同节奏（45 秒），限流解禁后板块自动收缩。
        const timer = setInterval(() => { void loadAnomalies() }, 45_000)
        return () => clearInterval(timer)
      }, [loadAnomalies])

      return h('div', { className: 'ofm_page' },
        h('header', { className: 'ofm_hero ofm_glass' },
          h('div', { className: 'ofm_pagehead' },
            h('div', { className: 'ofm_pagetitle ofm_pagetitle_chan' },
              h('h2', null, t('chan.title')),
              // 2026-11-07（用户）：副标题与「已接入 N/M」「账号 M」同一行齐平。
              h('div', { className: 'ofm_subrow' },
                h('p', { className: 'ofm_pagesub' }, t('chan.sub')),
                h('div', { className: 'ofm_subpills' },
                  h(Pill, { strong: true, tone: ready ? 'ok' : failed ? 'err' : 'warn' },
                    ready ? `${connected}/${CHANNEL_PROVIDERS.length} ${t('chan.state.on')}` : t('chan.state.off')),
                  h(Pill, null, `${t('chan.meta.accounts')} ${statuses === undefined ? '—' : CHANNEL_PROVIDERS.reduce((sum, row) => sum + (statuses[row.id]?.accounts?.enabled ?? 0), 0)}`))))),
          auto == null ? null : h('div', { className: 'ofm_row ofm_autorow' },
            h(Switch, { checked: auto.enabled === true, label: t('chan.auto.title'), onChange: () => void toggleAuto() }),
            h(Pill, { tone: auto.running === true ? 'warn' : auto.ranToday === true ? 'ok' : '' },
              auto.running === true ? t('chan.auto.running') : auto.ranToday === true ? t('chan.auto.ran') : t('chan.auto.off')),
            /*
             * 汇总改为「今日 N 个渠道 M 个账号领取 xxx分」（用户 2026-10-27：
             * 「自动卡片不再只看上次结果」）。
             *
             * ⚠️ 数据取自逐账号明细（auto.results），**不再**解析 lastResult 那句
             * 自然语言 —— 那是上一轮的历史字符串，措辞一变就解析不出来，而且它
             * 不含「哪些账号」。明细里两样都有。
             */
            (() => {
              const rows = Array.isArray(auto.results) ? auto.results : []
              if (rows.length === 0) {
                // 没有明细（今天没跑过 / 旧文档）时退回上一轮那句结果，
                // 至少还能看到发生了什么。
                return typeof auto.lastResult === 'string' && auto.lastResult !== ''
                  ? h('span', { className: 'ofm_note', title: auto.lastResult }, t('chan.auto.last').replace('{result}', auto.lastResult.length > 60 ? `${auto.lastResult.slice(0, 60)}…` : auto.lastResult))
                  : null
              }
              const claimedRows = rows.filter(row => row.outcome === 'claimed')
              /**
               * ★ 2026-11-19：`extended`（商汤的「积分续期」）也要计入「签到过的
               * 渠道数」，但**单独成句**（用户 2026-11-19 定稿的文案）：
               *   今日 3 个渠道签到，2 个账号领取 600分，1 个积分已延期
               *
               * ⚠️ 渠道数取 claimed + extended 的并集：只说 claimed 的话，
               * 「只有商汤一个渠道在续期」那天会显示成「今日 0 个渠道签到」。
               */
              const extendedRows = rows.filter(row => row.outcome === 'extended')
              const activeRows = [...claimedRows, ...extendedRows]
              const channelCount = new Set(activeRows.map(row => row.provider)).size
              // 按单位分别累加：token 与积分不能相加（见 credits.ts 的 totalByUnit 说明）。
              let credit = 0; let token = 0
              for (const row of claimedRows) {
                const amount = Number(row.amount)
                if (!Number.isFinite(amount) || amount <= 0) continue
                if (row.unit === 'token') token += amount; else credit += amount
              }
              const amounts = [
                credit > 0 ? `${credit.toLocaleString()}${t('chan.unit.credit')}` : '',
                token > 0 ? `${formatTokens(token)}token` : '',
              ].filter(Boolean).join(' ')
              const extendedTail = extendedRows.length === 0
                ? ''
                : t('chan.auto.summaryExtended').replace('{count}', String(extendedRows.length))
              const text = amounts === ''
                // 没有实领时：若只有续期，说「N 个渠道签到，M 个积分已延期」；
                // 两者都没有才退回旧的「未领到积分」。
                ? t('chan.auto.summaryNone').replace('{channels}', String(channelCount)) + extendedTail
                : t('chan.auto.summary')
                  .replace('{channels}', String(channelCount))
                  .replace('{accounts}', String(claimedRows.length))
                  .replace('{amounts}', amounts) + extendedTail
              return h('span', { className: 'ofm_note' }, text)
            })(),
            /*
             * ★ 账号轮询开关（渠道内，全局生效）—— 与自动签到**同一行**
             * （用户 2026-11-04：「把轮询开关图二做到上面的卡片里面去吧」）。
             *
             * 次数固定 {@link ACCOUNT_STICKY_LIMIT}（10），不再给输入框：用户明确
             * 「轮询次数固定 10，不再显示了设置轮询次数了」。
             *
             * 只在确实有可轮询渠道（`usableProviders` ≥ 1，即有渠道存在 ≥2 个账号）
             * 时显示 —— 摆一个点了没效果的开关比不摆更糟。口径由后端算好。
             *
             * ⚠️ 与**路由轮询**（combo 成员之间）无关：这里轮的是同一渠道内的多个账号。
             */
            strategy && (strategy.usableProviders ?? 0) > 0
              ? h('div', { className: 'ofm_autostrategy', title: t('chan.strategy.sub') },
                h(Switch, {
                  checked: strategy.strategy === 'round-robin',
                  label: t('chan.strategy.switch'),
                  /**
                   * ★ 只切模式，不传 stickyLimit（审查 2026-11-05）：后端在缺省时
                   * 保留原值 —— 用户若自定义过次数（1..1000），拨开关不该把它
                   * 悄悄覆写成 10。
                   */
                  onChange: () => void applyStrategy(
                    strategy.strategy === 'round-robin' ? 'sequential' : 'round-robin',
                  ),
                }))
              : null)),
        failed ? h('div', { className: 'ofm_callout ofm_error' },
          h('div', null, t('chan.pack.failed').replace('{reason}', pack.error ?? ''), h('div', { className: 'ofm_note' }, t('chan.pack.hint')))) : null,
        !available ? h('div', { className: 'ofm_callout' }, h('div', null, t('chan.rpc.unavailable'))) : null,
        /*
         * 卡片网格 + 两张汇总表统一装进 ofm_chanstack（flex + gap:14px）。
         *
         * 用户 2026-10-28：「能不能像两个渠道卡片之间的间隙一样，渠道离异常汇总、
         * 签到结果离异常汇总距离一样」—— 卡片之间是 14px，而 ofm_page 的 flex gap
         * 是 20px、面板自身又有 margin-top:14px，于是「卡片→汇总」20px、
         * 「汇总→汇总」34px，都比 14px 大，看起来疏远。装进本容器后三者统一 14px。
         */
        h('div', { className: 'ofm_chanstack' },
          !ready ? h('div', { className: 'ofm_chanwrap' },
            [0, 1, 2].map(index => h('div', { className: 'ofm_skel', key: index, style: { minHeight: 168 } }))) : null,
          ready ? h('div', { className: 'ofm_chanwrap' }, CHANNEL_PROVIDERS.map((channel, cardIndex) => h(ChannelCard, {
            key: channel.id,
            cardIndex,
            channel,
            status: statuses?.[channel.id],
            rpc: available ? rpc : null,
            t,
            onError,
            onChanged,
            // 「今日已领」徽标的数据源（逐账号台账）。所有可签到渠道共用这一份，
            // 见 ChannelCard.todayClaimed。
            auto,
            onAutoRefresh: loadAuto,
          }))) : null,
          anomalies.length === 0 ? null : h(AnomalyPanel, {
            anomalies,
            channelName: id => CHANNEL_PROVIDERS.find(row => row.id === id)?.name ?? id,
            t,
          }),
          /*
           * 签到结果表格（用户 2026-10-27）：排在异常汇总之后，两者都是
           * 「15 个渠道下方」的汇总板块，视觉同源。
           * ⚠️ 组件内部在没有行时自己返回 null，这里不用再判一次。
           */
          h(CheckinPanel, {
            results: Array.isArray(auto?.results) ? auto.results : [],
            channelName: id => CHANNEL_PROVIDERS.find(row => row.id === id)?.name ?? id,
            t,
          })),
        error !== '' && !failed ? h('p', { className: 'ofm_note' }, `${t('chan.error').replace('{reason}', error)}`) : null)
    }

    /**
     * 「自定义接入」独立页（2026-11-30）。
     *
     * ⚠️ 为什么不放在渠道页里：渠道卡片是**登录入口**（扫码/短信），而自定义
     * 接口是**手填 baseUrl + Key**，两者心智不同；上游原版的自定义接入也是
     * 单开一页。独立页还能放自己的说明与统计，不必挤在 15 张卡片下面。
     */
    /**
     * WorkBuddy 任务自动化（独立页）。
     *
     * 为什么单独一页而不是塞进「每日自动签到」：两者语义完全不同 —— 签到是
     * 「每北京日一次、幂等、秒级」；任务是「批量、串行、带节流与 403 冻结」，
     * 长任务会把签到拖成不可靠路径，且冻结逻辑会误伤签到。
     *
     * 页面只做三件事：看状态、改设置、按一下跑一轮。所有真实动作都要经过
     * `workbuddy.tasks.run`（页面挂载时只读 `status`，绝不让「打开页面」变成打上游）。
     */
    function TasksPage(props) {
      const { t, ctx } = props
      const { available, rpc } = useChannelRpc(ctx)
      const [state, setState] = useState(undefined)
      const [busy, setBusy] = useState('')
      const [error, setError] = useState('')
      const [hoursText, setHoursText] = useState('')
      const [gapText, setGapText] = useState('')

      const load = useCallback(async () => {
        if (!available) return
        try {
          const value = await rpc('buddy.tasks.status', {}, RPC_TIMEOUT.probe)
          setState(value)
          setHoursText(prev => prev !== '' ? prev : (value?.settings?.legs ?? [])
            .map(leg => (value?.settings?.hours?.[leg] ?? []).join(','))
            .filter(text => text !== '').join(' | '))
          setGapText(prev => prev !== '' ? prev : String(value?.settings?.gapMs ?? ''))
          setError('')
        } catch (err) {
          setError(String(err?.message ?? err))
        }
      }, [available, rpc])
      useEffect(() => { void load() }, [load])

      const settings = state?.settings ?? {}
      const legs = state?.legs ?? []
      const implemented = state?.implementedLegs ?? []
      // ⚠️ 用静态映射而不是 `t('tasks.leg.' + leg)`：i18n 检查器按静态调用点判断
      // 「键是否被使用」，拼接出来的键会被判成未使用（client-lint 会红）。
      const LEG_LABELS = {
        streak: t('tasks.leg.streak'),
        travel: t('tasks.leg.travel'),
        growth: t('tasks.leg.growth'),
        mp: t('tasks.leg.mp'),
        campaign: t('tasks.leg.campaign'),
        night: t('tasks.leg.night'),
        buddy: t('tasks.leg.buddy'),
      }
      const accounts = state?.accounts ?? []
      const logs = state?.logs ?? []

      const save = async patch => {
        setBusy('save'); setError('')
        try {
          // hours 的输入框对**所有已启用腿**共用一份（面板上只给一个框，够用且少歧义）
          const hours = {}
          const parsed = hoursText.split(/[,\s]+/).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 23)
          for (const leg of patch?.legs ?? settings.legs ?? []) hours[leg] = parsed
          await rpc('buddy.tasks.save', { settings: { ...settings, ...patch, hours: { ...settings.hours, ...hours } } }, RPC_TIMEOUT.write)
          await load()
        } catch (err) { setError(String(err?.message ?? err)) } finally { setBusy('') }
      }
      const saveGap = async () => {
        const gap = Number(gapText)
        if (!Number.isFinite(gap)) return
        await save({ gapMs: Math.max(1000, Math.trunc(gap)) })
      }
      const run = async () => {
        setBusy('run'); setError('')
        try {
          const value = await rpc('buddy.tasks.run', {}, RPC_TIMEOUT.heavy)
          setState(prev => prev === undefined ? prev : { ...prev, logs: [...(prev.logs ?? []), ...(value?.summaries ?? []).flatMap(summary =>
            summary.legs.map(leg => ({ at: Date.now(), accountId: summary.accountId, leg: leg.leg, ok: leg.ok, message: leg.message })))].slice(-50) })
          await load()
        } catch (err) { setError(String(err?.message ?? err)) } finally { setBusy('') }
      }
      const setFrozen = async (accountId, frozen) => {
        setBusy(accountId)
        try { await rpc('buddy.tasks.setFrozen', { accountId, frozen }, RPC_TIMEOUT.write); await load() }
        catch (err) { setError(String(err?.message ?? err)) } finally { setBusy('') }
      }

      const logLines = logs.slice(-30).map((row, index) => h('div', {
        key: `${row.at}-${index}`,
        style: { opacity: row.ok === false ? 0.75 : 1 },
      }, `${new Date(row.at).toLocaleTimeString()} [${row.accountId}] ${row.leg} ${row.ok ? '✅' : '❌'} ${row.message}`))

      if (!available) return h('div', { className: 'ofm_page' },
        h('div', { className: 'ofm_callout' }, t('chan.rpc.unavailable')))

      return h('div', { className: 'ofm_page' },
        h('header', { className: 'ofm_hero ofm_glass' },
          h('div', { className: 'ofm_pagehead' },
            h('div', { className: 'ofm_pagetitle ofm_pagetitle_chan' },
              h('h2', null, t('tasks.title')),
              h('div', { className: 'ofm_subrow' },
                h('p', { className: 'ofm_pagesub' }, t('tasks.sub')),
                h('div', { className: 'ofm_subpills' },
                  h('span', { className: 'ofm_pill', 'data-tone': settings.scheduler === true ? 'ok' : 'warn' },
                    settings.scheduler === true ? t('tasks.schedulerOn') : t('tasks.schedulerOff'))))))),
          h('button', { type: 'button', className: 'ofm_btn ghost', onClick: () => { void load() } }, t('dash.refresh'))),

        error !== '' ? h('div', { className: 'ofm_callout ofm_error' }, h('div', null, error)) : null,

        // ── 常驻控制区（不放进折叠卡）──
        // 之前「立即执行」只在「设置」那张 Section 里，一旦该区块渲染异常/被折叠，
        // 页面上就只剩执行日志，看起来像「没有手动执行」（用户实测）。控制项必须
        // 永远可见，所以放页面顶层。
        h('div', { className: 'ofm_panel' },
          h('div', { className: 'ofm_row' },
            h('button', {
              type: 'button', className: 'ofm_btn primary',
              disabled: busy !== '' || state === undefined,
              onClick: () => { void run() },
            }, busy === 'run' ? t('tasks.running') : t('tasks.run')),
            h('label', { className: 'ofm_row', style: { gap: 6, alignItems: 'center', marginLeft: 12 } },
              h('input', {
                type: 'checkbox', checked: settings.scheduler === true, disabled: busy !== '' || state === undefined,
                onChange: () => { void save({ scheduler: settings.scheduler !== true }) },
              }),
              h('span', null, t('tasks.scheduler'))),
            h('span', { className: 'ofm_note' },
              settings.scheduler === true ? t('tasks.schedulerOn') : t('tasks.schedulerOff'))),
          state === undefined ? h('p', { className: 'ofm_note' }, error || '读取中…') : null),

        h(Section, { title: t('tasks.settings'), hint: t('tasks.settingsHint') },
          h('div', { className: 'ofm_panel' },
            h('div', { className: 'ofm_row' },
              h('label', { className: 'ofm_row', style: { gap: 8, alignItems: 'center' } },
                h('input', {
                  type: 'checkbox', checked: settings.scheduler === true,
                  onChange: () => { void save({ scheduler: settings.scheduler !== true }) },
                }),
                h('span', null, t('tasks.scheduler'))),
              h('span', { className: 'ofm_note' }, t('tasks.schedulerHint'))),
            h('div', { className: 'ofm_paneltitle' }, t('tasks.legs')),
            h('div', { className: 'ofm_row' },
              legs.map(leg => h('label', { key: leg, className: 'ofm_row', style: { gap: 6, alignItems: 'center', opacity: implemented.includes(leg) ? 1 : 0.5 } },
                h('input', {
                  type: 'checkbox',
                  disabled: !implemented.includes(leg),
                  checked: (settings.legs ?? []).includes(leg),
                  onChange: () => {
                    const next = new Set(settings.legs ?? [])
                    if (next.has(leg)) next.delete(leg); else next.add(leg)
                    void save({ legs: [...next] })
                  },
                }),
                h('span', null, LEG_LABELS[leg] ?? leg),
                implemented.includes(leg) ? null : h('span', { className: 'ofm_tag' }, t('tasks.notYet'))))),
            h('div', { className: 'ofm_row' },
              h('div', { className: 'ofm_field' },
                h('span', null, t('tasks.hours')),
                h('input', {
                  className: 'ofm_input', value: hoursText, placeholder: '9,12,20',
                  onChange: event => setHoursText(event.target.value),
                  onBlur: () => { void save({}) },
                }),
                h('span', { className: 'ofm_sec_hint' }, t('tasks.hoursHint'))),
              h('div', { className: 'ofm_field' },
                h('span', null, t('tasks.gap')),
                h('input', {
                  className: 'ofm_input', type: 'number', min: 1000, step: 100, value: gapText,
                  onChange: event => setGapText(event.target.value),
                  onBlur: () => { void saveGap() },
                }),
                h('span', { className: 'ofm_sec_hint' }, t('tasks.gapHint').replace('{min}', String(state?.minGapMs ?? 1000))))),
            h('div', { className: 'ofm_row' },
              h('button', { type: 'button', className: 'ofm_btn primary', disabled: busy !== '', onClick: () => { void run() } },
                busy === 'run' ? t('tasks.running') : t('tasks.run')),
              h('span', { className: 'ofm_note' }, t('tasks.runHint'))))),

        h(Section, { title: t('tasks.accounts'), hint: t('tasks.accountsHint') },
          accounts.length === 0
            ? h('p', { className: 'ofm_note' }, t('tasks.noAccounts'))
            : h('div', { className: 'ofm_grid' }, accounts.map(account => h('div', { key: account.id, className: 'ofm_card ofm_rise' },
              h('div', { className: 'ofm_cardhead' },
                h('span', { className: 'ofm_cardname', title: account.id }, account.nickname || account.id),
                h('span', { className: 'ofm_pill', 'data-tone': account.frozen === true ? 'err' : 'ok' },
                  account.frozen === true ? t('tasks.frozen') : t('tasks.ready'))),
              h('div', { className: 'ofm_metrics' },
                h('span', null, account.lastRunAt ? new Date(account.lastRunAt).toLocaleString() : t('tasks.never')),
                h('span', null, account.lastResult || '—')),
              account.frozen === true
                ? h('div', { className: 'ofm_row' },
                  h('span', { className: 'ofm_note' }, account.frozenReason || ''),
                  h('button', { type: 'button', className: 'ofm_btn ghost', disabled: busy !== '', onClick: () => { void setFrozen(account.id, false) } }, t('tasks.unfreeze')))
                : null)))),

        h(Section, { title: t('tasks.logs'), hint: t('tasks.logsHint') },
          logs.length === 0
            ? h('p', { className: 'ofm_note' }, t('tasks.noLogs'))
            : h('div', { className: 'ofm_panel' },
              h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4, fontFamily: 'ui-monospace, monospace', fontSize: 12 } },
                logLines)))
    }

    function CustomAccessPage(props) {
      const { t, ctx } = props
      const { available, rpc } = useChannelRpc(ctx)
      return h(Fragment, null,
        h(PageHero, { title: t('custom.title'), sub: t('custom.sub') }),
        h(CustomEndpointsSection, { t, rpc, available }))
    }

    /**
     * 「自定义接口」分区（2026-11-30）：用户自备 Key 的 openai 兼容 /
     * anthropic messages 上游，列表 + 内联编辑器，挂在渠道卡片网格之后。
     *
     * ## 为什么不进 CHANNEL_PROVIDERS 卡片网格
     *
     * 固定渠道的卡片是「登录入口」（卡片主按钮是扫码 / OAuth / 账号密码），
     * 自定义接口没有登录流程、模型还是手工填的，塞进同一网格只会让人误以为
     * 也要"登录"。所以它有自己的分区与卡片形态（同 ofm_card 视觉语言）。
     *
     * ## 数据流
     *
     * `customEndpoints.list` 是唯一读路径，key 只回 `tail` 尾 4 位；保存走
     * `customEndpoints.save` 整表替换 —— **已存 key 不回传明文**（用户没在
     * 输入框里重新输入就保持原值，由 RPC 层按条目 id 继承；没回传的条目
     * = 用户删了它）。测连可用已存 id（用第一条 enabled key），也可在编辑器
     * 里用表单裸参数（baseUrl/protocol/apiKey）保存前先验证。
     */
    function CustomEndpointsSection(props) {
      const { t, rpc, available } = props
      const [rows, setRows] = useState(undefined)
      const [error, setError] = useState('')
      const [editing, setEditing] = useState(undefined) // null = 编辑器关闭；{endpoint?, draft} = 打开
      const [confirm, setConfirm] = useState('')
      const [busy, setBusy] = useState(false)
      const load = useCallback(async () => {
        if (!available) return
        try {
          const value = await rpc('customEndpoints.list', {}, RPC_TIMEOUT.probe)
          setRows(Array.isArray(value?.endpoints) ? value.endpoints : [])
          setError('')
        } catch (err) { setRows([]); setError(String(err?.message ?? err)) }
      }, [available, rpc])
      useEffect(() => { void load() }, [load])

      const remove = async id => {
        setBusy(true)
        try {
          const current = rows ?? []
          const value = await rpc('customEndpoints.save', { endpoints: current.filter(row => row.id !== id) }, RPC_TIMEOUT.write)
          setRows(Array.isArray(value?.endpoints) ? value.endpoints : [])
          setConfirm('')
          showToast({ title: t('custom.saved'), body: t('custom.savedBody'), holdMs: 3200 })
        } catch (err) { setError(String(err?.message ?? err)) } finally { setBusy(false) }
      }
      const toggleEnabled = async row => {
        setBusy(true)
        try {
          // 单条开关也走整表替换：只回传全部条目（key 不带明文 → 按 id 继承）。
          const current = (rows ?? []).map(entry => entry.id === row.id ? { ...entry, enabled: !(entry.enabled !== false) } : entry)
          const value = await rpc('customEndpoints.save', { endpoints: current }, RPC_TIMEOUT.write)
          setRows(Array.isArray(value?.endpoints) ? value.endpoints : [])
        } catch (err) { setError(String(err?.message ?? err)) } finally { setBusy(false) }
      }
      const saved = value => {
        setRows(Array.isArray(value?.endpoints) ? value.endpoints : [])
        setEditing(undefined)
        showToast({ title: t('custom.saved'), body: t('custom.savedBody'), holdMs: 3200 })
      }
      const blank = { name: '', baseUrl: '', protocol: 'openai', strategy: 'sequential', stickyLimit: 10, enabled: true, models: [], apiKeys: [] }

      if (!available) return null
      const endpoints = rows ?? []
      return h('section', { className: 'ofm_anomaly', 'aria-label': t('custom.title') },
        h('div', { className: 'ofm_anomalyhead', role: 'presentation' },
          h('span', { className: 'ofm_anomalytitle' }, t('custom.title')),
          h('span', { className: 'ofm_sec_hint' }, t('custom.endpointCount').replace('{n}', String(endpoints.length))),
          h('span', { style: { flex: 1 } }),
          h('span', { className: 'ofm_minibtn-wrap' },
            h(Button, { kind: 'ghost', disabled: busy || editing !== undefined, onClick: () => setEditing({ endpoint: undefined, draft: { ...blank } }) }, t('custom.add')))),
        h('p', { className: 'ofm_note' }, t('custom.sub')),
        rows === undefined ? h('p', { className: 'ofm_note' }, t('loading')) : null,
        error !== '' ? h('p', { className: 'ofm_note' }, `${t('custom.loadFailed')}: ${error}`) : null,
        rows !== undefined && endpoints.length === 0 && error === ''
          ? h('p', { className: 'ofm_note' }, t('custom.empty')) : null,
        editing !== undefined ? h(CustomEndpointEditor, {
          t, rpc, endpoint: editing.endpoint, draft: editing.draft,
          // 整表替换要求**全部条目**一起回传：编辑器保存时把其余兄弟条目原样
          // 带上（key 不带明文 → 服务端按 id 继承）。漏传 = 一次编辑删光其余接口。
          siblings: endpoints,
          onSaved: saved, onCancel: () => { setEditing(undefined); setConfirm('') },
        }) : null,
        editing === undefined && endpoints.length > 0 ? h('div', { className: 'ofm_grid' }, endpoints.map((row, index) =>
          h(CustomEndpointCard, {
            key: row.id, t, row, index, busy, confirming: confirm === row.id,
            onEdit: () => setEditing({ endpoint: row, draft: undefined }),
            onDelete: () => { if (confirm === row.id) void remove(row.id); else setConfirm(row.id) },
            onToggle: () => void toggleEnabled(row),
          }))) : null,
        confirm !== '' ? h('p', { className: 'ofm_note' }, t('custom.deleteWarn')) : null)
    }

    /**
     * 自定义接口卡片（列表形态）。key 列表只显示 tail 尾号 —— 明文永远不在
     * 前端出现，编辑时输入框留空即代表「保持原值」。
     */
    function CustomEndpointCard(props) {
      const { t, row, index, busy, confirming, onEdit, onDelete, onToggle } = props
      const enabled = row.enabled !== false
      const models = Array.isArray(row.models) ? row.models : []
      const keys = Array.isArray(row.apiKeys) ? row.apiKeys : []
      return h('div', { className: 'ofm_card ofm_rise', style: { animationDelay: `${Math.min(index, 8) * 22}ms` } },
        h('div', { className: 'ofm_cardhead' },
          h('span', { className: 'ofm_cardname', title: row.name }, row.name || t('custom.name')),
          h(Pill, { tone: enabled ? 'ok' : 'warn' }, enabled ? t('routing.usable') : t('routing.notUsable')),
          h(Switch, { checked: enabled, disabled: busy, label: t('custom.enabled'), onChange: onToggle })),
        h('div', { className: 'ofm_metrics' },
          h('span', { title: row.baseUrl }, row.baseUrl),
          h('span', null, row.protocol === 'reasoning' ? t('custom.protocol.reasoning') : t('custom.protocol.openai')),
          h('span', null, row.strategy === 'round-robin' ? `${t('custom.strategy.roundRobin')} · ${row.stickyLimit ?? 10}` : t('custom.strategy.sequential')),
          h('span', null, t('custom.modelCount').replace('{n}', String(models.length)))),
        h('div', { className: 'ofm_row' },
          h('span', { className: 'ofm_note' }, `${t('custom.keyCount').replace('{n}', String(keys.length))}`),
          keys.length === 0 ? null : keys.map(key => h('span', { key: key.id, className: 'ofm_tag', title: `${key.label ?? ''} ${t('custom.key.tail').replace('{tail}', key.tail ?? '****')}` },
            key.label ? `${key.label} ${t('custom.keyTailOf').replace('{tail}', key.tail ?? '****')}` : t('custom.keyTailOf').replace('{tail}', key.tail ?? '****')))),
        models.length === 0 ? null : h('div', { className: 'ofm_row' },
          h('span', { className: 'ofm_note' }, t('custom.models')),
          models.slice(0, 8).map(model => h('span', { key: model.id, className: 'ofm_tag' }, model.name ?? model.id)),
          models.length > 8 ? h('span', { className: 'ofm_tag' }, `+${models.length - 8}`) : null),
        h('div', { className: 'ofm_row' },
          h(CustomTestButton, { t, rpc, endpoint: row }),
          miniBtn(t('custom.edit'), onEdit, { disabled: busy }),
          miniBtn(confirming === true ? t('custom.deleteConfirm') : t('custom.delete'), onDelete, { danger: true, disabled: busy })))
    }

    /** 测连按钮（卡片形态）：用已存 id 测，key 由后端取第一条 enabled。 */
    function CustomTestButton(props) {
      const { t, rpc, endpoint, disabled } = props
      const [state, setState] = useState(undefined) // undefined | {running} | {ok, message} | {failed, message}
      const run = async () => {
        setState({ running: true })
        try {
          const value = await rpc('customEndpoints.test', { id: endpoint.id }, RPC_TIMEOUT.heavy)
          setState(value?.ok === true
            ? { ok: true, message: String(value.detail ?? '') }
            : { failed: true, message: String(value?.error ?? '') })
        } catch (err) { setState({ failed: true, message: String(err?.message ?? err) }) }
      }
      const message = state?.ok === true || state?.failed === true ? state.message : ''
      return h(Fragment, null,
        miniBtn(state?.running === true ? t('custom.testing') : t('custom.test'), () => { if (state?.running !== true) void run() },
          { disabled: disabled === true || state?.running === true, title: t('custom.testHint') }),
        message === '' ? null : h('span', { className: `ofm_note${state.failed === true ? '' : ''}`, title: message },
          state.failed === true ? `${t('custom.testFailed')}: ${message.slice(0, 120)}` : `${t('custom.testOk')}: ${message.slice(0, 120)}`))
    }

    /**
     * 内联编辑器（参照 ChainEditor 的内联模式）：名称 / baseUrl / 协议二选一
     * （分段控件）/ 策略 + 粘滞（轮询时显示）/ 模型表 / key 表 / 测连 / 保存取消。
     *
     * ## key 表的「有新输入才算改」
     *
     * 已存条目的输入框**初始为空**，placeholder 显示尾号；用户不动它 = 不带
     * 明文提交 = RPC 层按 id 继承原明文。用户输入了任何字符 = 用户要换 key，
     * 以输入为准。删除条目 = 该行整行不回传。新增行 id 为 `new`。
     */
    function CustomEndpointEditor(props) {
      const { t, rpc, endpoint, draft, siblings, onSaved, onCancel } = props
      const source = endpoint ?? draft
      const [name, setName] = useState(source.name ?? '')
      const [baseUrl, setBaseUrl] = useState(source.baseUrl ?? '')
      const [protocol, setProtocol] = useState(source.protocol === 'reasoning' ? 'reasoning' : 'openai')
      const [strategy, setStrategy] = useState(source.strategy === 'round-robin' ? 'round-robin' : 'sequential')
      const [stickyLimit, setStickyLimit] = useState(String(source.stickyLimit ?? 10))
      const [enabled, setEnabled] = useState(source.enabled !== false)
      const [models, setModels] = useState(Array.isArray(source.models) ? source.models.map(row => ({ ...row })) : [])
      // key 行：{id, label, tail?, input?}。input === undefined ⇒ 未改动（不传明文）。
      const [keys, setKeys] = useState((Array.isArray(source.apiKeys) ? source.apiKeys : []).map(row => ({
        id: row.id, label: row.label ?? '', tail: row.tail, input: undefined,
      })))
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [testState, setTestState] = useState(undefined)

      const updateModel = (index, patch) => setModels(current => current.map((row, at) => at === index ? { ...row, ...patch } : row))
      const updateKey = (index, patch) => setKeys(current => current.map((row, at) => at === index ? { ...row, ...patch } : row))
      const addModel = () => setModels(current => [...current, { id: '' }])
      const addKey = () => setKeys(current => [...current, { id: `new-${current.length}`, label: '', input: '' }])

      /** 组装 save 载荷：模型剪掉空 id；key 行 input 为空 ⇒ 不带明文字段。 */
      const payloadFor = () => ({
        ...(endpoint?.id !== undefined && endpoint.id !== '' ? { id: endpoint.id } : {}),
        name: name.trim(),
        baseUrl: baseUrl.trim(),
        protocol,
        strategy,
        stickyLimit: Math.max(1, Math.min(1000, Number(stickyLimit) > 0 ? Math.trunc(Number(stickyLimit)) : 10)),
        enabled,
        models: models.map(row => {
          const clean = { id: String(row.id ?? '').trim() }
          if (String(row.name ?? '').trim() !== '') clean.name = String(row.name).trim()
          const context = Number(row.contextWindow)
          if (Number.isFinite(context) && context > 0) clean.contextWindow = Math.trunc(context)
          const output = Number(row.maxOutput)
          if (Number.isFinite(output) && output > 0) clean.maxOutput = Math.trunc(output)
          const image = row.image === true || (Array.isArray(row.inputModalities) && row.inputModalities.includes('image'))
          const text = row.text !== false && (!Array.isArray(row.inputModalities) || row.inputModalities.length === 0 || row.inputModalities.includes('text'))
          if (image || text) clean.inputModalities = [...(text ? ['text'] : []), ...(image ? ['image'] : [])]
          return clean
        }).filter(row => row.id !== ''),
        apiKeys: keys.map(row => {
          const clean = { id: row.id }
          if (String(row.label ?? '').trim() !== '') clean.label = String(row.label).trim()
          clean.enabled = true
          if (typeof row.input === 'string' && row.input.trim() !== '') clean.key = row.input.trim()
          return clean
        }),
      })

      const validate = payload => {
        if (payload.baseUrl === '' || !/^https?:\/\//.test(payload.baseUrl)) return t('custom.needsBaseUrl')
        // 「没有明文」只有在**真的没有任何 key**（无已存行可继承）时才是错：
        // 编辑已存接口时输入框留空 = 不动 key，服务端按 id 继承原明文。
        const hasInheritable = endpoint !== undefined && endpoint.id !== undefined && endpoint.id !== ''
        if (payload.apiKeys.length === 0 || (!hasInheritable && payload.apiKeys.every(row => row.key === undefined))) return t('custom.needsKey')
        if (payload.models.length === 0) return t('custom.needsModel')
        return ''
      }

      const submit = async () => {
        const payload = payloadFor()
        const invalid = validate(payload)
        if (invalid !== '') { setError(invalid); return }
        setBusy(true); setError('')
        try {
          // 编辑既有条目：整表替换（其余条目原样回传，key 不带明文 → 继承）。
          // 新增：只需要把草稿加进现有表。
          const siblings = Array.isArray(siblings) ? siblings : []
          const rows = endpoint?.id !== undefined && endpoint.id !== ''
            ? siblings.map(row => row.id === endpoint.id ? payload : row)
            : [...siblings, payload]
          const value = await rpc('customEndpoints.save', { endpoints: rows }, RPC_TIMEOUT.write)
          onSaved(value)
        } catch (err) { setError(String(err?.message ?? err)) } finally { setBusy(false) }
      }

      /** 编辑器内测连：裸参数直接测（不落盘）。取第一条非空输入/已有 key。 */
      const runTest = async () => {
        const firstKey = keys.map(row => (typeof row.input === 'string' && row.input.trim() !== '') ? row.input.trim() : undefined)
          .find(value => value !== undefined)
        if (firstKey === undefined) { setTestState({ failed: true, message: t('custom.testNeedForm') }); return }
        setTestState({ running: true })
        try {
          const value = await rpc('customEndpoints.test', { baseUrl: baseUrl.trim(), protocol, apiKey: firstKey }, RPC_TIMEOUT.heavy)
          setTestState(value?.ok === true
            ? { ok: true, message: String(value.detail ?? '') }
            : { failed: true, message: String(value?.error ?? '') })
        } catch (err) { setTestState({ failed: true, message: String(err?.message ?? err) }) }
      }

      return h('div', { className: 'ofm_panel ofm_rise' },
        h('div', { className: 'ofm_row' },
          h('div', { className: 'ofm_field', style: { flex: '1 1 160px' } },
            h('span', null, t('custom.name')),
            h('input', { className: 'ofm_input', value: name, placeholder: t('custom.namePlaceholder'), disabled: busy,
              onChange: event => setName(event.target.value) })),
          h('div', { className: 'ofm_field', style: { flex: '2 1 260px' } },
            h('span', null, t('custom.baseUrl')),
            h('input', { className: 'ofm_input', value: baseUrl, placeholder: t('custom.baseUrlPlaceholder'), disabled: busy,
              onChange: event => setBaseUrl(event.target.value) }),
            h('span', { className: 'ofm_sec_hint' }, t('custom.baseUrlHint'))),
          h('div', { className: 'ofm_field' },
            h('span', null, t('custom.protocol')),
            h('div', { className: 'ofm_seg', role: 'group' },
              h('button', { type: 'button', disabled: busy, 'aria-pressed': protocol === 'openai' ? 'true' : 'false',
                onClick: () => { if (!busy) setProtocol('openai') } }, t('custom.protocol.openai')),
              h('button', { type: 'button', disabled: busy, 'aria-pressed': protocol === 'reasoning' ? 'true' : 'false',
                onClick: () => { if (!busy) setProtocol('reasoning') } }, t('custom.protocol.reasoning')))),
          h('div', { className: 'ofm_field' },
            h('span', null, t('custom.strategy')),
            h('div', { className: 'ofm_seg', role: 'group' },
              h('button', { type: 'button', disabled: busy, 'aria-pressed': strategy === 'sequential' ? 'true' : 'false',
                onClick: () => { if (!busy) setStrategy('sequential') } }, t('custom.strategy.sequential')),
              h('button', { type: 'button', disabled: busy, 'aria-pressed': strategy === 'round-robin' ? 'true' : 'false',
                onClick: () => { if (!busy) setStrategy('round-robin') } }, t('custom.strategy.roundRobin')))),
          strategy === 'round-robin'
            ? h('div', { className: 'ofm_field' },
              h('span', null, t('custom.stickyLimit')),
              h('input', { className: 'ofm_input', type: 'number', min: 1, max: 1000, style: { width: 88 }, value: stickyLimit, disabled: busy,
                onChange: event => setStickyLimit(event.target.value) }))
            : null,
          h(Switch, { checked: enabled, label: t('custom.enabled'), disabled: busy,
            onChange: () => { if (!busy) setEnabled(value => !value) } })),
        strategy === 'round-robin' ? h('p', { className: 'ofm_note' }, t('custom.stickyHint')) : null,
        // ── 模型表 ──
        h('div', { className: 'ofm_paneltitle' }, t('custom.models'),
          h('span', { className: 'ofm_sec_hint' }, t('custom.modelCount').replace('{n}', String(models.length)))),
        models.length === 0 ? h('p', { className: 'ofm_note' }, t('custom.modelEmpty')) : null,
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } }, models.map((row, index) =>
          h('div', { key: `${row.id}#${index}`, className: 'ofm_member' },
            h('input', { className: 'ofm_input', style: { flex: '1 1 180px' }, value: row.id ?? '', placeholder: t('custom.model.id'), disabled: busy,
              onChange: event => updateModel(index, { id: event.target.value }) }),
            h('input', { className: 'ofm_input', style: { flex: '1 1 140px' }, value: row.name ?? '', placeholder: t('custom.model.name'), disabled: busy,
              onChange: event => updateModel(index, { name: event.target.value }) }),
            h('input', { className: 'ofm_input', style: { flex: '0 0 110px' }, type: 'number', min: 1, value: row.contextWindow ?? '', placeholder: t('custom.model.context'), disabled: busy,
              onChange: event => updateModel(index, { contextWindow: event.target.value === '' ? undefined : Number(event.target.value) }) }),
            h('input', { className: 'ofm_input', style: { flex: '0 0 110px' }, type: 'number', min: 1, value: row.maxOutput ?? '', placeholder: t('custom.model.output'), disabled: busy,
              onChange: event => updateModel(index, { maxOutput: event.target.value === '' ? undefined : Number(event.target.value) }) }),
            h('label', { className: 'ofm_textbtn', style: { display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' } },
              h('input', { type: 'checkbox', checked: row.image === true || (Array.isArray(row.inputModalities) && row.inputModalities.includes('image')), disabled: busy,
                onChange: event => updateModel(index, { image: event.target.checked }) }), t('custom.model.image')),
            miniBtn('✕', () => setModels(current => current.filter((_, at) => at !== index)), { danger: true, disabled: busy, title: t('routing.removeMember') })))),
        h('div', { className: 'ofm_row' },
          h(Button, { kind: 'ghost', disabled: busy, onClick: addModel }, t('custom.modelAdd'))),
        // ── key 表 ──
        h('div', { className: 'ofm_paneltitle' }, t('custom.keys'),
          h('span', { className: 'ofm_sec_hint' }, t('custom.keyCount').replace('{n}', String(keys.length)))),
        keys.length === 0 ? h('p', { className: 'ofm_note' }, t('custom.keyEmpty')) : null,
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } }, keys.map((row, index) =>
          h('div', { key: `${row.id}#${index}`, className: 'ofm_member' },
            h('input', { className: 'ofm_input', style: { flex: '0 0 160px' }, value: row.label, placeholder: t('custom.key.label'), disabled: busy,
              onChange: event => updateKey(index, { label: event.target.value }) }),
            h('input', {
              className: 'ofm_input', style: { flex: '2 1 240px' }, type: 'password', autoComplete: 'off',
              // 已存 key：留空 = 保持原值；输入任何字符 = 替换。新增行必须有明文。
              value: typeof row.input === 'string' ? row.input : '',
              placeholder: row.tail !== undefined
                ? `${t('custom.key.valueNew')}（…${row.tail}）`
                : t('custom.key.value'),
              disabled: busy,
              onChange: event => updateKey(index, { input: event.target.value }),
            }),
            row.tail !== undefined ? h('span', { className: 'ofm_tag' }, t('custom.key.tail').replace('{tail}', row.tail)) : h('span', { className: 'ofm_tag' }, t('custom.keyUntouched')),
            miniBtn('✕', () => setKeys(current => current.filter((_, at) => at !== index)), { danger: true, disabled: busy, title: t('routing.removeMember') })))),
        h('div', { className: 'ofm_row' },
          h(Button, { kind: 'ghost', disabled: busy, onClick: addKey }, t('custom.keyAdd'))),
        h('p', { className: 'ofm_note' }, t('custom.testHint')),
        h('div', { className: 'ofm_row' },
          h(Button, { kind: 'primary', disabled: busy, onClick: submit }, t('custom.save')),
          miniBtn(testState?.running === true ? t('custom.testing') : t('custom.test'), () => { if (testState?.running !== true) void runTest() }, { disabled: busy, title: t('custom.testHint') }),
          h('button', { type: 'button', className: 'ofm_textbtn', disabled: busy, onClick: onCancel }, t('custom.cancel')),
          testState?.ok === true ? h('span', { className: 'ofm_note', title: testState.message }, `${t('custom.testOk')}: ${testState.message.slice(0, 100)}`) : null,
          testState?.failed === true ? h('span', { className: 'ofm_note', title: testState.message }, `${t('custom.testFailed')}: ${testState.message.slice(0, 100)}`) : null),
        error === '' ? null : h('div', { className: 'ofm_callout ofm_error' },
          h('div', null, h('b', null, t('custom.failed')), h('div', null, error))))
    }

    /**
     * 「异常汇总」表格（用户 2026-10-27 要求，放在 16 个渠道卡片下方）。
     *
     * ## 为什么是表格
     *
     * 用户的实际场景是「账号 × 模型」二维状态（4 账号 × 2 模型交叉限流）。
     * 之前的徽标行在信息密度上不够：看不出哪列是什么、无法横向对比。
     * 改成表格后与「模型」板块的视觉语言一致，且每列语义明确：
     *
     * ```
     * 渠道      账号              异常类型  异常模型              解封时间      剩余时间
     * workbuddy workbuddy/bxwl5   限流      deepseek-v4.1-flash  10月30日09:18 5小时49分
     * workbuddy workbuddy/1768…   限流      全部模型              10月30日10:10 4小时57分
     * ```
     *
     * ## 只列限流，不列「账号封禁」
     *
     * 数据层没有账号级封禁：`pool.permanentLocked(provider)` 是**渠道级**开关
     * （Loomy 的「锁定永久积分」，防误烧），语义与「账号被封」不同。
     *
     * ## 两类语义
     *
     * - `modelName === undefined` → 该账号**全部模型**都被限（"整个用不了"）；
     * - 有 `modelName` → 只有该模型被限。
     */
    function AnomalyPanel(props) {
      const { anomalies, channelName, t } = props
      // 默认**折叠**（用户 2026-10-28 要求）：这个板块只在限流/异常时才出现，
      // 但它排在 20 张渠道卡片下方，展开的表格会把版面拉得很长。标题行本来就
      // 带着条目数徽标，折叠时也能一眼看出「有几条」。
      const [open, setOpen] = useState(false)

      /** 解封时刻：`10月30日09:18`（跨年时补年份，避免歧义）。 */
      const absolute = ms => {
        const at = new Date(ms)
        const hhmm = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
        const md = `${at.getMonth() + 1}月${at.getDate()}日`
        const sameYear = at.getFullYear() === new Date().getFullYear()
        return sameYear ? `${md}${hhmm}` : `${at.getFullYear()}年${md}${hhmm}`
      }

      /**
       * 剩余时长：`5小时49分` / `3天2小时` / `<1分钟`。
       *
       * ⚠️ 刻意不显示秒：这个板块 45 秒才刷新一次，显示秒会立刻过期，
       * 让人以为卡住了。分钟粒度与刷新节奏匹配。
       */
      const remaining = ms => {
        const left = ms - Date.now()
        if (left <= 0) return t('chan.anomaly.expired')
        const minutes = Math.floor(left / 60_000)
        if (minutes < 1) return t('chan.anomaly.underMinute')
        const days = Math.floor(minutes / (60 * 24))
        const hours = Math.floor((minutes % (60 * 24)) / 60)
        const mins = minutes % 60
        const parts = []
        if (days > 0) parts.push(`${days}${t('chan.anomaly.day')}`)
        if (hours > 0) parts.push(`${hours}${t('chan.anomaly.hour')}`)
        if (days === 0) parts.push(`${mins}${t('chan.anomaly.minute')}`)
        return parts.join('')
      }

      return h('section', { className: 'ofm_anomaly' },
        h('button', {
          type: 'button', className: 'ofm_anomalyhead',
          'aria-expanded': open ? 'true' : 'false',
          onClick: () => setOpen(!open),
        },
          h('span', { className: 'ofm_anomalytitle' },
            h('span', { className: 'ofm_anomalydot', 'aria-hidden': 'true' }),
            t('chan.anomaly.title'),
            h('span', { className: 'ofm_anomalycount' }, String(anomalies.length))),
          h('span', { className: 'ofm_anomalychev', 'aria-hidden': 'true' }, open ? '▾' : '▸')),
        open ? h('div', { className: 'ofm_anomalyscroll' },
          h('div', { className: 'ofm_anomalyheadrow', role: 'row' },
            h('span', { className: 'ofm_anomalycell', role: 'columnheader' }, t('chan.anomaly.col.channel')),
            h('span', { className: 'ofm_anomalycell', role: 'columnheader' }, t('chan.anomaly.col.account')),
            h('span', { className: 'ofm_anomalycell', role: 'columnheader' }, t('chan.anomaly.col.kind')),
            h('span', { className: 'ofm_anomalycell', role: 'columnheader' }, t('chan.anomaly.col.model')),
            h('span', { className: 'ofm_anomalycell', role: 'columnheader' }, t('chan.anomaly.col.until')),
            h('span', { className: 'ofm_anomalycell', role: 'columnheader' }, t('chan.anomaly.col.remaining'))),
          h('div', { className: 'ofm_anomalybody', role: 'rowgroup' },
            anomalies.map((row, index) => h('div', {
              className: 'ofm_anomalyrow', role: 'row',
              key: `${row.provider}:${row.accountId}:${row.modelName ?? '*'}:${index}`,
            },
              h('span', { className: 'ofm_anomalycell channel', role: 'cell' }, channelName(row.provider)),
              h('span', { className: 'ofm_anomalycell account', role: 'cell', title: row.accountId }, row.accountName),
              h('span', { className: 'ofm_anomalycell', role: 'cell' },
                h('span', {
                  className: 'ofm_anomalykind'
                    + (row.kind === 'risk-blocked' ? ' risk' : row.kind === 'verification-blocked' ? ' verify' : ''),
                  title: row.kind === 'verification-blocked' ? t('chan.anomaly.verifyHint') : undefined,
                },
                  row.kind === 'risk-blocked' ? t('chan.anomaly.riskBlocked')
                    : row.kind === 'verification-blocked' ? t('chan.anomaly.verifyBlocked')
                      : t('chan.anomaly.rateLimit'))),
              h('span', {
                className: 'ofm_anomalycell ' + (row.modelName === undefined ? 'allmodels' : 'model'),
                role: 'cell', title: row.modelName ?? '',
              }, row.kind === 'risk-blocked' || row.kind === 'verification-blocked' ? '—'
                : row.modelName === undefined ? t('chan.anomaly.allModels') : row.modelName),
              /**
               * ⚠ 「验证受阻」是**已经发生的时刻**，不是冷却截止时刻 —— 没有
               * 「剩余等待」这回事（装好浏览器随时可再试）。显示成剩余时间会让
               * 用户白等一个不存在的冷却，所以两列都改成「上次发生」+「—」。
               */
              /**
               * 解封时间一律显示 `resetAtMs`。
               *
               * 上游**没给**解封时间的错误（`verification-blocked` 这类「我们这侧
               * 缺件」的现场），后端按 `happenedAtMs + 1 小时` 折算出一个解封
               * 时刻填进 `resetAtMs`（用户 2026-11-04 定的规则：「实际上没有给
               * 解封时间的错误，按照 1 个小时来显示」）。
               *
               * 这样一来这一列只有一种语义 —— 解封时间 —— 不再需要按 kind 分叉
               * 渲染，也不会再出现「显示一个早就过去的时刻却不过期」。
               */
              h('span', {
                className: 'ofm_anomalycell until', role: 'cell',
                title: row.kind === 'verification-blocked' ? t('chan.anomaly.verifyHint') : undefined,
              }, absolute(row.resetAtMs)),
              h('span', { className: 'ofm_anomalycell remaining', role: 'cell' },
                remaining(row.resetAtMs)))))) : null)
    }

    /**
     * 签到结果表格（用户 2026-10-27）。
     *
     * 形态按用户给的截图：「领取成功 / 领取异常 × 渠道 × 账号 × 积分」。
     * 与 `AnomalyPanel` 同一套视觉语言（白底灰框、可折叠、表头内高光），
     * 因为它就排在渠道卡片下方、紧挨着异常汇总。
     *
     * ⚠️ 分组而不是按渠道横向铺开：渠道数量会变（20 个里今天跑了 11 个），
     * 横向铺开会随渠道增减而抖动列宽；按「结果分组 + 每行一个账号」纵向排，
     * 列宽只受声明控制（与 AnomalyPanel 同样的教训）。
     */
    function CheckinPanel(props) {
      const { channelName, t } = props
      /**
       * ★ 按「渠道 + 账号」去重（2026-11-04 用户报「签到结果栏炸了，一堆签到结果」）。
       *
       * 根因在后端（写回时把其他渠道的行重复收进了 `merged`），已在
       * `auto-checkin.ts` 修掉并加了回归用例；这里保留一层**渲染侧兜底**：
       * 面板是最后一个能拦住脏数据的地方，历史文档、旧版本写下的行、
       * 将来再有人改坏合并逻辑，都不该让用户看到同一条记录出现三次。
       *
       * 后写覆盖先写 —— 与后端 `mergeAccountResult` 的「最近一次为准」同语义。
       */
      const results = (() => {
        const raw = Array.isArray(props.results) ? props.results : []
        const seen = new Map()
        for (const row of raw) {
          if (row === null || typeof row !== 'object') continue
          seen.set(`${row.provider}\u0000${row.accountId}`, row)
        }
        return [...seen.values()]
      })()
      // 默认**折叠**（用户 2026-10-28 要求）：签到明细是「事后核对」用的，
      // 平时不需要占版面；摘要（今日 N 个渠道 / M 个账号 / 领取总额）在渠道卡片
      // 的自动签到板块里已经有了，这里折叠不丢信息。
      const [open, setOpen] = useState(false)

      /** 金额格式：token 走 M/K 缩写，积分走千分位（与渠道卡片同一口径）。 */
      const formatAmount = row => {
        const value = Number(row.amount)
        if (!Number.isFinite(value) || value <= 0) return ''
        if (row.unit === 'token') return `+${formatTokens(value)}token`
        // credit 金额原先裸数字（审查 2026-11-05）：与 token 侧不一致，补单位。
        return `+${value.toLocaleString()}${t('chan.unit.credit')}`
      }

      const claimed = results.filter(row => row.outcome === 'claimed')
      const abnormal = results.filter(row => row.outcome === 'failed')
      // 「今日已领」既不是收益也不是异常：单独一组，避免用户以为今天白跑了。
      const already = results.filter(row => row.outcome === 'already-claimed')
      // ★ 2026-11-19：`extended` = 没领到新积分，但把已有积分续了期（商汤）。
      //   单独一组，且**不给金额徽章** —— 见 `chan.checkin.extended` 的注释。
      const extended = results.filter(row => row.outcome === 'extended')
      const skipped = results.filter(row => row.outcome === 'skipped')

      /**
       * 渲染一组（表头 + 该组所有行）。
       *
       * ⚠️ 空组必须返回 **`[]` 而不是 `null`**：调用处是 `...group(...)`，
       * 展开 `null` 会抛 `TypeError: ... is not iterable`，整个设置页白屏。
       * （2026-10-27 实际踩过：只要有任意一组为空就崩 —— 而「今天没有失败
       * 的渠道」是常态，所以这个 bug 必然触发。）
       */
      const group = (rows, label, className) => rows.length === 0 ? [] : [
        h('div', { className: 'ofm_checkinheadrow', role: 'row', key: `${className}-head` },
          h('span', { className: 'ofm_checkincell', role: 'columnheader' }, ''),
          h('span', { className: 'ofm_checkincell', role: 'columnheader' }, t('chan.checkin.col.channel')),
          h('span', { className: 'ofm_checkincell', role: 'columnheader' }, t('chan.checkin.col.account')),
          h('span', { className: 'ofm_checkincell', role: 'columnheader' }, t('chan.checkin.col.amount')),
          h('span', { className: 'ofm_checkincell', role: 'columnheader' }, t('chan.checkin.col.detail'))),
        ...rows.map((row, index) => h('div', {
          className: 'ofm_checkinrow', role: 'row',
          key: `${className}:${row.provider}:${row.accountId}:${index}`,
        },
          h('span', { className: 'ofm_checkincell', role: 'cell' },
            h('span', { className: `ofm_checkinkind ${className}` }, label)),
          h('span', { className: 'ofm_checkincell channel', role: 'cell' }, channelName(row.provider)),
          h('span', { className: 'ofm_checkincell account', role: 'cell', title: row.accountId }, row.accountName),
          h('span', { className: 'ofm_checkincell amount', role: 'cell' },
            className === 'claimed'
              // ★ 绿色底徽章（用户 2026-10-27：「+100 +1000 这些都用绿色的底色，
              //   如 zcode 的额度显示效果一样」）。复用 `ofm_creditbadge strong`
              //   与 `ofm_quotabadge` —— zcode 余量用的就是这两个类，视觉一致。
              ? h('span', { className: 'ofm_creditbadge strong ofm_quotabadge' }, formatAmount(row))
              : null),
          h('span', { className: 'ofm_checkincell detail', role: 'cell', title: row.message ?? '' },
            row.message ?? ''))),
      ]

      const rows = [
        ...group(claimed, t('chan.checkin.claimed'), 'claimed'),
        ...group(extended, t('chan.checkin.extended'), 'already'),
        ...group(already, t('chan.checkin.already'), 'already'),
        ...group(abnormal, t('chan.checkin.failed'), 'failed'),
        ...group(skipped, t('chan.checkin.skipped'), 'skipped'),
      ]

      if (rows.length === 0) return null
      return h('section', { className: 'ofm_checkin' },
        h('button', {
          type: 'button', className: 'ofm_checkinhead',
          'aria-expanded': open ? 'true' : 'false',
          onClick: () => setOpen(!open),
        },
          h('span', { className: 'ofm_checkintitle' },
            h('span', { className: 'ofm_checkindot', 'aria-hidden': 'true' }),
            t('chan.checkin.title'),
            h('span', { className: 'ofm_checkincount' }, String(results.length))),
          h('span', { className: 'ofm_checkinchev', 'aria-hidden': 'true' }, open ? '▾' : '▸')),
        open ? h('div', { className: 'ofm_checkinscroll' },
          h('div', { className: 'ofm_checkinbody', role: 'rowgroup' }, rows)) : null)
    }

    // ── 数据看板 / 运行日志 / 网关设置 ────────────────────────────────────────
    // The absorbed pack keeps a per-request token ledger (channel → provider →
    // account → model trees, plus a ring of individual requests). These three
    // pages are its reading surface, modelled on the standalone gateway
    // consoles users already know: KPI cards, an account pivot, a model
    // performance table, a paginated request log and the gateway's switches.
    const LEDGER_EMPTY = () => ({ requests: 0, reportedRequests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, errors: 0 })

    /** Weighted merge of tree rows: averages are re-weighted by request count
     *  so a cross-day or cross-account merge never pretends a heavy day and a
     *  light day average to their mean. */
    function mergeLedgerRows(rows) {
      const out = LEDGER_EMPTY()
      let ttftSum = 0; let ttftN = 0; let tpsSum = 0; let tpsN = 0
      for (const row of rows) {
        out.requests += row.requests ?? 0
        out.reportedRequests += row.reportedRequests ?? 0
        out.inputTokens += row.inputTokens ?? 0
        out.outputTokens += row.outputTokens ?? 0
        out.cacheReadTokens += row.cacheReadTokens ?? 0
        out.cacheWriteTokens += row.cacheWriteTokens ?? 0
        out.reasoningTokens += row.reasoningTokens ?? 0
        out.errors += row.errors ?? 0
        if (Number.isFinite(row.avgTtftMs) && (row.requests ?? 0) > 0) { ttftSum += row.avgTtftMs * row.requests; ttftN += row.requests }
        if (Number.isFinite(row.avgTps) && (row.requests ?? 0) > 0) { tpsSum += row.avgTps * row.requests; tpsN += row.requests }
      }
      out.avgTtftMs = ttftN > 0 ? Math.round(ttftSum / ttftN) : null
      out.avgTps = tpsN > 0 ? Math.round((tpsSum / tpsN) * 10) / 10 : null
      return out
    }

    /** Flatten the channel→provider→account tree into account rows. */
    function ledgerAccountRows(channels) {
      const rows = []
      for (const ch of channels ?? []) {
        for (const provider of ch.providers ?? []) {
          for (const account of provider.accounts ?? []) {
            rows.push({ channel: ch.channel, provider: provider.provider, accountId: account.accountId, ...mergeLedgerRows([account.totals ?? {}]), models: account.models ?? [] })
          }
        }
      }
      return rows
    }

    /** Aggregate the same tree into per-model rows (across accounts). */
    function ledgerModelRows(channels) {
      const map = new Map()
      for (const ch of channels ?? []) {
        for (const provider of ch.providers ?? []) {
          for (const account of provider.accounts ?? []) {
            for (const model of account.models ?? []) {
              const key = model.model
              const row = map.get(key) ?? { model: key, providers: new Set(), rows: [] }
              row.providers.add(provider.provider)
              row.rows.push(model)
              map.set(key, row)
            }
          }
        }
      }
      return [...map.values()].map(row => ({ model: row.model, providers: [...row.providers], ...mergeLedgerRows(row.rows) }))
    }

    /** Flatten history days into one merged tree (the 全部历史 view). */
    function mergedHistoryChannels(days) {
      const map = new Map()
      for (const day of days ?? []) {
        for (const ch of day.channels ?? []) {
          const slot = map.get(ch.channel) ?? { channel: ch.channel, providers: [] }
          for (const provider of ch.providers ?? []) {
            let pslot = slot.providers.find(row => row.provider === provider.provider)
            if (pslot === undefined) { pslot = { provider: provider.provider, accounts: [] }; slot.providers.push(pslot) }
            for (const account of provider.accounts ?? []) {
              let aslot = pslot.accounts.find(row => row.accountId === account.accountId)
              if (aslot === undefined) { aslot = { accountId: account.accountId, models: [] }; pslot.accounts.push(aslot) }
              aslot.models.push(...(account.models ?? []))
            }
          }
          map.set(ch.channel, slot)
        }
      }
      // Re-aggregate the piled-up model lists into proper totals per account.
      for (const ch of map.values()) {
        for (const provider of ch.providers) {
          for (const account of provider.accounts) {
            const byModel = new Map()
            for (const model of account.models) {
              const row = byModel.get(model.model) ?? { model: model.model, rows: [] }
              row.rows.push(model); byModel.set(model.model, row)
            }
            account.models = [...byModel.values()].map(row => ({ model: row.model, ...mergeLedgerRows(row.rows) }))
            account.totals = mergeLedgerRows(account.models)
          }
        }
      }
      return [...map.values()]
    }

    /**
     * 台账的「今天」日键（`YYYY-MM-DD`，**UTC+8**）。
     *
     * ⚠️ 必须按 UTC+8 用算术换算（+8h 后取 UTC 日期），与落盘日聚合的日键
     * （`token-ledger.ts` 的 `utc8DayKey`）**同一口径**。早先这里用本机时区
     * 的 `getFullYear/getMonth/getDate`：机器时区不是 UTC+8 时会取到「昨天」
     * 或「明天」的键，日聚合里就永远找不到今天那一格 —— 表格静默空掉。
     */
    function todayKey() {
      const shifted = new Date(Date.now() + 8 * 60 * 60 * 1000)
      return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`
    }

    const fmtInt = value => Number.isFinite(value) ? value.toLocaleString() : '—'
    /**
     * Token 量的紧凑显示：>= 1B 用 B，>= 1M 用 M，都保留**三位小数**。
     *
     * 为什么不用 `fmtInt` 的千分位：缓存读动辄上亿，`366,436,608` 这种长串
     * 在卡片与表格里既难读又挤爆布局。三位小数保证 20.776 亿与 3.690 亿
     * 这类量级差异一眼可辨（而不是被压成 21B / 4B）。
     */
    const fmtTokens = (value) => {
      const n = Number(value)
      if (!Number.isFinite(n)) return '—'
      if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(3)}B`
      if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(3)}M`
      if (n >= 1000) return `${(n / 1000).toFixed(3)}K`
      return String(Math.round(n))
    }
    const fmtPct = (part, whole) => whole > 0 ? `${Math.round(100 * part / whole)}%` : '—'
    const fmtMs = value => Number.isFinite(value) && value > 0 ? `${value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`}` : '—'
    const fmtTps = value => Number.isFinite(value) && value > 0 ? `${value.toFixed(1)} tok/s` : '—'

    function useLedger(props) {
      const { available, rpc } = useChannelRpc(props.ctx)
      const [state, setState] = useState({ status: 'loading', history: [], snapshot: null, error: '' })
      const load = useCallback(async () => {
        if (!available) { setState(current => ({ ...current, status: 'unavailable', error: 'no-connection' })); return }
        try {
          const [ledger, history] = await Promise.all([
            rpc('usage.tokenLedger', { limit: 400 }, RPC_TIMEOUT.write),
            rpc('usage.tokenLedgerHistory', { sinceDays: 90 }, RPC_TIMEOUT.write),
          ])
          setState({ status: 'ready', snapshot: ledger?.snapshot ?? null, history: history?.history ?? [], totals: history?.totals ?? null, error: '' })
        } catch (error) { setState(current => ({ ...current, status: 'error', error: String(error?.message ?? error) })) }
      }, [available, rpc])
      useEffect(() => { void load() }, [load])
      return { ...state, reload: load }
    }

    /** KPI cards: one reading per card, exactly like the gateway consoles. */
    function KpiCard(props) {
      const { label, value, sub, tone } = props
      return h('div', { className: `ofm_kpi ofm_glass${tone ? ` ${tone}` : ''}` },
        h('span', { className: 'ofm_kpilabel' }, label),
        h('b', { className: 'ofm_kpivalue' }, value),
        sub === undefined ? null : h('span', { className: 'ofm_kpisub' }, sub))
    }

    function LedgerPage(props) {
      const { t, ctx } = props
      const ledger = useLedger(props)
      const [scope, setScope] = useState('today')
      const loaded = ledger.status === 'ready'
      // 「今日」的数据源必须与「全部历史」同源 —— 日聚合表里今天的那个桶。
      // 原先读 `snapshot.channels`（**进程内内存环形缓冲的聚合树**，重启即空），
      // 于是 DSH 一重启，「各账号用量透视」与「模型性能指标与用量一览」两张表
      // 就整块变成「暂无数据」，而日聚合里当天数据明明还在盘上（2026-10-26
      // 用户报障）。
      //
      // ⚠️ 日聚合**不是**「只到上次落盘为止」：`FileLedgerStore.append()` 先
      // `mergeDayEntry` 进内存表再排防抖落盘，而 `load()` 返回的就是那张内存表
      // （见 `token-ledger-store.ts` 的接口注释「纯内存读，不碰磁盘」）。所以
      // 历史视图与本进程的内存快照**同样新**，且额外带上启动时从盘上灌进来的
      // 历史 —— 没有「今天最新几笔读不到」的代价。
      //
      // 回落 `snapshot` 只服务一种情况：日聚合后端没挂上（headless / 无 home），
      // 那时 `readTokenLedgerDayMap()` 恒为空表，内存快照是唯一的数据源。
      const today = todayKey()
      const todayDay = (ledger.history ?? []).find(day => day.day === today)
      const channels = scope === 'today'
        ? (todayDay !== undefined ? todayDay.channels ?? [] : ledger.snapshot?.channels ?? [])
        : mergedHistoryChannels(ledger.history)
      // 合计同理：日聚合是权威累计，不能读 `snapshot.totals` —— 后者由内存
      // 环形缓冲（`TOKEN_LEDGER_LIMIT = 500` 条）现算，请求一多就把最旧的挤掉，
      // 今日数字会越用越小（2026-10-25 实测：1247 个请求只剩 500 条在算，少了
      // 60%），且重启后直接归零。
      const totals = scope === 'today'
        ? mergeLedgerRows([todayDay?.totals ?? ledger.snapshot?.totals ?? {}])
        : mergeLedgerRows((ledger.history ?? []).map(day => day.totals ?? {}))
      const cumulative = ledger.totals ?? ledger.snapshot?.totals ?? {}
      const accounts = ledgerAccountRows(channels)
      const models = ledgerModelRows(channels).sort((a, b) => (b.inputTokens + b.outputTokens + b.cacheReadTokens) - (a.inputTokens + a.outputTokens + a.cacheReadTokens))
      // The pack's ring is already newest-first (`token-ledger.ts`: "最近明细
      // （最新在前）", built with `unshift`), so it is used as served. Reversing it
      // here put the oldest request at the top of the table — and, behind the log
      // page's pagination, the request the user just made on the last page.
      const entries = ledger.snapshot?.entries ?? []
      // 合计口径：输入 + 输出 + 缓存读。缓存读是模型真实处理过的 token，
      // 只是计费打折；旧口径排除它会让看板系统性低估（单日可差两个数量级）。
      const tokenTotal = totals.inputTokens + totals.outputTokens + totals.cacheReadTokens
      const cacheBase = totals.inputTokens + totals.cacheReadTokens

      if (ledger.status === 'unavailable') {
        return h('div', { className: 'ofm_page' },
          h(PageHero, { title: t('dash.title'), sub: t('dash.sub') }),
          h('div', { className: 'ofm_callout' }, h('div', null, t('chan.rpc.unavailable'))))
      }
      // ★ error 分支（审查 2026-11-05）：useLedger 失败时 status='error'，
      //   此前没人接 —— `!loaded` 恒真 ⇒ 永久骨架屏，用户看不到任何出错迹象。
      if (ledger.status === 'error') {
        return h('div', { className: 'ofm_page' },
          h(PageHero, { title: t('dash.title'), sub: t('dash.sub') },
            h(Button, { onClick: () => void ledger.reload() }, t('dash.refresh'))),
          h('div', { className: 'ofm_callout ofm_error' },
            h('div', null, t('dash.loadFailed').replace('{reason}', ledger.error ?? ''))))
      }
      return h('div', { className: 'ofm_page' },
        // ⚠️ PageHero 只解构 {title, sub}（见其定义），传 t/titleKey 会让
        // 标题渲染为空 —— standalone 构建脚本曾为此打 replaceOnce 补丁
        // （scripts/lib/standalone-shared-ui.mjs），主文件直接写对后应同步
        // 删掉那份补丁。
        h(PageHero, { title: t('dash.title'), sub: t('dash.sub') },
          h('div', { className: 'ofm_seg', role: 'tablist' },
            ['today', 'all'].map(key => h('button', {
              key, type: 'button', 'aria-pressed': scope === key ? 'true' : 'false',
              onClick: () => setScope(key),
            }, key === 'today' ? t('dash.today') : t('dash.all')))),
          h(Button, { onClick: () => void ledger.reload() }, t('dash.refresh'))),
        !loaded ? h('div', { className: 'ofm_chanwrap' }, [0, 1, 2].map(i => h('div', { className: 'ofm_skel', key: i, style: { minHeight: 120 } }))) : null,
        loaded ? h('div', { className: 'ofm_kpis' },
          h(KpiCard, { label: scope === 'today' ? t('dash.kpiToday') : t('dash.kpiScopeAll'), value: fmtTokens(tokenTotal), sub: `${t('dash.input')} ${fmtTokens(totals.inputTokens)} · ${t('dash.output')} ${fmtTokens(totals.outputTokens)} · ${t('dash.reasoning')} ${fmtTokens(totals.reasoningTokens)} · ${t('dash.cacheRead')} ${fmtTokens(totals.cacheReadTokens)}` }),
          h(KpiCard, { label: t('dash.kpiCumulative'), value: fmtTokens((cumulative.inputTokens ?? 0) + (cumulative.outputTokens ?? 0) + (cumulative.cacheReadTokens ?? 0)), sub: `${t('dash.input')} ${fmtTokens(cumulative.inputTokens)} · ${t('dash.output')} ${fmtTokens(cumulative.outputTokens)} · ${t('dash.reasoning')} ${fmtTokens(cumulative.reasoningTokens)} · ${t('dash.cacheRead')} ${fmtTokens(cumulative.cacheReadTokens ?? 0)}` }),
          h(KpiCard, { label: t('dash.kpiSpeed'), value: fmtTps(totals.avgTps), sub: `${t('dash.ttft')} ${fmtMs(totals.avgTtftMs)}` }),
          h(KpiCard, { label: t('dash.kpiCache'), value: fmtPct(totals.cacheReadTokens, cacheBase), sub: `${t('dash.cacheTokens')} ${fmtTokens(totals.cacheReadTokens)}` }),
          h(KpiCard, { label: t('dash.kpiRequests'), value: fmtInt(totals.requests), sub: `${t('dash.successRate')} ${fmtPct(totals.requests - totals.errors, totals.requests)} · ${t('dash.failed')} ${fmtInt(totals.errors)}`, tone: totals.errors > 0 ? 'warn' : '' })) : null,
        loaded ? h(Section, { title: t('dash.accountsTitle'), hint: t('dash.accountsHint') },
          accounts.length === 0 ? h('p', { className: 'ofm_note' }, t('dash.empty'))
            : h('div', { className: 'ofm_tablewrap' }, h('table', { className: 'ofm_table' },
              h('thead', null, h('tr', null,
                h('th', { key: 'account' }, t('log.account')),
                h('th', { key: 'chan' }, t('chan.titleSingle')),
                h('th', { key: 'requests' }, t('log.requests')),
                h('th', { key: 'total' }, t('log.total')),
                h('th', { key: 'input' }, t('log.input')),
                h('th', { key: 'output' }, t('log.output')),
                h('th', { key: 'reasoning' }, t('log.reasoning')),
                h('th', { key: 'cache' }, t('log.cache')),
                h('th', { key: 'mix' }, t('log.modelMix')))),
              h('tbody', null, accounts.slice().sort((a, b) => (b.inputTokens + b.outputTokens + b.cacheReadTokens) - (a.inputTokens + a.outputTokens + a.cacheReadTokens)).slice(0, 10).map((row, index) => h('tr', { key: index },
                h('td', null, h('b', null, row.accountId || t('log.unattributed'))),
                h('td', null, row.provider),
                h('td', { className: 'ofm_num' }, fmtInt(row.requests)),
                h('td', { className: 'ofm_num' }, fmtTokens(row.inputTokens + row.outputTokens + row.cacheReadTokens)),
                h('td', { className: 'ofm_num' }, fmtTokens(row.inputTokens)),
                h('td', { className: 'ofm_num' }, fmtTokens(row.outputTokens)),
                h('td', { className: 'ofm_num' }, fmtTokens(row.reasoningTokens)),
                h('td', { className: 'ofm_num' }, fmtTokens(row.cacheReadTokens)),
                h('td', null, (row.models ?? []).slice().sort((a, b) => ((b.inputTokens ?? 0) + (b.outputTokens ?? 0) + (b.cacheReadTokens ?? 0)) - ((a.inputTokens ?? 0) + (a.outputTokens ?? 0) + (a.cacheReadTokens ?? 0))).slice(0, 10).map(model => `${model.model} · ${fmtTokens((model.inputTokens ?? 0) + (model.outputTokens ?? 0) + (model.cacheReadTokens ?? 0))}`).join('，') || '—'))))))) : null,
        loaded ? h(Section, { title: t('dash.modelsTitle'), hint: t('dash.modelsHint') },
          models.length === 0 ? h('p', { className: 'ofm_note' }, t('dash.empty'))
            : h('div', { className: 'ofm_tablewrap' }, h('table', { className: 'ofm_table' },
              h('thead', null, h('tr', null,
                h('th', { key: 'model' }, t('log.model')),
                h('th', { key: 'chan' }, t('chan.titleSingle')),
                h('th', { key: 'requests' }, t('log.requests')),
                h('th', { key: 'failed' }, t('log.failed')),
                h('th', { key: 'total' }, t('log.total')),
                h('th', { key: 'slash' }, t('log.inputSlash')),
                h('th', { key: 'ttft' }, t('log.ttft')),
                h('th', { key: 'speed' }, t('log.speed')),
                h('th', { key: 'hit' }, t('log.cacheHit')),
                h('th', { key: 'share' }, t('log.share')))),
              h('tbody', null, models.slice(0, 10).map(row => h('tr', { key: row.model },
                h('td', null, h('b', null, row.model)),
                h('td', null, row.providers.join('，')),
                h('td', { className: 'ofm_num' }, fmtInt(row.requests)),
                h('td', { className: 'ofm_num' }, row.errors > 0 ? h('span', { className: 'ofm_badge unavailable' }, fmtInt(row.errors)) : fmtInt(0)),
                h('td', { className: 'ofm_num' }, fmtTokens(row.inputTokens + row.outputTokens + row.cacheReadTokens)),
                h('td', { className: 'ofm_num' }, `${fmtTokens(row.inputTokens)} / ${fmtTokens(row.outputTokens)} / ${fmtTokens(row.reasoningTokens)}`),
                h('td', { className: 'ofm_num' }, fmtMs(row.avgTtftMs)),
                h('td', { className: 'ofm_num' }, fmtTps(row.avgTps)),
                h('td', { className: 'ofm_num' }, fmtPct(row.cacheReadTokens, row.inputTokens + row.cacheReadTokens)),
                h('td', { className: 'ofm_num' }, `${fmtPct(row.inputTokens + row.outputTokens + row.cacheReadTokens, tokenTotal)}`))))))) : null)
    }

    /** The log page: the same request ring, at full width and full detail. */
    function LogsPage(props) {
      const { t, ctx } = props
      const ledger = useLedger(props)
      const [pageSize, setPageSize] = useState(20)
      const [auto, setAuto] = useState(false)
      const reload = ledger.reload
      useEffect(() => {
        if (auto !== true) return undefined
        const timer = setInterval(() => { void reload() }, 10_000)
        return () => clearInterval(timer)
      }, [auto, reload])
      // Newest first, as the pack serves it — see the note in LedgerPage.
      const entries = ledger.snapshot?.entries ?? []
      const pages = Math.max(1, Math.ceil(entries.length / pageSize))
      const [page, setPage] = useState(1)
      const safePage = Math.min(page, pages)
      const rows = entries.slice((safePage - 1) * pageSize, safePage * pageSize)
      return h('div', { className: 'ofm_page' },
        h(PageHero, { title: t('logs.title'), sub: t('logs.sub') },
          h('div', { className: 'ofm_seg' }, [10, 20, 50, 100].map(size => h('button', {
            key: size, type: 'button', 'aria-pressed': pageSize === size ? 'true' : 'false',
            onClick: () => { setPageSize(size); setPage(1) },
          }, String(size)))),
          h(Switch, { checked: auto, label: t('logs.auto'), onChange: () => setAuto(value => !value) }),
          h(Button, { onClick: () => void reload() }, t('dash.refresh'))),
        ledger.status === 'unavailable' ? h('div', { className: 'ofm_callout' }, h('div', null, t('chan.rpc.unavailable'))) : null,
        // ★ error 分支（审查 2026-11-05）：此前三分支皆不含 error ⇒ 静默空白。
        ledger.status === 'error' ? h('div', { className: 'ofm_callout ofm_error' },
          h('div', null, t('dash.loadFailed').replace('{reason}', ledger.error ?? ''))) : null,
        ledger.status === 'loading' ? h('div', { className: 'ofm_skel', style: { minHeight: 200 } }) : null,
        ledger.status === 'ready' ? h(Section, {
          title: t('logs.title'),
          hint: t('logs.count').replace('{shown}', String(rows.length)).replace('{total}', String(entries.length)),
        },
          entries.length === 0 ? h('p', { className: 'ofm_note' }, t('logs.empty'))
            : h('div', { className: 'ofm_tablewrap' }, h('table', { className: 'ofm_table' },
              h('thead', null, h('tr', null,
                h('th', { key: 'time' }, t('log.time')),
                h('th', { key: 'chan' }, t('chan.titleSingle')),
                h('th', { key: 'model' }, t('log.model')),
                h('th', { key: 'account' }, t('log.account')),
                h('th', { key: 'via' }, t('log.via')),
                h('th', { key: 'result' }, t('log.result')),
                h('th', { key: 'duration' }, t('log.duration')),
                h('th', { key: 'ttft' }, t('log.ttft')),
                h('th', { key: 'speed' }, t('log.speed')),
                h('th', { key: 'input' }, t('log.input')),
                h('th', { key: 'output' }, t('log.output')),
                h('th', { key: 'reasoning' }, t('log.reasoning')),
                h('th', { key: 'cache' }, t('log.cache')),
                h('th', { key: 'total' }, t('log.total')))),
              h('tbody', null, rows.map((entry, index) => h('tr', { key: index, className: entry.error ? 'ofm_logfailed' : '' },
                h('td', null, new Date(entry.ts).toLocaleString()),
                h('td', null, entry.provider),
                h('td', null, entry.model),
                h('td', null, entry.accountId || '—'),
                h('td', null, entry.channel === 'gateway' ? t('log.viaGateway') : t('log.viaDirect')),
                h('td', null, entry.error ? h('span', { className: 'ofm_badge unavailable', title: entry.error }, t('log.failed')) : h('span', { className: 'ofm_badge available' }, t('log.ok'))),
                h('td', { className: 'ofm_num' }, fmtMs(entry.durationMs)),
                h('td', { className: 'ofm_num' }, fmtMs(entry.ttftMs)),
                h('td', { className: 'ofm_num' }, fmtTps(entry.tps)),
                h('td', { className: 'ofm_num' }, fmtTokens(entry.inputTokens)),
                h('td', { className: 'ofm_num' }, fmtTokens(entry.outputTokens)),
                h('td', { className: 'ofm_num' }, Number.isFinite(entry.reasoningTokens) ? fmtTokens(entry.reasoningTokens) : '—'),
                h('td', { className: 'ofm_num' }, Number.isFinite(entry.cacheReadTokens) ? fmtTokens(entry.cacheReadTokens) : '—'),
                h('td', { className: 'ofm_num' }, h('b', null, fmtTokens(entry.inputTokens + entry.outputTokens)))))))),
          pages > 1 ? h('div', { className: 'ofm_row' },
            h(Button, { kind: 'ghost', disabled: safePage <= 1, onClick: () => setPage(value => Math.max(1, value - 1)) }, '‹'),
            h('span', { className: 'ofm_note' }, t('logs.page').replace('{page}', String(safePage)).replace('{pages}', String(pages))),
            h(Button, { kind: 'ghost', disabled: safePage >= pages, onClick: () => setPage(value => Math.min(pages, value + 1)) }, '›')) : null,
          h('p', { className: 'ofm_note' }, t('logs.windowNote'))) : null)
    }

    /** The gateway page: the pack's OpenAI endpoint plus this plugin's relay. */
    function GatewayPage(props) {
      const { t, ctx } = props
      const { available, rpc } = useChannelRpc(ctx)
      const [status, setStatus] = useState(undefined)
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState('')
      const [keyShown, setKeyShown] = useState(false)
      const [relay, setRelay] = useState(undefined)
      const [relayKey, setRelayKey] = useState('')
      const [relayBusy, setRelayBusy] = useState(false)
      // 免费车道转发端口的接入配方。它和上面这块网关是两条独立监听：这里的地址与
      // 密钥由宿主按实际绑定的端口生成，端口没开就只给一句说明而不是一堆会骗人的
      // 配方（未启用时 /clients 回的是占位端口与占位 Key）。
      const clients = usePanel(() => api('/clients'), [])

      const loadGateway = useCallback(async () => {
        if (!available) return
        try { setStatus(await rpc('gateway.getEnabled', {}, RPC_TIMEOUT.probe)) } catch (error) { setNotice(String(error?.message ?? error)) }
      }, [available, rpc])
      const loadRelay = useCallback(async () => {
        try { setRelay(await api('/chan-gateway')) } catch { setRelay(null) }
      }, [])
      useEffect(() => { void loadGateway(); void loadRelay() }, [loadGateway, loadRelay])

      const toggleGateway = async enabled => {
        setBusy(true); setNotice('')
        try { setStatus(await rpc('gateway.setEnabled', { enabled }, RPC_TIMEOUT.write)) } catch (error) { setNotice(String(error?.message ?? error)) } finally { setBusy(false) }
      }
      const applyRelay = async patch => {
        setRelayBusy(true); setNotice('')
        try { setRelay(await post('/chan-gateway/apply', patch)) } catch (error) { setNotice(String(error?.message ?? error)) } finally { setRelayBusy(false) }
      }
      const showRelayKey = async () => {
        try { setRelayKey((await api('/chan-gateway/key')).key ?? '') } catch { setRelayKey('') }
      }

      // The RPC returns structured values, not strings: `address` is
      // { host, port } and `apiKey` is { value, fromEnv, path } — rendering
      // either directly hands React an object, which is a crash (#31), not a
      // wrong sentence.
      const address = status?.address ?? null
      const gatewayUrl = address !== null && typeof address === 'object'
        ? `http://${address.host}:${address.port}/v1`
        : ''
      const apiKeyInfo = typeof status?.apiKey === 'object' && status?.apiKey !== null ? status.apiKey : null
      const apiKeyValue = apiKeyInfo?.value ?? ''
      const models = status?.models ?? []
      return h('div', { className: 'ofm_page' },
        h(PageHero, { title: t('gw.title'), sub: t('gw.sub') },
          h(Button, { onClick: () => { void loadGateway(); void loadRelay() } }, t('dash.refresh'))),
        notice !== '' ? h('div', { className: 'ofm_callout ofm_error' }, h('div', null, notice)) : null,
        h(Section, { title: t('gw.gatewayTitle'), hint: t('gw.gatewayHint') },
          status === undefined ? h('div', { className: 'ofm_skel', style: { minHeight: 96 } })
            : h('div', { className: 'ofm_panel' },
              h('div', { className: 'ofm_row' },
                h(Pill, { strong: true, tone: status.running === true ? 'ok' : 'warn' }, status.running === true ? t('gw.running') : t('gw.stopped')),
                status.blockedByEnv === true ? h(Pill, { tone: 'err' }, t('gw.envBlocked')) : null,
                h(Switch, { checked: status.enabled === true, label: t('gw.switch'), onChange: () => void toggleGateway(status.enabled !== true), disabled: busy })),
              h('div', { className: 'ofm_row' },
                h('span', { className: 'ofm_note' }, t('gw.endpoint')),
                gatewayUrl === '' ? h('span', { className: 'ofm_note' }, '—')
                  : h(Fragment, null, h('code', { className: 'ofm_mono' }, gatewayUrl), h(Button, { kind: 'ghost', onClick: () => copy(gatewayUrl, () => {}) }, t('gateway.copy')))),
              h('div', { className: 'ofm_row' },
                h('span', { className: 'ofm_note' }, t('gw.key')),
                apiKeyValue === '' ? h('span', { className: 'ofm_note' }, t('gw.keyNone'))
                  : h(Fragment, null,
                    h('code', { className: 'ofm_mono' }, keyShown ? apiKeyValue : '••••••••••••••••'),
                    h(Button, { kind: 'ghost', onClick: () => setKeyShown(value => !value) }, keyShown ? t('gw.hide') : t('gw.show')),
                    h(Button, { kind: 'ghost', onClick: () => copy(apiKeyValue, () => {}) }, t('gateway.copy'))),
                h('span', { className: 'ofm_note' }, apiKeyInfo === null ? t('gw.keyNoneHint') : t('gw.keyNote'))),
              h('div', { className: 'ofm_row' },
                h('span', { className: 'ofm_note' }, `${t('gw.models')} ${models.length}`),
                h('span', { className: 'ofm_note' }, t('gw.portNote'))))),
        h(Section, { title: t('gw.relayTitle'), hint: t('gw.relayHint') },
          relay === undefined ? h('div', { className: 'ofm_skel', style: { minHeight: 96 } })
            : h('div', { className: 'ofm_panel' },
              h('div', { className: 'ofm_row' },
                h(Pill, { strong: true, tone: relay.relay?.running === true ? 'ok' : 'warn' }, relay.relay?.running === true ? t('gw.running') : t('gw.stopped')),
                h(Switch, {
                  checked: relay.relay?.enabled === true, label: t('gw.relaySwitch'), disabled: relayBusy,
                  onChange: () => void applyRelay({ enabled: relay.relay?.enabled !== true }),
                })),
              relay.relay?.error ? h('div', { className: 'ofm_callout ofm_error' }, h('div', null, relay.relay.error)) : null,
              h('div', { className: 'ofm_row' },
                h('div', { className: 'ofm_field' }, h('span', null, t('gw.relayBind')),
                  h('select', {
                    className: 'ofm_input', value: relay.relay?.host ?? '127.0.0.1',
                    onChange: event => void applyRelay({ host: event.target.value }),
                  },
                  h('option', { value: '127.0.0.1' }, t('gw.bindLocal')),
                  h('option', { value: '0.0.0.0' }, t('gw.bindLan')))),
                h('div', { className: 'ofm_field' }, h('span', null, t('gw.relayPort')),
                  h('input', {
                    className: 'ofm_input', type: 'number', min: 0, max: 65535, style: { width: 120 },
                    defaultValue: relay.relay?.port ?? 18326,
                    onBlur: event => { const port = Number(event.target.value); if (Number.isInteger(port) && port >= 0 && port <= 65535 && port !== (relay.relay?.port ?? 0)) void applyRelay({ port }) },
                  }))),
              relay.relay?.running === true ? h('div', { className: 'ofm_row' },
                h('span', { className: 'ofm_note' }, t('gw.relayUrl')),
                h('code', { className: 'ofm_mono' }, `http://${relay.relay.host === '0.0.0.0' || relay.relay.host === '::' ? '<lan-ip>' : relay.relay.host}:${relay.relay.port}/v1`),
                h(Button, { kind: 'ghost', onClick: () => copy(`http://${relay.relay.host}:${relay.relay.port}/v1`, () => {}) }, t('gateway.copy'))) : null,
              h('div', { className: 'ofm_row' },
                h('span', { className: 'ofm_note' }, t('gw.relayKey')),
                h('code', { className: 'ofm_mono' }, relayKey === '' ? '••••••••••••••••' : relayKey),
                h(Button, { kind: 'ghost', onClick: () => void showRelayKey() }, t('gw.show')),
                relayKey === '' ? null : h(Button, { kind: 'ghost', onClick: () => copy(relayKey, () => {}) }, t('gateway.copy')),
                h(Button, {
                  kind: 'ghost', disabled: relayBusy,
                  onClick: async () => { try { setRelayKey((await post('/chan-gateway/rotate')).key ?? '') } catch (error) { setNotice(String(error?.message ?? error)) } },
                }, t('gw.rotate'))),
              h('p', { className: 'ofm_note' }, t('gw.relayNote')),
              h('p', { className: 'ofm_note' }, t('gw.freeLaneNote')))),
        h(Section, { title: t('gw.clientsTitle'), hint: t('gw.clientsHint') },
          clients.status === 'loading' ? h('div', { className: 'ofm_skel', style: { minHeight: 96 } })
            : clients.status === 'error'
              ? h(PanelError, { t, title: t('gw.clientsTitle'), message: clients.error, onRetry: clients.reload })
              // The recipes are generated from the port that actually bound, so a
              // listener that is off has nothing honest to print: the route answers
              // with a placeholder port and a placeholder key, and a pasted
              // placeholder is a client that silently fails to connect.
              : clients.data?.running !== true
                ? h('div', { className: 'ofm_callout ofm_rise' },
                  h('div', null, h('b', null, t('gw.clientsOff')), h('div', null, t('gw.clientsOffHint'))))
                : h('div', { className: 'ofm_panel ofm_rise' },
                  h('div', { className: 'ofm_row' },
                    h('span', { className: 'ofm_note' }, t('forward.baseUrl')),
                    h('code', { className: 'ofm_mono' }, clients.data.baseUrl),
                    h(CopyButton, { t, text: clients.data.baseUrl }),
                    h('span', { className: 'ofm_note' }, t('gw.clientsModels').replace('{n}', String((clients.data.models ?? []).length)))),
                  clients.data.lanUrl === '' ? null
                    : h('div', { className: 'ofm_row' },
                      h('span', { className: 'ofm_note' }, t('forward.lanUrl')),
                      h('code', { className: 'ofm_mono' }, clients.data.lanUrl),
                      h(CopyButton, { t, text: clients.data.lanUrl })),
                  h('div', { className: 'ofm_duo' }, (clients.data.snippets ?? []).map((snippet, index) => h('div', {
                    key: snippet.id, className: 'ofm_card ofm_rise',
                    style: { animationDelay: `${Math.min(index, 8) * 22}ms` },
                  },
                  h('div', { className: 'ofm_cardhead' },
                    h('span', { className: 'ofm_cardname' }, snippet.name),
                    h('span', { className: 'ofm_tag' }, snippet.language)),
                  h('pre', { className: 'ofm_snippet' }, snippet.body),
                  h('div', { className: 'ofm_row' }, h(CopyButton, { t, text: snippet.body }))))))))
    }

    /** Shared page hero for the three gateway-console pages. The caller
     *  renders the copy: literal t() calls stay visible to the copy lint. */
    function PageHero(props) {
      const { title, sub, children } = props
      return h('header', { className: 'ofm_hero ofm_glass' },
        h('div', { className: 'ofm_pagehead' },
          h('div', { className: 'ofm_pagetitle' },
            h('h2', null, title),
            h('p', { className: 'ofm_pagesub' }, sub)),
          children))
    }

    // ── 聚合渠道 / 省 Token / 路由 ─────────────────────────────────────────────
    /**
     * One panel fetch per page, plus the merge for what a write answers with.
     *
     * `useAsync` above re-reads the whole payload after a write. These three
     * pages must not do that: every control's POST already answers with the state
     * the host stored, and a re-read would either double the round trips or open a
     * window where a switch shows what was *clicked* rather than what was saved.
     * So the payload lives here and the caller merges the POST answer in through
     * `patch`. The shimmer is for the first answer only — a reload after a write
     * keeps the current panel on screen instead of collapsing it back.
     */
    function usePanel(loader, deps) {
      const [state, setState] = useState({ status: 'loading', data: undefined, error: '' })
      const run = useCallback(() => {
        let alive = true
        setState(current => ({ status: current.data === undefined ? 'loading' : 'ready', data: current.data, error: '' }))
        loader()
          .then(data => { if (alive) setState({ status: 'ready', data, error: '' }) })
          .catch(error => {
            if (!alive) return
            setState(current => current.data === undefined
              ? { status: 'error', data: undefined, error: String(error?.message ?? error) }
              : { status: 'ready', data: current.data, error: String(error?.message ?? error) })
          })
        return () => { alive = false }
      }, deps)
      useEffect(() => run(), [run])
      const patch = useCallback(update => setState(current => current.data === undefined
        ? current
        : { ...current, data: typeof update === 'function' ? update(current.data) : { ...current.data, ...update } }), [])
      return { ...state, reload: run, patch }
    }

    /** First-fetch placeholder: three shimmering cards, not one grey line. */
    function PanelSkeleton() {
      return h('div', { className: 'ofm_grid', 'aria-hidden': 'true' },
        h('div', { className: 'ofm_skel' }), h('div', { className: 'ofm_skel' }), h('div', { className: 'ofm_skel' }))
    }

    /**
     * A load failure that names what failed and offers the retry.
     *
     * The older pages render nothing at all when a route refuses, which reads as
     * "this plugin has no such feature". Each of the three new pages passes its
     * own title, because "cannot read the provider registry" and "cannot read the
     * chain settings" are different sentences to act on.
     */
    function PanelError(props) {
      const { t, title, message, onRetry } = props
      return h('div', { className: 'ofm_callout ofm_error ofm_rise' },
        h('div', { style: { flex: 1, minWidth: 0 } },
          h('b', null, title),
          h('div', null, message)),
        h(Button, { kind: 'ghost', onClick: onRetry }, t('retry')))
    }

    /** Copy-to-clipboard that answers the click, so a copy is never silent. */
    function CopyButton(props) {
      const { t, text } = props
      const [done, setDone] = useState(false)
      useEffect(() => {
        if (!done) return
        const timer = setTimeout(() => setDone(false), 1400)
        return () => clearTimeout(timer)
      }, [done])
      return h(Button, {
        kind: 'ghost',
        onClick: () => copy(text, ok => { if (ok) setDone(true) }),
      }, done ? t('gateway.copied') : t('gateway.copy'))
    }

    const SAVER_LEVEL = t => ({
      off: t('saver.level.off'),
      lite: t('saver.level.lite'),
      full: t('saver.level.full'),
      ultra: t('saver.level.ultra'),
      'wenyan-lite': t('saver.level.wenyanLite'),
      wenyan: t('saver.level.wenyan'),
      'wenyan-ultra': t('saver.level.wenyanUltra'),
    })
    const miniBtn = (label, onClick, options = {}) => h('button', {
      type: 'button',
      className: 'ofm_minibtn' + (options.danger === true ? ' danger' : ''),
      disabled: options.disabled === true,
      title: options.title,
      onClick,
    }, label)

    const LANE_LABEL = t => ({
      free: t('routing.channel.free'),
      kilo: t('routing.channel.kilo'),
      combo: t('routing.channel.combo'),
    })
    /**
     * 一个 catalog 行的标签。
     *
     * 渠道行的 `channel` 是 `channel:<provider>`，直接显示只会得到一串内部
     * 前缀；用户认得的是供应商名。免费车道 / Kilo / 链路三个固定标签走
     * 翻译表，其余一律取 provider 段。
     */
    const laneLabelOf = (t, channel, provider) => {
      const labels = LANE_LABEL(t)
      if (channel !== undefined && labels[channel] !== undefined) return labels[channel]
      if (typeof provider === 'string' && provider !== '') return provider
      if (typeof channel === 'string' && channel.startsWith('channel:')) {
        const rest = channel.slice('channel:'.length)
        const slash = rest.indexOf('/')
        return slash < 0 ? rest : rest.slice(0, slash)
      }
      return channel ?? ''
    }

    // Labels for the ids the host serves. Literal t() calls inside an object
    // literal rather than a key table, because a key the copy lint cannot see is
    // a key it reports as unused (the same shape the pool-reason table uses).
    /** The segmented level picker the two prompt savers share. */
    function LevelPicker(props) {
      const { t, levels, value, disabled, onChange } = props
      const labels = SAVER_LEVEL(t)
      return h('div', { className: 'ofm_seg', role: 'group' },
        levels.map(level => h('button', {
          key: level, type: 'button', disabled, 'aria-pressed': level === value ? 'true' : 'false',
          onClick: () => { if (!disabled && level !== value) onChange(level) },
        }, labels[level] ?? level)))
    }

    /** The savings bar: it grows into place once the first measurement lands, so
     *  the number reads as a measurement rather than as decoration. */
    function SavingsMeter(props) {
      const { t, percent } = props
      const [live, setLive] = useState(0)
      useEffect(() => {
        const timer = setTimeout(() => setLive(Math.max(0, Math.min(100, percent))), 60)
        return () => clearTimeout(timer)
      }, [percent])
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 } },
        h('div', { className: 'ofm_row' },
          h('span', { className: 'ofm_note' }, t('saver.percent')),
          h('b', { className: 'ofm_kpivalue', style: { fontSize: 20 } }, `${percent}%`)),
        h('div', {
          className: 'ofm_meter', role: 'progressbar',
          'aria-valuenow': percent, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': t('saver.percent'),
        }, h('i', { style: { width: `${live}%` } })))
    }

    /**
     * 省 Token: the three savers and what they have actually saved.
     *
     * Every control posts and then renders the host's own answer; nothing here
     * shows a switch state the settings file does not have. The dashboard reads
     * the measurement the host keeps, and says so explicitly when there is none —
     * an empty meter is not a claim that nothing was saved, it is the absence of a
     * measurement.
     */
    function SaverPage(props) {
      const { t } = props
      const panel = usePanel(() => Promise.all([api('/token-saver'), api('/local-optimize')])
        .then(([saver, local]) => ({ saver, local })), [])
      const [busy, setBusy] = useState('')
      const [error, setError] = useState('')
      const saver = panel.data?.saver
      const local = panel.data?.local
      const savings = saver?.savings ?? null

      const write = async (kind, action) => {
        setBusy(kind)
        setError('')
        try { await action() } catch (failure) {
          // The route refuses an unknown level with a 400 and a sentence naming
          // the legal ones; showing it is more useful than swallowing it.
          setError(String(failure?.message ?? failure))
          showToast({ title: t('saver.failed'), body: String(failure?.message ?? failure), tone: 'warn', holdMs: 6000 })
        } finally { setBusy('') }
      }
      const saveSaver = patch => write('saver', async () => {
        const answer = await post('/token-saver', patch)
        // The POST answer carries the stored switches; the measurement is the
        // host's own tally and is only served by the GET, so it is kept as-is.
        panel.patch(current => ({ ...current, saver: { ...answer.tokenSaver, savings: current.saver?.savings } }))
        showToast({ title: t('saver.saved'), body: t('saver.savedBody'), holdMs: 3200 })
      })
      const saveLocal = patch => write('local', async () => {
        const answer = await post('/local-optimize', patch)
        panel.patch(current => ({ ...current, local: answer.localOptimize }))
        showToast({ title: t('saver.saved'), body: t('saver.savedBody'), holdMs: 3200 })
      })

      return h('div', { className: 'ofm_page' },
        h(PageHero, { title: t('saver.title'), sub: t('saver.sub') },
          h('div', { className: 'ofm_pills' },
            h(Pill, { strong: true, tone: saver?.enabled === false ? 'warn' : 'ok' },
              saver?.enabled === false ? t('agg.disabled') : t('agg.enabled')))),
        panel.status === 'loading' ? h(PanelSkeleton) : null,
        panel.status === 'error'
          ? h(PanelError, { t, title: t('saver.loadFailed'), message: panel.error, onRetry: panel.reload })
          : null,
        error === '' ? null : h('div', { className: 'ofm_callout ofm_error ofm_rise' }, h('div', null, error)),
        panel.status === 'ready'
          ? h(Fragment, null,
            // The master switch governs all three savers, so it stands on its own
            // above them: inside the prompt-shaping section it read as that
            // section's switch, which is the one thing it is not.
            h('div', { className: 'ofm_panel ofm_rise' },
              h('div', { className: 'ofm_row' },
                h(Switch, {
                  checked: saver.enabled !== false, label: t('saver.master'), disabled: busy !== '',
                  onChange: () => { if (busy === '') saveSaver({ enabled: saver.enabled === false }) },
                }),
                h('span', { className: 'ofm_note' }, t('saver.masterHint')))),
            h(Section, { title: t('saver.dashTitle'), hint: t('saver.dashHint') },
              savings === null
                ? h('p', { className: 'ofm_note' }, t('saver.noData'))
                : h('div', { className: 'ofm_panel ofm_rise' },
                  h('div', { className: 'ofm_stats' },
                    stat(`${fmtTokens(savings.bytesBefore)} B`, t('saver.bytesBefore')),
                    stat(`${fmtTokens(savings.bytesAfter)} B`, t('saver.bytesAfter')),
                    stat(`${fmtTokens(savings.saved)} B`, t('saver.bytesSaved')),
                    stat(String(savings.blocks), t('saver.blocks')),
                    stat(String(savings.calls), t('saver.calls')),
                    stat(String(savings.promptCalls), t('saver.promptCalls'))),
                  savings.bytesBefore > 0
                    ? h(SavingsMeter, { t, percent: savings.percent })
                    : h('p', { className: 'ofm_note' }, t('saver.noData')),
                  savings.summary === undefined || savings.summary === ''
                    ? null
                    : h('p', { className: 'ofm_note' }, `${t('saver.report')} · ${savings.summary}`))),
            h(Section, { title: t('saver.promptTitle'), hint: t('saver.promptHint') },
              h('div', { className: 'ofm_panel ofm_rise' },
                h('div', { className: 'ofm_duo' },
                  h('div', { className: 'ofm_field' },
                    h('span', null, t('saver.caveman')),
                    h(LevelPicker, {
                      t, levels: saver.cavemanLevels ?? [], value: saver.prompts?.caveman, disabled: busy !== '',
                      onChange: level => saveSaver({ prompts: { caveman: level } }),
                    }),
                    h('span', null, t('saver.cavemanWhat'))),
                  h('div', { className: 'ofm_field' },
                    h('span', null, t('saver.ponytail')),
                    h(LevelPicker, {
                      t, levels: saver.ponytailLevels ?? [], value: saver.prompts?.ponytail, disabled: busy !== '',
                      onChange: level => saveSaver({ prompts: { ponytail: level } }),
                    }),
                    h('span', null, t('saver.ponytailWhat')))),
                h('p', { className: 'ofm_note' }, t('saver.voiceWarn')))),
            h(Section, { title: t('saver.rtk'), hint: t('saver.rtkWhat') },
              h('div', { className: 'ofm_panel ofm_rise' },
                h('div', { className: 'ofm_row' },
                  h(Switch, {
                    checked: saver.rtk === true, label: t('saver.rtk'), disabled: busy !== '',
                    onChange: () => { if (busy === '') saveSaver({ rtk: saver.rtk !== true }) },
                  })),
                h('p', { className: 'ofm_note' }, t('saver.rtkSafety')))),
            h(Section, { title: t('saver.localTitle'), hint: t('saver.localHint') },
              h('div', { className: 'ofm_panel ofm_rise' },
                h('div', { className: 'ofm_row' },
                  h(Switch, {
                    checked: local.enabled !== false, label: t('saver.local.enabled'), disabled: busy !== '',
                    onChange: () => { if (busy === '') saveLocal({ enabled: local.enabled === false }) },
                  })),
                h('div', { className: 'ofm_duo' },
                  h('div', { className: 'ofm_field' },
                    h(Switch, {
                      checked: local.quota !== false, label: t('saver.local.quota'), disabled: busy !== '',
                      onChange: () => { if (busy === '') saveLocal({ quota: local.quota === false }) },
                    }),
                    h('span', null, t('saver.local.quotaHint'))),
                  h('div', { className: 'ofm_field' },
                    h(Switch, {
                      checked: local.prefix !== false, label: t('saver.local.prefix'), disabled: busy !== '',
                      onChange: () => { if (busy === '') saveLocal({ prefix: local.prefix === false }) },
                    }),
                    h('span', null, t('saver.local.prefixHint'))),
                  h('div', { className: 'ofm_field' },
                    h(Switch, {
                      checked: local.title !== false, label: t('saver.local.title'), disabled: busy !== '',
                      onChange: () => { if (busy === '') saveLocal({ title: local.title === false }) },
                    }),
                    h('span', null, t('saver.local.titleHint'))),
                  h('div', { className: 'ofm_field' },
                    h(Switch, {
                      checked: local.suggestion !== false, label: t('saver.local.suggestion'), disabled: busy !== '',
                      onChange: () => { if (busy === '') saveLocal({ suggestion: local.suggestion === false }) },
                    }),
                    h('span', null, t('saver.local.suggestionHint'))),
                  h('div', { className: 'ofm_field' },
                    h(Switch, {
                      checked: local.filepath !== false, label: t('saver.local.filepath'), disabled: busy !== '',
                      onChange: () => { if (busy === '') saveLocal({ filepath: local.filepath === false }) },
                    }),
                    h('span', null, t('saver.local.filepathHint')))))))
          : null)
    }

    /** The chain editor's member picker: searchable, and it shows the lane and
     *  the vision flag, because those are what decide a chain's order. */
    function ModelPicker(props) {
      const { t, models, chosen, onPick, ctx } = props
      const [query, setQuery] = useState('')
      const [only, setOnly] = useState('')
      // ── 渠道余额（用户 2026-11-03 第 4 项）─────────────────────────────────
      // 选成员时最想知道的就是「这家还剩多少」：链路的失败大多不是模型坏了，
      // 而是那一家的额度打光。读的是渠道包 `usage.badge` —— 与宿主用量徽标
      // **同一份**读数、同一层 TTL 缓存，不会因为这页打开就打二十次上游。
      // 只在某一家**被展开**时才取（折叠的组不查），失败的那家不显示而不是
      // 显示一个假的 0。
      const channelRpc = useChannelRpc(ctx)
      const [quotas, setQuotas] = useState({})
      const pending = useRef(new Set())
      const loadQuota = provider => {
        if (!channelRpc.available || pending.current.has(provider)) return
        if (CHANNEL_CREDITS[provider] === undefined) return
        pending.current.add(provider)
        setQuotas(current => ({ ...current, [provider]: { loading: true } }))
        channelRpc.rpc('usage.badge', { provider }, RPC_TIMEOUT.heavy)
          .then(payload => setQuotas(current => ({ ...current, [provider]: { loading: false, value: quotaSummaryOf(t, provider, payload) } })))
          // 失败也要留一个**已答**的条目：把键删掉会让「待查列表」重新包含这家，
          // effect 立刻再跑一次 —— 于是不停重试。这里标成失败并什么都不画
          // （宁可少一个数，也不画一个假的 0）。
          .catch(() => setQuotas(current => ({ ...current, [provider]: { loading: false, value: null, failed: true } })))
          .finally(() => { pending.current.delete(provider) })
      }
      const needle = query.trim().toLowerCase()
      // 渠道模型的名字会跨供应商重复（GLM-5.3 在不止一家），所以候选必须按
      // provider 分组展示：平铺成一列时两个同名条目长得一样，用户选中哪个只能猜。
      const providerOf = row => row.provider ?? row.channel ?? 'free'
      const matched = models.filter(row => {
        if (only !== '' && providerOf(row) !== only) return false
        if (needle === '') return true
        return `${row.id} ${row.name ?? ''} ${providerOf(row)}`.toLowerCase().includes(needle)
      })
      const groups = new Map()
      for (const row of matched) {
        const key = providerOf(row)
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key).push(row)
      }
      // 供应商选择器只在真有多家时出现：只有一家时它是个没有选择的控件。
      const providerIds = [...new Set(models.map(providerOf))].sort()
      /**
       * 展开的供应商：**默认全部折叠**。
       *
       * 一屏四十多个模型时，全展开等于让人滚动寻找，而用户通常已经知道自己
       * 要哪一家。折叠后每个供应商只占一行，一眼就能扫完，点开才展开。
       *
       * 搜索时例外：有查询词就把命中的组全部展开，否则用户搜出结果却看到
       * 一排收起的标题，会以为没搜到。
       */
      const [openGroups, setOpenGroups] = useState([])
      const isOpen = provider => needle !== '' || openGroups.includes(provider)
      // 展开的组才查余额（折叠不查、搜索命中也算展开）。放在 effect 里而不是
      // 渲染过程里：`loadQuota` 要 setState，render 中 setState 会自触发重渲染。
      const expandedProviders = [...new Set(matched.filter(row => isOpen(providerOf(row))).map(providerOf))]
        .filter(provider => CHANNEL_CREDITS[provider] !== undefined && quotas[provider] === undefined).join(',')
      useEffect(() => {
        if (expandedProviders === '') return
        for (const provider of expandedProviders.split(',')) loadQuota(provider)
      }, [expandedProviders, channelRpc.available])
      const toggleGroup = provider => setOpenGroups(current => current.includes(provider)
        ? current.filter(name => name !== provider)
        : [...current, provider])
      const renderRow = row => {
        const picked = chosen.includes(row.id)
        return h('button', {
          key: row.id, type: 'button', className: 'ofm_pickrow',
          // `aria-pressed` 让读屏与键盘用户知道这是一次开关，而不是"再添加一份"。
          'aria-pressed': picked ? 'true' : 'false',
          title: picked ? t('routing.unpickModel') : t('routing.pickThisModel'),
          onClick: () => onPick(row.id),
        },
      // 只留「名称 + 渠道」一行。id 与容量（上下文 / 最长输出 / 视觉）此前占
      // 第二行，但那三个数字对「要不要把它加进链路」几乎没有帮助 —— 链路的
      // 真实容量在本页下方的「链路能力交集」里按交集算，那里才是权威。
      // 模型详情在模型页与对话框选择器里仍完整可见，这里不必重复。
      // 渠道标签不再上这行（用户 2026-11-03）：成员已经按供应商分组展示，
      // 组标题就是渠道名，行内再挂一遍是重复信息，还把长模型名挤成省略号。
      h('span', { className: 'ofm_pickhead' },
        h('b', { title: row.name }, row.name ?? row.id),
        picked ? h('span', { className: 'ofm_pickcheck' }, '✓') : null))
      }
      return h('div', { className: 'ofm_panel' },
        h('div', { className: 'ofm_paneltitle' }, t('routing.pickModel'),
          props.onClose === undefined ? null : h('button', {
            type: 'button', className: 'ofm_textbtn', style: { marginLeft: 'auto' },
            onClick: props.onClose,
          }, t('routing.pickClose'))),
        h('div', { className: 'ofm_row' },
          h('div', { className: 'ofm_field', style: { flex: '1 1 200px' } },
            h('span', null, t('routing.pickModel')),
            h('input', { className: 'ofm_input', value: query, placeholder: t('routing.searchModel'), onChange: event => setQuery(event.target.value) })),
          providerIds.length > 1
            ? h('div', { className: 'ofm_field', style: { flex: '0 0 180px' } },
              h('span', null, t('routing.pickFilterLabel')),
              h('select', {
                className: 'ofm_input', value: only,
                onChange: event => setOnly(event.target.value),
              },
              h('option', { value: '' }, t('routing.pickFilterAll')),
              providerIds.map(id => h('option', { key: id, value: id }, id))))
            : null),
        models.length === 0
          ? h('p', { className: 'ofm_note' }, t('routing.pickNoChannels'))
          : matched.length === 0
            ? h('p', { className: 'ofm_note' }, t('routing.noModel'))
            : h('div', { className: 'ofm_picklist' }, [...groups.entries()].map(([provider, rows]) => {
              const expanded = isOpen(provider)
              const picked = rows.filter(row => chosen.includes(row.id)).length
              return h('div', { key: provider, className: 'ofm_pickgroup' },
                h('button', {
                  type: 'button', className: 'ofm_pickgrouphead',
                  'aria-expanded': expanded ? 'true' : 'false',
                  onClick: () => toggleGroup(provider),
                },
                h('span', { className: 'ofm_pickcaret', 'aria-hidden': 'true' }, expanded ? '▾' : '▸'),
                h('span', { className: 'ofm_pickgrouptitle' }, t('routing.pickGroup')
                  // 分组键是 provider，但 `free` / `kilo` / `combo` 这类是我们的
                  // 车道名而不是供应商名，直接显示英文键会让人以为是漏翻。
                  .replace('{provider}', laneLabelOf(t, rows[0]?.channel, provider))
                  .replace('{n}', String(rows.length))),
                (() => {
                  const reading = quotas[provider]
                  if (reading === undefined) { if (expanded) loadQuota(provider); return null }
                  if (reading.loading === true) return h('span', { className: 'ofm_pickquota', title: t('routing.pickQuotaLoading') }, '…')
                  if (reading.value === undefined || reading.value === null) return null
                  return h('span', { className: `ofm_pickquota${reading.value.tone === 'low' ? ' low' : ''}`, title: `${reading.value.title} · ${t('routing.pickQuotaHint')}` },
                    reading.value.text)
                })(),
                // 已选数量：折叠时也能看出这一家里已经挑了几个，否则收起后
                // 完全看不见自己往链里加过什么。
                picked > 0 ? h('span', {
                  className: 'ofm_pickgroupbadge',
                  title: t('routing.picked'),
                  'aria-label': `${t('routing.picked')} ${picked}`,
                }, String(picked)) : null),
                expanded ? h('div', { className: 'ofm_pickgroupbody' }, rows.map(renderRow)) : null)
            })))
    }

    function ChainCapacity({ capacity, t }) {
      if (!capacity) return null
      return h('div', { className: 'ofm_tags', 'aria-label': t('routing.capacity') },
        h('span', { className: 'ofm_note' }, t('routing.capacity')),
        h('span', { className: 'ofm_tag' }, `${t('tag.context')} ${kilo(capacity.contextWindow)}`),
        h('span', { className: 'ofm_tag' }, `${t('tag.output')} ${kilo(capacity.maxOutput)}`),
        h('span', { className: 'ofm_tag' }, capacity.vision ? t('tag.vision') : t('tag.text')))
    }

    /**
     * The chain editor.
     *
     * The member list is ordered and the order is the chain, so it is edited in
     * place (add / remove / move) rather than through a free-text field: a typo in
     * a text field is a link that silently never resolves, and the host has no way
     * to tell "you meant this model" from "this model is gone".
     */
    function ChainEditor(props) {
      const { t, chain, models, onSave, onCancel, ctx } = props
      const [name, setName] = useState(chain.name ?? '')
      // 自定义 ID（2026-11-29）：留空 = 自动从名称派生（老行为）；填了 = 原样采用。
      // 显示时去掉 combo: 前缀（用户敲的是「裸名」），保存时由后端补前缀并校验。
      const [customId, setCustomId] = useState(
        typeof chain.id === 'string' && chain.id.startsWith('combo:') && !/^combo:u-[0-9a-f]{16}$/.test(chain.id)
          ? chain.id.slice('combo:'.length) : '')
      const [strategy, setStrategy] = useState(chain.strategy === 'round-robin' ? 'round-robin' : 'fallback')
      const [stickyLimit, setStickyLimit] = useState(String(chain.stickyLimit ?? 1))
      const [enabled, setEnabled] = useState(chain.enabled !== false)
      const [members, setMembers] = useState(Array.isArray(chain.models) ? chain.models : [])
      const [picking, setPicking] = useState(false)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const byId = new Map(models.map(row => [row.id, row]))
      const preview = useAsync(() => members.length
        ? post('/combos/preview', { models: members })
        : Promise.resolve({ capacity: null }), [members, models])

      const move = (index, delta) => setMembers(current => {
        const next = [...current]
        const target = index + delta
        if (target < 0 || target >= next.length) return current
        const [row] = next.splice(index, 1)
        next.splice(target, 0, row)
        return next
      })
      // 拖动排序：成员行的顺序就是链路的顺序，↑↓ 按钮之外直接拖行更直观。
      // HTML5 DnD 的数据传递在跨浏览器时不可靠，这里只用它是「哪个元素被拖」
      // 的事件源 —— 真正的顺序由目标行的 index 决定，drop 之后清掉高亮。
      const dragIndex = useRef(-1)
      const dropAt = target => setMembers(current => {
        const from = dragIndex.current
        dragIndex.current = -1
        if (from < 0 || from === target || from >= current.length) return current
        const next = [...current]
        const [row] = next.splice(from, 1)
        next.splice(target, 0, row)
        return next
      })
      const submit = async () => {
        setBusy(true)
        setError('')
        try {
          const limit = Number(stickyLimit)
          await onSave({
            // 自定义 ID 为空 ⇒ 不带 id 字段，后端按名称自动派生（老行为）。
            // 非空 ⇒ 原样上送（后端 `customComboId` 校验，非法会被归一回派生值）。
            ...(typeof customId === 'string' && customId.trim() !== '' ? { id: 'combo:' + customId.trim().toLowerCase() } : {}),
            name,
            models: members,
            strategy,
            stickyLimit: Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 1,
            enabled,
          })
        } catch (failure) { setError(String(failure?.message ?? failure)) } finally { setBusy(false) }
      }

      return h('div', { className: 'ofm_panel ofm_rise' },
        h('div', { className: 'ofm_row' },
          h('div', { className: 'ofm_field', style: { flex: '1 1 180px' } },
            h('span', null, t('routing.name')),
            h('input', {
              className: 'ofm_input', value: name, placeholder: t('routing.namePlaceholder'), disabled: busy,
              onChange: event => setName(event.target.value),
            })),
          h('div', { className: 'ofm_field', style: { flex: '1 1 220px' } },
            h('span', null, t('routing.customId')),
            h('input', {
              className: 'ofm_input', value: customId,
              placeholder: t('routing.customIdPlaceholder'), disabled: busy,
              // 只允许小写字母/数字/连字符，别的字符根本进不来（校验在后端兜底）。
              onChange: event => setCustomId(event.target.value.toLowerCase().replace(/[^a-z0-9.-]/g, '').replace(/\.{2,}/g, '.')),
            }),
            h('span', { className: 'ofm_sec_hint' }, t('routing.customIdHint'))),
          h('div', { className: 'ofm_field' },
            h('span', null, t('routing.strategy')),
            h('div', { className: 'ofm_seg', role: 'group' },
              h('button', {
                type: 'button', disabled: busy, 'aria-pressed': strategy === 'fallback' ? 'true' : 'false',
                onClick: () => { if (!busy) setStrategy('fallback') },
              }, t('routing.strategy.fallback')),
              h('button', {
                type: 'button', disabled: busy, 'aria-pressed': strategy === 'round-robin' ? 'true' : 'false',
                onClick: () => { if (!busy) setStrategy('round-robin') },
              }, t('routing.strategy.roundRobin')))),
          strategy === 'round-robin'
            ? h('div', { className: 'ofm_field' },
              h('span', null, t('routing.stickyLimit')),
              h('input', {
                className: 'ofm_input', type: 'number', min: 1, max: 100, style: { width: 96 },
                value: stickyLimit, disabled: busy,
                onChange: event => setStickyLimit(event.target.value),
              }))
            : null,
          h(Switch, {
            checked: enabled, label: t('routing.enabled'), disabled: busy,
            onChange: () => { if (!busy) setEnabled(value => !value) },
          })),
        strategy === 'round-robin' ? h('p', { className: 'ofm_note' }, t('routing.stickyHint')) : null,
        h('div', { className: 'ofm_paneltitle' }, t('routing.members'),
          h('span', { className: 'ofm_sec_hint' }, t('routing.memberCount').replace('{n}', String(members.length)))),
        members.length === 0
          ? h('p', { className: 'ofm_note' }, t('routing.memberEmpty'))
          : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } }, members.map((id, index) => {
            const row = byId.get(id)
            return h('div', {
              key: `${id}#${index}`, className: 'ofm_member', draggable: busy !== true,
              onDragStart: () => { dragIndex.current = index },
              onDragOver: event => {
                if (dragIndex.current < 0) return
                event.preventDefault()
                event.dataTransfer && (event.dataTransfer.dropEffect = 'move')
                event.currentTarget?.classList?.add('dragover')
              },
              onDragLeave: event => { event.currentTarget?.classList?.remove('dragover') },
              onDrop: event => {
                event.currentTarget?.classList?.remove('dragover')
                dropAt(index)
              },
              onDragEnd: event => {
                event.currentTarget?.classList?.remove('dragover')
                dragIndex.current = -1
              },
            },
              h('span', { className: 'ofm_id', title: id }, row?.name ?? id),
              h('span', { className: 'ofm_tag' }, laneLabelOf(t, row?.channel, row?.provider)),
              row?.contextWindow > 0 ? h('span', { className: 'ofm_tag' }, `${t('tag.context')} ${kilo(row.contextWindow)}`) : null,
              miniBtn('↑', () => move(index, -1), { disabled: busy || index === 0, title: t('routing.moveUp') }),
              miniBtn('↓', () => move(index, 1), { disabled: busy || index === members.length - 1, title: t('routing.moveDown') }),
              miniBtn(t('routing.removeMember'), () => setMembers(current => current.filter((_, at) => at !== index)), { danger: true, disabled: busy }))
          })),
        preview.status === 'error'
          ? h('p', { className: 'ofm_note' }, t('routing.capacityUnavailable'))
          : preview.status === 'loading' && members.length ? h('p', { className: 'ofm_note' }, t('loading'))
            : h(ChainCapacity, { capacity: preview.data?.capacity, t }),
        // ⚠️ 这里不再放一个「取消」（用户 2026-11-03）：这个按钮在选择器打开时
        // 变成「取消」，于是表单**顶部一个取消、底部一个取消**，用户不知道该点
        // 哪个，而它们做的事其实不同（上面收起选择器，下面放弃整次编辑）。
        // 现在选择器打开时这一行整行消失，收起的入口只剩选择器标题行那个 ✕；
        // 底部的「取消」仍然只负责放弃编辑。
        picking ? null : h('div', { className: 'ofm_row' },
          h(Button, { kind: 'ghost', disabled: busy, onClick: () => setPicking(true) }, t('routing.addMember'))),
        // 选择器是**开关**，不是"追加"：再点一次同一个模型就是取消。
        // 原先这里无条件 `[...current, id]`，于是连点同一个模型会把它反复加进链里，
        // 而保存时 normalizeCombos 又用 Set 去重 —— 界面显示 5 个、存下去剩 1 个，
        // 两边对不上。
        picking ? h(ModelPicker, {
          t, models, chosen: members, ctx, onClose: () => setPicking(false),
          onPick: id => setMembers(current => current.includes(id)
            ? current.filter(existing => existing !== id)
            : [...current, id]),
        }) : null,
        // 「取消」不再是第二个大按钮（用户 2026-11-03：太丑）：一个表单只需要
        // 一个视觉主角，保存是主角，放弃就该是一个安静的文字链接。
        h('div', { className: 'ofm_row' },
          h(Button, { kind: 'primary', disabled: busy || name.trim() === '' || members.length === 0, onClick: submit }, t('routing.save')),
          h('button', { type: 'button', className: 'ofm_textbtn', disabled: busy, onClick: onCancel }, t('routing.cancel'))),
        error === '' ? null : h('div', { className: 'ofm_callout ofm_error' },
          h('div', null, h('b', null, t('routing.failed')), h('div', null, error))))
    }

    /**
     * One stored chain.
     *
     * A chain that resolves to nothing right now is *not* an error state: the host
     * keeps such a chain on purpose, because a link that reaches an EAC model is
     * still correct on a day that lane is closed, and rewriting the user's chain
     * for them is worse than showing it as unavailable. So the card names the
     * members that are not in the roster and says the chain is kept as written —
     * which is the difference between "your chain is fine" and "your chain is
     * broken", and the user is the only one who can tell which one it is.
     */
    function ChainCard(props) {
      const { t, chain, resolved, missing, lookup, onEdit, onDelete, confirming, index, capacity } = props
      const usable = chain.enabled !== false && resolved.length > 0
      return h('div', { className: 'ofm_card ofm_rise', style: { animationDelay: `${Math.min(index, 8) * 22}ms` } },
        h('div', { className: 'ofm_cardhead' },
          h('span', { className: 'ofm_cardname', title: chain.name }, chain.name),
          h(Pill, { tone: usable ? 'ok' : 'warn' }, usable ? t('routing.usable') : t('routing.notUsable'))),
        h('div', { className: 'ofm_metrics' },
          h('span', null, chain.id),
          h('span', null, chain.strategy === 'round-robin' ? t('routing.strategy.roundRobin') : t('routing.strategy.fallback')),
          h('span', null, t('routing.memberCount').replace('{n}', String((chain.models ?? []).length)))),
        h(ChainCapacity, { capacity, t }),
        h('div', { className: 'ofm_row' },
          h('span', { className: 'ofm_note' }, t('routing.resolved')),
          resolved.length === 0
            ? h('span', { className: 'ofm_note' }, '—')
            : resolved.map(id => {
              const row = lookup.get(id)
              return h('span', { key: id, className: 'ofm_tag' }, `${row?.name ?? id} · ${laneLabelOf(t, row?.channel, row?.provider)}`)
            })),
        missing.length === 0
          ? null
          : h(Fragment, null,
            h('p', { className: 'ofm_note' }, t('routing.missing').replace('{ids}', missing.join(', '))),
            h('p', { className: 'ofm_note' }, t('routing.notUsableWhy'))),
        h('div', { className: 'ofm_row' },
          miniBtn(t('routing.edit'), onEdit),
          onDelete === undefined ? null : miniBtn(confirming === true ? t('routing.deleteConfirm') : t('routing.delete'), onDelete, { danger: true })))
    }

    /**
     * 路由: the stored fallback chains and their editor.
     *
     * The resolution shown per chain is derived from the model list this page
     * already holds — the same intersection the host uses to build the virtual
     * catalog row — so it survives a reload, and the `usable` array a save answers
     * with is preferred when it is there.
     */
    function RoutingPage(props) {
      const { t, summary, ctx } = props
      const panel = usePanel(() => api('/combos'), [])
      // 自定义接口的模型并入成员候选（2026-11-30）。⚠️ 它们**不会**经
      // `ctx.llm.listModels` 自动进入 `/combos` 的候选：宿主的渠道目录扫描
      // 只扫渠道包返回的 `modelAdapters` 名单（`packProviders`），自定义接口
      // 刻意不在其中（vendor/channel-pack/src/index.ts 的 modelAdapters 注释）。
      // 所以这里自己拉一份 `customEndpoints.list`（与渠道页同一读路径），
      // 按 `channel:<provider>/<model>` 的宿主行 id 形状折进候选 —— 启用的
      // 接口才进（停用接口路由不到，列出来只会变成死成员）。
      const channelRpc = useChannelRpc(ctx)
      const [customModels, setCustomModels] = useState([])
      useEffect(() => {
        let alive = true
        if (!channelRpc.available) { setCustomModels([]); return undefined }
        channelRpc.rpc('customEndpoints.list', {}, RPC_TIMEOUT.probe)
          .then(value => {
            if (!alive) return
            const rows = (Array.isArray(value?.endpoints) ? value.endpoints : [])
              .filter(row => row.enabled !== false)
            const merged = rows.flatMap(row => (Array.isArray(row.models) ? row.models : []).map(model => ({
              id: `channel:custom-${(row.id ?? '').startsWith('custom-') ? row.id.slice('custom-'.length) : row.id}/${model.id}`,
              name: model.name ?? model.id,
              channel: `channel:custom-${row.id ?? ''}`,
              vision: Array.isArray(model.inputModalities) && model.inputModalities.includes('image'),
              contextWindow: model.contextWindow,
              maxOutput: model.maxOutput,
              provider: `custom-${row.id ?? ''}`,
            })))
            setCustomModels(merged)
          })
          .catch(() => { if (alive) setCustomModels([]) })
        return () => { alive = false }
      }, [channelRpc.available, channelRpc.rpc])
      // 保存链路之后必须重拉 `/summary`：顶栏「路由」后面的数字是拿
      // `summary.catalog` 里 `channel === 'combo'` 的行数出来的，而这次写入
      // 只更新了 `/combos`。不重拉的话，用户刚建好的两条链路，顶栏仍然是 0，
      // 得整页刷新才对得上 —— 而它其实是对的，只是这份快照旧了。
      const afterWrite = () => {
        panel.reload()
        summary?.reload?.()
      }
      const [editing, setEditing] = useState(null)
      const [confirm, setConfirm] = useState('')
      const chains = panel.data?.combos ?? []
      // 候选 = `/combos` 的 models + 自定义接口的模型（同 id 去重：若某天宿主
      // 目录真把 custom-* 收进来，以宿主行为准，本地这份让位）。
      const models = useMemo(() => {
        const base = panel.data?.models ?? []
        if (customModels.length === 0) return base
        const seen = new Set(base.map(row => row.id))
        return [...base, ...customModels.filter(row => !seen.has(row.id))]
      }, [panel.data, customModels])
      const lookup = useMemo(() => new Map(models.map(row => [row.id, row])), [models])

      const resolvedOf = chain => {
        const answered = (panel.data?.usable ?? []).find(row => row.id === chain.id)
        if (answered !== undefined) return answered.models
        return (chain.models ?? []).filter(id => lookup.has(id))
      }
      const missingOf = chain => (chain.models ?? []).filter(id => !lookup.has(id))
      const save = async row => {
        // The whole list is written back, because that is the route's shape: it
        // normalizes and replaces.
        //
        // ⚠️ 改名语义（2026-11-29，用户实测「改 id 会新建一条、旧条残留」）：
        // 自定义 ID 上线后，row.id 可能与编辑起点的 chain.id **不同** —— 按
        // `row.id` 找不到就当成新链追加，旧链残留。编辑起点 id 存在
        // `editing.chain.id` 里，改名时先把旧 id 的行剔掉再落新行。
        // 顺带防自撞：新 id 与其它链重复时替换那一行（后端 normalize 会去重，
        // 但前端先把状态说清楚）。
        const originalId = editing?.chain?.id ?? ''
        const renamed = originalId !== '' && originalId !== row.id
        const rest = chains.filter(chain => chain.id !== row.id && !(renamed && chain.id === originalId))
        const rows = [...rest, row]
        const answer = await post('/combos', { combos: rows })
        panel.patch({ combos: answer.combos, usable: answer.usable })
        afterWrite()
        setEditing(null)
        // 改名时把最终 ID 明确告诉用户：调用方要按新 ID 更新配置（旧 ID 立即 404）。
        const saved = answer.combos.find(chain => chain.name === row.name)
        showToast({
          title: t('routing.saved'),
          body: renamed && saved !== undefined
            ? `${t('routing.savedBody')}\n${t('routing.renamedBody').replace('{id}', saved.id)}`
            : t('routing.savedBody'),
          holdMs: 4200,
        })
      }
      const remove = async id => {
        const answer = await post('/combos', { combos: chains.filter(chain => chain.id !== id) })
        panel.patch({ combos: answer.combos, usable: answer.usable })
        afterWrite()
        setConfirm('')
        showToast({ title: t('routing.saved'), body: t('routing.savedBody'), holdMs: 3200 })
      }
      // A fresh chain is the same editor with an empty draft: the fields, the
      // member list and the validation are identical, only the id is absent.
      const blank = { name: '', models: [], strategy: 'fallback', stickyLimit: 1, enabled: true }

      return h('div', { className: 'ofm_page' },
        h(PageHero, { title: t('routing.title'), sub: t('routing.sub') },
          h('div', { className: 'ofm_pills' },
            h(Pill, null, t('routing.chains') + ' ' + String(chains.length)))),
        panel.status === 'loading' ? h(PanelSkeleton) : null,
        panel.status === 'error'
          ? h(PanelError, { t, title: t('routing.loadFailed'), message: panel.error, onRetry: panel.reload })
          : null,
        panel.status === 'ready'
          ? h(Section, { title: t('routing.chains'), hint: t('routing.chainsHint') },
            // The editor renders full width above the list rather than inside a
            // grid cell: a chain's member list and its picker need the room, and a
            // form squeezed into a 252 px column is a form nobody can order.
            editing !== null
              ? h(ChainEditor, {
                t, models, chain: editing.chain, ctx,
                onSave: save, onCancel: () => setEditing(null),
              })
              : chains.length === 0
                ? h('div', { className: 'ofm_panel' },
                  h('div', { className: 'ofm_paneltitle' }, t('routing.empty')),
                  h('p', { className: 'ofm_note' }, t('routing.emptyHint')),
                  h('div', { className: 'ofm_row' },
                    h(Button, { kind: 'primary', onClick: () => setEditing({ chain: blank }) }, t('routing.newChain'))))
                : h('div', { className: 'ofm_row' },
                  h(Button, { kind: 'primary', onClick: () => setEditing({ chain: blank }) }, t('routing.newChain'))),
            // 编辑时不再列卡片：编辑器是全宽的，下面的卡片列表留在原地会
            // 被读成「编辑器的一部分」，用户点开一条链路，看到的却是另外两条
            // 还挂在这个表单底下。
            editing !== null || chains.length === 0 ? null : h('div', { className: 'ofm_grid' }, chains.map((chain, index) => h(ChainCard, {
              key: chain.id, t, index, chain, lookup,
              resolved: resolvedOf(chain), missing: missingOf(chain),
              capacity: (panel.data?.usable ?? []).find(row => row.id === chain.id),
              confirming: confirm === chain.id,
              onEdit: () => setEditing({ chain }),
              onDelete: () => { if (confirm === chain.id) void remove(chain.id); else setConfirm(chain.id) },
            }))),
            confirm === '' ? null : h('p', { className: 'ofm_note' }, t('routing.deleteWarn')))
          : null)
    }

    // ── settings page ─────────────────────────────────────────────────────────
    function SettingsPage(props) {
      const tagged = props.locale === undefined ? props.t : Object.assign(x => props.t(x), { locale: props.locale })
      const t = tagged
      const [busy, setBusy] = useState(false)
      const [benches, setBenches] = useState({})
      const summary = useAsync(() => api('/summary'), [])
      const stats = useAsync(() => api('/stats'), [])
      const apply = async patch => {
        setBusy(true)
        try {
          await post('/settings', patch)
          // stats（含 days 大数组）不需要跟随设置写入重拉：apply 的键集合只有
          // forward/egress/hiddenModelIds/网关类，都不影响用量数据；数据看板
          // 自带刷新入口（2026-11-06 审计 #31）。
          summary.reload()
        } catch (error) {
          // The route can refuse a patch — a routable forward bind, for one — and a
          // rejection nobody shows is a button that appears to do nothing.
          showToast({ title: t('settings.failed'), body: String(error?.message ?? error), tone: 'warn' })
        } finally { setBusy(false) }
      }
      const bench = async model => {
        setBenches(current => ({ ...current, [model.id]: { running: true } }))
        try {
          // 默认档（balanced）而不是 deep：测速要回答的是“这个模型日常多快”，
          // 默认档就是日常档；deep 每次最多烧 32K 输出 token，且经常把固定
          // bench 会话自己打到 429。
          // The backend owns the 300s total budget; leave 30s for its final response.
          const result = await post('/bench', { model: model.id }, 330_000)
          setBenches(current => ({ ...current, [model.id]: { running: false, result: t('bench.result').replace('{ttft}', result.ttftMs).replace('{tps}', result.tokensPerSecond ?? '—').replace('{reasoning}', result.reasoningTokens ?? '—') + (result.persisted === false ? ' · ' + t('bench.notSaved') : '') } }))
          summary.reload()
        } catch (error) {
          setBenches(current => ({ ...current, [model.id]: { running: false, result: String(error?.message ?? error) } }))
          summary.reload()
        }
      }

      if (summary.status === 'loading' && summary.data === undefined) return h('div', { className: 'ofm_root' }, h('p', { className: 'ofm_note' }, t('loading')))
      if (summary.status === 'error') {
        return h('div', { className: 'ofm_root' },
          h('div', { className: 'ofm_callout ofm_error' }, h('div', null, h('b', null, t('loadFailed')), h('div', null, summary.error))),
          h('div', null, h(Button, { onClick: () => summary.reload() }, t('retry'))))
      }
      const data = summary.data
      // The tank and the stat chips describe the free lane's health, so the
      // absorbed channels stay out of the tally — their cards carry their own
      // availability badge, and a lane that is never probed would otherwise
      // read as a permanently green slice of this gauge.
      const counts = data.catalog.filter(m => !m.channel).reduce((acc, m) => ({ ...acc, [m.availabilitySource === 'listing' ? 'unknown' : m.availability]: (acc[m.availabilitySource === 'listing' ? 'unknown' : m.availability] ?? 0) + 1 }), {})
      return h(Shell, {
        t: tagged, data, counts, summary, stats,
        busy, setBusy, apply, bench, benches, ctx: props.ctx,
      })
    }

    // ── the three-page shell ──────────────────────────────────────────────────
    // The settings section used to be one long scroll. It is now three pages
    // behind one glass navigation bar, because the three lanes answer three
    // different questions and mixing them pushed the model roster — the thing
    // people actually open this page for — below the fold:
    //   免费模型       the no-account lane (this plugin's own gateway),
    //   渠道接入   the enabled account channels and their logins.
    // The active page lives in localStorage so a reload — or the hot reload the
    // upgrader triggers — comes back to the page the user was reading.
    const TAB_KEY = 'ofm.tab'
    const TABS = ['free', 'channels', 'saver', 'routing', 'ledger', 'logs', 'gateway']

    function Shell(props) {
      const { t, data, counts, summary, stats, busy, setBusy, apply, bench, benches, ctx } = props
      const [tab, setTab] = useState(() => {
        try {
          const saved = window.localStorage?.getItem(TAB_KEY)
          return TABS.includes(saved) ? saved : 'free'
        } catch { return 'free' }
      })
      const tabRefs = useRef({})
      const [glider, setGlider] = useState({ left: 0, top: 0, width: 0, height: 0 })
      const [catalogBusy, setCatalogBusy] = useState(false)
      const catalogPending = useRef(false)
      useEffect(() => {
        try { window.localStorage?.setItem(TAB_KEY, tab) } catch { /* storage unavailable */ }
        const node = tabRefs.current[tab]
        // Tabs may wrap onto a second row inside the group, so the glider is
        // placed on both axes: translate alone would put it at the right
        // height and the wrong row.
        if (node !== undefined && node !== null) setGlider({ left: node.offsetLeft, top: node.offsetTop, width: node.offsetWidth, height: node.offsetHeight })
      }, [tab, t.locale])

      const runCatalog = async path => {
        if (catalogPending.current) return
        catalogPending.current = true
        setCatalogBusy(true)
        try {
          await post(path, undefined, 600_000)
          summary.reload(); stats.reload()  // reprobe/refresh 改渠道目录 → 独立端 stats 渠道维度跟随（回归锁定）
        } catch (error) {
          showToast({ title: t('settings.failed'), body: String(error?.message ?? error), tone: 'warn' })
        } finally {
          catalogPending.current = false
          setCatalogBusy(false)
        }
      }
      const refresh = () => runCatalog('/refresh')
      const reprobe = () => runCatalog('/reprobe')

      const tabs = [
        ['free', t('nav.tab.free'), counts.available ?? 0],
        ['channels', t('nav.tab.channels'), CHANNEL_PROVIDERS.length],
        ['tasks', t('nav.tab.tasks'), null],
        ['custom', t('nav.tab.custom'), null],
        ['saver', t('nav.tab.saver'), null],
        ['routing', t('nav.tab.routing'), data.catalog.filter(m => m.channel === 'combo').length],
        ['ledger', t('nav.tab.ledger'), null],
        ['logs', t('nav.tab.logs'), null],
        ['gateway', t('nav.tab.gateway'), null],
      ]
      const nav = h('nav', { className: 'ofm_nav' },
        h('span', { className: 'ofm_navbrand' },
          h('span', { className: 'ofm_navmark', 'aria-hidden': 'true' },
            h('img', { src: BRAND_ICON, alt: '' })),
          t('title')),
        h('div', { className: 'ofm_tabs', role: 'tablist' },
          h('span', { className: 'ofm_tabglider', style: { transform: `translate(${glider.left}px, ${glider.top}px)`, width: `${glider.width}px`, height: `${glider.height}px` } }),
          tabs.map(([id, label, num]) => h('button', {
            key: id, type: 'button', role: 'tab', 'aria-selected': tab === id ? 'true' : 'false', className: 'ofm_tab', 'data-on': tab === id ? 'true' : 'false',
            ref: node => { tabRefs.current[id] = node },
            onClick: () => setTab(id),
          }, label, num === null ? null : h('span', { className: 'ofm_tabnum' }, String(num))))),
        h('span', { className: 'ofm_navspacer' }))

      const page = tab === 'tasks'
        ? h(TasksPage, { t, ctx })
        : tab === 'custom'
        ? h(CustomAccessPage, { t, ctx })
        : tab === 'channels'
        ? h(ChannelsPage, { t, ctx, summary })
          : tab === 'saver'
            ? h(SaverPage, { t })
            : tab === 'routing'
              ? h(RoutingPage, { t, summary, ctx })
              : tab === 'ledger'
                ? h(LedgerPage, { t, ctx })
                : tab === 'logs'
                  ? h(LogsPage, { t, ctx })
                  : tab === 'gateway'
                    ? h(GatewayPage, { t, ctx })
                    : h(FreePage, { t, data, counts, summary, stats, busy, catalogBusy, apply, bench, benches, refresh, reprobe })

      return h('div', { className: 'ofm_root ofm_shell' },
        h('div', { className: 'ofm_aurora', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
        nav,
        page)
    }


    function FreePage(props) {
      const { t, data, counts, summary, stats, busy, catalogBusy, apply, bench, benches, refresh, reprobe } = props
      // The denominator is the free lane's own roster — the only slice the
      // verdicts describe. Dividing by the whole catalog (which also carries
      // the never-probed Kilo entries) read a 6-of-10 lane as ~17%.
      const total = data.catalog.filter(m => !m.channel).length
      const ok = counts.available ?? 0
      // The tank reads the free lane's own health: the share of the declared
      // roster this machine can actually reach. Same thresholds as the pool
      // gauge, so the two pages' tanks never disagree about what "busy" looks
      // like — only about what the water is measuring.
      const pct = total > 0 ? Math.max(0, Math.min(100, Math.round(100 * ok / total))) : null
      const ratio = total > 0 ? ok / total : 0
      // Thresholds for *availability* (not load): most of a frontier roster being
      // reachable is the healthy case, so "busy" starts below 60% rather than
      // below two thirds — the pool gauge's own cut-offs measure queue pressure
      // and would paint a perfectly usable lane amber.
      const level = ratio >= 0.6 ? 'ok' : ratio >= 0.3 ? 'busy' : 'over'
      return h('div', { className: 'ofm_page' },
        h('header', { className: 'ofm_hero ofm_glass' },
          h('div', { className: 'ofm_pagehead' },
            h('div', { className: 'ofm_pagetitle' },
              h('h2', null, t('free.title')),
              h('p', { className: 'ofm_pagesub' }, t('free.sub'))),
            h('div', { className: 'ofm_pills' },
              h(Pill, { strong: true, tone: data.settings.enabled !== false ? 'ok' : 'err' }, data.settings.enabled !== false ? t('pref.enabled') : 'off'),
              h(Pill, null, `${t('pref.egress')} ${data.egress?.country ?? data.egress?.ip ?? '—'}`),
              h(Pill, null, `${t('pref.probedAt')} ${ago(data.probedAt, t.locale)}`))),
          h('div', { className: 'ofm_tankrow' },
            h(Tank, { pct, level, size: 'xl', label: `${t('free.tankLabel')} ${pct ?? '—'}%` }),
            h('div', { className: 'ofm_tankside' },
              h('div', { className: 'ofm_pooltop' },
                h('span', { className: `ofm_poolbadge ${level}` },
                  h('span', { className: 'ofm_pooldot' }),
                  `${t('free.tankLabel')} ${pct ?? '—'}%`)),
              h('div', { className: 'ofm_poolstats' },
                h('div', { className: 'ofm_stat' }, h('b', null, String(ok)), h('span', null, t('state.available'))),
                h('div', { className: `ofm_stat${(counts['region-blocked'] ?? 0) > 0 ? ' hot' : ''}` },
                  h('b', null, String(counts['region-blocked'] ?? 0)), h('span', null, t('state.region-blocked'))),
                h('div', { className: 'ofm_stat' }, h('b', null, String(counts.unavailable ?? 0)), h('span', null, t('state.unavailable')))),
              h('div', { className: 'ofm_poolmeta' },
                h('span', { className: 'ofm_note' }, total > 0
                  ? t('free.tankNote').replace('{ok}', String(ok)).replace('{total}', String(total))
                  : t('free.tankEmpty')),
                h('span', { className: 'ofm_note' }, t('meta.description'))),
              h('div', { className: 'ofm_row' },
                h(Button, { disabled: busy || catalogBusy, onClick: refresh }, catalogBusy || summary.status === 'loading' ? t('probing') : t('refresh')),
                h(Button, { disabled: busy || catalogBusy, onClick: reprobe }, t('reprobe')))))),
        h(Section, { title: t('section.models'), hint: t('section.modelsHint') }, h(Roster, { summary: data, t, onBench: bench, benches, onApply: apply, busy })),
        // 首页不再有一个「性能预览」小节，也没有那一排累计数字/口径说明（用户
        // 2026-11-03：这些全不要了）—— 累计统计在「数据看板」页都有，这里只留
        // 四张折叠卡本身。
        stats.status === 'ready' && stats.data !== undefined ? h(Dashboard, { stats: stats.data, t })
          : h('p', { className: 'ofm_note' }, t('loading')),
        // 这两节是「配一次就不再碰」的设置：默认折叠（用户 2026-11-03），
        // 免得它们把模型清单和看板顶出首屏。
        // 这两节也用折叠卡（用户 2026-11-03 第 3 项）：和看板的四块同一个样子，
        // 收起时整节就是卡片里的一行小字，不再是「标题条 + 分隔线」。
        h(FoldCard, { title: t('section.forward'), hint: t('section.forwardHint') },
          h(Forward, { settings: data.settings, t, onApply: apply, busy })),
        h(FoldCard, { title: t('section.egress'), hint: t('section.egressHint') },
          h(Egress, { settings: data.settings, t, onApply: apply, busy })),
        h(Section, { title: t('section.prefs'), hint: t('section.prefsHint') }, h(Preferences, { summary: data, t, onApply: apply, busy }))
)
    }



    // ── registration ──────────────────────────────────────────────────────────
    // The shell mirrors the active language onto <html lang>, so a render-time
    // read survives a language switch without owning a subscription.
    function localeTag(ctx) {
      try {
        const snapshot = typeof ctx.locale?.getLocale === 'function' ? ctx.locale.getLocale() : ctx.locale?.getSnapshot?.()
        const value = snapshot?.active ?? ctx.locale?.locale
        return typeof value === 'string' ? value : document.documentElement.lang || 'en'
      } catch { return 'en' }
    }

    function apply(ctx) {
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, { zh: DICT.zh, en: DICT.en }), 'our-free-model: dictionaries')

      ctx.effect(() => {
        // ⚠️ CSS 延迟到 settings.section 首次渲染才注入（2026-11-01 复审）：
        // 84KB 的样式表插在 head 里只为本插件的页面服务，而本插件页面是七个
        // tab 之一 —— 用户停在别的插件页面时这 84KB 是纯浪费的解析+样式计算。
        // slots.inject 的回调在 section 挂载时才跑，正好做注入点；卸载仍由
        // effect 清理（style 元素挂在 head，重载时随 effect dispose 移除）。
        let style = null
        const ensureStyles = () => {
          if (style !== null && style.isConnected) return
          style = document.createElement('style')
          style.setAttribute('data-plugin', 'dsh-our-free-model')
          style.textContent = CSS
          document.head.appendChild(style)
        }
        const disposeStyles = () => {
          if (style !== null) { style.remove(); style = null }
        }
        ctx.slots.inject('settings.section', () => {
          ensureStyles()
          return ctx.slots.register({
            name: 'settings.section',
            id: 'our-free-model',
            order: 35,
            label: () => t('nav'),
            locale: NS,
          }, props => h(SettingsPage, { ...props, locale: localeTag(ctx), ctx }))
        })
        return disposeStyles
      }, 'our-free-model: styles (lazy)')

      // A hot reload or in-app upgrade swaps this bundle while the page stays
      // open. The only durable marker across that swap is localStorage, so the
      // successor announces what happened exactly once.
      ctx.effect(() => {
        void (async () => {
          try {
            const meta = await api('/meta')
            const at = Number(meta?.reloadedAt ?? 0)
            if (at <= 0) return
            let seen = ''
            try { seen = window.localStorage?.getItem('ofm.reloadedAt') ?? '' } catch { /* storage unavailable */ }
            if (String(at) === seen) return
            try { window.localStorage?.setItem('ofm.reloadedAt', String(at)) } catch { /* ignore */ }
            showToast({
              title: meta.version !== '' ? `Our Free Model ${meta.version}` : 'Our Free Model',
              body: t('reload.done').replace('{n}', String(meta.reloadCount ?? 0)),
              actions: [{ label: t('reload.refresh'), onClick: () => { try { window.location.reload() } catch { /* top-level navigation refused */ } } }],
              holdMs: 12000,
            })
          } catch { /* backend absent */ }
        })()
        return () => {}
      }, 'our-free-model: reload notice')

      // （settings.section 的注册已并入上方「styles (lazy)」effect：
      //  注入回调正是首次挂载点，在那里同时补样式。）

    }
    exports.apply = apply
    exports.inject = inject
    exports.name = 'our-free-model'
    // Headless test seams use the same stub React as scripts/client-lint.mjs.
    exports.__test = { parseSafeHtml, safeUrl, sanitizeStyle, htmlToDom, buildHeatCells, Heatmap, ChannelsPage, AnomalyPanel, CheckinPanel, CustomEndpointsSection, DICT, useChannelRpc, Shell, Section, Dashboard, FoldCard, CSS }
    return module.exports
  },
})
