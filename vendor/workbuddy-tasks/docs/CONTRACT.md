# magpie-workbuddy-tasks — 内部契约（所有实现必须遵守）

把 workbuddy2api-hub 的「国内版成长/积分任务批量自动化」移植成 magpie 插件。
账号凭据**复用 magpie 已登录的 WorkBuddy 账号**（共享读 `plugin-auth.json`，必要时回写刷新结果）。

## 0. 铁律

1. **不碰对话链路**：本插件不声明 `workbuddy` / `workbuddy-ai` 这两个 provider id，不接管模型、不接管 loader/fetch。对话继续由 `@magpie-community/opencode-workbuddy-auth` 服务。
2. **凭据不外泄**：access/refresh token 永不出现在任何 HTTP 响应、页面、日志里（只显示 `uid`、昵称、掩码）。
3. **单一凭据血统**：刷新 token 后必须原子回写 `plugin-auth.json`，保证社区插件与我们用的是同一对 token，避免 refresh 轮换把对方踢下线。
4. **限速不可省**：任何两次上游调用之间最少 1.0 s；账号之间 1.5 s（手动）/ 2–5 s 抖动（排程）。这是风控红线，不并行跑成长任务。**全局节流器的唯一归属与并发策略**：daemon 进程创建唯一的 `engine/upstream.makeSpacer` 实例（gap 动态取 `settings.gapMs`），经 `engineOpts()` 与 runner ctx 注入**所有**打上游的路径——job 腿、token 临期刷新（`refreshAccount`）、快照刷新（`finalizeJob → refreshSnapshots` 与 `GET /api/state?refresh=`）、手动操作（claim/accept/checkin）；任何路径都不得新建 ctx 后绕开它直接打上游。spacer 记录「上次上游调用真正发出的时刻」，调用前先补足到 ≥gap（跨路径对齐，start-to-start 口径），并把并发入口**排队串行**（前一个调用完整结束后才放行下一个，绝不允许两个调用同时在途）。固定 sleep（腿间 gap、账号间隔、manualOp 的 1 s）保留作为节奏设计，但跨路径的正确性由 spacer 保证——各路径的等待窗重叠时后者等待，而不是贴着发。同一逻辑调用内的重试退避与主机回退同样算「两次上游调用」，间隔同样 ≥1.0 s。
5. **纯 ESM、零运行时依赖**：只用 Bun/Node 内置（`node:fs`、`node:crypto`、`node:http`、`zlib`）。插件宿主里没有构建步骤。
6. `index.mjs` **只导出一个函数**（magpie 会把入口文件里每个导出函数当插件跑）。辅助导出必须挂在 `export const _internal = {...}` 上。

## 1. 目录结构

```
magpie-workbuddy-tasks/
  package.json
  index.mjs              # 插件入口：tool 钩子 + 守护进程生命周期（不声明 provider，§5）
  daemon.mjs             # 常驻 Bun 进程：HTTP 看板 + /api + 排程 + 任务执行
  engine/
    fingerprint.mjs      # derive_id 等设备指纹派生
    identity.mjs         # 三套请求头构造：chat / billing / web
    upstream.mjs         # call()：信封、重试、退避、403/11140、host 回退
    store.mjs            # plugin-auth.json 读写 + 本插件状态文件
    tasks.mjs            # 成长任务：列表/接取/上报/领奖 + run_growth_tasks 流水线
    taskkind.mjs         # 任务 → kind 解析（P0-1）：jump_url 派生专家 id、未收录标注、
                         # canAccept/canLight/pinnedExpertId 收敛结论（唯一判断源）
    miniprogram.mjs      # 微信小程序链式任务（Sequential_Tasks_1–6 + school_season）：
                         # MP_HEADERS / mpBase / MP_REPORT_HEADERS 专属埋点链路
    travel.mjs           # 猫猫旅行闭环 + 夜猫子任务
    buddy.mjs            # Buddy 盲盒腿（travel/status 门 → quota → 批量 open；不领积分不加 credit）
    daily.mjs            # 每日活跃上报（点亮成长中心连登；uid→北京日幂等）
    credits.mjs          # 积分余额 + 套餐权益包明细（只读；fetchCredits）
    usage.mjs            # 积分用量明细（B6 只读；fetchUsageSummary —— prompt 原文在
                         # 归一化白名单制下丢弃，绝不透传/落盘/回显）
    runner.mjs           # 跨账号批量编排、job 状态与日志、并发闸门
    schedule.mjs         # 小时窗口排程
    constants.mjs        # TASK_SPECS / 事件池 / 上游常量（唯一事实来源）
  dashboard/             # 独立看板前端（qwenwork 负责，风格对齐 magpie）
    index.html  app.js  style.css  vendor/
  page/                  # magpie 沙箱页（入口卡：状态 + 看板地址 + 跳转）
    index.html  app.js  style.css  logo-mark.png
  tests/                 # bun test，fetch 全部 mock，不碰真实账号
  README.md  LICENSE  install.md
```

## 2. engine 对外 API（`daemon.mjs`、`index.mjs` 只依赖这些）

```js
// store.mjs
readMagpieConfigDir(env) -> string|null        // directory / $MAGPIE_CONFIG_DIR / ~/.config/magpie
loadAccounts(cfg) -> Account[]                 // 读 plugin-auth.json 的 workbuddy* 条目
                                               // **层级边界（纯国内版口径）**：这里原样返回全部
                                               // workbuddy* 条目（含国际版 workbuddy-ai）——accountio
                                               // 导入合并与导出 realm=intl 逃生口要全量数据；
                                               // daemon 在使用侧统一经自己的 loadAccountsCn()
                                               // （只留 provider==="workbuddy"）做列表/统计/排程/
                                               // 运行取数，别把「只出国内版」的过滤下沉到本层
saveAccountRefresh(cfg, acctKey, patch) -> void // 原子回写（tmp + rename，保留未知字段，mode 600）
acctKey = "workbuddy" | "workbuddy#xxxxxxxx"   // magpie/OpenCode 的多账号键格式

// Account（我们的内部形状，由 plugin-auth.json 映射而来）
{ key, provider /*workbuddy|workbuddy-ai*/, uid, nickname /*=accountId*/, access, refresh,
  expires /*ms*/, refreshExpiresAt /*ms*/, domain, enterpriseId, tokenType, source,
  isApiKey /*false：我们只吃 oauth 账号*/, tasksEnabled /*来自本插件 state，不是 auth 字段*/ }

// 过滤规则（对齐 hub 的 task_accounts("cn")）
eligibleAccounts(accounts, opts) -> Account[]
  // provider==='workbuddy' && !isApiKey && !enterpriseId && tasksEnabled!==false

// fingerprint.mjs
deriveId(uid, salt) -> "xxxxxxxx-xxxx-4xxx-axxx-xxxxxxxxxxxx"
  // md5(`${salt}:${uid||'anonymous'}`) 后强制 UUIDv4 版本位/变体位：h[12]='4', h[16]='a'
uuidHex() -> 32 hex

// identity.mjs —— 返回 plain object，键名大小写必须逐字一致
chatHeaders(acct, {conversationId,requestId,messageId,rootRequestId}) -> Record<string,string>
billingHeaders(acct) -> Record<string,string>     // 含 X-Machine-ID/X-Session-ID = deriveId
webHeaders(acct) -> Record<string,string>          // 领奖回退用，Origin/Referer=www.workbuddy.cn

// upstream.mjs
callJSON(acct, kind, url, init, opts) -> {ok, status, code, data, msg, raw}
  // kind: 'chat'|'billing'|'web'；统一 {code,msg,data} 信封；code===0 为成功
  // 3 次线性退避重试；403/11140 → {restricted:true}（由 runner 冻结账号，§10.5）
  // 例外（§10.5 良性 403 白名单）：403 且 msg 归一后**精确全等**命中已知业务拒绝
  // （"no active buddy" / "连续登录天数不足" / "no unclaimed travel"）→ 不置 restricted，按普通业务失败
  // 返回并带 benign403:true（绝不模糊包含；白名单外的 403 行为完全不变）
  // chat 主机失败（TLS reset）→ 回退到 https://www.workbuddy.cn，X-Domain 不变
  // 重试/回退也是「两次上游调用」：任意相邻两次 HTTP 尝试间隔 ≥ gap（铁律 4）
makeSpacer({now, sleep, gap}) -> {run(fn), peekLast()}
  // 跨路径全局节流器（铁律 4 的归属）：记录「上次调用放行时刻」，调用先补足
  // ≥gap 并排队串行（前一个完整结束才放行下一个，绝不在途并行）。归属与注入
  // 点见 §0.4 —— engine 不建进程级单例（各测试假时钟互不污染），不带 spacer
  // 的调用行为与旧版完全一致
growthBase() -> string      // 默认 https://copilot.tencent.com，可被 cfg/env 覆盖
billBase()  -> "https://www.codebuddy.cn"
webBase()   -> "https://www.workbuddy.cn"

// tasks.mjs
fetchTasks(acct) -> Task[]
  // Task 是**规范形状**（camelCase）：上游 snake_case（task_code/reward_credit/jump_url、
  // 顶层 current/target/status/name）只在这一处归一，全引擎与 daemon 只认这一种拼写，
  // 绝不做双拼写回退链。raw 为非枚举字段（不进 JSON），保留上游原始对象调试用。
  // Task = { code, title, description, jumpUrl,
  //          acceptStatus /*"not_accepted"|"accepted"|"completed"|"claimed"*/,
  //          locked /*上游清单自带，缺失归一 false；2026-11-11 实测 web 清单也带
  //                  （Sequential_Tasks_7 locked:true + unlock_at）*/,
  //          unlockAt /*上游 unlock_at 原样透传，缺失归一 ""*/,
  //          taskType /*""|"single"|"auto"|…*/, progress:{current,target},
  //          rewardCredit, rewardEnergy, unforgeable, reason, raw?(非枚举) }
acceptTasks(acct, codes) -> {accepted[], already[], failed[]}   // 20 个一批
reportEvents(acct, events) -> boolean
reportLibraryEvent(acct) -> boolean
  // 「浏览资料库」（Library_read，kind:"library"）的点亮事件：web_element_click
  // 打 **web 域** /v2/report（webHeaders + 覆盖 Referer=资料库文档 URL、
  // User-Agent=WEB_UA、X-User-Id=空串；Authorization 保留）。字段与头逐字见
  // engine/tasks.mjs；callJSON 的 init.headers 支持**大小写敏感**合并自定义头，
  // 唯 Authorization 不可被覆盖（凭据头，无论大小写怎么写都保留引擎的值）。
claimTask(acct, code) -> {ok, credit, energy, via /*'chat'|'web'*/, reason}
buildEvent(acct, kind, idx) -> object | object[]
  // 多数 kind 返回单事件对象；**playbook 返回双事件数组**（playbook_cta_click +
  // playbook_prompt_send，hub 937c179 口径）、**richmeow 返回 6 条桌面会话事件
  // 数组**（RichMeow_Chat：agent_task_created → chat_message_send →
  // chat_request_send → chat_message_response → chat_request_response →
  // agent_task_completed，timestamp 依次 +20，agentName:"cli"）——progressTask
  // 对数组与单事件都收（`Array.isArray(ev) ? ev : [ev]`，一次 report 发整条链）。
runGrowthTasks(acct, opts) -> GrowsResult
  // opts.codes?: string[] —— 任务级勾选（§3/§6/§7）：非空数组 = 只对选中任务
  // 接取/点亮/领奖；每次 fetchTasks 后都按选中集合过滤；缺失 code 警告跳过
  //（MP 专属任务除外——它们由小程序链路处理，不误报）；未传/空数组 = 全部任务
  // opts.mpTasks?: boolean —— 显式 false 关闭 2b 的小程序链式任务（缺省开启）
  // opts.travel?: boolean —— 显式 false 关闭第 3 步的猫猫旅行检查（缺省开启；
  // runner 批量编排里旅行只由 travel 腿负责，growth 腿显式传 false —— 只勾
  // growth 绝不跑旅行、growth+travel 也只跑一次）
  // 次日锁（0.3.2/2026-11-11 实测）：web 清单也带 locked/unlock_at —— locked:true
  // 的任务整条跳过（不进接取批次、不上报、不领奖，日志「⏳ 任务 [title] 到第二天
  // 才能接取任务，跳过」；claimed 优先不被陈旧锁挡住）；needsAccept 排除锁定项，
  // 复查/重试/「仍有 N 个未接取」不再被锁定任务误报；解锁（locked:false）后照常

// miniprogram.mjs —— 微信小程序链式任务（runGrowthTasks 2b 自动调用，普通任务
// 处理完、猫猫旅行之前；0.3.0 起 MP 专属任务还经 refreshSnapshots 并入快照/看板、
// 经 /api/task/accept|claim 的 isMPCode 分流被单账号操作；0.3.2 起也是独立 mp 腿）
MP_HEADERS / MP_REPORT_HEADERS / MP_TASK_SPECS / MP_TASK_CODES  // 常量（§7）
isMPCode(code) -> boolean            // MP_TASK_SPECS 命中，或 Sequential_Tasks_ 前缀
                                     // 且不在 TASK_SPECS —— Sequential_Tasks_7 在
                                     // TASK_SPECS（web playbook/PC 灵感功能）绝不算
                                     // MP（否则 MP 链路吃掉它、web 流水线接取必败）；
                                     // Sequential_Tasks_99 等未收录前缀仍算 MP
mpBase(uid, nick, nowMs) -> object   // WorkBuddy_MP 埋点指纹（每条 MP 事件都要合并）
fetchMPTasks(acct, opts) -> MP Task[]        // GET growth/tasks，MP_HEADERS，规范 camelCase
                                     // 0.3.2 起含上游锁字段：locked（布尔，缺失归一 false）、
                                     // unlockAt（上游 unlock_at 原样透传，缺失归一 ""）——
                                     // 快照投影（snapTask）以上游字段为锁的唯一主依据
parseMPLock(message) -> {until:"YYYY-MM-DD"} | null
                                     // 从上游锁原因（"task locked until 2026-11-07"，
                                     // 容忍中文/多余空白）解析锁到哪天；无锁语义/非法日期 → null
acceptMPTasks(acct, codes, opts) -> {ok, accepted[], failed[], failures:[{code,message}], msg, restricted?}
                                     // failures 与 failed 一一对应，记每个失败项的上游
                                     // 原因；原因解析出锁时回调 opts.onLock?.(code,until,msg)
                                     //（防御异常，不影响主流程）
claimMPTask(acct, code, opts) -> {ok, credit, energy, reason, restricted?}  // 400 → web 回退
reportMPEvents(acct, events, opts) -> boolean  // mpBase 合并 + MP_REPORT_HEADERS，chat 域 /v2/report
runMiniProgramTasks(acct, opts) -> {ok, logs, earnedCredit, lit, claimed, restricted?}
  // opts.codes 非空 = 只处理选中的 MP 交集；交集为空连清单都不拉（零上游）
  // 次日锁双来源整条跳过（不进接取批次、不点亮、不领奖，记同一行「⏳ …到第二天
  // 才能接取任务，跳过」）：清单自带 t.locked===true（上游权威）+ opts.lockedCodes
  //（mp-locks 台账回退）；claimed 优先判断，已领奖不被锁挡「已领奖，跳过」日志
  // opts.onClaimed?(code) —— 每次领奖成功后回调（daemon 记领奖日期；防御异常）

// buddy.mjs —— Buddy 盲盒腿（独立腿，LEG_ORDER 在 travel 之前）+ B8 选中态
runBuddyOpen(acct, opts) -> {ok, opened, name?, logs, restricted?}
  // **0. 旅行状态门（A4）**：开盒会覆盖在途旅行记录（兄弟实现实测）—— 先 GET
  // /activity/growth/buddy/travel/status，只有 state==="idle" 才往下走；
  // traveling/arrived/查询失败/state 未知 → ok:true 跳过 + 一行原因日志，绝不发
  // open（跳过永远比冒险开盒优先；idle 的 daily_limit_reached 是旅行的名额，
  // 与开盒无关）。
  // GET /v2/activity/growth/buddy/quota 读 affordable/max_open_count；
  // affordable<=0 → ok:true +「成长能量不足以开启 Buddy 盲盒」（不发 open）；
  // count = min(affordable, max(1, max_open_count))，POST open body
  // {count, client_token: randomUUID()}；解析 data.buddy|name|buddies（数组 join）。
  // **不领积分、不加 credit**（结果无 credit 字段）；403/11140 → restricted 透传。
  // **B8 选中态修复**：open 被 "no active buddy" 拒绝 → repairActiveBuddy（§10.9）
  //   后重试一次；没失败绝不发 switch。
buddyListOf(acct, opts) -> {ok, current: instance_id|null,
                            instances:[{instance_id,name,rarity,current,source,acquiredAtMs}],
                            logs, error?, restricted?}
  // 只读探测（info + list，互不阻断、任一失败按缺失处理并记日志）；list 失败
  // → ok:false（三态诊断的依据没了，绝不把「查不到」当「没有」）
pickBuddyToSelect(instances) -> 实例|null
  // 纯函数：优先 source==="gacha" → 最早 acquired_at → 取不到第一个
repairActiveBuddy(acct, opts) -> {state:"none"|"switched"|"switch_failed"|
                                  "already_selected"|"list_failed", ...}
  // 修理性选中态修复，**只在 travel/buddy 两腿拿到 "no active buddy" 拒绝后调用**
  //（三态诊断见 §10.9）；restricted 透传
isNoActiveBuddyMsg(msg) -> bool
  // trim+lower 后与 "no active buddy" 精确全等（绝不模糊包含，§10.5 同款教训）

// daily.mjs
beijingDayKey(nowMs) -> "YYYY-MM-DD"      // 北京日键（UTC+8；UTC 16:00 翻日）
reportDailyActivity(acct, opts) -> {sent:true,key} | {sent:false,skipped:true,key}
                                         // | {sent:false,error}   // 不抛
  // 每个账号每个**北京日**一条 chat 事件（buildEvent "chat"），打**计费域**
  // billBase()/v2/report（不是 chat 域！）—— 点亮成长中心连登。
  // opts.sentMap: {uid:"YYYY-MM-DD"} 幂等账本（命中今天 → {sent:false,skipped:true}，
  // 零上游调用）；成功才写 sentMap[uid]=key 并回调 opts.onSent?.(uid,key)；
  // 失败/异常返回 {sent:false,error} 不抛（调用方记日志继续）。经 reportEvents
  // → ctx.breathe/spacer，铁律 4 照常生效，绝不绕开。

// credits.mjs —— 国内版「积分余额 + 套餐权益包明细」（只读，绝不发布 token）
fetchCredits(acct, opts) -> {ok:true, credits} | {ok:false, error, needRelogin?}
  // 三个 billing 上游（POST，billing 头族 + X-Client-Platform: web）：
  //   {bill}/billing/meter/get-user-resource-summary        body "{}"
  //   {bill}/billing/meter/get-user-resource-free-packages  body {PackageCodes,PageNumber:1,PageSize:200,Status:[0]}
  //   {bill}/billing/meter/get-user-resource-paid-packages  body {同上, Status:[0,3], NeedRenewInfo:true}
  // PackageCodes = summary data.Packages[].PackageCode 去重；free/paid 单个失败
  // 忽略该来源（不整体失败）；summary 失败 → {ok:false,error}，401/403 或错误
  // 文本含「登录/过期/token/Authorization」→ needRelogin:true。每次调用前
  // ctx.breathe + callJSON 经全局 spacer（铁律 4），三次调用彼此 ≥1s。
  // credits 形状（camelCase，数值 round 2 位）：
  //   {remain, used, size, usedPercent/remainPercent（"x.x%"；size=0 → 0.0%/100.0%）,
  //    isPaidUser（null=summary 没答，不要瞎判免费）,
  //    tier {paid,package,packageCode,protectedPrice,trial}|null,
  //    earliestExpiring {name,packageCode,remain,cycleEndTime,daysLeft}|null
  //      （packages 里 remain>0 && !isExpired && daysLeft!=null，按 daysLeft 升序第一个）,
  //    packages[{name,packageCode,productName,subProductName,grantReason,resourceId,
  //              dealName,createTime,remain,used,size,unit,inUsage,autoRenew,
  //              cycleStartTime,cycleEndTime,expireTime,noExpiry,daysLeft,isExpired,status}],
  //    updatedAt（epoch ms）, updatedIso（北京 "YYYY-MM-DD HH:mm:ss"）}
  // 解析规则（wb_accounts._parse_package_account 口径，字段名保持上游原样）：
  //   free+paid 的 Account 按 AccountId 去重；size/remain/used 按
  //   Precise→普通四级键名取值，缺的量用另两个补（size>0 且 used<=0 →
  //   used=size-remain；size>0 且 remain<=0 → remain=size-used，下限 0）；
  //   grantReason 取 AccountAttributes 里 Key==="grantReason" 的 Value；
  //   包明细为空且 summary.Packages 有值时用 CycleTotal/Remain/UsedCapacity 汇总。
  // 时区红线（与 daily.beijingDayKey 同源）：容器时区可能是 UTC —— naive 字符串
  // 时间（CycleEndTime/ExpiredTime 一族）一律按北京时间（+08:00）解析成 epoch ms
  // 再算 daysLeft（1 位小数；diff<0 → isExpired）；到期优先认 DeductionEndTime
  //（epoch ms → 北京文本，免费包/体验版的 CycleEndTime 只是月度计费边界，能差
  //  8 年）；diff > 730 天 → noExpiry=true（不参与倒计时）。epoch → 文本同样固定
  // 北京时区，绝不用宿主本地时区。
epochToBeijingText(ms) -> "YYYY-MM-DD HH:mm:ss"  // 北京时区文本
beijingTextToMs(text) -> ms|null                 // naive 字符串按 +08:00 解析；解不出 null
tierFromSummary(data) -> {paid,package,packageCode,protectedPrice,trial}|null
                                                 // 无 IsPaidUser 字段 → null（「没答上来」绝不记成「免费」）

// usage.mjs —— 积分用量明细（B6，只读；**隐私红线**：上游行的 input/inputTrunc
// 字段是 prompt 原文 —— 归一化白名单制显式丢弃，绝不透传/落盘/回显）
beijingTimeStr(ms) -> "YYYY-MM-DD HH:MM:SS"      // = credits.epochToBeijingText（北京时间，秒精度）
usageWindow(days, nowMs) -> {startTime, endTime}
  // 「最近 N 天（含北京今天）」窗口：北京今天 -(N-1) 天 00:00:00 ～ 北京的现在
fetchRequestUsage(acct, {startTime, endTime, pageSize=100, maxPages=10}, opts)
  -> {ok:true, rows, pages, total?, truncated?} | {ok:false, error, needRelogin?}
  // POST {bill}/billing/meter/get-user-request-usage body {startTime,endTime,
  // pageNum,pageSize}（北京时间、秒精度、camelCase）；外壳 = data.total + data.data[]
  //（真机实测，见 §7）；翻页判据 = total > pageNum*pageSize（total 未知退回
  // 「整页才继续」启发式，「不足一页」提前停）；达 maxPages 仍未到底 → truncated:
  // true；行归一化白名单 = {requestId, credit, model, client, agentPurpose,
  // requestTime}（六字段，input/inputTrunc 在此丢弃）；外壳全不命中时 error 带
  // 「实际外壳键 + 已试路径」；中途失败不带回半截 rows
summarizeUsage(rows, {tz="+08:00"}) -> {totalCredit, count, unparsed,
                                        days:[{date,credit,count}], models:[{model,credit,count}]}
  // 纯函数；按**北京日**分桶（requestTime 是北京时间字符串，日期段即北京日）；
  // requestTime 解析失败的行只计入总数不参与分桶（unparsed 计数）；days 日期升序、
  // models 按 credit 降序（输出稳定，前端直接渲染）
fetchUsageSummary(acct, {days=7}, opts) -> daemon /api/usage 的引擎出口
  // 窗口 + 拉取 + 汇总；usage.days 是分桶数组（窗口长度在返回值顶层 windowDays）

// taskkind.mjs —— 任务 → kind 解析（fetchTasks 的 unforgeable/reason、流水线的
// 接取/点亮决策、daemon.snapTask 的 6 个下发字段，全部出自这里的唯一判断源）
resolveTaskKind(t) -> { source: "spec"|"mp"|"jump_url"|"none", kind, spec,
                        desktopOnly, desktopReason, unforgeable, reason,
                        acceptible, lightable /*kind 级（不含状态）*/,
                        canAccept, canLight /*收敛结论（含状态）*/,
                        pinnedExpertId, expertName }
  // 输入是规范 Task（容忍 raw 拼写）；只读 code/jumpUrl/acceptStatus/taskType/title
  // 优先级：① TASK_SPECS 命中（钉死 id 不被 jump_url 覆盖；Sequential_Tasks_7
  //          在此表 → 永远轮不到 MP 前缀分支）
  //        ② MP_TASK_SPECS 命中或 Sequential_Tasks_ 前缀 → source:"mp"、kind:"mp"、
  //          spec 用 MP 条目（name/target/reward），desktopOnly/unforgeable=false，
  //          canAccept=not_accepted、canLight=accepted（执行在 miniprogram 模块的
  //          小程序头族链路；0.3.0 起进快照/看板与单账号 accept/claim 分流）
  //        ③ 未命中但 jump_url 能解出 expertId=ex_… → expert 类可点亮，
  //          事件 id 钉在解析出的 id 上（expertType=agent，沿用 expert_actual_use）
  //        ④ 未命中且派生不出 → unforgeable:true + reason:"未收录任务"，
  //          绝不进接取批次（防「接了一大堆却一项不亮、领奖报 task not completed」）；
  //          上游显示已完成时只领奖（§7 只领奖兜底，不伪造进度）
deriveExpertIdFromJumpUrl(jumpUrl) -> string  // URL 解码后取 expertId=ex_…；解不出 ""
expertNameFromTitle(title) -> string           // 任务标题「」内的专家名（事件展示字段）
  // opts: {gap=1000, claim=true, log(fn), sleep(fn), signal}
  // 阶段：auto 任务先做 → 批量接取+复查+二次补接 → 逐任务点亮(轮询进度) → 领奖

// travel.mjs
runCatTravel(acct, opts) -> TravelResult
runNightTask(acct, opts) -> NightResult       // black_cat，23:00–08:00（北京时间）
                                              // 01:00 清单暂缺 black_cat 时按 5/15/30s
                                              // 重试（共 4 次、约 50s）；仍没有 → ok:true +
                                              // 日志「未下发，跳过」，不记失败、不领奖

// runner.mjs
class JobRunner {
  start(spec) -> job        // spec: {uids[], legs:['growth','mp','buddy','travel','night'], claim,
                            //       trigger:'manual'|'schedule',
                            //       taskCodes:{uid:string[]}|null}  // 任务级勾选（§3）：
                            //       growth/mp 腿把 taskCodes[uid] 作为 opts.codes 传给
                            //       runGrowthTasks / runMiniProgramTasks；null/缺 uid/
                            //       空清单 = 全部任务。腿顺序固定 growth→mp→buddy→
                            //       travel→night（buddy 在 travel 前，开出的 Buddy 可
                            //       被旅行使用），spec.legs 是这个顺序的子集；
                            //       buddy/travel/night 腿没有任务码。旅行只由 travel
                            //       腿触发（growth 腿显式 travel:false）；growth+mp
                            //       同跑时 growth 腿传 mpTasks:false（小程序任务只由
                            //       mp 腿跑一遍）。
                            //       归一化在两处设防：daemon.startJob（API 边界，§3）
                            //       与 runner.normalizeSpec（直接构造 runner 的调用方）
  get(id) -> Job            // Job: {id, state:'queued|running|done|error', startedAt, endedAt,
                            //       trigger:'manual'|'schedule',   // = spec.trigger 的顶层冗余
                            //       （start() 归一后写两处，永远一致；消费方直接读顶层即可）
                            //       totals:{credit,energy,tasksLit,tasksClaimed}, steps:Step[], log:string[]}
  current() -> Job|null     // 同一时刻只允许 1 个 job（全局闸门）
  // 0.3.3 起 holds() 已被冻结表取代（§10.5）：
  freeze(uid, {code, message}) -> boolean // 首次冻结生效 + onFrozen 落盘；重复不覆盖
  unfreeze(uid) -> boolean                // 解冻（只有它能解除，绝不自动恢复）
  frozen() -> [{uid, at, code, message}]  // /api/state 顶层 frozen 的数据源（at 为 ISO 串）
  isFrozen(uid) -> boolean
                                 //（/api/state 的 scheduler.holds 数据源，daemon 负责拼昵称）
  // 构造 opts 另认：dailySentMap（uid→北京日键的幂等账本，daemon 从
  // state/daily-activity.json 读入同一份对象）与 onDailySent(uid,key)（成功落盘
  // 回调）。每个账号开跑（任何腿）之前 runner 固定调一次 engine/daily.
  // reportDailyActivity：跳过/失败只写一行 job.log（「每日活跃：已上报 /
  // 今日已报过 / 上报失败：…」），绝不阻断腿、绝不 fail job。
  // 小程序次日锁（0.3.2）另认：mpLockedCodes(uid)->string[]（仍锁定的 code，
  // 引擎整条跳过）、onMPLock(uid,code,until,reason)（接取被上游锁拒时落盘）、
  // onMPClaimed(uid,code)（领奖成功时落盘）—— runner 在 growth 腿（2b）与 mp 腿
  // 把它们按账号透传给引擎（lockedCodes/onLock/onClaimed）。
}
```

