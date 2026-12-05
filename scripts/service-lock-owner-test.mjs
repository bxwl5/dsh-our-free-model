/**
 * 服务锁的陈旧判定 —— 2026-12-05 线上事故的回归测试。
 *
 * 事故：容器内存撞上 cgroup 上限，内核 SIGKILL 掉 node；容器按
 * `unless-stopped` 重启，但每次都退 1，报「数据目录已有服务运行」，
 * 连挂 11 次，只能人工删 `service.lock`。
 *
 * 根因：容器里服务自己就是 PID 1，锁里记着 `pid: 1`；重启后新实例仍然拿到
 * PID 1，存活探测 `kill(1, 0)` 探的是它自己、永远成功，陈旧锁永远无法回收。
 *
 * 判据：`kill()` 分辨不了「就是我」与「复用了同一 PID 的上一代」，启动时刻
 * （`/proc/self/stat` 第 22 字段）可以。同一个进程里启动时刻不变，上一代
 * 进程的启动时刻必然不同。
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { lockOwnerExited } from '../packages/standalone/service.mjs'

let checks = 0
async function check(name, run) {
  await run()
  checks += 1
  console.log(`  ok  ${name}`)
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const SELF = { pid: 4242, started: 900_000 }
const stale = (owner, self = SELF) => lockOwnerExited(owner, self)

await check('同一 PID、同一启动时刻 = 本进程的活锁，必须保留', () => {
  assert.equal(stale({ pid: 4242, started: 900_000 }), false)
})

await check('同一 PID、不同启动时刻 = 复用了 PID 的上一代，回收（容器 PID 1 复用）', () => {
  // 容器重启后仍是 PID 1，但启动时刻已经变了 —— 这正是事故的形状。
  assert.equal(stale({ pid: 4242, started: 800_000 }), true)
})

await check('旧版本写的锁没有启动时刻，保守地当成本进程活锁', () => {
  // 无从分辨时宁可不偷锁：这条只影响升级前遗留的锁。
  assert.equal(stale({ pid: 4242 }), false)
  assert.equal(stale({ pid: 4242, started: undefined }), false)
})

await check('AIX/Windows 之类拿不到启动时刻时同样保守', () => {
  assert.equal(stale({ pid: 4242, started: 900_000 }, { pid: 4242, started: undefined }), false)
})

await check('活着的子进程仍判为「未退出」，锁要保留', async () => {
  const self = { pid: process.pid, started: undefined } // 强制走 kill 探测路径
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' })
  try {
    await wait(200)
    assert.equal(lockOwnerExited({ pid: child.pid }, self), false)
  } finally {
    child.kill('SIGKILL')
    await new Promise(resolve => child.once('exit', resolve))
  }
})

await check('已退出的子进程判为陈旧，锁可以回收', async () => {
  const self = { pid: process.pid, started: undefined }
  const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' })
  await new Promise(resolve => child.once('exit', resolve))
  assert.equal(lockOwnerExited({ pid: child.pid }, self), true)
})

await check('不存在的 PID 判为陈旧（ESRCH 是唯一正据）', () => {
  const self = { pid: process.pid, started: undefined }
  assert.equal(lockOwnerExited({ pid: 4_194_303 }, self), true)
})

/**
 * ★★ 2026-12-06 审查 P1：**越界 pid 也必须能回收**。
 *
 * `process.kill(999999999999, 0)` 抛的是 `ERR_INVALID_ARG_TYPE`（不是 ESRCH），
 * 旧实现只认 ESRCH ⇒ 这种锁**永久无法回收**，只能人工进容器删文件 —— 与
 * `docs/docker.md`「升级后不再需要手动干预」的承诺相反。
 * 一个不可能存在的 pid 当然没有活进程持有锁，按陈旧处理是对的。
 */
await check('越界 pid（ERR_INVALID_ARG_TYPE）判为陈旧，不再需要人工删锁', () => {
  const self = { pid: process.pid, started: undefined }
  for (const pid of [4_194_304, 2_147_483_648, 999_999_999_999]) {
    assert.equal(lockOwnerExited({ pid }, self), true, `pid ${pid} 应判为陈旧`)
  }
})

await check('无权限探测（EPERM）仍然保守保留，不能误杀活锁', () => {
  const self = { pid: process.pid, started: undefined }
  // pid 1 在容器外通常 EPERM；若当前用户就是 root 则会成功探测 → false，两者都是「保留」。
  assert.equal(lockOwnerExited({ pid: 1 }, self), false)
})

console.log(`${checks} service-lock checks passed`)