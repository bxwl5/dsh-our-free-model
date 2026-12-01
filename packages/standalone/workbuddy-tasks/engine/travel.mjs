// travel.mjs —— 猫猫旅行闭环 + 夜猫子任务（wb_tasks.py 的 do_cat_travel /
// ensure_buddy / _travel_depart / run_night_growth 的移植）。
//
// 状态里的 buddy_id 是「当前旅行实例」的 id，猫在家（idle）时恒为 0，不能拿
// 它判断有没有 Buddy。以 depart 的 "no active buddy" 为准：先直接派，失败再
// 补齐 first_buddy（其奖励即 Buddy 实例）重试一次。

import {
  NIGHT_POLL_ATTEMPTS,
  NIGHT_POLL_MS,
  NIGHT_TASK_CODES,
  inNightWindow,
} from "./constants.mjs";
import { isNoActiveBuddyMsg, repairActiveBuddy } from "./buddy.mjs";
import { acceptTasks, buildEvent, claimTask, fetchEnergy, fetchTasks, progressTask, reportEvents } from "./tasks.mjs";
import { callJSON, ctxOf } from "./upstream.mjs";

function isNoUnclaimedTravelMsg(msg) {
  return String(msg ?? "").trim().toLowerCase() === "no unclaimed travel";
}

// ---- 状态查询 ------------------------------------------------------------------

// etaMinutesOf(status, nowMs)：traveling 的预计返回分钟数（B3）。真机
// arrive_at/server_now 是 epoch **秒**（idle 时 arrive_at=0）；⚠️ idle 时
// location/letter 是字符串 "null"（连真 JSON null 都不是）—— 本函数只读
// arrive_at/server_now 两个数值字段，其余字段一概不碰；字符串 "null"/0/负数/
// 非有限值一律按缺失（→ null），误传毫秒（>1e12）也兜住。server_now 缺失时
// 用注入时钟换算成秒兜底。分钟数 = round((arrive - now)/60)，可为 0/负数
//（已到返回时间），调用方据此区分「即将归来」与「还在途中」。
export function etaMinutesOf(st, nowMs) {
  const toSec = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return null;
    return n > 1e12 ? Math.round(n / 1000) : n;
  };
  const arrive = toSec(st?.arrive_at);
  if (arrive === null) return null;
  const server = toSec(st?.server_now) ?? toSec(Number(nowMs) / 1000);
  if (server === null) return null;
  return Math.round((arrive - server) / 60);
}

// travelStatus(acct, opts) -> data|null（GET /activity/growth/buddy/travel/status）
export async function travelStatus(acct, opts = {}) {
  const ctx = ctxOf(opts);
  await ctx.breathe(); // 防风控：与上一次上游调用之间 ≥ gap
  const res = await callJSON(acct, "chat", chatUrl(opts) + "/activity/growth/buddy/travel/status", { method: "GET" }, opts);
  if (res.restricted) return { data: null, restricted: true };
  return { data: res.ok ? res.data ?? {} : null };
}

// ---- 派出旅行 -------------------------------------------------------------------
// 返回 {data, err}：成功 data 为响应 data，失败 err 为上游 msg。
async function travelDepart(acct, lid, opts = {}) {
  const ctx = ctxOf(opts);
  await ctx.breathe(); // 防风控：与上一次上游调用之间 ≥ gap
  const res = await callJSON(
    acct, "chat", chatUrl(opts) + "/activity/growth/buddy/travel/depart",
    { method: "POST", body: JSON.stringify({ location_id: lid }) },
    opts,
  );
  if (res.restricted) return { data: null, err: res.msg || "restricted", restricted: true };
  if (res.ok) return { data: res.data ?? {}, err: null };
  // 信封失败：msg 优先；HTTP 错误：带状态码（hub 的 _travel_depart 口径）
  const err = res.msg || (res.code !== -1 ? `code=${res.code}` : `HTTP ${res.status}`);
  return { data: null, err };
}