`Step = {uid, nickname, leg, state:'pending|running|ok|skip|fail', detail, credit, energy, at}`

**时间必须可注入**：所有 sleep/now 走 `opts.sleep/opts.now`，测试里换成假时钟，保证「≥1 s 间隔」可断言、测试秒级完成。
**fetch 同样可注入**：runner/daemon 全程把 `opts.fetch` 透传给 upstream（daemon 亦接受 `startDaemon({fetch})`，并注入到快照刷新、手动领奖/接取/签到等每一路引擎调用），测试以假 fetch 替换全部上游调用，零真实网络。「任意两次上游调用 ≥1 s」在整条链路上成立由两道机制共同保证：腿内由 `makeCtx.breathe`、跨腿由 runner 每腿前补一拍 `gap`；跨路径（job 腿 × 快照刷新 × 手动操作 × token 刷新）由 §0.4 的全局节流器 `makeSpacer` 排队对齐——e2e 曾抓到后者缺失时 0ms 间隔的偶发失败，回归钉死在 `tests/upstream-spacer.test.mjs` 与 `tests-e2e/boundary-throttle.test.mjs`。

## 3. daemon HTTP API（前端唯一依赖；全部 JSON；**免密钥**）

鉴权（**用户明确要求「全部改成免密钥」**，局域网自建工具口径）：**所有路由一律不需要密钥**——包括
`POST /api/run`、`/api/stop`、`/api/task/claim`、`/api/task/accept`、`/api/checkin`、`/api/settings`、
`/api/account/toggle`、`/api/shutdown`、导入确认写盘（`confirm:true`）、含 token 的导出（`secrets=1`）、
SSE 与静态资源。鉴权由**网络边界**负责：默认只绑 `127.0.0.1`；绑定 `0.0.0.0`/`::` 即暴露到容器网桥/
局域网——同一局域网内任何主机都能触发批量任务、写入 `plugin-auth.json`（导入确认）、下载含
accessToken/refreshToken 的导出并关停守护进程（README 安全段如实写明，不粉饰）。

- **单一真相**在 `daemon.mjs` 的 `routeNeedsKey()`（导出供测试）：**恒返回 `false`**，函数注释写明
  「用户明确要求免密钥、局域网自建工具、鉴权由网络边界负责」。若将来要重新引入鉴权，只改这一处。
- `API_ROUTE_AUTH` 保留为**路由登记表**（每条 `{method, re, path, note}`）：任何新路由都必须登记进表；
  「全路由免密钥清单测试」（tests-shell/account-routes.test.mjs）遍历全表证明不存在需要密钥的路径。
- **向后兼容**：旧调用带 `Authorization: Bearer <…>` 或 `?k=<…>` 照常接受（不做任何校验、不报
  400/401），升级期平滑过渡；新集成不需要带。
- `state/daemon.json` 仍写 `key` 字段（0600；`index.mjs`/`lifecycle.mjs` 的探测逻辑与老看板依赖该
  字段存在），**但不再作为访问凭据，任何接口都不校验它**；`KEY_REQUIRED_MSG` 与一切「需要密钥」
  文案已删除，日志与静态兜底页如实描述「无鉴权，靠网络边界（默认只绑 127.0.0.1）」。

**纯国内版口径（用户明确要求「国际版账号彻底不出现」）**：daemon 的**列表/统计/快照/排程/运行/
单账号操作**统一经 daemon 侧唯一的取数过滤 `loadAccountsCn()`（只留 `provider === "workbuddy"`）；
`workbuddy-ai`（国际版）不进 `/api/state` 的 `accounts[]`、不进快照/汇总/统计、不进任何 job。
**过滤只发生在 daemon 使用侧**——`engine/store.loadAccounts` 行为不变（仍返回全部 workbuddy\*
条目：accountio 的导入合并与导出 `realm=intl` 逃生口要全量数据），**别把「只出国内版」的过滤
下沉进 store 层**。诊断计数：`/api/state` 顶层 `intlSkipped:{count,note}` 只给数量与说明，
绝不列出国际版账号内容（uid/昵称/域名都不给）。

**企业版同口径（issue #3）**：`acct.enterpriseId` 非空的企业版账号（provider 仍是 `workbuddy`）
没有成长任务与签到，与国际版完全同口径处理 —— 不进 `/api/state` 的 `accounts[]`（statePayload
的 accounts 过滤点追加企业版排除）、不进 `eligibleNow()`（`eligibleAccounts` 本就排除
`enterpriseId`）/ `/api/run` 缺省 uids / 排程选号 / 快照刷新 / 任何 job；单账号操作
（claim/accept/checkin/streak/run/toggle/快照点名 uid）经 `accountByUid()` 一律「找不到」，
显式点名如实失败（/api/run 混选时企业版被剔除、只点企业版回 400；单账号操作回
「找不到账号」）、绝不静默、零上游。诊断计数：`/api/state` 顶层 `enterpriseSkipped:{count,note}`
（与 `intlSkipped` 同形状，count=0 时字段保留；账号「不存在」/引擎未就绪时同为
`{count:0,note}`），note 只给数量与去向说明（「已忽略 N 个企业版账号：企业版没有成长任务与
签到，本插件只服务个人版」，N 为实际数量），绝不列出企业版账号内容（uid/昵称/域名/
enterpriseId 都不给）。两个计数按 provider 分域、各自独立：国际版只进 `intlSkipped`，
企业版只统计 `provider==="workbuddy"` 的条目，绝不互相重复计数。过滤同样只发生在 daemon
使用侧：导入/导出（§9，导出行本就带 `enterpriseId` 字段）与 `engine/store.loadAccounts`
仍可见企业版条目——**数据面不拦，使用面全拦**。

绑定：`127.0.0.1` 默认；链路 `options.listenAddress → WB_DAEMON_ADDR → --addr`，设 `0.0.0.0`/`::` 才对外
（**免密钥口径下这就是唯一的安全边界**：对外绑定 = 同一局域网内任何主机都能执行上文全部路由，
包括写入凭据与下载 token；README 安全段如实写明风险与建议；真实绑定 host 由 daemon 心跳写进
`daemon.json` 的 `host`，三处日志/提示同口径）。

配置端口来源：`options.port`（插件选项，经 `lifecycle.normalizePort` 归一，1–65535，
非法/留空 = 默认）→ `--port`/`WB_DAEMON_PORT` → 默认 `4390`；被占用顺延（+1..+9，再不行
随机端口）。**实际绑定端口可能因顺延与配置值不同**（`state.port` 已说明）；顺延结果不回灌
成偏好 —— `daemon.json` 里的 `port` 只是上次实际绑定的观察值，不是取值链的一环，下次启动
的期望端口仍按上面的来源链算（issue #5 回归口径）；实际绑定端口以 `daemon.json`（心跳写回）
与启动日志为唯一真相。

