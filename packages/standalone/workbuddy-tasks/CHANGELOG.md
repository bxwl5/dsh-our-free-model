# 更新日志

## 0.4.7 — 2026-12-01

**修复猫猫旅行自动接力中途开启未补探及跨日零点清理问题 + 排程小时格式提示优化**（社区 issue #15）。

### 修

- **猫猫旅行自动接力补探与跨天接力保持（`daemon.mjs`）**：
  - `loadEngine` 纳入 `engine/travel.mjs`，新增 `syncTravelRelay()`：当用户开启「猫猫旅行自动接力」保存设置或守护进程启动时，自动补查尚未登记的账号旅行状态，若猫猫已在途（`traveling`）或已到达待领奖（`arrived`）立即写入 `state/travel-relay.json` 并通过 SSE 同步到看板，无需等到次日定时窗口。
  - 修复 `pruneTravelRelay()`、`travelRelayPendingList()` 与 `checkScheduler()`：跨北京零点时仅清理昨日的 `dailyLimitReached` 与空记录，保留前晚出发、次日才到达的在途接力计划。
- **看板接力实时反馈与排程小时输入提示（`dashboard/app.js`、`dashboard/index.html`）**：
  - `handleSSE()` 新增 `relay` / `relay-sync` 事件处理（接力触发时弹出通知并刷新状态），「下一次运行」支持区分今日与跨天「明天 HH:MM」。
  - 排程小时输入框占位与说明明确写出填 `0–23` 北京时间整数、逗号/空格分隔（如 `9,21`），留空即不排程（回应 issue #15）。

### 自查

- 全量测试 713 项用例（82 suites）全部通过（含 `issue14-travel-relay`、`release-consistency` 与 NAS 容器实机自动接力闭环验证）。

## 0.4.6 — 2026-11-30

**看板「实时进度」空态新增 Chrome 离线恐龙风格像素小猫跑酷小游戏**。

### 新增

- **实时进度空闲小游戏（`dashboard/cat-runner.js`）**：
  - 当没有批量任务或排程在跑时，利用「实时进度」卡片原有空白展示 Chrome 离线小恐龙风格的像素小猫跑酷游戏（方块小猫视觉灵感源自 `RMvdesi/obsidian-prism` 中的 Gemini 桌宠小猫，为独立净室原创实现）；画布日间保持透明与面板背景无缝融合，无外框与蓝色聚焦框，并自动跟随浅色 / 深色主题切换。
  - 支持 `Space` / `↑` / `W` / 点击画布跳跃（长短按可变跳高、落地前预输入缓冲）、`↓` / `S` 下蹲或空中速降、仙人掌与 250 分解锁的扇翅翼龙障碍、`700` 分昼夜反色循环、`localStorage` 持久化最高分与 WebAudio 8-bit 像素音效开关。
  - `dashboard/app.js` 在 3 秒轮询或 SSE 状态刷新期间复用已挂载的游戏实例不打断对局，有新任务启动时立即卸载释放资源，任务结束后支持点击「返回空闲」回到小游戏；键盘监听在弹窗打开或输入框聚焦时自动让路并暂停。

### 自查

- 全量测试 712 项用例（82 suites）全部通过（含 `dashboard-cat-runner`、`dashboard-css`、`release-consistency` 与 NAS 容器实机联调）。

## 0.4.5 — 2026-11-30

**空跑状态精准区分 `skip` + 放开 `growth` 可选排程 + 猫猫旅行自动接力循环**（社区 issue #13、issue #14）。

### 修

- **无可执行任务/未下发/零能量空跑不再虚报 `ok` /「完成」**（issue #13）：
  - `engine/miniprogram.mjs`、`engine/travel.mjs`（夜猫子及旅行当日限额/无可领跳过）、`engine/buddy.mjs`、`engine/streak.mjs`、`engine/campaign.mjs`、`engine/tasks.mjs` 在未产生点亮、领奖或状态推进时返回 `skipped: true` 与明确的跳过说明。
  - `engine/runner.mjs` 据此将步骤状态记为 `"skip"`（看板历史列显示「跳过」），不再写成 `"ok"` /「完成」。
- **任务字段 `task_code || code` 兜底与未知新码日志提示**（issue #13）：
  - `fetchTasks()` 与 `fetchMPTasks()` 统一兼容 `t.task_code || t.code || ""`；未知新码保留 `type`/`reward` 摘要，不伪造事件，服务端已完成时仍走只领奖兜底。

### 新增

- **成长任务 `growth` 支持可选小时窗口排程（默认留空 `[]`）**（issue #13）：
  - `daemon.mjs` 的 `SCHEDULE_HOURS_LEGS` 纳入 `growth`（默认值 `hours.growth = []`，留空不自动触发），看板排程区新增「成长任务」小时输入框。
- **猫猫旅行自动接力循环（默认关闭）**（issue #14）：
  - 原排程面板「运行默认」更名为「运行设置」，新增「猫猫旅行自动接力」开关（`settings.travelRelay`，默认 `false`）。
  - 开启后，当 `arrived` 领奖完成且未达今日上限时，同轮自动重新查询并续派下一趟；`daemon.mjs` 持久化记录 `state/travel-relay.json`，在 `scheduler && travelRelay` 启用时按服务端 `arrive_at` + 随机 `60–300s` 风控抖动自动触发下一轮领奖续派，直到 `daily_limit_reached` 当日停止、次日重置。

### 自查

- 全量测试 705 项用例（82 suites）全部通过（含 `issue13-empty-run-and-discovery`、`issue14-travel-relay`、`release-consistency` 与 NAS 容器实机联调）。

## 0.4.4 — 2026-11-28

**修复猫猫旅行 `no unclaimed travel` 误冻结账号 + 看板顶栏 GitHub 入口**（社区 issue #10 / PR #11 by `@WW-shan`）。

### 修

- **猫猫旅行领奖遇到 `no unclaimed travel` 不再冻结账号**（issue #10 / PR #11 by `@WW-shan`）：
  - `engine/upstream.mjs` 将精确文案 `"no unclaimed travel"` 加入良性 403 白名单 `BENIGN_403_MSGS`（保持 `trim().toLowerCase()` 精确全等匹配；若信封带 `code: 11140` 仍按风控处理）。
  - `engine/travel.mjs` 的 `travel/claim` 分支在确认未触发 `restricted` 后识别该良性 403，返回正常跳过结果（`ok: true, action: "idle"`：「没有可领取的旅行奖励，本轮跳过」），不再触发永久冻结。