// ensureBuddy(acct, opts) -> boolean
// 确保账号已领到 Buddy 实例：没有则完成并领取 first_buddy。first_buddy 是
// auto 类任务，其奖励（reward_buddy）就是 Buddy 实例；single 任务与猫猫旅行
// 都以它为前提。返回是否已就绪。
export async function ensureBuddy(acct, opts = {}) {
  const logs = [];
  let tasks = await fetchTasks(acct, opts);
  let fb = tasks.find((t) => t.code === "first_buddy") ?? null;
  if (!fb) return false;
  if (fb.acceptStatus === "claimed") return true;
  await progressTask(acct, fb, logs, opts);
  tasks = await fetchTasks(acct, opts);
  fb = tasks.find((t) => t.code === "first_buddy") ?? null;
  return !!(fb && fb.acceptStatus === "claimed");
}

// ---- 猫猫旅行 -------------------------------------------------------------------

function normalizeEpochSec(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
}

function notifyTravelStatus(acct, opts, info) {
  if (!acct?.uid || typeof opts?.onTravelStatus !== "function") return;
  try {
    opts.onTravelStatus(acct.uid, info);
  } catch {}
}

// departNextTrip(acct, opts, ctx) -> { ok, msg, restricted?, arriveAt?, serverNow? }
// 从 state==="idle" 主分支与 arrived 领奖后自动续派两条路径共用。
async function departNextTrip(acct, opts, ctx) {
  let lid = null;
  await ctx.breathe();
  const cfgRes = await callJSON(acct, "chat", chatUrl(opts) + "/activity/growth/buddy/travel/config", { method: "GET" }, opts);
  if (cfgRes.ok) {
    const locs = cfgRes.data?.locations ?? [];
    if (locs.length) lid = locs[0].id;
  } else {
    ctx.log?.(`buddy/travel/config query failed: ${cfgRes.msg}`);
  }
  if (lid == null) lid = 1;

  // 先直接派，失败再修：B8 先查 Buddy 清单（选中态修复，有实例未选中 → switch
  // 后重试一次），清单为空/查不到才补齐 first_buddy（其奖励即 Buddy 实例）重试
  // 一次。判序（兄弟实现教训，signin.py:2096/2213）：上游把「还没领养猫猫」也回
  // HTTP 403 —— 这是业务拒绝不是风控，必须**先于** restricted 判定处理。
  let dep = await travelDepart(acct, lid, opts);
  let switchMsg = "";
  if (dep.data == null && isNoActiveBuddyMsg(dep.err)) {
    const rep = await repairActiveBuddy(acct, opts);
    if (rep.restricted) return { ok: false, msg: "派出旅行失败: 账号已被风控限制", restricted: true };
    if (rep.state === "switched") {
      switchMsg = `${rep.message}：`;
      await ctx.breathe();
      dep = await travelDepart(acct, lid, opts);
      if (dep.restricted) return { ok: false, msg: `派出旅行失败: ${dep.err}`, restricted: true };
      if (dep.data == null) return { ok: false, msg: `${rep.message}，但仍派出失败: ${dep.err}` };
    } else if (rep.state === "switch_failed") {
      return { ok: false, msg: `${rep.message}：${rep.error}` };
    } else if (await ensureBuddy(acct, opts)) {
      await ctx.breathe();
      dep = await travelDepart(acct, lid, opts);
      if (dep.restricted) return { ok: false, msg: `派出旅行失败: ${dep.err}`, restricted: true };
    } else {
      const why =
        rep.state === "none"
          ? "还没有 Buddy：需先完成并领取「领取一只 Buddy」任务（新建任务并发起对话）"
          : rep.state === "list_failed"
            ? `还没有 Buddy（Buddy 清单查询失败：${rep.error}）：需先完成并领取「领取一只 Buddy」任务（新建任务并发起对话）`
            : `Buddy 清单已有 ${rep.instances.length} 个实例且已选中（${rep.current}），但上游拒绝派出（no active buddy）`;
      return { ok: false, msg: why };
    }
  }
  if (dep.restricted) return { ok: false, msg: `派出旅行失败: ${dep.err}`, restricted: true };
  if (dep.data != null) {
    const loc = dep.data.location?.name || "";
    let arriveAt = normalizeEpochSec(dep.data.arrive_at);
    let serverNow = normalizeEpochSec(dep.data.server_now);
    const durH = Number(dep.data.duration_hours ?? dep.data.location?.duration_hours);
    if (arriveAt == null && opts.travelRelay === true) {
      const fresh = await travelStatus(acct, opts);
      if (fresh.data) {
        arriveAt = normalizeEpochSec(fresh.data.arrive_at);
        serverNow = normalizeEpochSec(fresh.data.server_now);
      }
    }
    if (arriveAt == null && Number.isFinite(durH) && durH > 0) {
      const baseSec = serverNow ?? Math.floor(ctx.now() / 1000);
      arriveAt = baseSec + Math.round(durH * 3600);
      if (serverNow == null) serverNow = baseSec;
    }
    return {
      ok: true,
      arriveAt,
      serverNow,
      msg: `${switchMsg}猫猫已出发前往「${loc}」，预计数小时后归来！`,
    };
  }
  return { ok: false, msg: `派出旅行失败: ${dep.err}` };
}