```
GET  /api/hello                 -> {name, version, pid, ready}
                                    // pid = 应答进程的 process.pid（2026-11 起）：探测方
                                    // （lifecycle.probeDaemon → daemon 拒双开门/B6 写前
                                    // 复查）据此做身份校验——「端口上应答的守护进程必须
                                    // 就是 daemon.json 记的那个」才算双开冲突；否则 bind
                                    // 后的自探（daemon.json 记着僵尸/复用 pid、端口正是
                                    // 本进程刚绑的）会被「有人应答即外来」的旧谓词误判成
                                    // 外来双开，新进程自己把自己劝退、永远起不来。老版本
                                    // hello 没有 pid 字段，探测方对缺 pid 的响应保守判
                                    // 冲突（升级期兼容口径）
GET  /api/state                 -> {serveUrl, bindHost, port, reachableHint,
                                    intlSkipped:{count,note},   // 只读诊断计数：国际版账号
                                    // 的数量与去向说明（note="本插件只服务国内版 workbuddy，
                                    // 国际版账号不列出、不参与任务、不默认导出"）；绝不列出
                                    // 国际版账号内容（uid/昵称/域名都不给）
                                    enterpriseSkipped:{count,note},
                                    // 只读诊断计数（issue #3）：企业版账号（provider===
                                    // "workbuddy" 且 enterpriseId 非空）的数量与去向说明
                                    //（note="已忽略 N 个企业版账号：企业版没有成长任务与
                                    // 签到，本插件只服务个人版"，N=实际数量；count=0 时
                                    // 字段保留）。与 intlSkipped 同形状同口径、各自独立
                                    // 计数；绝不列出企业版账号内容（uid/昵称/域名/
                                    // enterpriseId 都不给）
                                    accounts:[{uid,nickname,masked,domain,expiresInMs,expiresInDays,tasksEnabled,
                                             imported,eligible,
                                             credits,   // 该账号的积分缓存（state/credits.json 投影，
                                                        // engine/credits.fetchCredits 的 credits 形状，
                                                        // §2）；没拉过/缓存损坏 → null。只读投影：
                                                        // /api/state 绝不为此打上游
                                             snapshot:{tasks:[{code,title,description,acceptStatus,progress:{current,target},
                                             rewardCredit,rewardEnergy,jumpUrl,taskType,
                                             desktopOnly,unforgeable,reason,canAccept,canLight,pinnedExpertId,
                                             locked,lockedUntil,lockHint}],
                                             // locked/lockedUntil/lockHint —— 小程序链式任务次日锁
                                             //（0.3.2，三字段**始终存在**）：locked=true =
                                             // 现在不可接取；lockedUntil="YYYY-MM-DD"（北京
                                             // 日期，无锁 = ""）；lockHint 固定文案
                                             // "到第二天才能接取任务（<until> 起可接）"（无日期
                                             // = "到第二天才能接取任务"，无锁 = ""）。锁定项
                                             // canAccept 一律 false（其余字段不变）。
                                             // **主依据是上游清单自带的 locked/unlock_at**
                                             //（2026-11-07 实测上游直接下发；unlock_at 为带时区
                                             // ISO，Date.parse 后按北京日取，绝不 slice）；locked
                                             // 仅在 not_accepted 时为 true（accepted/claimed 不
                                             // 标锁）；上游 locked:false 覆盖 mp-locks 陈旧锁。
                                             // 仅旧缓存（无自身锁字段）回退 state/mp-locks.json
                                             //（§7；锁过期即解锁，until 当天即可用）
                                             energy,streak,days,updatedISO}}],
                                    // accounts[] 只含 provider==="workbuddy" 的国内个人版
                                    // 条目；国际版 workbuddy-ai 一律不出现（见上方纯国内版
                                    // 口径），企业版（enterpriseId 非空）同样不出现
                                    //（见上方企业版同口径）
                                    scheduler:{enabled,nextRuns[[leg,hour]],lastCycle,
                                               holds:[{uid,nickname,releasedAt}]},
                                    job:Job|null, stats:{creditsToday,energyToday,runs,
                                                        checkinCreditsToday},
                                    // stats.checkinCreditsToday（0.4.1，issue #6）：今日（北京日）
                                    // 签到收益的只读汇总，用于对账。口径见 §10.4「签到收益归位」：
                                    // 手签历史行（leg:"checkin"）与 magpie 本体账本
                                    // `<magpie 配置目录>/plugin-checkin.json`（auth.checkin /
                                    // settings.workbuddyCheckin 写入）**按账号取较大值**，同一天
                                    // 两边都有记录时绝不重复相加；creditsToday 已含这一份。
                                    settings:{claim,legs,gapMs,hours:{mp,buddy,travel,night},host:{chat,bill,web}}}
                                    // hours 只有 mp|buddy|travel|night 四个键（排程不再触发
                                    // growth，§7/§8）；旧 settings.json 里的 hours.growth
                                    // 在读取时丢弃。**默认全部 [] = 默认不排任何腿，留空
                                    // 即不排**（0.3.2：某条腿显式配了小时才自动跑；用户
                                    // settings.json 里写空的腿保持空，不会被默认值复活）。
                                    // legs（手动默认腿）仍可含 growth。
                                    // bindHost/port/reachableHint：守护进程真实绑定的 host 与端口
                                    // （host 来自 daemon.json，由 daemon 心跳写入；port 为实际绑定端口，
                                    // 被占用顺延后可能与配置值不同）。bindHost 为 0.0.0.0/:: 时
                                    // reachableHint = 「仅容器网桥/局域网可达，请用 SSH 隧道或局域网地址访问，
                                    // 切勿发布到公网」（lifecycle.bindHint 的同一句口径），否则为 ""。
                                    // 两个字段保留原语义（向后兼容），但不再是前端显示地址的来源。
                                    //
                                    // serveUrl：接口保留的访问地址，形如
                                    // http://192.0.2.10:4390/。0.0.0.0/:: 是监听值不是访问值，
                                    // serveUrl 绝不返回它们。看板 UI 已整块移除地址块，
                                    // 不再展示/复制 serveUrl；字段留给宿主、CLI 与其他集成使用。
                                    // 取值链按序取第一个可用项：
                                    //   ① 当前请求的 Host 头——用户实际用来访问的地址，最准确
                                    //     （显式端口进 URL；无显式端口 = 走 80/默认映射，URL 不带端口）
                                    //   ② 环境变量 MAGPIE_PUBLIC_URL（magpie 对外共享地址，运维显式声明）
                                    //     的 hostname + 守护进程自己的端口（不用该 URL 里的端口）
                                    //   ③ bindHost（仅当是具体地址，0.0.0.0/:: 通配不用）
                                    //   ④ 兜底 http://127.0.0.1:<port>/
                                    // Host 头是外部输入，必须过白名单（daemon.sanitizeServeHost）：
                                    // 字符集只允许 字母数字 . - _ [ ] :，总长 ≤255、host ≤253，
                                    // 端口 1-65535 无前导零；host 部分必须是 IPv4 字面量 | localhost |
                                    // 单标签 LAN 主机名 | [IPv6] 字面量，带点的非 IPv4（evil.com 这类
                                    // 公网/伪域名）与含 0.0.0.0/::/* 的值一律拒绝、落到下一级。
                                    // MAGPIE_PUBLIC_URL 是配置输入，放行公网域名，但同样拒绝通配/
                                    // 监听值（IPv6 字面量经 URL 规范化必含 ::，同样拒绝落级）。
                                    // serveUrl 只含 scheme://host[:port]/——**绝不拼入 key
                                    // 或任何查询串**，也绝不返回含 0.0.0.0/::/* 的地址（daemon 的 key
                                    // 字段绝不出现在任何响应、页面或日志里，它只在 state/daemon.json，
                                    // 0600，向后兼容保留、不是访问凭据——API 全部免密钥）。
                                    // description = 上游原文说明（`description || task_desc`，截断 300 字，
                                    // 0.3.3 起投影）：不可自动化 / 需桌面端的行靠它说清「到底要做什么」
                                    //（例：skill_share「升级到电脑端 5.9.0+…」），此前被投影丢掉、看板只剩
                                    // 「未收录任务」一句。普通可自动化任务不展示它。
                                    // snapshot.tasks 的字段名 = §2 的规范 Task（daemon 只做投影，不猜第二种拼写）；
                                    // acceptStatus 是上游字符串状态（"not_accepted"|"accepted"|"completed"|"claimed"）
                                    // P0-2 判断字段（六个都出自 engine/taskkind.resolveTaskKind，
                                    // 与 fetchTasks 的 unforgeable/reason、流水线决策同一判断源；
                                    // 前端据此渲染，不要再用 jumpUrl 非空猜「需桌面端完成」——
                                    // 真实数据 19 项全部有非空 jumpUrl）：
                                    //   desktopOnly —— DESKTOP_ONLY_TASKS 命中
                                    //     （目前只剩 Buddy_App_QQ 这类伪造事件不推进、
                                    //     领奖必 400 的；Library_read 已改走 web 点击
                                    //     事件、RichMeow 已改走 6 条桌面会话事件链、
                                    //     Buddy_App 已改走 5 条 buddyapp_* 桌面事件链，
                                    //     均**不在**此列），
                                    //     与 jumpUrl 形状无关
                                    //   unforgeable / reason —— 已有语义沿用（spec.unforgeable；
                                    //     未收录任务也是 unforgeable:true + reason:"未收录任务"）
                                    //   canAccept —— 现在就能进「接取」= not_accepted && 非 auto
                                    //     && !unforgeable（与引擎 needsAccept 同口径；desktopOnly
                                    //     不挡接取，引擎会接但不点亮）
                                    //   canLight —— 引擎能/会用事件点亮 = kind 可自动化 && 状态可
                                    //     推进（accepted，或 auto 的 not_accepted/accepted）；
                                    //     desktopOnly / 未收录一律 false；black_cat 的 23:00–08:00
                                    //     夜间窗口是运行时判断，不含在内
                                    //   pinnedExpertId —— 非空 = 事件 id 钉死该专家（TASK_SPECS 钉死
                                    //     或 jump_url 派生）；空串 = 不钉 id（expert/team 类走池子
                                    //     轮换，其它 kind 无专家 id）
                                    // 快照缓存（state/snapshots.json）落盘「投影前」的规范 Task +
                                    // snapVersion 版本戳；/api/state 读取时一律用 snapTask 现场重投影
                                    //（读取路径是投影的唯一出口）：旧版 8 键缓存靠重算无损升级（缺的
                                    // 6 个判断字段绝不以 undefined 下发），版本不符且条目缺投影所需
                                    // 字段、无法无损重建时整份 snapshot 返回 null（前端显示「快照已
                                    // 过期，请刷新」；宁可空，不可错）。判断永远来自引擎投影，前端
                                    // 不得按 jumpUrl 形状自行猜桌面端/专家 id（真实数据 19/19 都有
                                    // 非空 jumpUrl，猜了必错）。
                                    // snapshot.energy / streak / days 的读径与 engine 同一口径
                                    // （P1 实测 2026-10-31，两真实账号验证）：energy = data.balance
                                    //（GET /v2/activity/growth/energy），streak/days = data.streak.days
                                    //（GET /activity/growth/streak）；daemon 只认这一种拼写，
                                    // 不做多拼写回退链。
                                    // 0.3.3 起 scheduler.holds 已移除：403/11140 账号改为顶层
                                    // frozen:[{uid,nickname,at,code,message}]（§10.3/§10.5），
                                    // 不再有 releasedAt —— 冻结不会自动恢复
                                    // tasksEnabled 为生效值：accounts.json 显式条目 > engine/store 的
                                    // tasks-accounts.json > 缺省 true
                                    // imported = 该账号行来自 JSON 导入（§9）：importedFrom 标记 ||
                                    // 本插件导入台账 state/hub-imports.json。尽力而为的展示标记
                                    // （magpie 覆写会抹标记、删 state 会丢台账），不作判断依据
                                    // expiresInMs = token 原始剩余毫秒（exp - now，可为负 = 已过期）；
                                    // expiresInDays = ceil 口径的天数（Math.max(0,…)），token 还剩
                                    // 2 小时时会显示 1 —— 区分「不足一天」必须用 expiresInMs。
                                    // 两者在 expires 未知（=0）时均为 null。
POST /api/run                   body {uids?:string[], legs?:string[], claim?:bool,
                                      codes?: string[] | {[uid]: string[]}} -> {job:Job} | 409 {error:"busy"}
                                    // codes —— 任务级勾选（只在 growth 腿生效，CONTRACT §6/§7）：
                                    //   不传 → 全部任务（兼容现状）
                                    //   数组 → 对 job 内每个选中账号都只做这些 code
                                    //   对象 → 按 uid；未出现的 uid 或空数组 = 该账号全部任务
                                    // 归一化在 daemon.startJob 完成（runner spec.taskCodes:
                                    //   {uid:string[]}|null）：每个 uid 的清单去重、只留非空
                                    //   字符串、上限 500；空清单/非法类型一律忽略（落 null），
                                    //   绝不 500。job.spec 透出归一后的 taskCodes。
POST /api/stop                  -> {job:Job}                                  // 取消当前 job
POST /api/task/claim            body {uid, code} -> {ok, credit, energy, reason}
POST /api/task/accept           body {uid, codes[]} -> AcceptResult
POST /api/checkin               body {uids?:string[]} -> CheckinResult[]     // 仅手动，社区插件负责自动签到
POST /api/settings              body 部分 settings -> 新的 settings（写 state/settings.json）
POST /api/accounts              -> 重新读 plugin-auth.json -> {count, eligible, added[], removed[]}
                                    // 纯国内版口径：count = provider==="workbuddy" 的条目
                                    // （含 API key，不参与任务；国际版不计入、不出现）；
                                    // eligible = 可参与任务的 OAuth 账号数（engine.store.eligibleAccounts 口径）
GET  /api/accounts/export?realm=cn|intl&secrets=0|1&uid=a,b&download=1
                                    -> {format:"workbuddy-accounts",version:1,
                                        exportedAt:"YYYY-MM-DD HH:MM:SS",count,accounts:[hub 形状行]}
                                    // hub /accounts/export（wb_proxy.py:19314）移植；语义/文件名/404
                                    // 规则与脱敏行为见 §9；纯国内版口径：不带 realm 只出 cn，
                                    // 显式 realm=intl 才出国际版（逃生口，UI 不提供）；
                                    // secrets 缺省/secrets=1 含 token 真值，secrets=0 脱敏
POST /api/accounts/import       -> 预览/确认两段式（body 形状、响应形状、错误码见 §9）；
                                    // 预览与确认都不需要密钥（免密钥口径）
POST /api/account/toggle        body {uid, tasksEnabled:bool} -> account 行（同 /api/state 的 accounts[] 元素）
                                    // 「参与任务」开关（hub 的 task_active）：写 state/accounts.json 并回读；
                                    // 400 缺 uid / tasksEnabled 非布尔，404 账号不存在；
                                    // 不挡运行中的 job（runner 启动时已定名单，只影响下一轮筛选）
GET  /api/jobs/:id              -> Job
GET  /api/credits?uid=<uid>&refresh=0|1
                                    -> 200 {ok:true, uid, nickname, credits}
                                    | 200 {ok:false, uid, nickname, error, needRelogin?, credits?旧缓存}
                                    | 404 {error}   // uid 找不到 / API key / 已停用 →
                                                    //   "找不到可参与任务的国内版账号：<uid>"
                                                    //   （可参与口径与 eligibleAccounts 一致；
                                                    //   intl 与企业版账号在 accountByUid 里就已经
                                                    //   是「找不到」）；
                                                    //   企业版（enterpriseId 非空，issue #3）→ 专属
                                                    //   文案 "企业版账号没有成长体系（无任务与积分
                                                    //   查询），已从看板隐藏；如需查看请在 magpie 里
                                                    //   切换个人版账号"（说清「为什么看不到」与
                                                    //   「去哪里看」，绝不泄露昵称/域名等额外信息）
                                    | 409 {error:"busy"}  // 要拉取时 job 在跑（或已在拉取中）
                                    | 503 {error}   // 引擎不可用
                                    // 国内版「积分余额 + 套餐权益包明细」（看板 剩余/总额 与明细
                                    // 弹窗的数据源；engine/credits.fetchCredits，§2）。只读，
                                    // 绝不发布 token。缓存：
                                    //   · state/credits.json（{uid: credits}），启动读入，损坏/
                                    //     非对象按 {}；成功拉取后原子写回（writeJson tmp+rename）；
                                    //   · 缓存 < CREDITS_TTL_MS（10 分钟）且未要求 refresh → 直接
                                    //     回缓存，一次上游都不发；
                                    //   · 需要拉取时若 runner.current() 存在（job 在跑）→ 409 busy，
                                    //     避免和 job 抢节流窗口；但「有缓存且未 refresh」时仍直接
                                    //     回缓存（哪怕已过期）——展示优先，绝不硬闯；
                                    //   · refresh=1/true/yes → 无视 TTL 强制拉取（busy 时仍 409）；
                                    //   · 上游失败 → 200 {ok:false,...,needRelogin?}，旧缓存保留
                                    //     （不清掉）并随响应一并带回（credits 字段，若有）；
                                    //   · 拉取成功后广播 SSE {kind:"credits", uid}（可选，前端不依赖）。
GET  /api/usage?uid=<uid>&days=<1-90>&refresh=0|1
                                    -> 200 {ok:true, uid, nickname, days:<窗口长度>,
                                            usage:{startTime, endTime, totalCredit, count,
                                                   unparsed, days:[{date,credit,count}],
                                                   models:[{model,credit,count}], truncated?,
                                                   updatedAt, updatedISO}}
                                    | 200 {ok:false, uid, nickname, days, error,
                                           needRelogin?, usage?<旧缓存>}
                                    | 400 {error:"days 必须是 1–90 的整数"}
                                    | 404 {error}   // uid 缺省 = 第一个可参与账号；找不到 / API key /
                                                    //   已停用 → 与 /api/credits 同一段 404 文案；
                                                    //   企业版同 /api/credits 的专属文案
                                    | 409 {error:"busy"} | 503 {error}   // 同 /api/credits
                                    // 积分用量明细（B6，前端唯一依据，engine/usage.mjs）：
                                    //   · 请求：uid 缺省 = 第一个可参与账号；days 限 1–90（缺省 7），
                                    //     表示「最近 N 天（含北京今天）」；refresh=1/true/yes 无视 TTL；
                                    //   · usage.days 是**北京日分桶数组** [{date:"YYYY-MM-DD",
                                    //     credit,count}]（日期升序；「命名约定」——窗口长度在响应顶层
                                    //     的 days，两者刻意同名不同义，别混）；usage.models 按
                                    //     credit 降序；usage.count/unparsed 是行数与 requestTime
                                    //     解析失败行数（解析失败的行只计入总数不参与分桶）；
                                    //   · usage.startTime/endTime = 查询窗口两端（北京时间
                                    //     "YYYY-MM-DD HH:MM:SS"，北京今天 -(N-1) 天 00:00:00 ～ 现在）；
                                    //   · truncated:true = 上游翻页达上限（10 页 × 100 行）仍未到底，
                                    //     结果可能不完整（如实标记，绝不静默截断）；
                                    //   · **隐私红线**：上游行的 input/inputTrunc 字段是 prompt 原文，
                                    //     引擎归一化时已显式丢弃（engine/usage.mjs 白名单制）——本响应、
                                    //     state/usage.json 落盘、日志里都只可能出现聚合字段，前端不得
                                    //     也不需要请求原文；
                                    //   · 缓存 state/usage.json（{uid:{days,summary,updatedAt,
                                    //     updatedISO}}），TTL 10 分钟（CREDITS_TTL_MS，与 /api/credits
                                    //     同口径）；**days 是缓存键的一部分**（days 不同 = 没有对应
                                    //     缓存，直接重新拉）；缓存命中绝不打上游；job 在跑时
                                    //     refresh=1 → 409（同 credits）；有缓存且未 refresh 时
                                    //     直接回缓存（哪怕已过期）；
                                    //   · **只有显式请求才打上游**：/api/state 绝不顺带调用它，
                                    //     也没有 accounts[].usage 投影（看板需要时自己 GET 本路由）。
GET  /api/history?limit=200     -> 每次尝试一行（对齐 hub 的 /activity/history）
                                    // 行的 leg：job 的腿名（growth/mp/campaign/streak/buddy/
                                    // travel/night）之外，0.4.1 起多一种 "checkin"（每日签到，
                                    // 见 §10.4）—— 它**不是可排程/可批量跑的腿**，不进 LEGS，
                                    // 只是历史记账行；看板 LEG_NAMES 给它中文名「每日签到」。
                                    // checkin 行不带 jobId（签到不是一次「运行轮次」，不能让
                                    // stats.runs 虚高），trigger 恒为 "manual"。
                                    // 行的 trigger 口径：来自 job.spec.trigger（"schedule" |
                                    // "manual"），看板「触发」列据此显示 排程/手动 —— 触发方式
                                    // 住在 spec 上（旧版误读 job 顶层 trigger，真实引擎没有该
                                    // 字段，曾把排程行全写成 manual）；兼容旧式外壳挂在 job 顶层
                                    // 的 trigger，非法值/缺失一律按 "manual"，绝不透出第三种拼写。
                                    // 已写入的旧行不迁移（无法可靠回溯）。
GET  /api/events                -> SSE：{kind:'job'|'step'|'log'|'scheduler', ...}
其余未知 /api/* 路由            -> 404 {error:"未知 API：<METHOD> <path>", hint}
                                    // error 原文逐字不变（既有测试与前端按原文断言/匹配），
                                    // 只追加 hint 指路重启（issue #3 的真实症状：看板比
                                    // 守护进程新时，旧进程没有新路由如 GET /api/streak，
                                    // 用户看到「未知 API」一头雾水）—— hint =
                                    // "守护进程可能还在跑更新前的旧代码：在 magpie 里关掉
                                    // 再开启本插件即可重启（看板顶栏「停止守护进程」后
                                    // 重开也行）"
其余 GET /                      -> dashboard/index.html（静态，同源，无构建）
```

SSE 事件是看板实时进度的唯一来源；断线时看板回退到 `GET /api/state` 轮询 3 s。

缓存口径：静态资源与全部 API 响应一律 `Cache-Control: no-store`（局域网自建看板迭代频繁，
「重载即最新版」是默认行为；刻意不发 `ETag`/`Last-Modified`，no-store 之下条件请求只增加新的
失效模式）——唯一例外 `GET /api/events` 保持 `Cache-Control: no-cache`（no-store 的 SSE 长连接
在部分代理下会断流）。取舍细节以 `daemon.mjs` 的 `json()`/`serveStatic` 注释为单一真相。

## 4. 生命周期（「跟随 magpie」+「插件管理里启停生效」）