### 新增

- **看板顶栏新增 GitHub 项目主页快捷按钮**：
  - `dashboard/index.html` 与 `dashboard/style.css` 在右上角主题切换按钮左侧新增 GitHub 图标入口，点击在新标签页打开仓库主页。

### 自查

- 全量测试 699 项用例（82 suites）全部通过，含 `release-consistency` 与 `BENIGN_403_MSGS` 精确全等 / `code: 11140` 反例回归。

## 0.4.3 — 2026-11-27

**修复插件宿主重启或其它插件自动更新后守护进程被误关的问题**（社区 issue #9）。

### 修

- **宿主重启不再误杀共享守护进程**（issue #9）：
  - `index.mjs` 移除退出钩子中对守护进程的 `shutdownDaemon` 调用，避免 Magpie 因其它插件更新重启宿主时，旧宿主退出把新宿主复用的共享守护进程一并关闭。守护进程的正常停机继续由 `daemon.mjs` 自身监听 `plugins.json`（`off: true` / 被移除）、`control.json`（`desired: "off"`）及 Magpie 网关退出完成。
  - `lifecycle.mjs` 的 `shutdownDaemon` 与 `daemon.mjs` 的 `POST /api/shutdown` 增加 `?pid=` 校验（PID 不匹配返回 HTTP `409`），防止跨代误关同端口新守护进程。
  - `lifecycle.mjs` 的 `ensureDaemon` 启动轮询要求新写出的 `daemon.json` PID 与刚拉起子进程一致（或确认竞态胜者），新增 `isPluginDisabledInConfig` 遵守 `plugins.json off:true`，并支持传入 `version` 在版本变化时平滑替换升级。
  - `index.mjs` 新增宿主侧 `ensureOnce` 单飞收敛、复用已有进程后 3 秒复检与 30 秒周期看门狗，并在工具调用失败或配置变更后自动恢复守护进程。

### 自查

- 单元、外壳与端到端回归测试全部通过（697 项用例，含 `host-restart-lifecycle` 与 `release-consistency` 校验），并在 NAS 容器环境完成实机升级与生命周期联调验证。

## 0.4.2 — 2026-11-27

**修复活动终态（`410 / 12331`）卡轮询 + 快照残留体验优化**（社区 issue #8）。

### 修

- **活动已结束/未开始不再继续上报与长时间轮询**（issue #8）：
  - `engine/campaign.mjs` 在 `campaignView()`、`campaignClaim()`、`fetchCampaignRows()`、`campaignPoll()`、`claimCampaignTask()` 中统一识别活动终态（`res.status === 410 || res.code === 12331`），返回 `{ ended: true, reason }`。
  - `runCampaignTasks()` 命中活动终态时输出 `☕️ <活动名>: <原因>，跳过` 并直接 `break` 跳出当前活动的任务循环，不再继续事件上报与慢轮询，后续其他活动正常执行。
  - `daemon.mjs` 记住由写接口/轮询发现的已结束活动，并在后续刷新活动缓存（`refreshCachedAfterJob` / `GET /api/campaign`）时保留 `ended: true` 与 `claimable: 0`（写操作恢复成功时自动清除）。
  - `dashboard/app.js` 在活动子标题与任务行展示「已结束」徽章与原因，禁用已结束活动任务勾选并从待领奖计数中排除。

### 优化

- **陈旧快照提示与收尾刷新预算**：
  - `engine/tasks.mjs` 在勾选任务不在实时任务表时补充提示「上游可能已下线或本地快照过期，请点击「刷新快照」更新列表」。
  - `daemon.mjs` 的 `finalizeJob` 收尾 `refreshSnapshots` 跳过整号跳过的账号，并将预算放宽至 `Math.max(12000, uids.length * 8000)`、上限 `20` 个账号，减少多账号下陈旧任务残留在看板列表的情况。

### 自查

- 单元与端到端回归测试通过（含 `release-consistency` 版本一致性校验与 NAS 真实环境联调验证）。

## 0.4.1 — 2026-11-23

**签到收益归位 + 文档指路**（社区 issue #6）。只动签到记账与文案，成长/小程序/活动三条腿的行为与接口零变化。

### 修

- **看板「今日积分」不再漏掉签到收益**。此前 `doCheckin` 是手动单账号操作，不产生 step、也不走 `finalizeJob`，它的收益从来进不了 `history.json`，而 `computeStats()` 只累加 history —— 只有签到的日子里「今日积分」恒为 0。
  - 手签（`POST /api/checkin`）成功后按回执补一条历史行：`leg: "checkin"`、`claimed/done → ok`、`pending → skip 且 credit 0`、其余 `fail`；不带 `jobId`，不会让「运行轮次」虚高。
  - `computeStats()` 并读 magpie 本体的签到账本 `/config/magpie/plugin-checkin.json`（`auth.checkin` / `settings.workbuddyCheckin` 写入）：当日（北京日）`workbuddy|*` 的 `claimed/done` credit 计入今日积分。**与手签历史行按账号取较大值**，同一天两边都有记录时绝不重复相加。账本只读，本插件绝不写 magpie 的文件。
  - `/api/state.stats` 新增只读字段 `checkinCreditsToday`（今日签到收益），便于对账。
- 历史表「腿」列认 `checkin` → 「每日签到」（`LEG_NAMES`；`checkin` 不进 `LEGS`，不是可排程的腿）。

### 文档

- README 的「每日签到」与「边界清单」补上指路：**自动签到的开关在 magpie `settings.json` 的 `workbuddyCheckin`**（Settings → Usage → Plugins），本插件不做自动签到是设计如此，别再被当成缺陷找。

### 自查

- 全量 **686 用例**全绿（新增 `tests-shell/checkin-stats.test.mjs` 4 例：手签落账 / pending 不入账 / 本体账本计入 / 两边去重）。
- `node --check daemon.mjs`、`node --check dashboard/app.js` 通过。

### 合并后的维护者补充（PR #7 by @tonkevip 之后）

