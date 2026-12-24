import type { Quota } from './quota.js'

export interface QuotaState { loading: boolean; error?: string; quota?: Quota }

export function monitorQuota(read: () => Promise<Quota>, showQuota: (state: QuotaState) => void, signal: AbortSignal) {
  let cached: Quota | undefined
  let querying = false
  let active = false
  let pendingEnd = false
  let endTimer: NodeJS.Timeout | undefined
  const startup = setTimeout(refresh, 5000)
  let poll = setInterval(refresh, 300_000)
  let resetTimer: NodeJS.Timeout | undefined
  const resets = new Map<number, number>()
  let owner: string | undefined
  function scheduleReset(quota: Quota) {
    if (quota.owner !== owner) resets.clear()
    owner = quota.owner
    for (const w of quota.windows) {
      if (w.duration !== 300 && w.duration !== 10080) continue
      if (w.remaining > 0) resets.delete(w.duration)
      else if (w.resetsAt) resets.set(w.duration, w.resetsAt * 1000)
    }
    clearTimeout(resetTimer)
    const next = Math.min(...resets.values())
    if (!Number.isFinite(next)) return
    // Allow accounting to catch up. A stale reset timestamp must not spin.
    const wait = next > Date.now() ? next - Date.now() + 500 : 30_000
    resetTimer = setTimeout(() => {
      if (!querying && !endTimer) {
        cached = undefined
        void refresh()
      }
    }, Math.min(wait, 2_147_483_647))
  }

  function setActive(next: boolean) {
    if (next === active || signal.aborted) return
    active = next
    clearInterval(poll)
    poll = setInterval(refresh, active ? 15_000 : 300_000)
  }

  function afterTurn() {
    if (signal.aborted || endTimer) return
    // A request started before Stop may return the old balance. Wait for
    // accounting to settle, then read once even if that request was slow.
    pendingEnd = true
    endTimer = setTimeout(() => {
      endTimer = undefined
      if (!querying) void refresh()
    }, 1800)
  }

  async function refresh() {
    if (signal.aborted) return
    if (querying || endTimer) { showQuota({ loading: true, quota: cached }); return }
    if (!pendingEnd && cached && Date.now() - cached.updatedAt < 1500) {
      showQuota({ loading: false, quota: cached })
      return
    }
    pendingEnd = false
    querying = true
    showQuota({ loading: true, quota: cached })
    try {
      const result = await read()
      if (signal.aborted || pendingEnd) return
      cached = result
      scheduleReset(result)
      showQuota({ loading: false, quota: cached })
    } catch (error) {
      if (signal.aborted || pendingEnd) return
      cached = undefined
      if (resets.size) scheduleReset({ updatedAt: Date.now(), windows: [], owner })
      const message = error instanceof Error ? error.message : ''
      const reason = message.includes('登录方式') ? '登录方式不支持' : message.includes('登录') ? '请先登录 Codex'
        : message.includes('找不到') ? '找不到 Codex' : message.includes('此次未返回') ? '暂无额度数据' : '查询失败，请重试'
      showQuota({ loading: false, error: reason })
    } finally {
      querying = false
      if (pendingEnd && !endTimer) void refresh()
    }
  }
  signal.addEventListener('abort', () => {
    clearTimeout(startup)
    clearTimeout(resetTimer)
    clearInterval(poll)
    clearTimeout(endTimer)
  }, { once: true })
  return { setActive, afterTurn, refresh }
}