- `index.mjs` 被宿主加载时（= 插件已启用且 magpie 用到了它）：
  1. 读 `state/control.json` 的 `desired`（`'on'|'off'`）；
  2. `desired!=='off'` → `ensureDaemon()`（0.3.8 起，issue #5）：期望端口 = 显式传入的 `port`（插件选项 `options.port` 经 `normalizePort` 归一，非法/未传 = 默认 4390）——**绝不取自 daemon.json**（它的 `port` 是上次实际绑定的观察值/复用探测线索，不是偏好，顺延结果不回灌）。先探测 `daemon.json` 记的守护进程是否健康（`pidAlive` + `probeDaemon`）：健康则复用并返回（实际端口 ≠ 期望端口时打一行日志说清，绝不重启它）；不健康才 spawn `Bun.spawn([bunPath,'daemon.mjs'], {detach:true, stdio:'ignore'})`，env 传 `WB_CONFIG_DIR`、`WB_DAEMON_KEY`、`WB_DAEMON_PORT`（= 期望端口，顺延由 daemon 侧自行处理）；
  3. 宿主重启保护（issue #9）：守护进程按 state 目录全局单例，宿主退出时不主动关闭共享守护进程（由守护进程四重自退守卫接管；`shutdownDaemon` 校验目标 `pid` 防止误杀）。宿主内设 3s 复用复查与 30s 轻量保活巡检（`.unref()`），检测到守护进程意外消失且非 `off` 状态时自动拉起；本插件自身版本升级时由 `ensureDaemon` 平滑替换旧版本守护进程。
- `daemon.mjs` 自持生命周期，不依赖宿主存活假设：
  1. 每 10 s 读 magpie `plugins.json`：本插件条目 `off:true` → 优雅退出；
  2. 每 15 s TCP 探测 magpie（`MAGPIE_ADDR`/`127.0.0.1:3425`，失败再试 3430）：连续 4 次失败（magpie 停了）→ 退出；
  3. 每 5 s 刷新 `state/daemon.heartbeat`（mtime）+ 写 `state/daemon.json`（pid/port/key/version）；
  4. 收到 `/api/shutdown` 或 `control.json.desired==='off'` → 停排程、停 job、退出。
- 看板的「停止/启动」按钮 = 写 `control.json` + 让 daemon 自杀/由下次宿主加载或 CLI 拉起。
- `control.json` 是唯一意图来源；崩溃重启后按它决定要不要跑，避免僵尸守护进程。

## 5. 不声明 provider（只提供页面与 MCP 工具）

**本插件不声明 provider**：`index.mjs` 的 hooks 只有 `tool`（契约 §6），没有 `auth` / `config`。
历史：早先版本声明过一个无模型 provider「workbuddy-tasks」（`models:{}`）只为给 magpie 一个
加载理由；但它让 magpie 在供应商卡里显示「未登录」+ 登录按钮——用户既不需要也无法为它登录
（任务凭据永远共享读 magpie 已登录的 workbuddy 账号），纯造成困惑，已移除（连带 `auth.usage`、
`PROVIDER_ID` 等死代码）。后果与口径：

- magpie 的「供应商」列表不再出现本插件，没有任何「登录/添加账号」入口——这是预期行为；
- 对话链路照旧全权归 `@magpie-community/opencode-workbuddy-auth`（`workbuddy` / `workbuddy-ai`
  两个 id 我们本来就不碰，铁律 §0.1；provider id 撞车才会变 `-plugin` 后缀的顾虑随之消失）；
- **加载理由**：插件仍有 `package.json` 的 `magpie.page`（入口卡），且不是「只有页面」的插件——
  `tool` 钩子在，magpie 仍会为工具启动插件宿主、调用 `index.mjs` 的入口函数，
  `ensureDaemon` 生命周期（契约 §4）因此照常运转；
- `auth.checkin` 与 `auth.usage` 随 provider 一起不存在（每日签到归社区插件；用量数字看板与
  `workbuddy_tasks_status` 工具都有）。

## 6. `tool` 钩子（MCP `/mcp/magpie/tools`，单次执行上限 55 s）

```
workbuddy_tasks_status()                 -> 账号/排程/当前 job 摘要（纯文本）
workbuddy_tasks_run(uids?, legs?, claim?, codes?) -> 启动 job，立即返回 job id（不等待）
                                            // codes?: string[] —— 任务级勾选，对所有选中
                                            // 账号生效（= §3 的数组形状，daemon 归一化）
workbuddy_tasks_wait(jobId, maxSeconds?)  -> 轮询到完成或超时，返回进度与结算
workbuddy_tasks_list(uid?)                -> 任务表（code/标题/接取状态/进度/奖励）
workbuddy_tasks_claim(uid, code)          -> 单个领奖
```
工具只走 daemon 的 HTTP API（`http://127.0.0.1:<port>`），自己不执行长任务——55 s 装不下一轮批量。

## 7. 上游要点（引擎必须逐字遵守，细节以 `engine/constants.mjs` 落地）

- 聊天侧：`GET {chat}/v2/activity/growth/tasks`、`POST .../tasks/accept`（`{task_codes:[...]}`，20 一批）、
  `POST {chat}/activity/growth/tasks/{code}/claim`（HTTP 400「task not completed」→ 试一次 web 回退）、
  `POST {chat}/v2/report`（**body 是事件数组**）、`GET {chat}/v2/activity/growth/energy`、
  `GET {chat}/activity/growth/streak`（另有 `data.streak.makeup_dates` / `data.launch_date` /
  `data.streak.next_tier|next_tier_remaining` / `data.makeup_cards.max` / 
  `data.redemption_status.remaining_days`，2026-11-16 真机实测）、
  `GET {chat}/activity/growth/heatmap`（`data.cells` 365 格全量一年 + `data.today{date,score,
  is_active,status_text}` 服务端今天）、
  `POST {chat}/activity/growth/makeup-cards/use`、`GET .../lottery/summary`（**B2 回退源
  `/activity/growth/lottery/chances` 的 `data.balance`，真机两源一致**）、`POST .../lottery/draw`、`POST .../redeem`、
  猫猫：`GET .../buddy/travel/status|config`、`POST .../buddy/travel/depart`（body `{location_id}`）、`POST .../buddy/travel/claim`。
- **Buddy 选中态（B8，engine/buddy.mjs）**：`GET {chat}/activity/growth/buddy/info` →
  `data.buddy{instance_id,name,personality,rarity,...}`（**这就是当前选中的 Buddy**）、
  `GET {chat}/activity/growth/buddy/list` → `data.buddies[]`、`data.count`（每项含
  `current_buddy`(bool)、`instance_id`、`template_id`、`source("gacha")`、`acquired_at`、
  `rarity`；2026-11-16 真机实测）；`POST {chat}/activity/growth/buddy/switch` body
  `{instance_id}`（⚠️ **body 形状来自 WorkDaddy 参考、尚未真机验证** —— 上游若要求
  别的键名会失败并如实报错，绝不静默换形重试）。选中态口径见 §10.9。
- **Buddy 盲盒（engine/buddy.mjs，独立腿，消耗成长能量）**：
  **先过旅行状态门（A4）**：`GET {chat}/activity/growth/buddy/travel/status` 读
  `data.state` —— **开盒会覆盖在途旅行记录**（兄弟实现实测），只有 `idle` 才开；
  `traveling`/`arrived`/查询失败/未知 state 一律 ok:true 跳过并写明原因，绝不发
  open（跳过永远比冒险开盒优先；idle 的 `daily_limit_reached` 是旅行的每日名额，
  与开盒无关）。然后
  `GET {chat}/v2/activity/growth/buddy/quota` → `data.affordable`（还能开几个）/
  `data.max_open_count`（单次上限）；`affordable<=0` → ok:true +「成长能量不足以开启
  Buddy 盲盒」，**绝不发 open**。`count = min(affordable, max(1, max_open_count))`，
  `POST {chat}/v2/activity/growth/buddy/open` body `{count, client_token:<randomUUID>}`；
  成功解析 `data.buddy || data.name || data.buddies`（数组 join）。**不领积分、不加
  credit**——本腿的产物只有 logs/opened。403/11140 → restricted 透传（runner 冻结账号，§10.5）。
  腿顺序在 travel 之前（开出的 Buddy 可被旅行使用）；A4 状态门已保证开盒只发生在
  idle，腿序无需调整；排程窗口可配但默认
  `hours.buddy=[]`（不给明确授权绝不自动花能量）。
- **微信小程序链式任务（engine/miniprogram.mjs，Sequential_Tasks_1–6 + school_season）**：
  清单/接取/领奖走同一批 growth 端点但带 **MP_HEADERS**（`X-Client-Platform:
  miniprogram` + MicroMessenger UA）；事件上报打 chat 域 `/v2/report` 但头 = chat
  头族 + **MP_REPORT_HEADERS**（`X-Client-Product: workbuddy-mp`、
  `X-Client-Platform: mp-weixin`、`X-Platform: wechatmp`、`X-Client-Version: 2.4.0`），
  事件体逐条合并 **mpBase**（`ideType:"WorkBuddy_MP"`、`extName:"workbuddy-mp"`、
  `platform:"mini_program"`、`machineId:"mp-<uid 前 16 位|guest>"`、
  `timezone:"Asia/Shanghai"`、`os:"android"/osVersion:"14"/arch:"arm64"`、userId/
  userNickname/timestamp）。per-code 事件（hub 937c179 逐字）：1/3/6/school =
  `chat_request_send`（`agentName:"mp"`、`agentType:"main"`、带
  `codebuddy.session_id`/`codebuddy.conversation_request_id` 点键名）；2 =
  `expert_actual_use`（id/name `WorkspaceBuilder`、`expertTitle:"工作台搭建师"`、
  `type:"send_message"`、`extVersion:"2.2.8"`）；4 = `automated_task_create_suc`
  （`mode:"CLOUD"`、`name:"每日任务提醒"`、`scheduleType:"daily"`）；5 = chat_request_send
  + `requestModelId:"glm-5.2"`/`requestModelName:"GLM-5.2"`。整个 need 的事件一次
  report 发完（不逐条轮询进度），等 1.5s 直接领，领不到顺延下轮。web 侧的
  `Sequential_Tasks_7`（PC灵感功能，playbook 双事件）在 TASK_SPECS，不在 MP_TASK_SPECS。
  **2026-11-11 生产实测：ST7 同时出现在 web 清单与 MP 清单**（两份原始 JSON 均带
  `accept_status`/`locked`/`unlock_at`，MP 侧 jump_url 是 settings 桌面下载页）——
  `isMPCode` 的前缀兼容分支**排除 TASK_SPECS 命中**，ST7 在两条链路里都只按 web
  playbook 任务处理：MP 清单过滤直接无视它（不进「发现 N 个小程序任务」），daemon
  doAccept/doClaim 分流归 web 组，执行走 tasks.buildEvent 的 playbook 双事件链。
  **小程序任务进任务快照/看板（0.3.0 起，生产实测 MP 清单 12 项含
  Sequential_Tasks_1）**：daemon.refreshSnapshots 在 web fetchTasks 之后用
  `fetchMPTasks`（MP_HEADERS）再拉一份 MP 清单，**只合并 web 清单里没有的 code**
  （同一 code 以 web 清单为准，绝不重复/覆盖 web 状态）；MP 拉取失败只记日志，
  不影响 web 快照。判定走 taskkind 的 `source:"mp"` 分支（MP_TASK_SPECS 命中或
  `Sequential_Tasks_` 前缀 → kind:"mp"、desktopOnly/unforgeable=false、
  canAccept=not_accepted、canLight=accepted，TASK_SPECS/jump_url 优先级不变——
  Sequential_Tasks_7 永远是 playbook）。单账号操作同样分流：`/api/task/accept`
  按 `isMPCode` 把 codes 分成 web/MP 两组分别用 `acceptTasks`/`acceptMPTasks`
  （结果合并，形状不变）；`/api/task/claim` 对 MP code 用 `claimMPTask`，否则
  `claimTask`。引擎侧防御：tasks.progressTask 对 kind:"mp" 一律跳过 web 事件构造
  （「小程序任务由小程序链路处理」）。runGrowthTasks 2b 在普通任务之后、猫猫旅行
  之前调用，`opts.mpTasks===false` 可关，`opts.codes` 勾选只
  处理 MP 交集（交集为空连清单都不拉），缺失警告用 `MP_TASK_CODES` 过滤防误报。
  **mp 独立腿（0.3.2）**：JobRunner 的 LEG_ORDER 增至 growth→mp→buddy→travel→night，
**0.3.3 再增至 growth→mp→streak→buddy→travel→night（`streak` 见 §10.1）**，
  mp 腿直接调 `runMiniProgramTasks`（codes 勾选、restricted、收益/lit/claimed 计入
  totals 与 growth 腿同口径，step detail 取最后一条日志）；同一次 job 同时含
  growth 与 mp 腿时，growth 腿传 `mpTasks:false`（2b 关闭）—— 小程序任务只由 mp
  腿跑一遍；只有 growth 腿时保持原 2b 行为。
  **次日锁（0.3.2 修订：2026-11-07 只读实测——上游清单本身就带锁字段，实测账号 B 的
  Sequential_Tasks_3 为 `"locked": true, "unlock_at": "2026-11-08T00:00:00+08:00"`、
  实测账号的 Sequential_Tasks_2 为 `"locked": false`（not_accepted，当天已解锁）；
  2026-11-11 再实测：**web 清单任务同样带锁字段**——Sequential_Tasks_7 为
  `"locked": true, "unlock_at": "2026-11-12T00:00:00+08:00"`）**：
  - **主依据 = 任务自身字段**：fetchMPTasks 与 fetchTasks 都把 locked/unlock_at
    原样归一进规范 Task（缺失归一 false/""）并随 cacheTask 落盘；snapTask 投影时任务带自身锁
    信息（locked 是布尔或 unlockAt 非空）→ **以上游为准**，locked 仅在
    not_accepted 时为 true（accepted/claimed 绝不标锁），lockedUntil 由 unlock_at
    解析为北京日（Date.parse + 北京日，绝不 slice），解析失败回退 mp-locks 的
    until；上游 `locked:false` 必须能覆盖 mp-locks 里的陈旧锁；仅旧缓存（无自身
    锁字段）回退 mp-locks 锁表。**没有任何「按领奖日期推断链式锁」的逻辑**
    （inferMPLockChain 已删——它会把手动/旧版本已领奖的历史任务多锁一天）；
  - mp-locks.json 只剩两个防御/过渡用途（`{locks:{uid:{code:{until,reason,at}}},
    claims:{uid:{code:"YYYY-MM-DD"}}}`，原子写、启动归一、损坏条目逐条丢弃）：
    ① accept 被上游锁拒时从失败消息（`parseMPLock`，容忍中文/空白）解析落盘的
    显式锁（onLock 回调 + doAccept 防御性二次解析，兼容假引擎/旧引擎）；
    ② doClaim/onClaimed 领奖成功给下一环（Sequential_Tasks_N 的 N+1，N<6）记
    「明天」的即时锁 —— 只在旧缓存回退路径可见，下一次快照刷新后必被上游字段
    覆盖。`until > 北京今天` 才算生效（**until 当天即解锁**），同一 code 取更晚；
  - runner 经 mpLockedCodes/onMPLock/onMPClaimed 透传给 growth 2b 与 mp 腿：
    执行时双来源锁定任务整条跳过（不进接取批次、不点亮、不领奖，日志「⏳ …到
    第二天才能接取任务，跳过」）—— 清单自带 t.locked===true（上游权威）与
    lockedCodes 台账任一命中即跳，claimed 优先判断不被锁挡「已领奖」日志；
  - 投影：snapTask(t, lock) → `locked/lockedUntil/lockHint` 三字段始终下发（§3），
    锁定项 canAccept=false。
- 计费侧：`POST {bill}/billing/meter/claim-gift|claim-compensation`、
  `POST {bill}/billing/meter/daily-checkin`（**B1 兜底链**：404/网络失败才换
  `{bill}/v2/billing/meter/daily-checkin`，再不行两域互换一次，见 §10.4）、
  `POST {chat}/v2/billing/meter/checkin-activity-status`（**待验证，暂不接入** ——
  语义未实测可能是写操作，绝不盲发，§10.4）。
- **积分用量明细（B6，只读）**：`POST {bill}/billing/meter/get-user-request-usage`
  body `{startTime:"YYYY-MM-DD HH:MM:SS", endTime:同, pageNum, pageSize}`
  （**北京时间、秒精度、camelCase**）。**响应外壳（2026-11-16 二次真机实测，与
  get-user-resource 的腾讯云 PascalCase 壳不同族）**：`data.total`（number，命中总数，
  **唯一的「还有没有下一页」依据** —— 翻页判据 `total > pageNum*pageSize`，没有
  pageNum 回显/hasMore/totalPages）+ `data.data[]`（行数组）。行 = `requestId(string),
  credit(number 浮点), model, client, requestTime(19 位**北京时间裸串** "YYYY-MM-DD
  HH:MM:SS"), agentPurpose, appType, subscribeType` **以及 `input`/`inputTrunc`
  = prompt 原文** —— 归一化白名单制只保留前六字段，**input/inputTrunc 一律丢弃**
  （隐私红线，绝不透传/落盘/回显，engine/usage.mjs 文件头）；requestTime 分桶手工拆
  日期段即北京日（绝不过 new Date() 的宿主时区，UTC 容器会串日；带偏移 ISO 也认）。
  行提取以 `data.data` 为准、旧猜测外壳链（`Response.Data.Records` 等）兜底；外壳
  全不命中时 error 带「实际外壳键 + 已试路径」（`外壳形状不符：data 键=[…]，
  已试路径=[…]`）。路由与缓存口径见 §3 `/api/usage`。
- **积分余额（只读，engine/credits.mjs，wb_accounts._fetch_credits_cn_detailed 口径）**：
  `POST {bill}/billing/meter/get-user-resource-summary`（body `"{}"`）、
  `POST {bill}/billing/meter/get-user-resource-free-packages`（`{PackageCodes,PageNumber:1,PageSize:200,Status:[0]}`）、
  `POST {bill}/billing/meter/get-user-resource-paid-packages`（`{同上, Status:[0,3], NeedRenewInfo:true}`）；
  头族 = billing 头 + `X-Client-Platform: web`；PackageCodes 取 summary `data.Packages[].PackageCode`
  去重，free/paid 单个失败忽略该来源。到期语义：优先认 `DeductionEndTime`（epoch ms，积分到这个点
  不能再抵扣即作废；免费包/体验版的 `CycleEndTime` 只是每月计费边界，两者能差 8 年），>730 天按
  「不过期」处理（上游拿远超真实周期的哨兵值表示永不过期）；**naive 字符串时间一律按北京时区
  (+08:00) 解析**（容器时区可能是 UTC，绝不能当本地时间）。summary 无 `IsPaidUser` 字段时 tier=null，
  绝不瞎判免费。
- 刷新：`POST {chat} + engine/constants.REFRESH_PATH`，头 `X-Refresh-Token`、`X-Auth-Refresh-Source: workbuddy`、`X-Domain`；响应 `data.accessToken`(+轮换的 `data.refreshToken`)，可能嵌套 `data.data`。
- 事件必须有 `userId`（缺了服务端 200 但静默丢弃）。
- 进度只在**已接取**任务上累计；专家/团队事件按 `(eventCode,id)` 去重 → 必须轮换 id 池；
  `WorkBuddy_Valorant` 钉死真实 id `ex_xQHHD1u5Jkua`，`Expert_lighthouse` 钉 `ex_2cvvUZQhDyeJ`，
  `workstation_expert` 钉 `WorkspaceBuilder`（工作台搭建师；hub 937c179，id 不是 ex_ 形态）。