- **版本号补齐六处**：PR 只改了 4 处（`package.json` / `index.mjs` / `page` 页脚 / `dashboard` meta），
  漏了 `daemon.mjs` 的两处兜底字面量 —— 那两处是「`package.json` 读不到时 `/api/hello` 报什么版本」，
  漏了会在异常路径上报旧版本、看板误挂「守护进程版本落后」胶囊。
- **`docs/CONTRACT.md` 补三处**：§3 的 `stats` 加 `checkinCreditsToday`；`/api/history` 补 `leg:"checkin"`
  行口径（不进 `LEGS`、不带 `jobId`、`trigger` 恒 manual）；§10.4 新增「签到收益归位」小节
  （手签落历史 / 并读 magpie `plugin-checkin.json` 的匹配与过滤规则 / 按账号取较大值去重 /
  只读不写 magpie 文件）。
- **账本读盘节流**（PR 里的 P2）：看板 3 秒轮询 `/api/state` 会反复调 `computeStats`，原先每次
  都重新 `readJson` 账本并 `loadAccountsAll()`。现在按 **`mtime+size` 签名缓存**：文件没变不重复
  解析；magpie 刚写完（签名变）立刻重读，不靠 TTL 猜。附 2 条回归（缓存命中不叠加 / 变更立刻生效）。
- 顺手把注释里无法验证的外部版本断言（「plugins#254 之前」）换成实测口径（2026-11-24 生产账本
  确认键右半 = `plugin-auth.json` 条目键）。
- 全量 **688 用例**全绿（+2）。

## 0.4.0 — 2026-11-17

**界面优化版**：由用户提供的一版 UI 方案，本仓库实装、跑通全部测试并部署验证。**纯界面改动，行为与接口零变化** —— `engine/` 全部模块、`lifecycle.mjs`、`page/app.js` 与 0.3.9 逐字节一致（已逐文件比对确认）；`daemon.mjs`/`index.mjs`/`package.json` 只有版本字面量 0.3.9 → 0.4.0。

### 看板（`dashboard/`）

- **今日概览改为 Bento 卡片区**：三张 KPI 卡各带语义色圆点与说明（今日积分 / 今日能量 / 运行轮次），「数据只来自本机守护进程」的口径不变；结构从 `div` 改成语义 `<section aria-label>`。
- **批量操作坞**：悬浮毛玻璃样式，腿勾选与「自动领奖」开关收进 `batch-controls`，按钮区与提示区（已选账号 / 任务级勾选汇总 / 接取说明 / 冻结总览）分区收敛，不再是平铺一行。
- **运行日志**：给日志面板套了控制台外壳（`log-shell` + `log-chrome`：三个窗口点 +「Console · 运行日志」标题），滚动与重绘抑制逻辑未动。
- **标题与微文案统一**：「账号与任务工作台」「历史记录」，排程开关说明缩短；账号领奖进度条高度 4→6、圆角 2→3。
- 按钮补齐 `:hover` / `:active` 反馈（按下 1px 下沉），`jump` 列空值加 `row-jump-none` 类。

### 入口卡（`page/`）

- 品牌区间距与 logo（40→44）、卡片内边距/圆角、`details` 展开态与 toast 成功态样式打磨；标题微调（「独立看板」「使用说明」「凭据安全」）。
- **`page/app.js` 未改**：端口解析（插件选项 `port` / `dashboardUrl` / 主机推导）与 0.3.9 完全一致。

### 实测中发现并修掉的一个真 bug（0.3.9 带进来的）

- **用量明细切窗口竞态**：`/api/usage` 请求在途时点「近 7/30/90 天」，`loadUsageDetail` 的 loading 守卫会静默丢弃新窗口、旧请求返回后又因 `days` 不匹配被早退丢弃 —— 面板**永久卡在「查询中…」**、刷新按钮一直禁用、窗口高亮停在旧值（生产实测：上游耗时 5.2s 时必现）。修法：切窗口时先立刻高亮并渲染；陈旧结果回包时若只是窗口/账号变了，就复位 loading 并按当前窗口补取一次（`req` 变了则照旧丢弃，交给新请求）。

### 自查

- 全量 **682 用例**全绿（含 `tests/dashboard-css.test.mjs` 的 CSS 结构校验与 `tests/release-consistency.test.mjs` 的版本一致性）；`node --check dashboard/app.js` 通过。
- 安全自检：新增样式**无** `@import` / `url()` / 自定义字体，无任何外部资源或第三方引用；脚本引用仍只有本地文件与 magpie 的 `_magpie/bridge.js`。
- 版本六处同步（`package.json` / `index.mjs` / `daemon.mjs` ×2 / `page` 页脚 / `dashboard` meta）= **0.4.0**。

## 0.3.9 — 2026-11-16

这一版是**一轮「把上游口径对齐真机」的修复 + 三项新能力**。做法：逐块核对了同域兄弟实现
`88lin/workbuddy-auto-signin`（MIT）与 `babygoton/WorkDaddy`（AGPL，**一行代码未采用**，只做事实取证），
并在生产 NAS 上做了一轮**只读探测**（10 次调用、零写操作）把字段名与形状钉死，再动代码。

### 修复（都是我们此前可能弄错的地方）

- **档位兑换的实发奖励字段**：上游回执是 `credit_granted / energy_granted / cards_granted /
  chances_granted`，我们此前只读 `credit` —— 于是**兑换成功但收益恒记 0**（生产旁证：streak 腿 10 条
  历史收益全 0，对照组 growth 腿 2723 分非零）。新增 `grantedOf()`：新字段优先、老字段兜底；礼包/补偿
  回执同口径。
- **补签目标选择**：从「只补北京昨日」改为**按月取最近断点** —— 以服务端 `heatmap.data.today.date` 为
  「今天」（本机时区不可信）、排除 `streak.makeup_dates` 已补日期、不早于 `launch_date`（回落上线日
  2026-06-17）、`score` 必须是**明确数字 0**、每轮最多 1 张卡、余额 0 不发请求；没补时把「无需补签 /
  已补过 / 日历为空 / 早于边界 / 余额 0」分开写清，不再混成一句。
- **连登日历脏数据防线**：`score` 归一为「数字或 `null`」，只有明确数字 0 才算断签（此前
  `Number(score)||0` 会把脏数据归 0 → **可能误花补签卡**）；`makeup_cards` 兼容 `{balance}` 与裸数字
  （真机是 `{balance:3,max:4}`）。
