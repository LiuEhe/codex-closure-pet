import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isRecord, writeJson } from '../main/settings.js'
import { choose } from '../pet/dialogue.js'
import { Pomodoro, type Notice } from './pomodoro.js'
import { defaultWater, dueReminders, nextWater, parseReminder, parseWater, type Reminder } from './schedule.js'

export type Delivery = Notice & { id: string; at: number }
export type Destination = 'bubble' | 'system' | 'unread'

function parseDelivery(value: unknown): value is Delivery {
  return isRecord(value) && typeof value.id === 'string' && typeof value.at === 'number' &&
    typeof value.text === 'string' && typeof value.title === 'string' && typeof value.happy === 'boolean'
}

export class ReminderService {
  readonly pomodoro: Pomodoro
  private items: Reminder[] = []
  private water = defaultWater
  private waterAt: number | null
  private unread: Delivery[] = []
  private queue: Delivery[] = []
  private nextDelivery = 0
  private lastSave = 0
  private completions: {id:string; at:number}[] = []
  private retryAt = 0
  private suspended = false
  private offset: number
  private warning = ''
  revision = 0

  constructor(private file: string, now: number, private log: (message: string) => void,
      private credit?: (event:{kind:'focus.completed'; id:string; at:number})=>boolean) {
    let saved: unknown
    try { saved = JSON.parse(readFileSync(file, 'utf8')) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') log('读取提醒文件失败')
    }
    if (isRecord(saved)) {
      if (Array.isArray(saved.completions)) {
        for (const item of saved.completions) {
          if (isRecord(item) && typeof item.id==='string' && /^[\da-f-]{36}$/.test(item.id) &&
              typeof item.at==='number' && Number.isSafeInteger(item.at)) this.completions.push({id:item.id,at:item.at})
        }
      }
      if (Array.isArray(saved.items)) for (const item of saved.items) {
        try { this.items.push(parseReminder(item, now, true)) } catch { log('忽略无效提醒') }
      }
      try { this.water = parseWater(saved.water) } catch { log('喝水设置无效，已恢复默认值') }
      if (Array.isArray(saved.unread)) this.unread = saved.unread.filter(parseDelivery)
      if (Array.isArray(saved.queue)) this.queue = saved.queue.filter(parseDelivery).filter(n => n.title !== '喝水提醒')
    }
    try { this.pomodoro = new Pomodoro(now, isRecord(saved) ? saved.pomodoro : undefined) }
    catch { this.pomodoro = new Pomodoro(now); log('番茄钟设置无效，已恢复默认值') }
    this.waterAt = nextWater(this.water, now)
    this.offset = new Date(now).getTimezoneOffset()
  }

  private save(now: number) {
    this.revision++
    try {
      writeJson(this.file, { items: this.items, water: this.water, pomodoro: this.pomodoro.state,
        unread: this.unread, queue: this.queue, completions:this.completions })
      this.lastSave = now
      this.warning = ''
      this.retryAt = now+5000
    } catch {
      this.retryAt = now+5000
      this.warning = '保存失败，退出后可能丢失更改'
      this.log(this.warning)
      return
    }
    // The completed phase and its receipt are durable before the consumer runs.
    if (this.credit) this.completions=this.completions.filter(item=>!this.credit!({kind:'focus.completed',...item}))
  }

  snapshot() {
    return { items: [...this.items].sort((a, b) => (a.next ?? Infinity) - (b.next ?? Infinity)),
      water: this.water, waterAt: this.waterAt, pomodoro: this.pomodoro.view(),
      unread: this.unread, warning: this.warning, revision: this.revision }
  }

  tick(now: number) {
    if (this.suspended) return
    const offset = new Date(now).getTimezoneOffset()
    const zoneChanged = offset !== this.offset
    if (zoneChanged) {
      this.offset = offset
      this.waterAt = nextWater(this.water, now)
      for (const item of this.items) {
        if (item.enabled && (item.rule.kind === 'daily' || item.rule.kind === 'weekly')) {
          item.next = parseReminder(item, now).next
        }
      }
    }
    const day = this.pomodoro.state.today.day
    const phase = this.pomodoro.tick(now,at=>{
      if (this.credit) this.completions.push({id:randomUUID(),at})
    })
    const notices: Notice[] = dueReminders(this.items, now).map(text => ({ text, title: '定时提醒', happy: false }))
    if (phase) notices.push(phase)
    if (this.waterAt !== null && this.waterAt <= now) {
      this.waterAt = nextWater(this.water, now)
      const line = choose('water')
      notices.push({ title: '喝水提醒', text: line.text, lineId:line.id, happy: false })
    }
    for (const notice of notices) this.queue.push({ ...notice, id: randomUUID(), at: now })
    if ((this.completions.length && now>=this.retryAt) || zoneChanged || notices.length || day !== this.pomodoro.state.today.day ||
        (this.pomodoro.running && now - this.lastSave >= 30000)) this.save(now)
  }

  command(input: unknown, now: number) {
    if (this.suspended || !isRecord(input)) throw new Error('当前无法操作')
    this.tick(now)
    const { action, value, id } = input
    if (action === 'water') {
      this.water = parseWater(value)
      this.waterAt = nextWater(this.water, now)
    } else if (action === 'read') {
      this.unread = []
    } else if (action === 'create') {
      if (!isRecord(value)) throw new Error('请填写提醒')
      this.items.push(parseReminder({ ...value, id: randomUUID() }, now))
    } else if (action === 'edit' || action === 'delete' || action === 'toggle') {
      const i = this.items.findIndex(item => item.id === id)
      if (i === -1) throw new Error('未找到这条提醒')
      const old = this.items[i]
      if (action === 'delete') this.items.splice(i, 1)
      else if (action === 'toggle') this.items[i] = parseReminder({ ...old, enabled: !old.enabled }, now)
      else {
        if (!isRecord(value)) throw new Error('请填写提醒')
        const updated = parseReminder({ ...value, id }, now)
        if (updated.enabled && old.enabled && updated.rule.kind === 'countdown' &&
            old.rule.kind === 'countdown' && old.rule.minutes === updated.rule.minutes) updated.next = old.next
        this.items[i] = updated
      }
    } else this.pomodoro.command(action, now, value)
    this.save(now)
  }

  checkpoint(now: number) {
    this.tick(now)
    this.save(now)
    return !this.warning
  }

  suspend(now: number) {
    if (this.suspended) return
    this.tick(now)
    if (this.pomodoro.running) this.pomodoro.command('pause', now)
    this.queue = this.queue.filter(n => n.title !== '喝水提醒')
    this.suspended = true
    this.save(now)
  }

  resume(now: number) {
    this.suspended = false
    this.waterAt = nextWater(this.water, now)
    this.tick(now)
    this.revision++
  }

  pending(now: number) {
    return !this.suspended && now >= this.nextDelivery ? this.queue[0] : undefined
  }

  delivered(id: string, now: number, destination: Destination) {
    if (this.queue[0]?.id !== id) return
    const notice = this.queue.shift()!
    if (destination === 'unread') this.unread.unshift(notice)
    this.nextDelivery = now + 6300
    this.save(now)
  }
}