- **未收录任务（P0-1）**：上游会返回 TASK_SPECS 之外的任务（2026-10-31 实测每账号
  19 项里有 5 项不在 specs，其中 4 个 `expert_use_*` + 若干随版本漂移的 活动 任务）。
  处理规则（engine/taskkind.resolveTaskKind，优先级从高到低）：
  1. TASK_SPECS 命中 → 沿用 spec（`Expert_lighthouse`/`WorkBuddy_Valorant` 的 jump_url
     只有 `workbuddy://expert`，不含 expertId —— 钉死常量仍是唯一来源，绝不被 jump_url 覆盖）；
  2. MP_TASK_SPECS 命中或 `Sequential_Tasks_` 前缀（**不在 TASK_SPECS**——
     Sequential_Tasks_7 在 TASK_SPECS，是 web playbook 任务，绝不被本条吃掉，
     2026-11-11 实测它同时出现在两份清单）→ 小程序链式任务（0.3.0 起进快照/
     看板）：`source:"mp"`、`kind:"mp"`，desktopOnly/unforgeable=false，接取/点亮结论
     按状态收敛；执行与领奖在 miniprogram 模块的小程序头族链路（见下）；
  3. 未命中但 `jump_url` 解出 `expertId=ex_…`（`expert_use_*` 一族：URL 编码的 deeplink
     查询串里，如 `…launch/?deeplink=workbuddy%3A%2F%2Fexperts%3FexpertId%3Dex_GDl31WahyIH0
     &buddy_type=workbuddy`）→ 视为 expert 类可点亮任务，**事件 id 必须钉在解析出的 id 上**
     （上游按 `(eventCode,id)` 去重，池子里的通用 id 对它不推进进度 —— Valorant 同款坑），
     `expertType` 用 `agent`，事件其余字段沿用 `expert_actual_use` 形状；专家名从任务
     标题「」内提取（仅展示字段，进度只看 id）；
  4. 未命中且派生不出 → `unforgeable:true` + `reason:"未收录任务"`：不接取、不上报；
     但上游显示已完成时**只领奖**（不伪造进度，见下方「只领奖兜底」），**绝不放进
     批量接取批次**（否则「接了一大堆却一项不亮、领奖报 task not completed」）；
     `desktopOnly`/`canAccept`/`canLight`/`pinnedExpertId`
     随 daemon 投影下发给前端（§3）。
- **只领奖兜底（0.3.9，progressTask 的 claimOnly；源自 88lin/workbuddy-auto-signin
  的通用领奖兜底，MIT，只取行为）**：未收录（rule 4）与 `unforgeable`
  （`wb_wechat_oa_subscribe_task`/`Expert_Philanthropy`）两类任务的流程在领奖之前
  就 early-return —— 用户自己手动完成、上游 `acceptStatus === "completed"`（或
  `current >= target`）的任务此前永远不领奖，上游上新任务码同样漏领。兜底口径：
  **任何**非 mp 任务只要上游显示已完成且 `claim` 开关为真，就调一次既有
  `claimTask`（绝不发 `tasks/accept`、绝不发 `v2/report`，不伪造进度这条红线不动）；
  记账沿用领奖回执的 `credit`/`energy`；失败按上游 reason 如实记一行日志、不判失败
  不抛错；`restricted` 照旧透传（风控不被兜底吞掉）；`claim:false` 时保持既有口径
  只记「已达成，等待手动领取」；没完成时仍按原样记「跳过」。
  **mp 任务不纳入兜底**：小程序链式任务的接取/点亮/领奖都在 miniprogram 模块的
  小程序头族链路（`runMiniProgramTasks` 自己会对上游已完成的任务领奖），web 侧绝不
  代领。兜底的价值：上游上新任务码不漏领 / 用户手动完成的任务能自动到账。
- **权威奖励值口径（`TASK_SPECS.reward` 的使用面，全仓核实 2026-11-17）**：
  `spec.reward` 只在两处被读 —— `fetchTasks`（engine/tasks.mjs）与 `fetchMPTasks`
  （engine/miniprogram.mjs）归一 `rewardCredit` 时当上游快照缺 `reward_credit` 的
  **展示兜底**，随后仅进 daemon 快照投影与看板 `rewardCell` 文案；引擎的**记账**
  （`runGrowthTasks`/`finishSpecialTask`/`grantedOf` 族）全部走领奖回执的
  `credit`/`energy`，没有任何记账/统计读 `spec.reward`。因此：**权威奖励值以上游
  快照 `reward_credit` 与领奖回执为准，`TASK_SPECS.reward` 仅兜底文案**（不因一次
  观测就批量改常量）。
- **连登/能量字段口径（P1，2026-10-31 两真实账号只读实测）**：
  `GET /v2/activity/growth/energy` → `data.balance`（data 里另有 total_consumed/
  total_earned，没有 energy/value 键）；
  `GET /activity/growth/streak` → `data.streak.days`（`makeup_cards.balance`、
  `redemption_status` 同层；data 顶层没有 days/streakDays 键）。2026-11-16 真机补充：
  同层还有 `streak.next_tier`（如 "28d"）/ `streak.next_tier_remaining`（数字，天）/
  `streak.makeup_dates`（数组，**已补签日期**，A2 排除已补断点用）/ 顶层
  `launch_date`（活动上线日）/ `makeup_cards.max`（余额上限 4）。连登为 0 是真实值
  （`streak.days` 与 `month_total_days` 是两个字段，前者才是连登天数）。
  daemon 快照读同一路径，不做多拼写回退链。
- DESKTOP_ONLY 任务（目前只剩 `Buddy_App_QQ`）与 `unforgeable`
  （`wb_wechat_oa_subscribe_task`/`Expert_Philanthropy`）不上报、接不上，只展示
  `jump_url`；但上游显示已完成时走只领奖兜底（见上）—— `Buddy_App_QQ` 本就在领奖
  段（完成判断先于 desktopOnly 检查），行为不变。
  **`Buddy_App` 不在此列**（2026-11-06 实测）：5 条 `buddyapp_*` 事件 + 桌面指纹一次上报，
  进度 0→1 并领奖 +100，见 `buildEvent` 的 `kind:"buddy5"` 与 `reportBuddy5Events`。
  **`Library_read` 不在此列**（2026-11 修正）：它由 web 端的一次元素点击事件点亮 ——
  `engine/tasks.reportLibraryEvent` 向 **web 域** `webBase()/v2/report` 发一条
  `web_element_click`（数组包一层），字段逐字为：
  `{eventCode:"web_element_click", timestamp, reportDelay:0,
    pageURL:"https://www.workbuddy.cn/space/d/o0KWYeynteVv06UnAZqIFm",
    elementId:"library_doc_intro_click", elementName:"WorkBuddy资料库介绍",
    os:"Win32", arch:"", osVersion:"10.0", userAgent:<WEB_UA>,
    machineId:deriveId(uid,"webmachine"), userId:uid, userNickname:<昵称>}`；
  头族用 `webHeaders(acct)` 并覆盖三处：`Referer`=该文档 URL、`User-Agent`=同一个
  WEB_UA（与事件 userAgent 同值，冒充同一次浏览器会话）、`X-User-Id`=空串（web 端
  点击事件的真实形态，身分靠 Authorization 与事件体携带）；`Authorization` 保留。
  `callJSON` 的 `init.headers` 支持自定义头**大小写敏感**合并，唯 `Authorization`
  无论大小写写法都不可被覆盖（凭据头红线）。流水线里 `kind==="library"` 走这条路
  （每次 need 循环一条，日志「正在点亮任务 [浏览资料库]（web 点击事件）」），
  进度/领奖与其它任务同一套轮询。
- **每日活跃（点亮成长中心连登，engine/daily.mjs）**：每个账号每个**北京日**一条
  `chat` 事件，打**计费域** `billBase()/v2/report`（不是 chat 域）。触发点是 runner
  的每账号开跑之前（无论 job 跑哪些腿、也无论账号处于哪个 leg）；幂等键 =
  `uid → 北京日键`（`beijingDayKey`，UTC+8，UTC 16:00 翻北京日），账本由 daemon
  持久化在 `state/daily-activity.json`（`{uid:"YYYY-MM-DD"}`，启动读入、`onSent`
  经 writeJson tmp+rename 原子写回；文件损坏/形状不对按空对象起步，不阻断启动，
  顶多重发一条——上游按北京日幂等，无害）。成功才落账 + 回调 `onSent`；失败返回
  `{sent:false,error}` 不抛，runner 记一行日志（「每日活跃：已上报 / 今日已报过 /
  上报失败：…」）继续跑腿，绝不 fail job。上游调用经 `reportEvents` → 全局节流器，
  铁律 4 照常生效。`/api/state` 不新增字段。
- **时间口径（排程/夜猫窗口，与容器时区无关）**：生产 magpie 容器时区是 **UTC**
  （`date` 显示 UTC、`TZ` 为空），`new Date().getHours()`/`toDateString()` 读的是宿主
  时区，会把北京 09:00 读成 1 点。因此**小时窗口（settings.hours）、夜猫子
  23:00–08:00 窗口、排程「同日同窗口只触发一次」的去重日界一律按北京时间
  （UTC+8）解释，与容器/宿主时区无关**——实现为 `engine/constants.beijingHour` /
  `beijingDateKey`（UTC 毫秒 +8h 后取 UTC 分量），与 `engine/daily.beijingDayKey`、
  credits 的「naive 时间按 +08:00 解析」同一口径。`settings.hours` 的数字含义不变，
  仍是北京小时；`lastFired.json` 旧键（宿主时区口径）不做迁移，键形不同互不命中，
  最坏只多触发一个窗口，绝不清空用户文件。
- `first_buddy` 是 `task_type==='auto'`：不许进接取批次，必须先点亮+领奖，否则单任务接取报 `prerequisite not met`。
- 领奖竞态：上报后等 1.5 s，轮询进度最多 6 次（在涨就再等 2.5 s），没到位就把领奖顺延到下一轮，绝不硬闯。
- **任务级勾选（`runGrowthTasks` 的 `opts.codes`，§2/§3/§6）**：非空数组 = 只对选中的任务
  接取/点亮/领奖；**每次 `fetchTasks` 之后都按选中集合过滤**（含接取后的复查重取）——未选中的
  任务不进 auto 前置、不进批量接取批次、不轮询进度、不领奖，上游状态原封不动。选中但任务表里
  不存在的 code 记**一次**警告并跳过，绝不硬闯。未传/空数组/非法类型 = 全部任务（旧行为）。
  「清单拉空」的失败判断按**过滤前**的整表算——勾选过滤后为空是正常现象（选中任务都不在表里），
  不是拉取失败；此时跳过任务阶段、照常做猫猫旅行与能量结算。

### 7.1 hub 移植的时间单位：expiresAt = epoch 秒，magpie expires = epoch 毫秒（双向换算）

**结论**：hub 导出文档/凭据档里的 `expiresAt` 单位是 **epoch 秒**；magpie `plugin-auth.json` 里的
`expires` 单位是 **epoch 毫秒**。换算：hub→magpie `×1000`；magpie→hub `floor(÷1000)`（<1s 精度
丢弃，对过期判断无影响）。`0` 在两边都表示「未知」，绝不当作 1970。

**Python 源码证据**（本仓库 `/tmp/wbsrc/repo` 快照，逐行核对）：

| 证据 | 行号 | 内容 |
| --- | --- | --- |
| 写入处 | `wb_accounts.py:919-920` | `self.expires_at = (0 if self.is_api_key else normalize_epoch(data.get("expiresAt")) or jwt_exp(token))` —— `jwt_exp()` 返回 JWT `exp` 声明（RFC 7519 恒为秒），:514-518 |
| 归一处 | `wb_accounts.py:526-533` | `normalize_epoch()`：`if number > 1e11: number /= 1000.0` —— >1e11 一律当毫秒除成秒，内部表示是秒 |
| 比较处 1 | `wb_accounts.py:1230-1232` | `public()`：`exp = self.expires_at or jwt_exp(...)`；`now = time.time()`；`is_token_expired = … (exp and exp <= now)` —— 与 **`time.time()`（秒）** 比较 |
| 比较处 2 | `wb_accounts.py:1829-1831` | `exp - now <= 120` → 「凭证已过期」，`now` 由调用方传 `time.time()`（秒）；`ready()` 同款 `remaining = exp - time.time()`（:1817 起） |
| 反证（毫秒口径的存在） | `wb_accounts.py:5413-5414` | cockpit snake_case 行注释：**「expires_at is milliseconds, which normalize_epoch() below converts to seconds」** —— 外来毫秒值只在入口处被换算成秒，内部从不是毫秒 |
| magpie 侧 | 真实 `plugin-auth.json` | `expires` 全部为 13 位毫秒值（如 1.79e12），9 个条目无一例外 |

**为什么必须写死**：单位搞错会让导入账号「立刻已过期」（秒值当毫秒读 = 1970 年）或
「永不过期」（毫秒值当秒读 = 5 万年后），且智能合并的分支会**静默走错**（未过期判成已过期 →
把在用的新 token 换成 JSON 里的旧 token）。tests 里有专门防秒/毫秒混淆的用例
（`tests/accountio-import.test.mjs`：双向换算 + 智能合并分支在秒/毫秒两套输入下结论一致）。

## 8. 测试门槛（没有这些不算完成）

`bun test` 全绿，且**零真实网络**（`fetch` 注入 mock）：
- `deriveId` 对固定 uid 输出稳定、UUIDv4 形状、machine≠session；
- 信封：`code!==0` → 失败；`403/11140` → restricted；TLS reset → 走 web 回退且 `X-Domain` 不变；
- 事件：每种 kind 的 `eventCode` 与必填字段逐个断言；`userId` 必在；
- 流水线：假账号跑完整轮 → 断言「接取在未接之前」「领奖在进度到位之后」「两次上游调用间隔 ≥1000 ms」「DESKTOP_ONLY 被跳过」「auto 任务不进接取批次」；
- 任务级勾选（§3/§7）：`opts.codes` 非空 → 只对选中任务接取/点亮/领奖、未选中任务上游状态
  原封不动、缺失 code 警告一次；runner 把 `spec.taskCodes[uid]` 原样传到 growth 腿、travel/night
  不受影响、脏输入归一成 null；daemon 把 `/api/run` 的数组/按 uid 对象两种形状归一到
  `taskCodes`（去重/剔非字符串/上限 500/非法忽略）；
- schedule：窗口判定（09:00/21:00 猫猫旅行，01:00 夜猫，夜猫只认 23:00–08:00；
  **一律按北京时间（UTC+8）解释，与容器时区无关**——测试必须用显式 UTC 时间戳证明
  `beijingHour(Date.UTC(...,1,0))===9`、UTC 01:00 命中 travel 而绝不能是 night、
  UTC 17:00（北京次日 01:00）命中 night、`beijingDateKey` 在 UTC 16:00 翻北京日、
  `dueWindows` 跨北京日边界不重不漏；**全部 7 条腿（含 `growth`）均支持排程窗口，且默认全部为 `[]`（留空即不排）**
  （`DEFAULT_SETTINGS.hours={growth:[],mp:[],campaign:[],buddy:[],streak:[],travel:[],night:[]}`，
  用户显式写空的腿保持空、不会被默认值复活，升级用户已配置的窗口照常生效）；daemon 回归用假时钟驱动 `checkScheduler`：
  hours 全空 + scheduler=true 时任何北京整点都不触发、settings.json 只写
  `hours:{travel:[]}` 时北京 09:00 不触发、显式配 `travel:[9]` 后北京 09:00
  （UTC 01:00）启动 `legs:["travel"]`、
  显式配 night 后北京 01:00（UTC 17:00）启动 night、同一北京日同窗口只触发一次、
  跨北京日（UTC 16:00 边界）重新允许；`growth`/`buddy`/`mp`/`streak`/`campaign` 显式配小时后 nextRuns 含对应腿、tick 触发对应 job、默认留空时不触发；手动 `legs:["growth"]` 照常启动；
  空跑/未下发/无能量/非窗口跳过时腿返回 `skipped:true`，runner 落 `step.state="skip"`（不再虚报为 `ok`/完成）；
  `settings.travelRelay` 默认 `false`（关闭），开启后 `arrived` 领奖若未达 `daily_limit_reached` 会同轮续派，且 `checkScheduler` 在 `scheduler && travelRelay` 开启时按服务端 `arrive_at` + 随机 `60–300s` 风控抖动到点接力触发 `travel` 腿直至今日上限；
- 去重：`expert_5` 五个事件用 5 个不同 id；
- 资料库（Library_read）：reportLibraryEvent 的事件字段/头逐字断言（web 域、
  Referer/UA/X-User-Id 覆盖、Authorization 保留）；callJSON 的 init.headers 合并
  —— 大小写敏感覆盖、Authorization 不可被覆盖（精确大小写与小写两种写法都剥掉）；
  流水线 0/1 → web 点击 → 进度 0→1 → 领奖；desktopOnly 投影只剩 Buddy_App_QQ
  一条，Library_read desktopOnly=false、accepted 可点亮，RichMeow desktopOnly=false、
  接取后可点亮（6 连），Buddy_App desktopOnly=false、accepted 可点亮（5 连、
  专用桌面头上报）；
- RichMeow（RichMeow_Chat，kind:"richmeow"）：buildEvent 恰好 6 条链事件、
  顺序与 timestamp（+20 步进）钉死；整条链**一次 report** 发完；流水线里
  agent_task_completed 推进进度 → 领奖成功；snapTask 投影接取后 canLight=true；
- 每日活跃：北京日键 UTC+8 翻日；同一北京日第二次不重发（skipped）、跨日（注入
  now）再发；失败不落账不回调不抛；请求打计费域 /v2/report 且事件含 userId；经
  spacer；runner 每账号开跑前一次、失败不阻断腿；daemon 持久化
  state/daily-activity.json 读写、损坏回空不阻断启动；
- kind 解析（taskkind）：jump_url 派生专家 id（编码/裸/双重编码/解不出）、TASK_SPECS
  优先（Valorant 钉死 id 不被 jump_url 覆盖）、六类任务 × 四状态 canAccept/canLight
  矩阵、真实形态 19 项投影全表 + 批量接取 codes 与 canAccept 逐项一致（未收录绝不进
  批次）、快照 energy/streak 只认 data.balance / data.streak.days（毒键不误读）；
- store：回写只改 access/refresh/expires，保留未知字段，产出合法 JSON 且权限 600；
- runner：两个 `start()` → 第二个 409；`stop()` 能在步骤边界中止；
- Buddy 盲盒（engine/buddy.mjs）：A4 旅行状态门（traveling/arrived/查询失败/未知
  state 四类分支跳过且零 open 请求、日志说明原因；idle 放行）、quota/open 两跳的批量口径（count=min）、能量
  不足零开盒请求、restricted 透传、不领积分；runner 腿顺序 growth→mp→streak→buddy→travel→night（0.3.3 起含 streak）
  （乱序入参归一、未知腿剔除）、buddy 步骤 detail=最后一条日志且 credit=0；
- 连登管家补签目标选择（A2，tests/streak.test.mjs）：候选 = 当月 / 服务端 today 之前 /
  score 明确 0 / 不在 makeup_dates / 不早于上线边界（launch_date|2026-06-17）取最近
  一天；makeup_dates 含最近断点 → 跳过补更早；上月/上线前不选；服务端 today 与本机
  差一天以服务端为准（两个方向）；无 0 分格 / 余额 0 / 日历为空 / today 缺失均零请求
  且日志原因互不混淆；多断点一轮只补 1 张；