- **良性 403 不再被当成账号风控冻结**：上游会把 `no active buddy`、兑换「连续登录天数不足」这类
  **业务拒绝**也回 403，而我们此前**任何 403 一律 `restricted`**（冻结账号、要手动解冻）。现在这两条
  **精确全等**命中时按普通业务错误处理（返回带 `benign403`、日志留痕），其余一切 403 与 `11140`
  行为**完全不变**（红线不放松）。顺带把 `travel` 的判定顺序调对，让「没领养猫猫」能走 `ensureBuddy`
  兜底而不是被冻号。
- **开盲盒不再覆盖在途旅行**：开盒前先查 `buddy/travel/status`；`traveling` / `arrived`（有待领奖励）/
  状态查询失败或未知 → **一律跳过开盒**（不花能量），腿序（buddy→travel）不变。
- 归档更正：连登日历是 **365 天**（此前注释与契约写「近 28 天」）。
- **已完成任务的「只领奖」兜底**：对「上游下发但我们未收录的 code」与「标注需真实操作（unforgeable）」这两类任务，我们此前**在领奖之前就 return** —— 于是用户自己已经手动完成、上游显示 `completed` 的任务，奖励永远拿不到（只能去官方 App 点领取），将来上游上新任务码同样漏领。现在：**任何**任务只要上游显示已完成且本轮允许领奖，就调一次领奖；**绝不接取、绝不上报事件**（不伪造进度这条红线不动），失败按上游原因如实记日志、不判失败，风控 `restricted` 照旧透传。小程序链式任务不在此列（有自己的链路）。

### 新增

- **用量明细**：新只读接口 `GET /api/usage?uid=&days=1–90`（按**北京日**与**按模型**聚合，10 分钟
  缓存、`days` 是缓存键；**只有显式请求才打上游**，`/api/state` 绝不顺带调用）。上游行里的 `input` /
  `inputTrunc` 是 **prompt 原文，归一化时显式丢弃**，绝不落盘、绝不回显。看板积分明细弹窗新增
  「用量明细」（近 7/30/90 天、按日与按模型、数据时刻、缓存说明、分页截断与未解析记录提示）。
- **Buddy 选中态修复与诊断**：`no active buddy` 失败后先查 `buddy/info|list`；**有实例但未选中**才
  `buddy/switch` 并重试一次（**绝不主动改用户当前 Buddy**，没失败不发请求）。诊断文案区分「没有
  Buddy / 有但未选中（已切换）/ 切换失败 / 清单查不到」，不再一律错报「还没有 Buddy」。
- **签到健壮性**：主路径 **404 或网络层失败**时才换拼法与主机（`{bill}/billing/meter/daily-checkin`
  → `{bill}/v2/...` → `workbuddy.cn` 域），**401/403/业务码/pending 一律不换**；领取成功后重查连登状态
  并如实回填回执（拿不到就记 `statusError`）。
- 小项：抽奖中实物奖（`need_address`）提示去成长中心填收件信息；`insufficient lottery chance balance`
  视为常态而非失败；`GET .../lottery/chances` 的 `balance` 作为抽奖次数回退源；旅行进行中显示
  「约 N 分钟后回来」（`arrive_at`/`server_now` 是 **epoch 秒**，idle 时 `location`/`letter` 是字符串
  `"null"`，按缺失处理）；`/api/state` 的连登投影补 `nextTier` / `nextTierRemaining` / `remainingDays` /
  `todayActive`，看板连登条显示「距 28d 档还差 N 天（+120 积分）· 今日已活跃」；**连登档位奖励明细**（上游 `redemption_status.tiers[]` 的 `credit/energy/cards/chances`，此前被我们丢弃）已接进 `/api/state` 的 `streak.tiers`（上游没说的一律 `null`），**主要供兑换自检与看板连登条使用**：兑换日志改成「实发 +X（预期 +Y）／与预期差 ±D」的自检口径（这正是 A1 那个记账 bug 的自检手段）；档位徽章**只显示状态**（`7 天：已兑换`），不带奖励括号。

### 关于参考实现（口径来源与许可边界）

- 行为口径参考 **`88lin/workbuddy-auto-signin`（MIT）**：签到主路径的已知业务 403 语义、补签候选规则、
  `arrive_at` 与奖励字段名等，是我们对齐真机的依据；若将来搬运其代码，需在本仓库保留 MIT 声明与出处。
- **`babygoton/WorkDaddy`（AGPL-3.0）只用于对照与事实取证，一行代码、一段实现都没有采用**（它依赖
  Electron/CDP 注入桌面客户端，与本插件的无头 HTTP 路线正交；其「桌面端专属任务」能力我们不具备，
  相关任务仍维持诚实跳过）。
- 本次仍未验证、已在 `docs/CONTRACT.md` 标注：`buddy/switch` 的 body 形状（来自参考实现）、备用签到
  路径拼法、`checkin-activity-status`（疑似写操作，**未接入**）。

### 测试

全量 **682 用例**（+76）：新增覆盖 `grantedOf` / `makeupCardsOf` / 日历脏数据防线、良性 403 白名单与
「其余 403 仍冻结」红线、补签候选选择（跨月 / 上线前 / 已补 / 余额 0）、开盒状态门四态、Buddy 三态
诊断与「没失败不发 switch」、用量聚合与 **prompt 字段被丢弃**、签到兜底链（只 404/网络失败才换）、
`/api/usage` 路由参数校验与 10 分钟缓存；`get-user-request-usage` 的真机外壳（`data.data[]` + `data.total`、北京时间裸串 `requestTime`）与「外壳不符时错误文案带实际键名」。

## 0.3.8 — 2026-11-15

修 issue #5（LittleNightmare 报）：守护进程实际在 8761（`state/daemon.json` 里 `port=8761`、
`/api/hello` 通），插件入口卡给的看板地址却是 4390，打不开；停掉再重启也回不到 4390，
清空 `dashboardUrl` 无济于事。

### 修复

