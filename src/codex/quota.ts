import { createHash } from 'node:crypto'
import { isRecord } from '../main/settings.js'
import type { Call } from './app-server.js'

interface QuotaWindow {
  remaining: number
  duration?: number
  resetsAt?: number
}

export interface Quota {
  owner?: string
  updatedAt: number
  resetCards?: number
  windows: QuotaWindow[]
  credits?: string
}

function quotaWindow(source: unknown): QuotaWindow | undefined {
  if (!isRecord(source) || typeof source.usedPercent !== 'number' || !Number.isFinite(source.usedPercent)) return
  return {
    remaining: source.usedPercent >= 100 ? 0 : Math.max(1, Math.min(100, Math.round(100 - source.usedPercent))),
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
  if (typeof account.userId === 'string' && account.userId) {
    quota.owner = createHash('sha256').update(JSON.stringify([account.userId, account.account.workspaceName])).digest('hex')
  }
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
    if (expiresAt <= quota.updatedAt) continue
    if (level === undefined) { delete history[duration]; continue }
    const same = !last?.resetsAt || !resetsAt || last.resetsAt === resetsAt
    if (same && last && last.level < level) continue
    const notify = !same || !last || last.level > level
    if (notify) history[duration] = { level, resetsAt }
    const label = duration === 300 ? '5小时额度' : '周额度'
    const text = '博士，' + label + (level === 0 ? '已用尽（0%）。' : '只剩' + remaining + '%。') +
      (level === 0 && resetsAt ? new Date(resetsAt * 1000).toLocaleString('zh-CN', {
        month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit',
      }) + '预计重置。' : '')
    alerts.push({ duration, remaining, text, expiresAt, notify })
  }
  return alerts.sort((a, b) => Number(a.remaining !== 0) - Number(b.remaining !== 0))
}

type Alert = ReturnType<typeof quotaAlerts>[number]
export type QuotaNotice = Alert & { recovery?: number[] }

export function quotaNotices(quota: Quota, history: AlertHistory, prior?: QuotaNotice): QuotaNotice[] {
  const fresh = quota.windows.filter(w => (w.duration === 300 || w.duration === 10080) &&
    (!w.resetsAt || w.resetsAt * 1000 > quota.updatedAt))
  const recovered = fresh.filter(w => w.remaining > 0 && history[w.duration!]?.level === 0)
  for (const w of recovered) delete history[w.duration!]
  const notices: QuotaNotice[] = quotaAlerts({...quota, windows:fresh}, history)
    .filter(a => !recovered.some(w => w.duration === a.duration))
  const notify = recovered.length > 0
  if (!notify && prior?.recovery && prior.expiresAt > quota.updatedAt) {
    const stillValid = fresh.filter(w => w.remaining > 0 && prior.recovery!.includes(w.duration!))
    if (stillValid.length === prior.recovery.length) recovered.push(...stillValid)
  }
  if (recovered.length) {
    const summary = [300,10080].map(duration => {
      const w = fresh.find(item => item.duration === duration)
      const label = duration === 300 ? '5小时额度' : '周额度'
      if (!w) return label + '暂未查到'
      return label + (recovered.includes(w) ? '恢复到' : '剩余') + w.remaining + '%'
    })
    notices.unshift({duration:0, remaining:recovered[0].remaining, recovery:recovered.map(w => w.duration!),
      text:'博士，' + summary.join('，') + '。', notify,
      expiresAt: Math.min(notify ? quota.updatedAt + 60_000 : prior!.expiresAt, ...fresh.map(w => w.resetsAt ? w.resetsAt * 1000 : Infinity))})
  }
  return notices
}