- 小程序链式任务（engine/miniprogram.mjs）：MP 头族与 mpBase 逐字断言、per-code
  事件族（1/3/6/school/2/4/5；Sequential_Tasks_7 无事件）、claimed/completed/
  not_accepted 三态、codes 交集过滤（交集为空零上游）、≥1s 节流、runGrowthTasks
  集成（2b 顺序、收益并入 totals、mpTasks=false 关闭、MP code 不误报缺失）、
  次日锁（fetchMPTasks 透传 locked/unlock_at、parseMPLock 正/异常输入、
  failures+onLock、lockedCodes 整条跳过、上游字段优先——locked:false 覆盖
  mp-locks 陈旧锁、Z 时区 unlock_at 按北京日取、accepted/claimed 不标锁、
  accept 失败落盘 + doClaim 即时锁下一环→刷新后被上游覆盖、snapTask 17 键含
  locked/lockedUntil/lockHint）、
  isMPCode 的 TASK_SPECS 排除（Sequential_Tasks_7=false、Sequential_Tasks_99=true、
  MP_TASK_SPECS 全 true；taskkind 对 ST7 仍 source:"spec"/kind:"playbook"）、
  web 清单锁字段（fetchTasks 透传 locked/unlock_at，缺失归一 false/""）、
  web 流水线锁定跳过（locked:true 不进 accept 批次、不 report、不 claim，
  日志「⏳ …到第二天才能接取任务，跳过」，needsAccept 复查不再误报「仍有 N 个
  未接取」；locked:false 解锁后照常接取/点亮/领奖）、
  旅行只由 travel 腿触发（legs=[growth] 零 travel/status、legs=[growth,travel]
  恰好一次）、mp 腿（单独 legs=[mp] 不发 web 接取；growth+mp 只执行一遍 MP）；
- 沙箱卫生：测试 temp 沙箱一律走 `tests/helpers.mjs` 的 `makeSandbox()`（用完即删 + after/exit 兜底），跑完套件 temp 不残留 `wb-*` 沙箱（`tests/sandbox-hygiene.test.mjs` 钉死）。

## 9. 账号 JSON 导入 / 导出（hub 移植口径；engine/accountio.mjs）

WorkBuddy 账号在机器之间以一份自描述 JSON 迁移（hub `wb_accounts.py` 的 export/import 移植）。
**产品口径（已定，不得扩张）**：只同步国内版（`realm==="cn"` → provider `workbuddy`）；国际版
一律不导入（rejects，reason「只同步国内版 workbuddy，国际版账号不导入」）；**导入直接写 magpie 的
`plugin-auth.json`，绝不建第二份私有账号库**（同账号两条 token 血统会在 refresh 轮换时互相踢下线）。

### 9.1 导出（`GET /api/accounts/export`）

```
GET /api/accounts/export?realm=cn|intl&secrets=0|1&uid=a,b&download=1
  -> {format:"workbuddy-accounts", version:1, exportedAt:"YYYY-MM-DD HH:MM:SS",
      count:N, accounts:[hub 形状行]}
```

- 语义照 hub `_get_accounts_export`（wb_proxy.py:19314），但 **realm 默认值按纯国内版口径收窄**：
  不带 `realm`（或任何非 `intl` 值）**只导出国内版**；显式 `realm=intl` 才导出国际版——这是给 hub
  备份场景留的**逃生口**（UI 不提供此入口，只存在于 API 层，导出的文档可再回灌本插件的导入）。
  `uid` 逗号分隔可重复（不在所选 realm 范围内的 uid → `404 {error:"no such account: …"}`，默认
  范围里的国际版 uid 同样 404）、`download=1` 走 `Content-Disposition: attachment`（文件名规则同 hub，
  见下）、`secrets=0|false|no` 按 hub 行为**删除 accessToken/refreshToken 两键**（其余字段保留）。
- **secrets 缺省 = 1（含 token）**；`secrets=0` 脱敏。免密钥口径下两种取值都不需要密钥（§3）。
- 文件名（hub :19347-19353 + `_download` :18706 净化）：单 uid →
  `workbuddy-accounts-<uid 前 8 位><YYYYMMDD-HHMMSS>.json`；多 uid/无 uid →
  `workbuddy-accounts-[<realm>-]<YYYYMMDD-HHMMSS>.json`；`[^A-Za-z0-9._-]`→`_`，截 120。
- `exportedAt` 为本地时间 `YYYY-MM-DD HH:MM:SS`（hub `time.strftime` 口径）。
- **导出行是 hub 字段名**（`Account.to_dict()`，wb_accounts.py:1136，为准的字段表）：

| hub 行字段 | 类型 | 来源（magpie 官方条目/我们的 Account） |
| --- | --- | --- |
| `uid` | string | entry.uid（缺则由 JWT sub 派生，store 载入时已定） |
| `nickname` | string | entry.accountId（magpie 的显示名） |
| `domain` | string | entry.domain |
| `realm` | "cn"\|"intl" | provider：workbuddy→cn、workbuddy-ai→intl |
| `platform` | string | 常量 "CLI"（hub 缺省） |
| `product` | string | 常量 "workbuddy"（hub `normalize_product` 缺省） |
| `enterpriseId` | string | entry.enterpriseId |
| `accessToken` | string | entry.access（**secrets=0 时删除**） |
| `refreshToken` | string | entry.refresh（**secrets=0 时删除**） |
| `expiresAt` | number | **epoch 秒** = floor(entry.expires/1000)（§7.1） |
| `source` | string | 常量 "magpie" |
| `apiKey` | bool | 是否 API Key 条目（此类条目整行不导出——没有 OAuth 凭据可导） |
| `enabled` | bool | 恒 true |
| `tasksEnabled` | bool | 本插件 state 的生效值 |

  `to_dict()` 的其余字段（addedAt/proxySlot/proxy/weight/note/disabledModels/lastError/
  cooldownUntil/restrictedUntil/credits/tier/lastCheckin/lastDailyChat/lastActivityReport/
  modelCaps）是 hub 本地运行时状态或 magpie 侧不存在的信息，**不携带**；导入侧本就按
  `VOLATILE_FIELDS`（wb_accounts.py:5317）丢弃，回灌无损。
- **导出文件本身必须真值**（含昵称与 token，不打码）——否则回灌无效；打码只属于界面展示层。
- 导入侧绝不信任行上的易失字段（cooldownUntil/lastError 等），与 hub 同款。

### 9.2 导入（`POST /api/accounts/import`，两段式）

body = 账号数据本体（**四种形态**，hub `_coerce_account_rows` wb_accounts.py:5366 逐字移植：
导出信封 `{format,accounts}`、裸数组、单账号对象、桌面端凭据 `{"auth":{…},"account":{…}}`；
cockpit snake_case 行 `access_token/expires_at(毫秒)` 也认）或 `{"blob":<同上>,"confirm":bool}`。

- **预览（默认，绝不写盘）**：
  `{wrote:false, note:"预览未写入任何文件", preview:{adds:[{uid,nickname,key}],
  updates:[{uid,nickname,key,fromExpires,toExpires,reason}], skips:[{uid,nickname,reason}],
  rejects:[{index,reason,inputHint}], totals:{adds,updates,skips,rejects}}}`
  （index 从 1 起，hub 口径；`inputHint` 只含身份字段/字段名清单，**绝不含 token**）
- **确认（`confirm:true`，免密钥口径下无需任何密钥）**：
  `{wrote:true, added:[…], updated:[…], skipped:[…], backedUpTo:"plugin-auth.json.bak-hubimport-<stamp>",
  needReload:true, reloadHint:"在 magpie「插件管理」里把 WorkBuddy 关掉再打开，新账号才会被 magpie 认到"}`
- **错误**：文档读不出可导入账号 → `400`；`plugin-auth.json` 解析失败 → `409` 拒写（连预览也拒：
  智能合并没有可靠的「现有」可用）；**预览后文件已变（竞态）→ `409 {needRepreview:true}`**；
  落盘本身失败 → `500`。确认时若本进程里没有预览缓存，按当前文件现场计划后直接执行
  （纯函数同规则 ⇒ 同输入同结论；竞态守卫针对「预览过但文件已变」）。

**智能合并**（uid 已存在时，provider `workbuddy` 条目；顺序即优先级）：
1. 导入项无 `refresh` 而现有有 → `skip`（「写进去会削弱续期能力」）；
2. 现有 `expires > now`（未过期）→ `skip`（「绝不把在用的新 token 换成 JSON 里的旧 token」）；
3. 现有已过期且 `导入.expires > 现有.expires` → `update`（覆盖 access/refresh/expires）；
4. 其余 → `skip`（「导入的 token 并不比现有的新」）。
每个分支都给人话 reason。**更新只动 token 三件套**（access/refresh/expires）+ 补 `importedFrom`
标记：domain/tokenType/accountId 是 magpie 官方登录流程写下的现场信息，JSON 不比它权威；
未知字段靠条目展开原样保留。

**写入纪律**（`applyImport` 才写；`planImport(rows, existingAuth, {now})` 是纯函数，预览与确认
共用——同输入必同结论）：写前自动备份（逐字节 copy）；tmp+rename 原子落盘、mode 0600
（复用 `engine/store.mjs` 的原语，不另起一套）；解析失败拒写；其它 provider 与未知字段逐值
原样保留（测试用含 9 条目的 fixture 逐条比对）；key 分配沿用官方规则——**首个裸 id
`workbuddy`，其余 `#`+6 位小写数字字母，不得与文件里任何已有 key 撞**。

**写进 `plugin-auth.json` 的行用官方字段名**（非 hub 名）：
`{type:"oauth", access, refresh, expires(毫秒), refreshExpiresAt?, domain, tokenType, uid,
enterpriseId?, accountId(=可读昵称，magpie 用它显示账号名), importedFrom:"hub-json"}`。
`importedFrom` 是**易失标记**：magpie 下次整体覆写可能抹掉——因此 `/api/state` 的
`imported` 布尔 = `importedFrom==="hub-json"` || 本插件台账 `state/hub-imports.json` 有该 key，
两者都只是**尽力而为的展示标记，不作为任何逻辑判断依据**。

## 10. 0.3.3 新增：连登管家 / 新专家任务 / 签到回执 / 11140 冻结

来源：hub `wb_tasks.run_streak_bonus`（2026-10-10）、`wb_accounts.checkin_state`（#596）、
hub `v2.1.0`「11140 命中后直接封禁账号」、hub `TASK_SPECS` 新增 4 条专家活动任务。
本次**不**移植 hub 的 i18n / 面板布局 / Rust 版 / TLS 桥 / 号池分区等与本项目无关的部分。

### 10.1 连登管家（leg `streak`，新模块 `engine/streak.mjs`）

端点（**一律经 `engine/upstream.callJSON`**，`chat = chatUrl(opts)`、`bill = billBase()`；
调用前 `breathe`、经全局 spacer 排队，铁律 4 对它们同样生效）：

| 用途 | 方法 | 路径 | body |
| --- | --- | --- | --- |
| 连登日历 | GET | `{chat}/activity/growth/heatmap` | — （**真实外壳 `data.cells:[{date,score}]` 365 格全量一年 + `data.today{date,…}` 服务端今天**，2026-11-11 / 2026-11-16 实测；~~近 28 天~~ 的旧注释作废） |
| 连登状态 | GET | `{chat}/activity/growth/streak` | — （**`data.streak.days` / `data.makeup_cards.balance` / `data.streak.makeup_dates` / `data.launch_date` / `data.redemption_status`**，实测） |
| 补签断点 | POST | `{chat}/activity/growth/makeup-cards/use` | `{target_date:"YYYY-MM-DD"}`（A2：选中的断点日，不再恒为昨日） |
| 档位兑换 | POST | `{chat}/activity/growth/redeem` | `{tier:"7d"\|"14d"\|"28d", client_token:<uuid>}` |
| 抽奖次数 | GET | `{chat}/activity/growth/lottery/summary` | — |
| 抽奖 | POST | `{chat}/activity/growth/lottery/draw` | `{client_token:<uuid>}` |
| 新手礼包 | POST | `{bill}/billing/meter/claim-gift` | `{}` |
| 活动补偿 | POST | `{bill}/billing/meter/claim-compensation` | `{}` |

`client_token` 用 `node:crypto` 的 `randomUUID()`（与 `engine/buddy.mjs` 同款）。
`target_date` = **A2 选中的断点日**（`makeupTargetOf`：当月 / 服务端今天之前 /
score 明确 0 / 不在 `makeup_dates` / 不早于上线边界里**最近的一天**；服务端今天取
`heatmap.data.today.date`，绝不用本机时区推日期当边界）。

执行顺序（每次调用之间自然受 ≥1s 全局节流约束）：**补签 → 礼包/补偿 → 档位兑换 → 抽奖**。

```js
// 只读：连登天数 / 补签卡 / 抽奖次数 / 连登日历（上游给一整年）/ 档位状态 /
//       服务端今天 / 已补签日期 / 活动上线日
export async function fetchStreakState(acct, opts = {})
// -> {ok:true, days:number, makeupCards:number, lotteryChances:number,
//     heatmap:[{date:"YYYY-MM-DD", score:number|null, raw}],   // score = 可判定性归一
//              // 的数字或 null（脏/缺失/不可判定 → null）；raw = 上游 score 原值。
//              // 上游一次回一整年（365 格，实测）
//     today:"YYYY-MM-DD",         // 服务端今天 = heatmap data.today.date（缺失 ""）
//     makeupDates:["YYYY-MM-DD"], // 已补签日期 = streak data.streak.makeup_dates（非数组 []）
//     launchDate:"YYYY-MM-DD",    // 活动上线日 = streak data.launch_date 原样（缺失 ""）
//     nextTier:string,            // B5 投影：data.streak.next_tier（如 "28d"，缺失 ""）
//     nextTierRemaining:number|null, // B5 投影：data.streak.next_tier_remaining（天；缺失/非数字/null）
//     remainingDays:number|null,  // B5 投影：redemption_status.remaining_days（缺失/非数字 → null）
//     todayActive:{active:boolean|null, statusText:string}|null,
//                                 // B5 投影：heatmap data.today.is_active/status_text
//                                 //（is_active 非真布尔 → active:null；heatmap 查询失败 → 整个 null）
//     lotterySource:"summary"|"chances"|"", // B2：抽奖次数来自哪个上游源（诊断用；两源都失败 ""）
//     tiers:[{tier:"7d"|"14d"|"28d", status:string,
//             days:number|null, credit:number|null, energy:number|null,
//             cards:number|null, chances:number|null, count:number|null}],
//                                 // status 口径不变（平铺 tier_<档>_status 优先）；
//                                 // days/credit/energy/cards/chances 合并自
//                                 // redemption_status.tiers[] 项（2026-11-16 真机
//                                 // 口径），count 收平铺 tier_<档>_count；上游没给/
//                                 // 形状异常/脏值 → null（0 是合法值，与「上游没说」
//                                 // 可区分，看板据此隐藏），绝不报错、绝不猜
//     updatedISO:string}
//    任一子请求失败不影响其余字段（缺省 0 / []），全部失败 -> {ok:false, error}
//    **B2 抽奖次数双源**：/lottery/summary 拿不到 → 回退 GET /activity/growth/lottery/
//    chances 的 data.balance（真机 2026-11-16 实测两源一致）；两个来源都失败才按未知
//    （0 + lotterySource:""）处理
export async function runStreakSteward(acct, opts = {})
// -> {ok:boolean, earned:number, restricted?:true, streak:<fetchStreakState 结果>,
//     logs:string[],
//     actions:{makeup:{used:boolean, date:string},
//              gifts:[{key:"claim-gift"|"claim-compensation", name:string, credit:number}],
//              redeemed:["7d"|"14d"|"28d"], drawn:number}}
// 奖励回执解析 grantedOf(data)：兑换实发字段带 _granted 后缀（credit_granted /
// energy_granted / cards_granted / chances_granted，兄弟实现实测），新字段优先、
// 老字段（credit/energy/cards/chances）兜底，Number(...)||0。补签卡 makeupCardsOf：
// data.makeup_cards 对象（.balance）或裸数字两形状都认，非有限/负数 → 0。
// 补签目标选择 makeupTargetOf(state)：候选 = 当月 / 服务端今天之前 / score 明确 0 /
// 不在 makeup_dates / 不早于 max(月初, launch_date|LAUNCH_DATE_FALLBACK) → 最近一天；
// 返回 {date, reason}（date="" 表示本轮不补，reason 说明原因，见下）。
```

幂等与静默跳过（hub 逐字口径，**全部不报错、只写一行说明**）：
- **补签目标选择（A2）**：候选 = 当月（服务端今天的年月）∧ 服务端今天之前 ∧
  `score` 明确 `0` ∧ 不在 `streak.makeup_dates`（已补过的是历史不是待办）∧ 不早于
  `max(月初, launch_date|2026-06-17)`，取**最近的一天**，每轮**最多补 1 张卡**
  （兄弟实现 MAKEUP_MAX_PER_RUN=1 同口径 —— 补签会改变连登天数，一张一张来，
  下轮重新拿最新日历/余额）。`makeupCards > 0` 才发请求。`score:null`（脏数据/
  缺失/不可判定，`cellScoreOf` 归一）天然不进候选 —— 宁可少补，绝不误花补签卡；
  绝不补日历里没有明确 0 分格的日子（没依据就不猜）。没补时日志写明是哪种原因：
  「日历里没有 0 分格（无需补签）」「最近断点 X 已补过」「日历为空」「today.date
  缺失」「早于可补边界」「余额为 0」—— **「无需补签」与「日历读不到」绝不混为一谈**。
- 档位 `status` 为 `locked` / `claimed` 跳过；其余（如 `available`）才兑换。
- `lottery/summary` 的 `chances` 为 0 不抽；每次抽奖之间仍走全局节流，不额外 sleep。
- **抽奖回执 B2**：`data.need_address === true` 或 `data.require_address === true` →
  日志/回执提示「中实物奖，需到成长中心填收件信息」（插件不代填、不为此多发请求）；
  抽奖被拒且 msg 命中 `insufficient` + `chance`（如 "insufficient lottery chance
  balance" 类 400）→ **视为常态不记失败**，日志写「抽奖次数余额不足…本轮停」
  （「失败」字样绝不出现）—— 次数口径对不上/刚被别处消费是正常现象。
- 礼包/补偿业务拒绝（「已领取过」等）静默，只有 `code === 0` 且 `credit > 0` 才计入 `actions.gifts`。
- 企业版账号（`acct.enterpriseId` 非空）/ API key 账号：直接 `{ok:true, logs:["企业版账号无成长体系，跳过"]}`，一个上游请求都不发。
- **绝不抛**；`restricted`（HTTP 403 / code 11140）透传，由调用方走 §10.5 冻结。

### 10.2 HTTP API 新增（`daemon.mjs`）

```
GET  /api/streak?uid=<uid>[&refresh=1]
     -> {uid, cached:bool, streak:<10.1 state 形状>|null, error?}
        · 缓存 state/streak.json（uid -> streak），新鲜期 10 分钟（与 /api/credits 同口径）；
        · 未 refresh 且缓存新鲜 -> 直接回缓存，不打上游；refresh=1 强制拉；
        · job 在跑时 refresh=1 -> 409 busy（与 credits 同款）；非 refresh 回缓存。
        · **/api/state 绝不为此打上游**（只读投影缓存）。

POST /api/streak/run   {"uids":["…"]}
     -> {results:[{uid, outcome:"ok"|"skipped"|"failed", earned, message,
                   detail:{days,makeupCards,lotteryChances,
                           makeupUsed:bool, makeupDate:"YYYY-MM-DD",
                           gifts:[{name,credit}], redeemed:["7d"], drawn:number}}]}
        · 缺省/空 uids = 全部「未冻结 + tasksEnabled」账号（同 /api/checkin 的 eligibleNow）；
        · 账号之间间隔 1500 ms（手动手感，同 /api/checkin）；
        · 冻结账号 -> outcome "failed" + message "账号已冻结（11140）：…；确认无风险后在账号行点「恢复」"。

POST /api/account/unfreeze  {"uid":"…"} 或 {"uids":["…"]}
     -> {ok:true, unfrozen:[uid…], missing:[uid…]}   // missing = 本来就没冻结
```

三条路由**必须登记进 `API_ROUTE_AUTH`**（`tests-shell/account-routes.test.mjs` 遍历全表）。