- **端口不再从残留 `daemon.json` 继承（回归根源）**：旧 `ensureDaemon` 把 `prev?.port`
  当偏好回传（`WB_DAEMON_PORT`）—— 历史上任何一次端口顺延（被占用 +1..+9 或随机端口）
  都会被永久记住，4390 空出来了也回不去，这正是「重启还是 8761」的机制。现在期望端口
  只来自显式传入（源头是插件选项 `options.port`，经新增的 `lifecycle.normalizePort`
  归一），未传/非法 = 默认 4390；`daemon.json` 的 `port` 降级为**观察值/复用探测线索**
  （复用健康进程仍用它探活），顺延结果绝不回灌成偏好。`prev` 只剩两个用途：`key` 沿用、
  健康则复用（绝不重启）。
- **新增插件选项 `port`**（`package.json` 的 `magpie.options`）：填 `1–65535`（number /
  纯数字字符串均可）就固定用它，入口卡按主机推导的地址与 `daemon.json` 随之对齐；非法值
  忽略并回默认，宿主日志有一行提示。这是 issue 期望的「能指定端口」入口。
- **日志把「期望 vs 实际」说清**：daemon 就绪时若实际绑定 ≠ 期望端口（占用顺延），明确写
  「期望端口 X 被占用，实际绑定 Y；看板地址用 Y（state/daemon.json 的 port 是唯一真相）」；
  宿主侧在实际 ≠ 期望时补一行（顺延或复用了别端口的旧进程），并指路「想固定就把实际端口
  填进插件选项 `port`」；复用健康守护进程而端口不同时也如实说明（本次用哪个、重启后回到
  哪个）。端口顺延语义本身不变（`opts.port > --port/WB_DAEMON_PORT > 默认 4390`，占用
  +1..+9 再随机）。

### 为什么这样修

顺延是必要兜底（端口真被占时不能死），错的是把兜底结果当成了偏好 —— 两件事被 `prev?.port`
一行代码焊死了。拆开后：配置端口（用户意图）与实际端口（观察值）各归各，`daemon.json` 只
负责后者；「固定端口」则交给新的 `port` 选项，让意图有地方落。

### 生产验证方式

- 残留场景：把 `state/daemon.json` 的 `port` 手改成任意空闲端口（pid 换成一个看着活着的
  非守护进程），重启插件 → 守护进程绑 4390（或你配的 `port`），不再粘在残留端口上；
- 固定端口：插件选项 `port` 填实际想用的端口 → 重启后 `daemon.json` 的 `port` 与入口卡
  推导地址一致；
- 顺延可见：占住 4390 再启动 → 启动日志出现「期望端口 4390 被占用，实际绑定 4391；看板
  地址用 4391」。

### 测试

- 新增 `tests-shell/daemon-port-option.test.mjs`：显式 `port=P` + 残留 `port=Q` → 绑 P
  不绑 Q；不传 port + 残留 `port=Q` → 实际 ≠ Q（不硬断言 4390，开发机上它可能被占）；
  `normalizePort` 合法/非法边界全表。
- `tests-shell/daemon-restart-stale-pid.test.mjs` 改为**显式传 port**（原注释与断言建立在
  「残留端口被继承」上，口径随本版更新；用例原始目的 —— 僵尸/残留 pid 不再让新进程自锁
  —— 不变）。

## 0.3.7 — 2026-11-14

这一版是**一轮加固 + 两处修复**：稳定性/一致性为主，没有新任务能力。

### 修复

- **任务勾选在腿之间串味（0.3.6 回归）**：活动任务码的判定收敛到**唯一来源**
  `isCampaignActivityCode`（命中 `CAMPAIGN_SPECS`），裸活动码（如 `campaign_starbucks_2026`）
  不再被踢去成长腿（否则成长腿会报「不在任务表中」、活动腿反而整腿跳过，文档化的裸活动码能力
  变成死路径）。同时保留原 0.3.6 的成果：小程序码只给小程序腿、含冒号的 `<活动>:<任务>` 只给活动腿。
- **守护进程重启自锁**（我这边定位并修）：`pidAlive()` 对**僵尸/残留 pid** 会假阳性（`kill(pid,0)`
  对僵尸同样成功），而「双开保护」的写前复查发生在 **bind 之后** → `probeDaemon` 探到的是**新进程
  自己** → 判定「已有守护进程在运行」→ 新进程把自己劝退，**且永远起不来**（`daemon.json` 也永不清）。
  现在：`/api/hello` 返回 `pid`，复查改为**身份校验**（探到的必须就是 daemon.json 记的那个才算冲突，
  老版本无 `pid` 时保守判冲突）；`pidAlive` 增加**僵尸感知**（Linux 读 `/proc/<pid>/stat` 的 `Z`/`X`）。
  生产验证：`POST /api/shutdown` → 重载插件 → 一次拉起成功（此前是死锁）。
- **实时进度不再显示「没勾那类任务」的跳过行**：`该账号选中的任务都不属于这条腿，跳过` 是没勾选时
  的必然结果，纯噪音 → 步骤表不再渲染（**只过滤展示**，`job.log` 与「历史」原样保留，便于回溯）。

### 加固（一轮稳定性/一致性）

- **上游节奏红线下限收敛**：新增 `MIN_UPSTREAM_GAP_MS = 1000` 与 `upstreamGapMs()` 作为**唯一读取口径**
  —— 任何把 `settings.gapMs` 交给 spacer / `engineOpts` / runner 的路径都必须经它，实际生效值永远
  ≥1s（旋钮只能调得更保守，非法值按默认兜底再抬线）；`/api/settings` 的可设下限与之对齐。
  口径澄清：`gapMs` 是**单次上游调用间距**，与「账号之间的节奏」（手动 1.5s / 排程 2–5s 抖动）是两件事。
- **请求体归一**：`JSON.parse("null")` 这类「解析成功但不是对象」的 body 归一为 `{}`，不再让后续属性读取
  抛 TypeError 变成 500「守护进程内部错误」（裸数组 body 仍原样透传，导入接口依赖它）。
- **静态资源路径穿越防护**：解码前后各一道校验，拒绝越界路径。
- **`job.log` 出门封顶**：所有 job 出口（`/api/state`、`/api/run`、SSE job 事件）统一按 2000 行截断
  （只保留最新），与看板前端的客户端上限同值；长跑 job 的 payload 与前端重绘量不再随时间线性增长。
