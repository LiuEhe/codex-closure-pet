import { dayKey, split, validDay, type Focus } from '../productivity/statistics.js'
import type { Todo } from '../productivity/todos.js'
import { integer, minute } from './schedule.js'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isRecord, writeJson } from '../main/settings.js'
import { choose } from '../pet/dialogue.js'
import { Pomodoro, type Notice } from './pomodoro.js'
import { defaultWater, dueReminders, nextWater, parseReminder, parseWater, type Reminder } from './schedule.js'

export type Delivery = Notice & { id: string; at: number; source?:string; snoozed?:boolean }
export type Destination = 'bubble' | 'system' | 'unread'

function parseDelivery(value: unknown): value is Delivery {
  return isRecord(value) && typeof value.id === 'string' && integer(value.at,0,8.64e15) &&
    (value.source===undefined || typeof value.source==='string') &&
    (value.snoozed===undefined || typeof value.snoozed==='boolean') &&
    typeof value.text === 'string' && typeof value.title === 'string' && typeof value.happy === 'boolean'
}

export class ReminderService {
  readonly pomodoro: Pomodoro
  readonly focus:Focus={}
  private history:Delivery[]=[]
  private later:Delivery[]=[]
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
      if(isRecord(saved.focus)) for(const [day,row] of Object.entries(saved.focus)) {
        if(validDay(day)&&isRecord(row)&&integer(row.elapsed,0,Number.MAX_SAFE_INTEGER)&&integer(row.count,0,Number.MAX_SAFE_INTEGER))
          this.focus[day]={elapsed:row.elapsed,count:row.count}
      }
      if(Array.isArray(saved.history)) this.history=saved.history.filter(parseDelivery).slice(0,30)
      if(Array.isArray(saved.later)) this.later=saved.later.filter(parseDelivery)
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
    // The previous release kept only today's totals.
    const today=this.pomodoro.state.today
    if(today.elapsed||today.count) this.focus[dayKey(now)]??={elapsed:today.elapsed,count:today.count}
    Object.assign(today,this.focus[dayKey(now)])
    this.waterAt = nextWater(this.water, now)
    this.offset = new Date(now).getTimezoneOffset()
  }

  private save(now: number) {
    this.revision++
    try {
      writeJson(this.file, { items: this.items, water: this.water, pomodoro: this.pomodoro.state,
        history:this.history, later:this.later, focus:this.focus,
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
    return { history:this.history, items: this.items.filter(item=>!item.id.startsWith('todo:')).sort((a, b) => (a.next ?? Infinity) - (b.next ?? Infinity)),
      water: this.water, waterAt: this.waterAt, pomodoro: this.pomodoro.view(),
      unread: this.unread, warning: this.warning, revision: this.revision }
  }

  // A task owns its schedule. Reconciliation also repairs a crash after saving the board.
  syncTodos(todos:Todo[],now:number) {
    const managed=this.items.filter(i=>i.id.startsWith('todo:'))
    const old=new Map(managed.map(i=>[i.id,i]))
    const next:Reminder[]=[]
    const cancelled=new Set(managed.map(i=>i.id))
    for(const t of todos) {
      if(t.done||!t.remind) continue
      const id='todo:'+t.reminder
      const at=Date.parse(t.due)
      const previous=old.get(id)
      // A changed UTC offset moves pending alarms, but never re-arms a delivered local deadline.
      if(previous?.rule.kind==='once' && (previous.localDue===t.due || (!previous.localDue && previous.rule.at===at))) {
        cancelled.delete(id)
        next.push({...previous,text:t.text,localDue:t.due,rule:{kind:'once',at},next:previous.enabled?at:null})
        for(const n of [...this.queue,...this.later]) if(n.source===id) n.text=t.text
      } else {
        next.push(parseReminder({id,text:t.text,localDue:t.due,rule:{kind:'once',at},enabled:true,next:at},now,true))
      }
    }
    if(JSON.stringify(managed)===JSON.stringify(next)) return
    this.items=[...this.items.filter(i=>!i.id.startsWith('todo:')),...next]
    this.queue=this.queue.filter(n=>!n.source||!cancelled.has(n.source))
    this.later=this.later.filter(n=>!n.source||!cancelled.has(n.source))
    this.save(now)
  }

  notify(title:string,text:string,now:number) {
    this.queue.push({id:randomUUID(),at:now,title,text,happy:false})
    this.save(now)
  }

  startLinked(now:number,round:string) {
    if(this.suspended) throw Error('计时已暂停')
    this.tick(now)
    this.pomodoro.command('start',now,undefined,round)
    this.save(now)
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
    const totals=(day:string)=>this.focus[day]??={elapsed:0,count:0}
    const phase = this.pomodoro.tick(now,at=>{
      totals(dayKey(at)).count++
      if (this.credit) this.completions.push({id:this.pomodoro.state.round??randomUUID(),at})
    },(start,end)=>split(start,end,(key,ms)=>{ totals(key).elapsed+=ms }))
    // The offset can change without the local calendar date changing.
    if (day!==this.pomodoro.state.today.day || zoneChanged)
      Object.assign(this.pomodoro.state.today,this.focus[dayKey(now)])
    const notices: (Notice & {source?:string})[]=[]
    dueReminders(this.items, now, item=>{
      notices.push({text:item.text,source:item.id,title:item.id.startsWith('todo:')?'待办截止':'定时提醒',happy:false})
    })
    const delayed=this.later.filter(n=>n.at<=now)
    this.later=this.later.filter(n=>n.at>now)
    this.queue.push(...delayed)
    if (phase) notices.push(phase)
    if (this.waterAt !== null && this.waterAt <= now) {
      this.waterAt = nextWater(this.water, now)
      const line = choose('water')
      notices.push({ title: '喝水提醒', text: line.text, lineId:line.id, happy: false })
    }
    for (const notice of notices) this.queue.push({ ...notice, id: randomUUID(), at: now })
    if (((this.warning || this.completions.length) && now>=this.retryAt) || delayed.length || zoneChanged || notices.length || day !== this.pomodoro.state.today.day ||
        (this.pomodoro.running && now - this.lastSave >= 30000)) this.save(now)
  }

  command(input: unknown, now: number) {
    if (this.suspended || !isRecord(input)) throw new Error('当前无法操作')
    this.tick(now)
    const { action, value, id } = input
    if(action==='snooze') {
      const n=this.history.find(row=>row.id===id)
      if(!n || n.snoozed || typeof value!=='number' || ![5,10,30].includes(value) ||
        (n.source?.startsWith('todo:')&&!this.items.some(i=>i.id===n.source))) throw Error('无法延后这条提醒')
      n.snoozed=true
      this.later.push({...n,id:randomUUID(),snoozed:false,at:now+value*minute})
      this.unread=this.unread.filter(row=>row.id!==id)
    } else if (action === 'water') {
      this.water = parseWater(value)
      this.waterAt = nextWater(this.water, now)
    } else if (action === 'read') {
      this.unread = []
    } else if (action === 'create') {
      if (!isRecord(value)) throw new Error('请填写提醒')
      this.items.push(parseReminder({ ...value, id: randomUUID() }, now))
    } else if (action === 'edit' || action === 'delete' || action === 'toggle') {
      const i = this.items.findIndex(item => item.id === id)
      if (i === -1 || this.items[i].id.startsWith('todo:')) throw new Error('未找到这条提醒')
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
    this.history.unshift(notice)
    this.history.length=Math.min(this.history.length,30)
    if (destination === 'unread') this.unread.unshift(notice)
    this.nextDelivery = now + 6300
    this.save(now)
  }
}