### 10.3 `/api/state` 新增字段（前端唯一依赖）

- `accounts[i].streak`：`10.1 的 state 形状` | `null`（只读投影 `state/streak.json`，
  经 `streakProjectionOf` 补 B5 新字段缺省 —— **B5（2026-11-16 起）**：投影里必有
  `nextTier`（"" 缺省）/ `nextTierRemaining`（null 缺省）/ `remainingDays`（null 缺省）/
  `todayActive`（`{active:boolean|null, statusText}` | null 缺省）。旧缓存/假引擎没有
  这些字段时按缺省补齐；**绝不为投影打上游**（数据源仍是缓存快照）。
- `accounts[i].frozen`：`{at:ISO, code:number|string, message:string}` | `null`。
- 顶层 `frozen`：`[{uid, nickname, at, code, message}]`（冻结总览，替代原 `scheduler.holds`）。
- `settings.hours.streak`：`number[]`，**默认 `[]`（留空 = 不排程）**，与 mp/buddy/travel/night 同规则；
  `normalizeScheduleHours` 的键集合随之扩为 `mp|buddy|streak|travel|night`。
- `settings.legs` / `scheduler.nextRuns` / `job.legs` 均可含 `streak`。
- `LEGS = ["growth","mp","streak","buddy","travel","night"]`，`LEG_NAMES.streak = "连登管家"`
  （runner 的 `LEG_ORDER` 同序）。**手动默认腿新增 `streak`**：`DEFAULT_SETTINGS.legs = ["growth","streak","travel"]`
  （连登管家是纯收益且幂等，默认做；已在 settings.json 里存过 legs 的实例不受影响）。

### 10.4 `/api/checkin` 回执细分（hub #596）+ B1 签到健壮性

`outcome` 取值扩为 `"claimed" | "done" | "pending" | "failed"`（旧两值语义不变）：

- `msg` 含 `处理中` / `请勿重复操作` / `系统繁忙` / `稍后再试` → **`pending`**：
  **不算成功、不落账、当天可重试**（原实现把 `code=0` 一律当成功，会把「请求处理中，请勿重复操作」
  记成已领 → 当天再也不重试）。
- `code === 0`：`msg` 含 `失败` → `failed`；否则 `claimed`。
- `code === 10001`：`msg` 含 `已签到` → `done`；否则 `failed`。
- 其他 code → `failed`。
- 「失败」是唯一硬词，`不足`（如「距离 7 天奖励还不足」）**不得**判失败。

**B1 签到兜底链（daemon.checkinCall）**：签到请求在主路径 **HTTP 404 / 网络层失败**
（callJSON 的 `error` 字段，即 3 次重试全灭）时按顺序换候选，最多 4 个：

1. `{bill}/billing/meter/daily-checkin`（主路径，旧版行为）
2. `{bill}/v2/billing/meter/daily-checkin`（兄弟实现拼法）
3. `https://www.workbuddy.cn/billing/meter/daily-checkin`（域兜底：**workbuddy.cn ↔
   codebuddy.cn 两域互换一次**；billBase() 不是这两个域时不兜）
4. `https://www.workbuddy.cn/v2/billing/meter/daily-checkin`

- **只有 404 / 连接失败才换**：401 / 403 / 11140 / 业务码（含 10001 已签到、pending 词）
  一律不换 —— restricted / needRelogin / pending 的既有口径原样保留。
- 候选之间 ≥1s（`sleepFn(1000)` + engineOpts 全局节流器，铁律 4 对整条链成立）。
- 命中非主候选 → 回执条目带 **`via`**（实际使用的路径），如实告知用户走了兜底。
- 本插件**不解析账号 JWT 的 iss**（凭据不出守护进程、绝不解码 JWT）—— 域兜底就是
  两个已知国内域互换，不做 iss 推断。
- **`POST {chat}/v2/billing/meter/checkin-activity-status`：待验证，暂不接入** ——
  该端点语义未实测（可能是写操作），绝不盲发；真机验证后再议。

**B1.2 领取后重查连登状态**：`outcome ∈ claimed|done` 时，daemon 额外发一次只读
`GET {chat}/activity/growth/streak`（先垫 1s 限速），把可得字段如实回填到回执与日志：

- 回执条目新增 **`status`**：`{streakDays, nextStreakDay("28d" 形态), nextStreakRemaining,
  totalCredits}` —— **只填上游真的给了的字段**（缺一个少一个；`data.streak.days` 同时
  回填到 `streak` 字段，但**不覆盖签到回执里已有的值**）。
- 重查失败 → 条目带 **`statusError`**（上游 msg），日志写「连登状态重查失败…拿不到就
  如实不填」；**绝不拿回执旧值冒充新值、绝不重试第二次**。`pending` / `failed` 不重查。

**签到收益归位（0.4.1，issue #6 / PR #7）**：签到收益原本两条路都进不了「今日积分」——
`doCheckin` 是 `manualOp` 直调的单账号操作（不产生 step、不走 `finalizeJob`，所以不写
history），而 magpie 本体自动签到的收益写在 magpie 自己的账本里、本插件看不见。现在：

1. **手签落历史**：`POST /api/checkin` 返回 200 时按回执补 history 行 ——
   `leg:"checkin"`、`claimed|done → state:"ok"`、`pending → state:"skip"` 且 **credit 记 0**
   （上游「处理中」的钱没落账，绝不入账）、其余 `state:"fail"`；**不带 `jobId`**
   （签到不是一次运行轮次，不能让 `stats.runs` 虚高）；`trigger` 恒 `"manual"`。
2. **并读 magpie 账本**：`<magpie 配置目录>/plugin-checkin.json`（由
   `@magpie-community/opencode-workbuddy-auth` 的 `auth.checkin` / `settings.json` 的
   `workbuddyCheckin` 写入），结构 `{ "<vendor>|<login>": {day,outcome,credit,...} }`。
   只认 `day` = **北京今日**、`outcome ∈ {claimed,done}`、`credit > 0`、vendor 为
   `workbuddy`（或 `workbuddy#…`）的条目；`<login>` 按 `plugin-auth.json` 的**条目键**
   （实测 2026-11-24 生产账本与条目键逐字一致）、`#` 后的裸后缀、uid、nickname 四路匹配；
   **认不出来的条目一律不计**（宁可少算，绝不把别人的分记到某个账号头上）。
   **只读**：这是 magpie 的文件，本插件绝不写它；文件不存在 = 不启用该口径（手签行照常有效）。
3. **去重**：同一账号同一天两边都可能有记录（手签 + 本体自动签是同一份收益的两种记录），
   按账号取**较大值**再汇总，**绝不重复相加**；结果另给只读字段
   `stats.checkinCreditsToday` 便于对账（`creditsToday` 已含这一份）。
4. **读盘节流**：账本按 `mtime+size` 签名缓存 —— 看板 3 秒轮询 `/api/state` 时文件没变就
   不重复解析、也不重复 `loadAccountsAll()`；magpie 刚写完（签名变）立刻重读，不靠 TTL 猜。

### 10.5 403 / 11140：冻结账号（替换原 2 小时自动冷却）

hub `v2.1.0` 口径：HTTP 403 / code 11140 不是可自动恢复的风控冷却，继续重试会让同设备账号连坐。

- 任何腿收到 `restricted` → **立即冻结**该账号，持久化 `state/frozen.json`
  （`{uid:{at:ISO, code, message}}`，tmp+rename 原子写，与 `state/daily-activity.json` 同目录）。
- **良性 403 白名单（本次修订起的唯一例外，来源 88lin/workbuddy-auto-signin 实测）**：
  上游把一部分**业务拒绝**也回 HTTP 403 —— 「还没领养猫猫」（`buddy/travel/depart`）
  与「兑换档位天数不足」（`/redeem`）。它们不是风控，且兄弟实现明确要求这类 403
  **先于**风控/认证判定放行（signin.py:2096/2213），否则没养猫的账号会被整个冻结、
  成长中心中止。`engine/upstream.mjs` 的 `BENIGN_403_MSGS = ["no active buddy",
  "连续登录天数不足"]`：msg 归一（trim+lower）后**精确全等**命中 → 不置 `restricted`、
  不重试、按普通业务失败返回并带 `benign403:true`（runner 记一行 `benign403` 日志，
  不静默）。**绝不模糊包含**（兄弟实现 `_is_tier_locked` 的子串匹配连「权限不足」都
  会误命中，不复制）；白名单之外的一切 403（未知 msg / 空 msg / 变体）行为完全不变，
  仍 `restricted:true` 立即冻结；`code 11140` 不参与白名单，判据一条不动。
  `travel.mjs` 的派出流程据此先认 `no active buddy` 再判 `restricted`（能走到
  `ensureBuddy` 兜底 / 如实报「还没有 Buddy」，不被误冻）。
- 冻结账号**不进** `eligibleNow()`、不进排程选号、不进 `/api/run` 缺省 uids、
  不进 `/api/checkin` 与 `/api/streak/run` 的缺省目标。
- **不再自动恢复**：只有 `POST /api/account/unfreeze`（或看板「恢复」按钮）能解冻。
  冻结不影响其他账号（不做全池熔断）。
- 显式指定冻结账号的单账号操作（`/api/task/accept`、`/api/task/claim`、`/api/checkin`、
  `/api/streak/run`）如实失败并给出上句提示，不静默跳过。
- `engine/runner.mjs`：`hold(uid)` → `freeze(uid, {code, message})`；
  新增 `unfreeze(uid)` / `frozen()`；`RESTRICTED_COOLDOWN_MS` 不再用于 403/11140
  （常量保留但标注废弃，避免其它引用悬空）。daemon 从 runner 读冻结表并原子落盘。

### 10.6 新增专家活动任务 spec（`engine/constants.mjs`）

`kind:"expert"`，`expert` 钉死**上游真实 id**（上游按 `(eventCode, id)` 去重，id 不对进度永远不动）：

| code | expert id | 名称 | 奖励 |
| --- | --- | --- | --- |
| `expert_use_maidehao` | `ex_GDl31WahyIH0` | 中国电商运营专家 | 100 |
| `expert_use_douyinyin` | `ex_FbY5nlWTqDod` | 抖音策略师 | 100 |
| `expert_use_shangjia_xuanchuan` | `ex_Weo3x2EZuSDm` | 商家宣传页与海报设计师 | 100 |
| `expert_use_bowangwang` | `ex_WZY136wV5aMt` | 直播电商教练 | 100 |

上游没下发这些 code 时零副作用（只多四条 spec 表项）。

### 10.7 MCP 工具新增（`index.mjs`，契约 §6）

- `workbuddy_tasks_streak`：参数 `{uids?}` → `POST /api/streak/run`，回一句人话摘要
  （每个账号「连登 N 天 / 补签 / 兑换 / 抽奖 +N 积分」）。
- `workbuddy_tasks_unfreeze`：参数 `{uid?, uids?}` → `POST /api/account/unfreeze`。
- `workbuddy_tasks_status` 输出补一段「已冻结账号」（uid/昵称/时间/原因），没有则省略。
- `workbuddy_tasks_run` 的 legs 说明补 `streak（连登管家：补签/档位兑换/抽奖/礼包）`。

### 10.8 实现口径收尾（实现时钉死的细节，后续修订以本节为准）

- **`fetchStreakState` 的跳过口径**：国际版（`provider !== "workbuddy"`）/ API key / 企业版账号
  返回 `{ok:true, skipped:true, ...零值}`（`days/makeupCards/lotteryChances=0`、`heatmap=[]`、
  `tiers` 三档 `status:""` + 奖励明细五键与 `count` 全 `null`），**一个上游请求都不发**；
  `runStreakSteward` 对同一批账号返回 `{ok:true}` + 一行「企业版账号无成长体系，跳过」，
  同样零上游。
- **`updatedISO` 固定 ISO 8601**（`new Date(now).toISOString()`）：`GET /api/streak` 的 10 分钟
  新鲜期由它算出，别改成别的格式（改了就没有 TTL）。
- **`redemption_status` 真实形状（2026-11-11 生产实测钉死；2026-11-16 真机补测 tiers[] 奖励明细）**：
  `{tiers:[{tier:"7d", days:7, credit:N, energy:N, cards:N, chances:N}, …], tier_7d_status,
  tier_14d_status, tier_28d_status, tier_7d_count?:N}` —— 状态在**平铺的 `tier_<档>_status`** 键上，
  不在 `tiers` 数组项里；每档奖励明细在 **`tiers[]` 项**里（`days/credit/energy/cards/chances`）。
  另兼容 `tiers:[{tier,status}]` 与 `{7d:"…"}`（后两种是早先的猜测形状，仅为容错保留）。第一版按猜测形状
  解析，结果是「days/makeupCards 正常、三档状态全空、日历 0 格」——档位兑换永远不会发生，只有拿真实
  响应回来看才露馅。`heatmap` 的真实外壳同理：**`data.cells`**（不是 `data.days`）。
  两条已由 `tests/streak.test.mjs` 的「真实报文形状」用例与 `tests/helpers.mjs` 的假后端钉住。
- **`tiers[]` 奖励明细的合并与 null 口径（2026-11-16 起）**：`tiersFromRedemption` 按**档位名**
  把 `tiers[]` 项合并进快照 `tiers[]`，输出 `{tier, status, days, credit, energy, cards, chances, count}`
  —— `status` 口径不变（平铺键优先，别改判定），五键 + `count` 的取值规则：只有「明确的非负有限数字」
  （number / 非空数字字符串）才是数字；**缺失 / 空串 / 布尔 / 对象 / 非数值串 / NaN / 负数 → `null`**
  （「上游没说」与「说了脏值」同归 null，绝不拿 0 或负数冒充有效明细）；**`0` 是合法值**（上游明确给 0
  就如实 0，与 `null` 严格可区分 —— 看板对 `null` 整项隐藏，绝不拿 0 冒充）。`count` 收平铺的
  `tier_<档>_count`（真机计数键；`tiers[]` 项的 `count` 兜底），缺失 → `null`。上游 `tiers[]` 缺失 /
  项形状异常（字符串、缺字段）→ 该档只出 `{tier,status}` + 六键全 `null`，**绝不报错、绝不猜**。
  旧缓存 / ≤0.3.8 老守护进程的 `tiers[]` 只有 `{tier,status}` —— `streakProjectionOf` 对缓存整段
  透传（不补键不改写），看板对缺失键按「未知」渲染。
- **兑换自检日志（A1 记账 bug 的防线，2026-11-16 起）**：`redeem` 成功时，用该档预期 `credit`
  （快照 `tiers[]` 明细；`null` = 上游没给明细，无从对照）与 `grantedOf()` 实发 `credit` 对照写日志：
  一致 → 「N 档位兑换成功：实发 +X 积分（预期 +Y）」（能量/补签卡/抽奖次数明细跟在后面）；
  不一致 → 追加「与预期差 ±D，见上游回执」（差值 = 实发 − 预期，带符号）；预期缺失 → 维持旧措辞
  只写实发（「N 档位兑换成功（+X 积分 …）」）。**对照结果绝不判失败**（上游回执是唯一事实，
  `earned` 永远按实发记）；这条日志是人工核对「预期 vs 实发」的自检手段，不是对账闸门。
- **`tiers[].status` 未知值语义**：只认 `locked`（未达成）/ `claimed`（已兑换）为「不动」；
  `available` 之类的**已知非锁定值**才兑换；**空串 = 上游没给这一档 = 状态未知 → 不兑换**。
  看板对未知值原样展示，**不得**当成功或以它触发动作。
- **奖励字段名（grantedOf 统一解析）**：兑换回执的实发字段带 **`_granted` 后缀**
  （`credit_granted` / `energy_granted` / `cards_granted` / `chances_granted`）——
  88lin/workbuddy-auto-signin 实测口径（其 `_redeem_reward_desc`：「直接读 `credit`
  恒为空，会把兑换所得漏计」）。`grantedOf(data)` 新字段优先、老字段
  （`credit`/`energy`/`cards`/`chances`）兜底，两种拼写都认防上游回退，一律
  `Number(...)||0`。礼包/补偿回执 legacy 拼 `credit ?? points ?? point`；兄弟实现
  没有 claim-gift/compensation 端点，礼包回执是否也带 `*_granted` 未实测 —— 现在
  `grantedOf(...).credit` 之后再兜 `points/point`，两种形状都认，防漏记。
- **补签卡 `makeup_cards` 两形状（makeupCardsOf）**：对象 `{balance:n}`（2026-11-11
  生产实测）与**裸数字** `makeup_cards: n`（兄弟实现 signin.py:2012-2014 实测：
  「只认前者的话，接口是后者时整个补登会一声不响地永不执行」）都认；都缺 → 0；
  非有限/负数 → 0。`fetchGrowthSummary`（tasks.mjs 的状态投影）同口径。
- **`GET /api/streak` 的错误口径**（镜像 `/api/credits`）：缺 `uid` → 400；uid 找不到 /
  API key / `tasksEnabled:false` → 404（「找不到可参与任务的国内版账号：<uid>」）；
  企业版（`enterpriseId` 非空，issue #3）→ 404 且给与 `/api/credits` 同一段的专属文案
  （「企业版账号没有成长体系……切换个人版账号」，§3 企业版同口径）；引擎缺文件 → 503。
  上游查询失败 → **200 +
  `error`**（有旧缓存时一并带回 `streak`），HTTP 状态不表示上游结果。
- **`GET /api/state` 不打上游**：`accounts[].streak` 只是 `state/streak.json` 的只读投影
  （没有缓存 = `null`，看板显示「未查询」）。
- **`/api/checkin` 的 `pending`**：`outcome:"pending"` 时**不带** `credit`/`streak`
  （daemon 明确置 `0`/`undefined`），看板必须渲染成「处理中，可重试」而不是成功/已领。
- **`/api/streak/run` 撞 restricted**：由 daemon 路由当场 `freezeAccount(uid)` 并落盘
  （不经过 runner），结果里 `outcome:"failed"` + 「已冻结…恢复」提示。
- **`results[]` 不含昵称**：只有 `uid`（与 `/api/checkin` 一致）；看板自己拿 `accounts[]`
  的昵称兜底（账号在跑的过程中被移除时退化成显示 uid）。
- **`settings.legs = []` 的语义**：= 「没设置」→ 用默认腿（`["growth","streak","travel"]`）；
  前端与 daemon 同口径，不做「空 = 一条腿都不跑」（要「都不跑」就别触发批量任务）。
- **`heatmap` 覆盖范围**：上游一次回**一整年**（实测 365 格，含上线前的 0 分格）。**看板只画最近 28 天**
  （`dashboard/app.js` 的 `HEAT_WINDOW_DAYS`）：整年全铺是 53 行、807px 高的细长条，而且只有近期那几天有分，
  打开看像布局坏了（2026-11-11 实测确认网格与配色本身没问题，纯粹是窗口太大）。全年有记录天数只放在汇总
  文案里（「· 全年 N 天」）。
- **`heatmap[].score` 量纲**：当天连登分（0 = 当天没连登；实测活跃日是个位到两位数，不是 0/1 布尔）。**只用于展示与「断点格是否为 0」的
  补签判断**，看板的分档着色是纯视觉（0 / 1–2 / 3–5 / 6+），不得参与任何逻辑判断。
  **可判定性（本次修订起）**：格形状扩为 `{date, score, raw}` —— `score` 是归一后的数字或
  **`null`**（脏数据/缺失/不可判定，`cellScoreOf`：只有明确的有限数字才算数），
  `raw` 保留上游原值供诊断；看板自带 `streakNum` 归一，`score:null` 展示为 0 分格
  （展示层零改动）。**补签判据 = `score` 明确是数字且 `=== 0`**（A2 起作用于当月全部
  历史格，不再只看昨日）；`null` 一律不补签
  （旧实现把 NaN/null/""/"abc" 一律归 0，脏数据会把「其实活跃或状态未知」的日子当
  成断签误花补签卡 —— 兄弟实现同口径：分数无效整段停止补登）。