- **SSE 心跳**：空闲时按周期 ping，连接不再被中间层静默掐断。
- **排程去重表收缩**：`lastFired` 按期裁剪，不再无限增长。
- **账号存储写前竞态复查**、**设置里的上游 host 传递**、**统计按北京日分桶**：各补一条回归。
- **看板**：3 秒重绘时**保留焦点与文本选择**（正在输入/勾选不再被重绘打断）、渲染改为增量、设置页的
  节奏输入框按红线下限约束。
- `package.json` 增加 `npm test`（等价于全量 `node --test` 三目录）。

### 测试

- 593 个测试全绿（+103：新增 17 个测试文件，覆盖上面的每一条加固与两处修复），零真实网络。

## 0.3.6 — 2026-11-14

### 修复

- **任务勾选按腿精确分发**：上一版把「非冒号码」一律当成成长/小程序共用，导致**只勾一个成长任务时，
  小程序腿也会拿着那串码空跑一遍、却在实时进度里显示「完成」**（看不清它其实什么都没做）。
  现在三套命名空间各归各腿 —— 活动任务码（`<活动>:<任务>`）只给活动腿；小程序专属码
  （`Sequential_Tasks_*` / 校园日）只给小程序腿；其余归成长腿；**本次 job 含小程序腿时，
  小程序码让给小程序腿**（不含时仍由成长腿内部处理，保持「只勾成长也不会漏掉小程序任务」）。
  筛完为空 → 该腿对该账号**整腿跳过**并显示原因。

### 测试

- 487 个测试全绿，零真实网络（新增 3 条按腿分发用例）。

## 0.3.5 — 2026-11-14

来源：workbuddy2api-hub commit `8eede085`（v2.1.3）的三项任务自动化，加上一轮看板重做与几处修复。

### 新增

- **运营活动任务（新任务腿 `campaign`）**：活动任务走**独立于成长清单**的 `/portal/activity/*` 契约
  （计费域 codebuddy.cn）：读取任务与进度 → `viewed` → 事件上报 → `claim`，并**回读 `claimed_at`**
  才算领到（只 POST 成功不算）。当前两个活动：
  **星巴克协作**（与 AI 对话 3 次 / 召唤专家并对话 / 解锁 App 强大能力）与
  **记者节福利活动**（体验「媒体工作助理」专家 / 体验「采访素材整理」技能 / 体验「内容发布排期」灵感），
  单账号合计 500 积分。**手机端 App 对话任务只提示、不伪造**；活动读取失败与「活动没下发」
  在日志与状态里严格区分；与成长腿**解耦**（成长清单空/失败时活动照跑）。
  接口：`GET /api/campaign`（10 分钟缓存）、`POST /api/campaign/run`、
  `POST /api/campaign/claim {uid, activityCode, taskCode}`（单任务领取，回读 `claimed_at`）；
  新工具 `workbuddy_tasks_campaign`（工具 7 → 8）。
- **`skill_share`（分享一个技能给好友）改为可自动化**：原判断「需电脑端 5.9.0+ 手动分享、
  无事件可伪造」**作废** —— 官方 Open Platform 路径可用：市场技能目录取可分享技能 →
  `POST open.workbuddy.cn/api/v2/open-platform/asset-shares/c2c/channels` **创建真实分享渠道** →
  同时拿到 `share_code` 与 `link` 才上报两条 `skill_share_channel_action`（click / success）→
  等成长任务进度落账后领奖。**创建渠道会在上游真实生成分享链接**（任务的真实动作，不是伪造事件）；
  市场 / 渠道 / 事件任一步失败都如实跳过、不领奖（已实测领到奖）。
- **`template_5` 换成四事件链 + 真实场景 ID**：从 `/console/as/support/scenes` 读取真实场景，
  按缺口逐组上报 `agent_task_created` → `agent_task_created_with_template` → `template_used` →
  `playbook_prompt_send`（服务不可用才回落内置场景表）；旧实现只发一条硬编码「幻灯片」事件，已删除。

### 界面

- **任务明细推倒重做**：一整张干净清单，按来源分三组 `成长任务 → 小程序任务 → 活动任务`
  （组标题带计数、恒展开不可折叠）；组内**未完成在上、已领奖沉底**并收进 `已完成 N 项`
  （默认收起、手动展开后保持）；**活动任务并入该表**（活动作为子标题，可领行给「领取」按钮，
  `kind=app` 标「需手机端」）。汇总 `任务明细 · N 项 · 可接取 x · 待领奖 y` 三类都算；
  账号行的 `已领奖 x/y`、进度条、待接取/待领奖与明细**同一口径**（含活动任务）。
- **任务勾选 = 本轮全局范围**：只要在任意账号下勾了任务，**所有目标账号都只做这些勾选项**
  （取全账号并集）；完全不勾 = 全部任务（老行为）。勾选状态行写明「本轮所有目标账号只做这些」，
  批量起手/完成句也标注作用范围（绝不静默）。
- **批量条腿胶囊合并**：「成长任务」+「活动任务」合成一个 **「积分任务」**（= 成长 + 小程序 + 活动，
  一个开关控制三类；后端仍写 `growth / mp / campaign` 三条腿）。
- **排程区去掉「活动任务」与「夜猫子」两行输入框**（后端仍支持这两条腿的小时窗口；看板保存时
  对没有输入框的腿**原样保留现值**，不会因为「界面上看不见」而被清空）。「保存窗口」按钮归位到右列。
- 「跑一轮活动任务」与批量条「连登管家」**改走 job**：实时步骤/日志走既有 SSE、结果进「历史」，
  与「批量做任务」同款；运行中的 job 在实时进度里显示真实时长（`已运行 1:23 · 最近事件 …`、
  步骤行 `进行中 · 已 32s`，结束显示「用时」），**不伪造百分比**。
- 活动任务日志标记换 `☕️`；活动腿在点亮等待、桌面端长等、领奖回读时**逐轮打点**
  （`⏳ 与 AI 对话3次: 等待上游落库（0/3，第 1/6 次检查）`），不再让一次长跑看着像卡死。

### 修复

- **插件加载不再被宿主 SDK 的导入拖住**（magpie 报 `the plugin's load didn't finish in 20s`）：
  `@opencode-ai/plugin` 在本地文件夹安装下不在磁盘上，而 Bun 对缺失的裸导入会**联网自动安装** ——
  冷缓存时经容器代理拉取能卡满 20 秒加载预算。现在该导入包了 6 秒硬超时（超时只少工具注册，
  绝不影响插件加载与看板），后台那条导入的失败不会变成 unhandledRejection。