// runCatTravel(acct, opts) -> {ok, action, msg, credit?, restricted?, departed?, arriveAt?, serverNow?, dailyLimitReached?}
// 检查并执行猫猫旅行（领奖 / 派出）。opts.travelRelay===true 时：arrived 领奖后若今日
// 未达上限会同一轮继续派出下一趟，并返回下次预计 arriveAt 供守护进程自动接力。
export async function runCatTravel(acct, opts = {}) {
  const ctx = ctxOf(opts);

  if (acct?.enterpriseId) {
    return { ok: true, skipped: true, action: "skip", msg: "企业版账号无成长体系，跳过" };
  }

  // 1. 查询状态
  const stRes = await travelStatus(acct, opts);
  if (stRes.restricted) return { ok: false, action: "restricted", msg: "账号已被风控限制", restricted: true };
  if (!stRes.data) return { ok: false, msg: "查询旅行状态失败" };
  const st = stRes.data;
  const state = st.state;

  if (state === "arrived") {
    // 领奖（官方前端：POST travel/claim body {}）
    await ctx.breathe();
    const res = await callJSON(
      acct, "chat", chatUrl(opts) + "/activity/growth/buddy/travel/claim",
      { method: "POST", body: "{}" },
      opts,
    );
    if (res.restricted) return { ok: false, msg: "领奖失败: 账号已被风控限制", restricted: true };
    if (res.benign403 && isNoUnclaimedTravelMsg(res.msg)) {
      notifyTravelStatus(acct, opts, { action: "idle", state: "idle", arriveAt: null, serverNow: null, dailyLimitReached: !!st.daily_limit_reached });
      return { ok: true, skipped: true, action: "idle", msg: "没有可领取的旅行奖励，本轮跳过" };
    }
    if (res.ok) {
      const credit = res.data?.reward_credit ?? 0;
      if (opts.travelRelay === true) {
        const st2 = await travelStatus(acct, opts);
        if (st2.restricted) {
          return { ok: false, credit, msg: `旅行归来领奖成功！获得 ${credit} 积分，但重查状态时触发风控限制`, restricted: true };
        }
        const s2 = st2.data;
        if (s2?.daily_limit_reached) {
          notifyTravelStatus(acct, opts, { action: "claim", state: "idle", arriveAt: null, serverNow: normalizeEpochSec(s2.server_now), dailyLimitReached: true });
          return { ok: true, action: "claim", credit, dailyLimitReached: true, msg: `旅行归来领奖成功！获得 ${credit} 积分（今日旅行次数已达上限）` };
        }
        if (s2?.state === "idle") {
          const next = await departNextTrip(acct, opts, ctx);
          if (next.restricted) {
            return { ok: false, credit, msg: `旅行归来领奖成功！获得 ${credit} 积分，但续派触发风控限制`, restricted: true };
          }
          if (next.ok) {
            notifyTravelStatus(acct, opts, { action: "depart", state: "traveling", arriveAt: next.arriveAt ?? null, serverNow: next.serverNow ?? null, dailyLimitReached: false });
            return {
              ok: true,
              action: "claim",
              departed: true,
              credit,
              arriveAt: next.arriveAt ?? null,
              serverNow: next.serverNow ?? null,
              dailyLimitReached: false,
              msg: `旅行归来领奖成功！获得 ${credit} 积分；${next.msg}`,
            };
          }
          notifyTravelStatus(acct, opts, { action: "claim", state: "idle", arriveAt: null, serverNow: null, dailyLimitReached: false });
          return { ok: true, action: "claim", credit, msg: `旅行归来领奖成功！获得 ${credit} 积分（未继续派出：${next.msg}）` };
        }
      }
      notifyTravelStatus(acct, opts, { action: "claim", state: "idle", arriveAt: null, serverNow: null, dailyLimitReached: !!st.daily_limit_reached });
      return { ok: true, action: "claim", credit, msg: `旅行归来领奖成功！获得 ${credit} 积分` };
    }
    return { ok: false, msg: `领奖失败: ${res.msg || `HTTP ${res.status}`}` };
  }

  if (state === "idle") {
    if (st.daily_limit_reached) {
      notifyTravelStatus(acct, opts, { action: "idle", state: "idle", arriveAt: null, serverNow: normalizeEpochSec(st.server_now), dailyLimitReached: true });
      return { ok: true, skipped: true, action: "idle", dailyLimitReached: true, msg: "猫猫今日已完成旅行，明日 00:00 刷新" };
    }
    const next = await departNextTrip(acct, opts, ctx);
    if (next.restricted) return { ok: false, msg: next.msg, restricted: true };
    if (next.ok) {
      notifyTravelStatus(acct, opts, { action: "depart", state: "traveling", arriveAt: next.arriveAt ?? null, serverNow: next.serverNow ?? null, dailyLimitReached: false });
      return { ok: true, action: "depart", arriveAt: next.arriveAt ?? null, serverNow: next.serverNow ?? null, dailyLimitReached: false, msg: next.msg };
    }
    return { ok: false, msg: next.msg };
  }

  if (state === "traveling") {
    // B3：arrive_at/server_now（真机是 epoch **秒**）→ 「约 N 分钟后回来」。
    // 字符串 "null"/0/负数/非有限值一律按缺失处理（绝不显示 1970 或负数分钟）。
    const arriveAt = normalizeEpochSec(st.arrive_at);
    const serverNow = normalizeEpochSec(st.server_now);
    notifyTravelStatus(acct, opts, { action: "traveling", state: "traveling", arriveAt, serverNow, dailyLimitReached: !!st.daily_limit_reached });
    const eta = etaMinutesOf(st, ctx.now());
    if (eta === null) return { ok: true, action: "traveling", arriveAt, serverNow, msg: "猫猫正在旅行途中，请稍后再来查看！" };
    if (eta <= 0) return { ok: true, action: "traveling", arriveAt, serverNow, msg: "猫猫已到预计返回时间，即将归来，稍后可领取奖励！" };
    return { ok: true, action: "traveling", arriveAt, serverNow, msg: `猫猫正在旅行途中，约 ${eta} 分钟后回来！` };
  }

  return { ok: true, skipped: true, action: state, msg: `当前状态: ${state}` };
}