- **A2 补签目标选择（2026-11-16 真机口径钉死）**：
  - **时间边界只有服务端**：候选窗口的「今天」一律取 `heatmap.data.today.date`
    （真机必有）；本机时区推的北京日**绝不做边界**（生产容器是 UTC，与本机差 8 小时
    会选错月/漏掉服务端昨天 —— `tests/streak.test.mjs` A2③ 两个方向钉死）。
    `today.date` 缺失/格式非 `YYYY-MM-DD` → 本轮不补（没边界就不猜）。
  - **上线边界**：`streak.launch_date` 有效就用它；缺失/格式无效 → 回落已知上线日
    `LAUNCH_DATE_FALLBACK = "2026-06-17"`（兄弟实现 signin.py:1576 同款硬边界；
    兄弟实现缺 launch_date 是整段停止，我们按任务口径放宽为回落 —— 断点仍限定当月，
    放大范围仅限于上线月内，风险可控）。快照 `launchDate` 保存**原样字符串**（缺失
    为空串），回落发生在 `makeupTargetOf` 内。
  - **`streak.makeup_dates` 是历史不是待办**：真机实测它在 `data.streak` 层（数组，
    已补签日期）；候选必须不在其中，否则会对同一天重复花卡。`makeupDatesOf` 兼容
    顶层 `data.makeup_dates` 兜底（防换壳），条目非 `YYYY-MM-DD` 形状的一律不参与过滤。
  - **每轮最多 1 张**（`MAKEUP_MAX_PER_RUN` 同款）：补签会改变连登天数与档位解锁，
    一张一张来，下轮重新拉最新日历/余额再补 —— 也避免「一次循环补 N 天」放大风控面。
  - **`makeup_cards.max`**（真机 = 4，余额上限）：仅记录，暂不使用。
- **A4 开盲盒前置旅行状态门（2026-11-16 钉死）**：兄弟实现实测**开盒会覆盖在途
  旅行记录**（traveling 时 open = 白丢一次旅行；arrived 未领奖时 open = 白丢奖励），
  盲盒腿在 quota 之前先 `GET buddy/travel/status` 决策：
  `traveling` → 跳过（「猫猫在外旅行，开盒会覆盖旅行记录，本轮跳过」）；`arrived` →
  跳过（「旅行归来有奖励待领，先由旅行腿领取」）；`idle` → 放行；查询失败 / state
  未知 → **保守跳过**（不花能量、连 quota 都不发，ok:true + 原因日志）。跳过永远比
  冒险开盒优先（本腿铁律：不给明确授权绝不自动花能量）。`daily_limit_reached` 是
  **旅行的**每日名额，与开盒无关，不据此跳过。**腿序不需要调整**（仍 buddy →
  travel）：门已保证开盒只发生在 idle；buddy 在 travel 前意味着 arrived 的奖励
  由本轮紧随的 travel 腿领取，下一轮盲盒腿再开。
- **`buddy/travel/status` 真机形状（2026-11-16 只读实测）**：`state`
  （`idle`/`traveling`/`arrived`）、`buddy_id`、`record_id`、`arrive_at`/`server_now`
  （**epoch 秒**，idle 时 `arrive_at=0`）、`daily_limit_reached`、`duration_hours`、
  `reward_credit`；⚠️ idle 时 `location`、`letter` 是**字符串 `"null"`**（连真 JSON
  null 都不是）—— 引擎只读 `state`，其余字段不解析，将来谁要用这些字段先自己踩一遍坑。
- **`heatmap` 响应其余真机字段（2026-11-16）**：`data.today = {date, score, is_active,
  status_text}`（引擎只取 `today.date`）；`data.range = {start_date, end_date, days}`
  与 `data.updated_at` 不透传；**`cells[]` 格内另有 `has_new_buddy`（当日是否换了新
  Buddy）**—— 对连登/补签无用，`heatmapFrom` 不透传，**仅为将来 B8（Buddy 图鉴类）
  预留记录**，现在不实现。

### 10.9 B8：Buddy 选中态（修「有 Buddy 却派不出旅行/开不了盒」）

背景：兄弟实现有 `buddy/switch{instance_id}`；账号**已有 Buddy 实例但未被选中**时，
`travel/depart` 与 `buddy/open` 都被上游以 `"no active buddy"` 拒绝 —— 旧逻辑只会去补
`first_buddy`，错报「还没有 Buddy」。修复口径（**保守、只在需要时动手**）：

- **只读探测**（`engine/buddy.buddyListOf`，两腿共用）：`GET buddy/info`（当前选中，
  `data.buddy.instance_id` 优先）+ `GET buddy/list`（清单）。两者互不阻断、任一失败按
  缺失处理并如实记日志；**清单是三态诊断的唯一依据** —— list 查询失败时整体
  `ok:false`（调用方退回 ensureBuddy 老路），绝不把「查不到」误报成「没有」。
- **switch 只在「修理性」时机发生**（`repairActiveBuddy`）：travel 腿 `depart` 失败且
  msg 归一后**精确全等** `"no active buddy"`、或盲盒腿 `open` 拿到同类拒绝之后 ——
  先查清单：有实例但 `current_buddy` 全为 false（且 info 没给 current）→ 选一个
  （`pickBuddyToSelect`：优先 `source==="gacha"` → 最早 `acquired_at` → 取不到第一个）
  `POST {chat}/activity/growth/buddy/switch` body `{instance_id}`（⚠️ **body 形状来自
  WorkDaddy 参考、尚未真机验证**）→ 重试**原请求一次**。**没失败绝不发 switch**
  （绝不主动切换用户的 Buddy）；已有选中实例（`already_selected`）与清单查不到
  （`list_failed`）都不切换。
- **三态诊断文案**（绝不混为一谈）：

| 状态 | 条件 | 文案/行为 |
| --- | --- | --- |
| `none` | 清单为空 | 「还没有 Buddy（需先完成并领取「领取一只 Buddy」任务）」；travel 腿继续走 ensureBuddy 补 `first_buddy` 老路 |
| `switched` | 有实例但未选中 | 「已有 Buddy（N 个）但未选中，已尝试切换后重试」+ 重试原请求一次；重试仍失败如实报「仍失败」 |
| `switch_failed` | switch 被上游拒 | 「已有 Buddy（N 个）但未选中，切换失败：<上游 msg>」—— **绝不报成功** |

  travel 腿 `list_failed`（清单查询失败）→ 文案「还没有 Buddy（Buddy 清单查询失败：
  …）：需先完成并领取…」；`already_selected` → 不切换，退回 ensureBuddy 老路。
- **B3 旅行 ETA**（同一批落地）：traveling 时用 `travel/status` 的 `arrive_at`/`server_now`
  （真机 **epoch 秒**）换算「约 N 分钟后回来」；已过 `arrive_at` → 「即将归来」；
  0 / 负数 / 非有限值 / 字符串 `"null"` 一律按缺失（沿用旧文案，**绝不显示 1970 或
  负数分钟**；server_now 缺失用注入时钟兜底）。idle 时 `location`/`letter` 是字符串
  `"null"` —— 引擎不解析这两个字段。

## 11. 0.3.5 新增：运营活动任务（campaign）/ skill_share 自动化 / template_5 四事件

来源：hub commit `8eede085`（v2.1.3）。**参考实现逐字对照**：本仓库外的
`<workspace>/verify-tmp/hub-v2.1.3-wb_tasks.py.diff.txt`（含未变更上下文，关键函数行号：
`CAMPAIGN_SPECS` 28、`_task_json_request` 212、`_skill_share_market_skill` 248、
`_create_skill_share_channel` 284、`_skill_share_channel_events` 335、`_run_skill_share_task` 395、
`_fetch_template_scenes`/`_template_events` 415-460、`_run_template_task` 461、
`fetch_campaign_tasks` 560、`_campaign_view` 599、`_campaign_claim` 607、`_campaign_poll` 633、
`_campaign_chat_event` 654、`_campaign_expert_events` 673、`_campaign_skill_events` 700+、
`_campaign_desktop_events` 720+、`_campaign_pick_expert` 741、`_campaign_fire` 768、
`run_campaign_tasks` 807）与测试 `<workspace>/verify-tmp/hub-v2.1.3-campaign-tests.py.diff.txt`。
**上游字段/路径/事件体一律逐字照 hub，不得自行发挥**。

### 11.1 新腿 `campaign`（运营活动任务）

- **独立契约**：base 用**计费域同源的 codebuddy.cn**（`billBase()`），路径
  `GET /portal/activity/tasks?activity_code=<code>`、
  `POST /portal/activity/tasks/<task_code>/viewed?activity_code=<code>`、
  `POST /portal/activity/tasks/<task_code>/claim?activity_code=<code>`（code 一律先 `encodeURIComponent`）。
  头族用 **chat 头**（`identity.chatHeaders(acct)`），与 hub 的 `account.headers("chat")` 同源。
- **活动清单硬编码**（与 hub `CAMPAIGN_SPECS` 同源，逐字）：`campaign_starbucks_2026`（星巴克协作）、
  `campaign_reporter_2026`（记者节福利活动）——各自的 tasks/kind/expert_id/skill_id/case_id/credit 照抄。
  kind 取值：`chat` / `expert` / `app` / `skill` / `desktop`；**`app`（手机端 App 对话）只提示、不伪造**。
- **幂等与确认口径**：领奖只 POST 成功**不算**成功，必须回读到 `claimed_at`；
  进度以 `completed_at` 或 `progress >= target_count` 为准；`need_view` 为真时先 `viewed`。
  活动任务读取失败要与「活动没下发」区分开（日志写明 HTTP 状态与正文片段）。
- **与成长腿解耦**：成长清单为空/失败时活动照跑；活动失败不影响成长腿。两者各自记账。
- **引擎出口**（新模块 `engine/campaign.mjs`）：
  ```js
  // 只读：按活动聚合任务与进度；任一活动失败不影响其余，全部失败 → {ok:false,error}
  export async function fetchCampaignState(acct, opts = {})
  // -> {ok:true, activities:[{code,label,page,tasks:[{taskCode,label,kind,progress,target,credit,
  //                            completedAt,claimedAt,needView}], claimable:number, claimed:number}],
  //     updatedISO}  (opts 若只关心某个 code 可传 {codes:[…]} —— 缺省全跑)
  // 写：viewed / 事件上报 / 轮询 / 领奖；绝不抛（restricted 透传）
  export async function runCampaignTasks(acct, opts = {})
  // -> {ok, earned, restricted?, logs:string[], actions:{viewed:[], fired:[], claimed:[]}, state:<fetchCampaignState>}
  ```
- **daemon**：
  - `LEGS = ["growth","mp","campaign","streak","buddy","travel","night"]`（顺序定死；
    活动任务独立于成长体系，排在 mp 之后、streak 之前；runner 的 `LEG_ORDER` 同序）；
    `LEG_NAMES.campaign = "活动任务"`；`SCHEDULE_HOURS_LEGS` 增 `campaign`，**默认 `[]`（留空=不排）**。
  **2026-11-13 用户要求：看板排程区去掉「活动任务」与「夜猫子」两行输入框** —— 后端仍支持
  `hours.campaign` / `hours.night`（`POST /api/settings` 可配），看板保存时对这两条腿**原样回传当前值**，
  绝不因为「界面上看不见」而被清成 `[]`。
  - `GET /api/campaign?uid=<uid>[&refresh=1]` → `{uid, cached, campaign:<11.1 state 形状>|null, error?}`；
    缓存 `state/campaign.json`，10 分钟新鲜期，节流口径与 `/api/streak` **完全一致**（含 409 busy）。
  - `POST /api/campaign/run {"uids":[…]}` → `{results:[{uid, outcome:"ok"|"skipped"|"failed", earned,
    message, detail:{activities:[{code,label,viewed,fired,claimed}], claimed:[taskCode…], unavailable:[…]}}]}`；
    缺省 uids = 未冻结且参与任务的账号；账号间隔 1500ms；冻结账号如实失败（同 §10.5 文案）。
  - `/api/state` 每账号增 `campaign`：`11.1 state 形状 | null`（**只读投影 `state/campaign.json`，
    绝不为它打上游**）；顶层 `enterpriseSkipped` 等字段不动。
  - `campaign` 腿走 job 时，runner 与「成长/小程序」一样按账号顺序、受全局 ≥1s 节流与账号间隔约束。
- **MCP**：新工具 `workbuddy_tasks_campaign`（args `{uids?}` → `POST /api/campaign/run`，
  回一句人话摘要：每个账号「活动 N 项 · 已领 M · +X 积分」）。

### 11.2 `skill_share` 改为可自动化（原「不可自动化」结论作废）

- `constants.TASK_SPECS.skill_share` 改为 `{ kind:"skillshare", target:1, reward:100, name:"分享一个技能给好友" }`，
  **移出 unforgeable**；注释改为「官方 Open Platform 路径（hub 8eede085）；创建渠道会在上游真实生成分享链接」。
- 流程（**逐字**照 hub）：市场技能目录 `POST billBase()/v2/operation-platform/market/skill/list`
  `{"page":1,"page_size":20}`（chat 头）→ 选技能（偏好 `skill_2097350077599879168`，否则第一个可用）
  → `POST https://open.workbuddy.cn/api/v2/open-platform/asset-shares/c2c/channels`
  （body/头逐字照 hub：`asset_kind/asset_source/asset_ref/ways/extra`；头在 chat 头基础上
  `Content-Type/Accept/User-Agent=desktop/X-User-Id/X-Domain: copilot.tencent.com`）
  → **必须同时拿到 `share_code` 与 `ways[share_way=="link"].resource_ref`** 才继续
  → 上报两条 `skill_share_channel_action`（`click` / `success`，字段逐字照 hub）到 **chat 域** `/v2/report`
  → 轮询成长任务进度（4 次 × 3s）→ 领奖（复用现有 `claimTask`，回读确认）。
- **诚实口径**：市场/渠道/事件任一步失败 → 记一行原因、跳过、不领奖、不伪造；`restricted` 照常透传冻结。
- 该 code 属于成长体系，**由 growth 腿执行**（不进 campaign 腿）；看板无需新入口（任务行照常显示）。

### 11.3 `template_5` 四事件 + 真实场景

- 场景表：`GET https://www.workbuddy.cn/console/as/support/scenes?locale=zh-CN`（chat 头）→ `data.scenes[]`；
  请求失败/为空才回落 hub 的内置表 `[("0","幻灯片"),("4","深度研究"),("8","数据分析"),("16","设计"),("20","日常开发")]`。
- 按**缺口**逐组上报四事件：`agent_task_created` → `agent_task_created_with_template` →
  `template_used` → `playbook_prompt_send`（字段逐字照 hub `_template_events`）。
- 现有 `kind:"template"` 的单事件实现（`agent_task_created_with_template` + 硬编码「幻灯片」）**替换**为本实现；
  进度未确认不提前领奖。

### 11.4 顺带核对（默认不改行为）

- 签到：核对我们的 `/api/checkin` 分类是否已覆盖 hub `a576ab7a`「重复签到不再冒充成功(+100积分)」；
  已覆盖 → 只在报告里说明，不动代码。
- 积分明细：核对 hub `d9805d5f`「拉全状态 + 官方累计口径」与 `engine/credits.mjs` 的差异；
  仅当我们的「已消耗/累计」口径与官方不一致时，按 hub 口径修展示层（只读，不改查询语义之外的字段名）。

### 11.5 看板的「跑一轮」改走 job + 活动明细排序（2026-11-13 用户反馈）

**症状**：账号行「跑一轮活动任务」与批量条「连登管家」调的是**同步路由**（`POST /api/campaign/run`
/ `POST /api/streak/run`），而**实时步骤/日志只有 job 才有** → 按钮只显示「运行中…」然后直接出结果，
用户等的那段时间没有任何进度。

**口径（看板侧）**：

- 「跑一轮活动任务」（单账号）与批量条「连登管家」**改为起 job**：
  `POST /api/run {uids:[…], legs:["campaign"]}` / `{uids:[…], legs:["streak"]}` —— 实时进度走既有
  SSE（`job`/`step`/`log`），结果进「历史」，与「批量做任务」完全同款；`409 busy` 沿用现有提示口径。
- `POST /api/campaign/run` 与 `POST /api/streak/run` **保留**（MCP 工具 `workbuddy_tasks_campaign` /
  `workbuddy_tasks_streak` 与外部 API 使用者仍在用），只是看板不再直接调它们。
- **job 结束刷新活动缓存**：daemon 在 job 收尾（`finishJob`，与现有「刷新快照」同一处）对 job 涉及的
  uid 逐个静默 `fetchCampaignState` 写回 `state/campaign.json`，让看板活动明细在 job 完成后自动更新
  （不再要求用户手动点「刷新快照」）；失败只记日志，不影响 job 结论。
- **活动任务明细排序**（前端）：活动之间「**未完成在前、已完成的在后面并默认折叠**」；活动内部任务
  同样「未领在前、已领在后」。用户手动展开过的活动保持展开（3 秒轮询重绘不丢状态）。

### 11.6 任务明细重做：按来源分类 + 未完成在上 / 已完成沉底折叠 + 活动任务并入

**用户要求（2026-11-13 原话）**：「可以把现在在任务明细重做，然后把活动任务明细合并进任务明细，
小程序任务 活动任务 成长任务分好类，完成的任务往下放，自动折叠起来，未完成的往上放」。

**口径**：

1. **一张任务表、三个分组**，顺序固定 `成长任务` → `小程序任务` → `活动任务`；分组标题带计数
   （例：`成长任务 · 12 项 · 待领 2`）且可折叠（默认展开；折叠状态记住，3 秒轮询重绘不丢）。
   - 成长任务 = 快照里**非** MP code 的任务（现有口径）
   - 小程序任务 = 快照里 `isMPTask()` 命中的（现有「小程序」徽章口径）
   - 活动任务 = `accounts[].campaign` 投影（§11.1）里的活动与任务，**新增落进这张表**；
     活动作为子标题（`星巴克协作 · 可领 0 · 已领 0/3`），任务行显示进度/奖励/徽章
2. **组内排序**：未完成（未接取 / 进行中 / 待领奖）在上；**已领奖的沉到下面并自动折叠**
   （`▸ 已完成 N 项`，默认收起；用户手动展开后保持展开）。活动任务按 `claimedAt` 判已领。
3. **活动任务行的动作**：
   - 可领（`completedAt` 非空 且 `claimedAt` 空）→「领取」→ 新路由
     `POST /api/campaign/claim {uid, activityCode, taskCode}`（引擎 `claimCampaignTask`；
     **必须回读 `claimed_at` 才算成功**，口径同 §11.1）
   - 未完成 → 不给按钮，行内一句「点分组标题的『跑一轮活动任务』执行」；`kind==="app"` 的行
     显示「需手机端 App 完成，脚本不伪造」（§11.1 的诚实口径）
   - 徽章：`活动`（来源）；`需手机端`（kind==="app"）
4. **勾选与批量**：活动任务行给复选框（当 `runCampaignTasks` 支持 codes 时）；
   批量 `POST /api/run {codes:[…]}` 里活动任务 code 拼成 **`<activityCode>:<taskCode>`**；
   引擎 `runCampaignTasks(acct, {codes})` 只处理命中的活动/任务（不传 codes = 全跑，现状不变）。
5. **账号行**：保留「活动任务：<活动> p/t · … · 可领 N [跑一轮活动任务]」这条摘要，
   但**去掉它下面的可折叠明细列表**（明细已经进任务表）；连登条、凭据列共轴、日历位置不动。
6. 其余不变：成长/小程序任务的勾选语义与单行接取/领奖路由、活动腿/排程/批量口径、`/api/campaign` 缓存。