- **任务级勾选在腿之间不再串味**：`codes` 是两套命名空间混在一个清单里（裸码 + 活动任务的
  `<activity>:<task>`），现在按腿过滤；**筛完为空 → 该账号这条腿整腿跳过**（绝不传空数组：
  引擎把「空/未传」当「全部」，否则「只勾活动任务」会变成「跑光全部成长任务」的反向放大）。
- **job 收尾刷新缓存**：`campaign` 腿跑过的账号自动刷新活动缓存、`streak` 腿跑过的自动刷新连登缓存
  （串行、每账号 ≥1s、有 job 在跑就让路、失败只记日志），看板明细与连登数字在 job 后自动更新。
- 引擎新增 `init.replaceHeaders` 内部通道（活动事件需要「不带桌面身分」的最小头族）：
  **Authorization 一律由引擎注入**，外部写法（任意大小写）一律剥掉，凭据红线不变。

### 测试

- 484 个测试全绿，零真实网络。新增 `tests/campaign.test.mjs`（29）、`tests/skillshare.test.mjs`（8）、
  `tests/template-scenes.test.mjs`（9）、`tests-shell/campaign-routes.test.mjs`（13）、
  `tests-shell/campaign-job-refresh.test.mjs`（4）、`tests-shell/streak-job-refresh.test.mjs`（4）、
  `tests/sdk-import.test.mjs`（5）等。

## 0.3.4 — 2026-11-11

### 修复

- **企业版账号默认过滤**（社区 issue #3，感谢 @ysicing）：企业版没有成长任务与签到，
  现在与国际版**同一口径** —— 不进看板账号列表，只在账号区下方留一行
  「已忽略 N 个企业版账号：企业版没有成长任务与签到，本插件只服务个人版」
  （只给数量与去向说明，绝不列 uid / 昵称 / 域名）。
  顺带修掉四处侧门：显式指定企业版账号时，**签到 / 接取 / 领奖 / 刷新快照 / 参与开关**
  以前会真的去打上游，现在一律按「找不到账号」处理、零上游调用；
  `GET /api/credits`、`GET /api/streak` 对企业版账号会明确回
  「企业版账号没有成长体系（无任务与积分查询），已从看板隐藏；如需查看请在 magpie 里
  切换个人版账号」，不再是笼统的「找不到账号」。
- **「未知 API」不再一头雾水**：插件文件更新了、但守护进程还在跑旧代码时（magpie 会
  复用端口上已经健康的守护进程：静态看板立刻是新版、API 还是旧版），旧进程没有新路由，
  只回一句「未知 API：GET /api/streak」。现在：
  未知路由 404 附带 `hint` 指路重启；看板启动时把自己的版本
  （`dashboard/index.html` 的 `<meta name="wb-version">`）与 `GET /api/hello` 的版本比对，
  不一致就在顶栏「实时 · SSE」右边挂一颗告警胶囊「守护进程版本落后（vY ≠ vX）」
  （完整解释在悬停提示里）；接口报「未知 API」时把错误改写成
  「守护进程版本落后（缺少 <路径> 接口）—— 关掉再开启本插件让它重启」
  （原始错误仍打进控制台，不吞错）。

### 测试

- 410 个测试全绿，零真实网络。新增 `tests-shell/enterprise-skip.test.mjs`（企业版过滤、
  四处侧门、未知路由 hint）与 `tests/release-consistency.test.mjs`（package.json /
  index.mjs / page 页脚 / dashboard meta 四处版本号必须一致，缺 meta 即失败）。

## 0.3.3 — 2026-11-11

来源：workbuddy2api-hub 的连登管家（`run_streak_bonus`）、签到回执细分（#596）、
`v2.1.0` 的「11140 命中后直接封禁账号」，以及它新增的四条专家活动任务规格。

### 新增

- **连登管家（新任务腿 `streak`）**：一次把连登体系的日常收益收干净 —— 用补签卡
  **补签昨日** → 领**新手礼包 / 活动补偿**（计费域）→ 兑换 **7d / 14d / 28d** 档位 →
  按剩余次数**自动抽奖**。全部幂等：已补过 / 已领过 / 已兑换 / 无抽奖次数一律静默跳过，
  不硬闯不报错；日历里没有「昨日」格、昨天本来没断、没有补签卡都不发请求；企业版与
  API key 账号**一个上游请求都不发**。默认作为手动腿参与批量（纯收益且幂等），
  排程要自己配小时窗口（默认不排）。
- **看板「连登」条**：账号行显示连登天数 / 补签卡 / 抽奖次数、7d·14d·28d 档位徽章、
  「连登管家」按钮；「近 28 天」可展开成连登日历（`GET /api/streak`，10 分钟缓存）。
  单账号与批量都能跑（`POST /api/streak/run`），返回逐账号的「补签 / 兑换 / 抽奖 / +N 积分」。
- **4 个专家活动任务规格**：中国电商运营专家、抖音策略师、商家宣传页与海报设计师、
  直播电商教练（`kind:"expert"` + 钉死上游真实专家 id）。上游没下发这些任务就是零副作用。
- **2 个新工具**：`workbuddy_tasks_streak`（跑连登管家）、`workbuddy_tasks_unfreeze`（解冻账号）；
  `workbuddy_tasks_status` 增加「已冻结账号」段。工具数 5 → 7。

### 修复

- **任务行显示上游原文说明**：`snapTask` 补投影 `description`（上游 `task_desc`，截断 300 字）。
  「不可自动化 / 需桌面端」的行现在会直接在标题下显示上游要求原文 —— 以前这层被投影丢掉，
  看板只剩一句「未收录任务」，用户无从判断到底要做什么。
- **收录 `skill_share`（分享一个技能给好友）**：上游要求「升级到电脑端 5.9.0+，进技能详情页用
  『分享』发给好友」（截止 2026-11-18）。桌面端 asar（实测 5.6.2）与 web 入口包都没有这个事件，
  hub 也没支持 —— 不猜事件名、不伪造，如实标为不可自动化并给出上游原文与深链 `workbuddy://skill`。