// ---- 夜猫子任务（black_cat，23:00-08:00）----------------------------------------

// 01:00 刚过日切时，上游任务列表可能还没把 black_cat 下发出来（生产实测两账号
// 同时「未获取到夜猫子任务清单」）。先立即查一次，再按 5s/15s/30s 重试；总计
// 约 50s，夜间没有其它 job。仍没有就如实跳过，不记失败。
const NIGHT_DISCOVERY_DELAYS_MS = [0, 5000, 15000, 30000];

// runNightTask(acct, opts) -> {ok, earnedCredit, logs, restricted?}
// 每日 23:00-08:00 上报 1 次 GLM-5.2 夜间对话事件，每天计 1 次、累计 3 天后
// 可领奖。白天调用会诚实跳过。
export async function runNightTask(acct, opts = {}) {
  const ctx = ctxOf(opts);
  const logs = [];
  const name = acct.nickname || acct.uid.slice(0, 8);
  const push = (line) => {
    logs.push(line);
    ctx.log?.(line); // runner 通过 opts.log 收集人读日志
  };

  if (acct.provider !== "workbuddy") {
    return { ok: false, earnedCredit: 0, logs: ["国际版不适用国内成长任务中心"] };
  }
  if (acct.enterpriseId) {
    return { ok: true, skipped: true, earnedCredit: 0, logs: ["企业版账号无成长体系，跳过"] };
  }
  if (!inNightWindow(ctx.now())) {
    return {
      ok: true, skipped: true, earnedCredit: 0,
      logs: [`[${name}] 当前不在 23:00-08:00 夜间窗口, 夜猫子任务跳过 (每日 01:00 自动执行)`],
    };
  }

  // black_cat 可能在日切后稍晚才出现在任务列表里；短暂重试，避免整晚误判失败。
  let t = null;
  for (let attempt = 0; attempt < NIGHT_DISCOVERY_DELAYS_MS.length; attempt++) {
    if (attempt > 0) await ctx.breathe(NIGHT_DISCOVERY_DELAYS_MS[attempt]);
    const tasks = await fetchTasks(acct, opts);
    t = tasks.find((x) => x.code === "black_cat") ?? null;
    if (t) break;
    push(
      `[${name}] 夜猫子任务清单未包含 black_cat（第 ${attempt + 1}/${NIGHT_DISCOVERY_DELAYS_MS.length} 次，` +
      `本次清单 ${tasks.length} 项）`,
    );
  }
  if (!t) {
    push(`[${name}] 夜猫子任务今晚未下发，跳过（不是插件故障；可能活动已结束/今日已领/上游日切未完成）`);
    return { ok: true, skipped: true, earnedCredit: 0, logs };
  }
  if (t.acceptStatus === "claimed") {
    return { ok: true, skipped: true, earnedCredit: 0, logs: [`[${name}] 夜猫子任务已领奖`] };
  }
  if (t.acceptStatus === "not_accepted") {
    // 上游只对已接取的任务累计进度；夜猫子任务也必须先接取。
    const accRes = await acceptTasks(acct, ["black_cat"], opts);
    if (accRes.restricted) {
      push(`[${name}] 夜猫子任务接取时触发风控限制`);
      return { ok: false, earnedCredit: 0, logs, restricted: true };
    }
    if (!accRes.accepted.length && !accRes.already.length) {
      const why = accRes.msg || (accRes.reasons ?? []).join("; ").slice(0, 120);
      push(`[${name}] 夜猫子任务未接取, 今晚跳过 (先解决接取失败${why ? ": " + why : ""})`);
      return { ok: false, earnedCredit: 0, logs };
    }
    push(`[${name}] 夜猫子任务已接取`);
  }

  const cur = t.progress?.current ?? 0;
  const tgt = t.progress?.target ?? 3;
  if (cur >= tgt) {
    const res = await claimTask(acct, "black_cat", opts);
    const cr = res.ok ? res.credit : 0;
    const base = { ok: res.ok, earnedCredit: cr, logs };
    if (res.restricted) return { ...base, ok: false, restricted: true };
    push(`[${name}] 夜猫子任务达标, 领奖 ${res.ok ? `✓ +${cr} 积分` : `! 失败: ${res.reason || ""}`}`);
    return base;
  }

  const ev = buildEvent(acct, "cat", 0, null, { now: ctx.now });
  const ok = await reportEvents(acct, [ev], opts);
  push(`[${name}] 上报夜间 GLM-5.2 对话事件: ${ok ? "成功" : "失败"} (进度 ${cur}/${tgt})`);

  let fresh = null;
  for (let i = 0; i < NIGHT_POLL_ATTEMPTS; i++) {
    await ctx.breathe(NIGHT_POLL_MS);
    const freshList = await fetchTasks(acct, opts);
    fresh = freshList.find((x) => x.code === "black_cat") ?? null;
    if (fresh && (fresh.progress?.current ?? 0) > cur) break;
  }
  const newCur = fresh ? fresh.progress?.current ?? cur : cur;

  let earned = 0;
  if (newCur >= tgt) {
    const res = await claimTask(acct, "black_cat", opts);
    const cr = res.ok ? res.credit : 0;
    if (res.ok) earned = cr;
    push(`[${name}] 夜猫子任务完成 ${newCur}/${tgt}, 领奖 ${res.ok ? `✓ +${cr} 积分` : `! 失败: ${res.reason || ""}`}`);
  } else if (newCur > cur) {
    push(`[${name}] 今晚 +1 (${newCur}/${tgt}), 明晚继续, 累计 3 天可领奖`);
  } else {
    push(`[${name}] 已上报但进度暂未变化 (${newCur}/${tgt}), 明晚调度器会继续累计`);
  }

  await fetchEnergy(acct, opts);
  return { ok: true, earnedCredit: earned, logs };
}

export { NIGHT_TASK_CODES };

// ---- 内部小工具 ----------------------------------------------------------------
import { growthBase as _growthBase } from "./upstream.mjs";

function chatUrl(opts = {}) {
  const fromOpts = String(opts.base || opts.bases?.chat || "").trim();
  return fromOpts ? fromOpts.replace(/\/+$/, "") : _growthBase(opts.env ?? globalThis.process?.env ?? {});
}
