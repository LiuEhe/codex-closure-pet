import { isRecord } from '../main/settings.js'
import type { Call } from './app-server.js'

interface QuotaWindow {
  remaining: number
  duration?: number
  resetsAt?: number
}

export interface Quota {
  updatedAt: number
  resetCards?: number
  windows: QuotaWindow[]
  credits?: string
}

function quotaWindow(source: unknown): QuotaWindow | undefined {
  if (!isRecord(source) || typeof source.usedPercent !== 'number' || !Number.isFinite(source.usedPercent)) return
  return {
    remaining: Math.round(Math.max(0, Math.min(100, 100 - source.usedPercent))),
    duration: typeof source.windowDurationMins === 'number' && Number.isSafeInteger(source.windowDurationMins) &&
      source.windowDurationMins > 0
      ? source.windowDurationMins : undefined,
    resetsAt: typeof source.resetsAt === 'number' && Number.isFinite(source.resetsAt) && source.resetsAt > 0 &&
      source.resetsAt < 253402300800 ? source.resetsAt : undefined,
  }
}

export function parseQuota(value: unknown): Quota {
  const response = isRecord(value) ? value : {}
  const buckets = response.rateLimitsByLimitId
  const bucket = isRecord(buckets) && isRecord(buckets.codex) ? buckets.codex : response.rateLimits
  const count = isRecord(response.rateLimitResetCredits) ? response.rateLimitResetCredits.availableCount : undefined
  const resetCards = typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : undefined
  const updatedAt = Date.now()
  if (!isRecord(bucket)) return { windows: [], resetCards, updatedAt }

  const windows = [quotaWindow(bucket.primary), quotaWindow(bucket.secondary)]
    .filter((entry): entry is QuotaWindow => entry !== undefined)
  const rawCredits = bucket.credits
  const credits = isRecord(rawCredits) && rawCredits.unlimited === true ? '不限'
    : isRecord(rawCredits) && typeof rawCredits.balance === 'string' && /^\d{1,16}(?:\.\d{1,4})?$/.test(rawCredits.balance)
      ? rawCredits.balance : undefined
  return { windows, credits, resetCards, updatedAt }
}

export async function queryQuota(call: Call) {
  const account = await call('account/read', { refreshToken: false })
  if (!isRecord(account) || !isRecord(account.account)) throw new Error('请先用 ChatGPT 登录本机 Codex Desktop。')
  if (account.account.type !== 'chatgpt') throw new Error('当前 Codex 登录方式没有可查询的 ChatGPT 额度。')
  const quota = parseQuota(await call('account/rateLimits/read', { excludeResetCreditDetails: true }))
  if (!quota.windows.length && quota.credits === undefined && quota.resetCards === undefined) throw new Error('Codex 此次未返回可显示的额度。')
  return quota
}

export function formatQuota(quota: Quota) {
  const formatter = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const lines = quota.windows.map(({ duration, remaining, resetsAt }, index) => {
    const period = !duration ? '额度窗口 ' + (index + 1)
      : duration % 1440 === 0 ? duration / 1440 + ' 天'
      : duration % 60 === 0 ? duration / 60 + ' 小时' : duration + ' 分钟'
    return period + '额度　剩余 ' + remaining + '%' +
      (resetsAt ? '　·　' + formatter.format(new Date(resetsAt * 1000)) + ' 重置' : '')
  })
  if (quota.credits !== undefined) lines.push('额外点数　' + quota.credits)
  if (quota.resetCards !== undefined) lines.push('重置卡　' + quota.resetCards + ' 张')
  return lines.join('\n')
}

export type AlertHistory = NonNullable<import('../main/settings.js').Settings['alerts']>
// Send a complete snapshot so a delayed bubble can follow the latest reading
// even when the percentage changes within the same threshold.
export function quotaAlerts(quota: Quota, history: AlertHistory) {
  const alerts = []
  for (const { remaining, duration, resetsAt } of quota.windows) {
    if (duration !== 300 && duration !== 10080) continue
    const last = history[duration]
    const level = remaining === 0 ? 0 : remaining <= 10 ? 10 : remaining <= 20 ? 20 : undefined
    const expiresAt = Math.min(quota.updatedAt + 60_000, resetsAt ? resetsAt * 1000 : Infinity)
    if (level === undefined || expiresAt <= quota.updatedAt) { delete history[duration]; continue }
    const same = !last?.resetsAt || !resetsAt || last.resetsAt === resetsAt
    if (same && last && last.level < level) continue
    const notify = !same || !last || last.level > level
    if (notify) history[duration] = { level, resetsAt }
    const label = duration === 300 ? '5小时额度' : '周额度'
    const text = '博士，' + label + (level === 0 ? '已用尽（0%），休息一下吧！'
      : '只剩' + remaining + (level === 10 ? '%，快用完了哦！' : '%啦～'))
    alerts.push({ duration, remaining, text, expiresAt, notify })
  }
  return alerts.sort((a, b) => Number(a.remaining !== 0) - Number(b.remaining !== 0))
}