- **签到假成功**：`code=0` + 「请求处理中，请勿重复操作 / 系统繁忙 / 稍后再试」以前会被记成
  已领，当天再也不重试。现在判成新的 `pending`：**不算成功、不落账、当天可重试**，
  看板显示「处理中，可重试」；「失败」是唯一硬词，所以「距离 7 天奖励还不足」不会被误判失败。
- **403 / 11140 改为冻结账号**：不再是「2 小时后自动恢复继续重试」，而是立即冻结并持久化
  `state/frozen.json`，从批量、排程选号、签到、连登管家的缺省目标里排除，
  **只有看板「恢复」按钮或 `POST /api/account/unfreeze` 能解除** —— 继续重试会让同一设备的
  账号连坐。冻结不影响其他账号（不做全池熔断）；显式指定冻结账号的单账号操作如实失败并提示。

- **web 清单次日锁**（2026-11-11 实测）：`fetchTasks` 同样归一上游 `locked` / `unlock_at`（实测 `Sequential_Tasks_7` 为 `locked:true` + `unlock_at`），锁定任务整条跳过——不进接取批次、不上报、不领奖，日志如实说明；已领奖任务不受陈旧锁字段影响。
- **`Sequential_Tasks_7` 的执行通道归 web**：`isMPCode` 的前缀兼容分支排除已在 `TASK_SPECS` 收录的 code。ST7 同时出现在 web 与 MP 清单时，小程序链路不再吃掉它，统一走 web 的 playbook 双事件链。
- 看板锁定行的操作列不再重复输出「引擎判定不可自动接取」，锁文案只在任务列保留一处。

### 测试

- 403 个测试全绿，零真实网络。

## 0.3.2 — 2026-11-07

### 新增

- **小程序链式任务独立排程腿 `mp`**：可在看板/设置里单独配置北京时间窗口，只跑 `Sequential_Tasks_1–6` + `school_season`；默认不排程。同一 job 同时勾选 `growth` 与 `mp` 时，小程序任务只由 `mp` 腿跑一遍。
- **排程时间留空 = 不排**：`mp` / `buddy` / `travel` / `night` 四条腿默认全空，某条腿显式配置小时窗口才会自动跑；看板输入框统一提示“留空 = 不排程”。

### 修复

- **只勾成长任务时不再顺带跑猫猫旅行**：旅行只由 `travel` 腿触发；同时勾 `growth + travel` 也只跑一次，不再重复。
- **小程序链式任务次日锁**：读取上游清单自带的 `locked` / `unlock_at`，锁定任务在看板显示“次日可接取”、复选框禁用并提示解锁日期；批量/排程也不会把锁定任务放进接取批次。
- `canAccept` 对锁定任务收敛为 `false`；已接取/已领奖任务即使带锁字段也不显示锁定。

### 测试

- 368 个测试全绿，零真实网络。

## 0.3.1 — 2026-11-06

### 新增

- **`Buddy_App` 自动化**：5 条 `buddyapp_*` 桌面事件 + 桌面指纹一次上报，实测任务进度 0→1 并领奖 +100。`Buddy_App` 已移出 `DESKTOP_ONLY_TASKS`。
- **小程序任务进入快照/看板**：`Sequential_Tasks_1–6` + `school_season` 会合并进 `/api/state` 的任务快照（同一 code 以 web 清单为准），因此可以在看板里看到、勾选、单账号接取/领奖。
- **小程序单账号操作分流**：`POST /api/task/accept` / `POST /api/task/claim` 对 MP code 自动改用小程序头族（`X-Client-Platform: miniprogram` / `mp-weixin`）。
- 看板任务行对小程序任务显示「小程序」徽章。

### 修复

- 小程序任务接取失败时记录上游原因（例如 `task locked until 2026-11-07`），不再静默 +0。
- 没有新的点亮/领取时，结尾改为「本轮结束：没有新的收益」，不再误报「全部完成」。
- 已领奖的小程序任务会记录「已领奖，跳过」。

### 测试

- 343 个测试全绿，零真实网络。

## 0.3.0 — 2026-11-06

### 新增

- **Buddy 盲盒独立腿**（`buddy`）：批量条可勾选、排程可配北京时间窗口；默认不排程，开盒会消耗成长能量；不领取积分、不计入收益结算。
- **微信小程序链式任务执行**：`Sequential_Tasks_1–6` + `school_season`，使用小程序头族与 `WorkBuddy_MP` 事件指纹，接取/点亮/领奖一次完成；支持 `codes` 勾选。
- **RichMeow 桌面 6 连**：`agent_task_created → chat_message_send → chat_request_send → chat_message_response → chat_request_response → agent_task_completed`，一次上报点亮。
- **playbook 双事件**：`playbook_cta_click` + `playbook_prompt_send`。
- 新增 `workstation_expert`（工作台搭建师）与 `Sequential_Tasks_7`（PC 灵感功能）规格。

### 修复

- 排程、夜猫子窗口、历史触发方式统一北京时间口径（容器 UTC 下不再把北京 09:00 误跑成夜猫子）。
- 排程历史正确记录「排程 / 手动」触发方式。

## 0.2.0 — 2026-11-01

### 新增

- **积分余额与套餐明细**：看板「积分」列、明细弹窗（剩余/已消耗/总额度/最近将过期、套餐包筛选/搜索/排序），10 分钟缓存，只读查询。
- **每日活跃连登**：每个账号每个北京日一条事件，成功才落账（`state/daily-activity.json`），失败不阻断任务。
- **任务级勾选**：按账号勾选任务，批量操作只做选中的；`codes` 同时支持 API 与工具。
- `Library_read` 改为 web 点击事件点亮。

### 界面

- 中文字体栈改为 PingFang / 微软雅黑 / Noto Sans SC，修复 Windows 下回退到日文字体/宋体的问题。
- 看板进度条使用 SVG + `crispEdges`，高 DPI 下两条进度条等粗。

## 0.1.0 — 2026-10-31

### 首个版本

- 复用 magpie 已登录的 WorkBuddy 国内版账号，提供成长任务批量流水线（接取 → 点亮 → 领奖）、猫猫旅行、夜猫子。
- 本地看板、SSE 实时进度、北京时间小时排程（默认停用）、5 个 MCP 工具。
- hub 兼容的账号 JSON 导入/导出、纯国内版过滤、免密钥局域网 API、全局 1s 上游节流。
