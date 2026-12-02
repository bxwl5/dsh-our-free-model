/**
 * 每模型「单次输出上限」的统一兜底（**64000**）。
 *
 * ## 为什么要有这个文件
 *
 * DSH 的契约是：`resolveModel()` 返回的 `defaultMaxTokens` 只在**调用方没显式
 * 给值**时被填进请求（`defaulted = config.maxTokens === undefined
 * && info.defaultMaxTokens !== undefined ? { maxTokens: info.defaultMaxTokens } : …`）。
 * 适配器**不声明**这个字段，就等于把本轮输出预算**永久交给上游网关的默认值**。
 *
 * 实测后果（本仓库多处报障的共同根因）：
 * - buddy：网关默认 **32000** → 大文件写入 / 长回答在 32000 处被截断，
 *   上游回 `finish_reason:'length'`，UI 固定文案「已达到输出 token 上限」
 *   （`message.maxTokens`，见 dsh-client-ui-chat）。
 * - 千问办公 `minimax-m3.1-flash`（2026-12-02）：请求里没有 `max_tokens`，
 *   上游默认值极小 —— 只产出 **54 / 112 token** 就以 `length` 结束，
 *   两轮全废，而 token 账单看起来完全正常（所以极难从用量上发现）。
 * - opencode：不给该字段时服务端默认值实测 667 token。
 *
 * ⇒ 结论（用户 2026-12-02 明确要求）：**所有渠道**在「远端目录 / 产品兜底表
 * 都没有该模型的输出上限」时，一律用 {@link DEFAULT_MAX_OUTPUT_TOKENS} 兜底，
 * 不再把决定权交给上游默认值。
 *
 * ## 为什么是 64000
 *
 * - 它是本仓库既有的一组权威值：TRAE `solo_agent_remote max_tokens=64000`、
 *   各产品 `product.ts` 的 `maxOutputTokens: 64_000`、Antigravity 客户端内置
 *   `maxOutputTokens: 64_000`、CommandCode 目录全量 `maxTokens: 64000`；
 * - 实测「给大了被拒」的风险只出现在 128000 以上（codearts 131072 被拒、
 *   `llm-adapter.ts` 的 65536 安全线、`openai-gateway/messages.ts` 对 128000
 *   的钳制）—— 64000 稳在安全侧；
 * - 给小了则是**无谓截断**（opencode 给 100 就真截在 100）。
 *
 * ⚠️ 只有「远端给了明确值」时才用那个值：它才是模型真实上限。
 * 本文件只负责**缺值**时的兜底。
 */
export const DEFAULT_MAX_OUTPUT_TOKENS = 64_000

/**
 * 只放行**安全正整数**。
 *
 * ⚠️ 远端是外部输入：`0` / 负数 / `NaN` / 小数 / 超 `Number.MAX_SAFE_INTEGER`
 * 都会让 DSH 在 `defaultMaxTokens` 的硬校验上抛
 * `adapter returned invalid default maxTokens`（或 `INVALID_MODEL_MAX_TOKENS`），
 * **整轮对话起不来**（不是降级，是崩）。
 */
export function positiveMaxTokens(value: unknown): number | undefined {
  if (typeof value !== 'number') return undefined
  return Number.isSafeInteger(value) && value > 0 ? value : undefined
}

/**
 * 按优先级取单次输出上限：**远端 → 产品兜底表 → 64K**。
 *
 * 典型用法（每个适配器的 `resolveModel`）：
 *
 * ```ts
 * resolved.defaultMaxTokens = resolveMaxOutputTokens(
 *   remoteEntry?.maxTokens,
 *   fallbackEntry?.maxTokens,
 * )
 * ```
 *
 * 返回值**必然是安全正整数**，可直接赋给 DSH 的 `defaultMaxTokens`。
 */
export function resolveMaxOutputTokens(...candidates: readonly unknown[]): number {
  for (const candidate of candidates) {
    const value = positiveMaxTokens(candidate)
    if (value !== undefined) return value
  }
  return DEFAULT_MAX_OUTPUT_TOKENS
}