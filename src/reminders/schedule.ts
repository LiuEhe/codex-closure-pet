import { randomUUID } from 'node:crypto'
import { isRecord } from '../main/settings.js'

export const minute = 60_000
export const allDays = [1, 2, 3, 4, 5, 6, 0]

export function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

export type Schedule =
  | { kind: 'countdown'; minutes: number }
  | { kind: 'once'; at: number }
  | { kind: 'daily' | 'weekly'; time: string; days: number[] }

export interface Reminder {
  id: string
  localDue?: string
  text: string
  rule: Schedule
  enabled: boolean
  done: boolean
  next: number | null
}

export interface Water {
  enabled: boolean
  interval: number
  start: string
  end: string
  days: number[]
}

export const defaultWater: Water = {
  enabled: false, interval: 60, start: '09:00', end: '18:00', days: allDays,
}

function time(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}
function days(value: unknown) {
  if (!Array.isArray(value) || !value.length || value.length > 7 || !value.every(d => integer(d, 0, 6))) {
    throw new Error('请至少选择一天')
  }
  return allDays.filter(d => value.includes(d))
}
function minutes(t: string) {
  return Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
}

export function parseWater(value: unknown): Water {
  if (!isRecord(value) || !time(value.start) || !time(value.end) || typeof value.enabled !== 'boolean' ||
      !integer(value.interval, 1, 1439)) throw new Error('请填写有效时段和整数分钟')
  if (minutes(value.end) - minutes(value.start) < value.interval) throw new Error('结束时间须比开始时间至少晚一个提醒间隔')
  return { enabled: value.enabled, start: value.start, end: value.end, interval: value.interval, days: days(value.days) }
}

// Work in local calendar days so weekly schedules survive DST transitions.
function localSlot(after: number, weekdays: number[], first: number, last = first, step = 1) {
  const date = new Date(after)
  for (let i = 0; i <= 7; i++) {
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate() + i)
    if (!weekdays.includes(day.getDay())) continue
    for (let m = first; m <= last; m += step) {
      day.setHours(Math.floor(m / 60), m % 60, 0, 0)
      if (day.getTime() > after) return day.getTime()
    }
  }
  throw new Error('找不到有效的提醒时间')
}

export function nextWater(water: Water, now: number) {
  return water.enabled ? localSlot(now, water.days, minutes(water.start) + water.interval, minutes(water.end), water.interval) : null
}

function parseRule(value: unknown): Schedule {
  if (!isRecord(value)) throw new Error('请选择提醒方式')
  const { kind, at, time: clock, minutes } = value
  if (kind === 'countdown' && integer(minutes, 1, 525600)) return { kind, minutes }
  if (kind === 'once' && integer(at, 1, 253402300799999)) return { kind, at }
  if ((kind === 'daily' || kind === 'weekly') && time(clock)) {
    return { kind, time: clock, days: kind === 'daily' ? allDays : days(value.days) }
  }
  throw new Error('请填写有效的提醒时间，倒计时使用整数分钟')
}

export function nextReminder(rule: Schedule, now: number) {
  if (rule.kind === 'countdown') return now + rule.minutes * minute
  if (rule.kind === 'once') {
    if (rule.at <= now) throw new Error('请选择未来的日期和时间')
    return rule.at
  }
  return localSlot(now, rule.days, minutes(rule.time))
}

export function parseReminder(input: unknown, now: number, restore = false): Reminder {
  if (!isRecord(input) || typeof input.text !== 'string' || !input.text.trim() || input.text.length > 80 ||
      typeof input.enabled !== 'boolean') throw new Error('请输入 1 至 80 个字符的提醒内容')
  const rule = parseRule(input.rule)
  const id = typeof input.id === 'string' && input.id.length <= 64 && input.id ? input.id : randomUUID()
  let next: number | null = null
  if (input.enabled) {
    next = restore && integer(input.next, 1, 253402300799999) ? input.next : nextReminder(rule, now)
  }
  const item:Reminder={ id, text: input.text.trim(), rule, enabled: input.enabled, done: restore && !input.enabled && input.done === true, next }
  if (restore && id.startsWith('todo:') && typeof input.localDue==='string') item.localDue=input.localDue
  return item
}

export function dueReminders(items: Reminder[], now: number, onDue?:(item:Reminder)=>void) {
  const due = items.filter(item => item.enabled && item.next !== null && item.next <= now)
    .sort((a, b) => a.next! - b.next!)
  for (const item of due) {
    onDue?.(item)
    const { rule } = item
    if (rule.kind === 'weekly' || rule.kind === 'daily') {
      item.next = nextReminder(rule, now)
    } else {
      item.next = null
      item.enabled = false
      item.done = true
    }
  }
  return due.map(item => item.text)
}
