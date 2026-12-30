import { accountKey, validConfirmation, type Confirmation } from '../productivity/statistics.js'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import type { Event } from '../bridge/events.js'
import type { Activity } from '../pet/types.js'
import type { TaskInfo } from '../codex/integration.js'
import { isRecord, writeJson } from './settings.js'

type Receipt = {kind:'codex.completed'; id:string; at:number}
interface RecordData {
  track?:boolean
  eligible?: boolean
  creditAt?: number
  session: string
  turn: string
  number: number
  observed: number
  started?: number
  stopped?: number
  thread?: string
  title?: string
  outcome?: TaskInfo['outcome']
  ended?: number
  duration?: number
}
interface Task {
  data: RecordData
  touched: number
  due: number
  tries: number
  recovered: boolean
  status?: Activity | 'running'
  unavailable?: boolean
  check?: AbortController
}
type Lookup = (task: Readonly<RecordData>, stop: boolean, signal: AbortSignal) => Promise<TaskInfo | undefined>
const keyOf = (item: Pick<RecordData, 'session' | 'turn'>) => JSON.stringify([item.session, item.turn])
const day = (time: number) => new Date(time).setHours(0, 0, 0, 0)
const validId = (v: unknown): v is string => typeof v === 'string' && /^[\w.:-]{1,200}$/.test(v)
const time = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 8.64e15 ? v : undefined

function parse(value: unknown): RecordData | undefined {
  if (!isRecord(value) || !validId(value.session) || !validId(value.turn) ||
      !Number.isSafeInteger(value.number) || time(value.observed) === undefined) return
  const { session, turn, outcome } = value
  return { session, turn, track:value.track===true, eligible:value.eligible===true, creditAt:time(value.creditAt),
    number: Number(value.number), observed: Number(value.observed),
    thread: validId(value.thread) ? value.thread : undefined,
    title: typeof value.title === 'string' ? value.title.slice(0,256) : undefined,
    started: time(value.started), stopped: time(value.stopped), ended: time(value.ended), duration: time(value.duration),
    outcome: outcome === 'completed' || outcome === 'interrupted' || outcome === 'error' ? outcome : undefined }
}

// History outlives animation state. In particular a Stop, expiry, or another
// task's feedback does not tell us whether this turn actually succeeded.
export class TaskBook {
  private tasks = new Map<string, Task>()
  private serial = 0
  private running = 0
  private dirty = false
  private closed = false
  private warning = ''
  private owner?: string
  private verified = false
  private today: number
  private lastSave = 0
  private confirmations:Confirmation[]=[]
  private receipts: Receipt[] = []
  revision = 0

  constructor(private file: string, private lookup: Lookup, private result: (event: Event, stopped: boolean) => void,
      private log: (message: string) => void, now = Date.now(),
      private credit?: (receipt:Receipt)=>boolean,
      private confirm?:(event:Confirmation)=>boolean) {
    this.today = day(now)
    try {
      const saved: unknown = JSON.parse(readFileSync(file,'utf8'))
      if (!isRecord(saved) || !Array.isArray(saved.rows)) return
      this.owner = typeof saved.owner === 'string' ? saved.owner : undefined
      if(Array.isArray(saved.confirmations)) this.confirmations=saved.confirmations.filter(validConfirmation)
      if (Array.isArray(saved.receipts)) for (const item of saved.receipts) {
        if (isRecord(item) && typeof item.id==='string' && /^[a-f0-9]{64}$/.test(item.id) &&
            time(item.at)!==undefined) this.receipts.push({kind:'codex.completed',id:item.id,at:Number(item.at)})
      }
      for (const raw of saved.rows) {
        const data = parse(raw)
        if (!data || !this.keep(data)) { this.dirty = true; continue }
        this.serial = Math.max(this.serial, data.number)
        this.tasks.set(keyOf(data), {data, touched: data.observed, due: data.outcome ? Infinity : now,
          tries: 0, recovered: true})
      }
      this.flush()
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.warning = '无法读取任务记录'
    }
  }

  identify(owner: string | undefined) {
    if (!owner) {
      // Keep unacknowledged rows private until the same account is confirmed.
      if (this.verified) this.revision++
      this.verified = false
      return
    }
    if (this.verified && owner === this.owner) return
    this.verified = true
    if (owner === this.owner) { this.changed(); this.flush(); return }
    if (this.owner) {
      for (const task of this.tasks.values()) task.check?.abort()
      this.tasks.clear()
      this.receipts=[]
      this.serial = 0
    }
    this.owner = owner
    this.changed()
    this.flush()
  }

  private keep(data: RecordData) {
    if (!data.outcome || (data.track && data.creditAt!==undefined)) return true
    const ended = data.ended ?? data.stopped
    return ended !== undefined && day(ended) === this.today
  }

  private changed() { this.dirty = true; this.revision++ }

  // Keep only opaque keys for confirmed outcomes with a known end time.
  private enqueue(data:RecordData) {
    if (!this.owner || !this.verified || !data.outcome || data.creditAt===undefined ||
        (!data.track && !data.eligible)) return
    const id=createHash('sha256').update(JSON.stringify([this.owner,data.session,data.turn])).digest('hex')
    if(data.track && this.confirm) {
      this.confirmations.push({account:accountKey(this.owner),id,at:data.creditAt,outcome:data.outcome})
      data.track=false
      this.changed()
    }
    if(!this.credit || !data.eligible || data.outcome!=='completed') return
    this.receipts.push({kind:'codex.completed',id,at:data.creditAt})
    data.eligible=false
    this.changed()
  }

  private flush(now = Date.now()) {
    if (!this.dirty) return
    this.lastSave = now
    try {
      for (const [key,task] of this.tasks) {
        this.enqueue(task.data)
        if (!this.keep(task.data)) {
          task.check?.abort()
          this.tasks.delete(key)
        }
      }
      writeJson(this.file, {owner:this.owner, confirmations:this.confirmations, receipts:this.receipts, rows:Array.from(this.tasks.values(), task => task.data)})
      this.dirty = false
      if (this.warning) { this.warning = ''; this.revision++ }
    } catch {
      if (!this.warning) {
        this.warning = '任务记录保存失败，重启后可能丢失'
        this.log(this.warning)
        this.revision++
      }
      return
    }
    if(this.confirm) this.confirmations=this.confirmations.filter(event=>!this.confirm!(event))
    if (this.verified && this.credit) this.receipts=this.receipts.filter(event=>!this.credit!(event))
  }

  observe(event: Event, now = Date.now()) {
    if (this.closed) return
    this.rollover(now)
    if (!('turn' in event)) {
      for (const task of this.tasks.values()) {
        if (task.data.session !== event.session || task.data.outcome || event.sentAt < task.touched) continue
        task.status = undefined
        task.due = now
        this.revision++
      }
      return
    }
    const key = keyOf(event)
    let task = this.tasks.get(key)
    if (task?.data.outcome) {
      // A lookup can confirm the outcome before a timestamped final event arrives.
      if (task.data.outcome===event.kind && task.data.creditAt===undefined && task.data.track) {
        task.data.ended=task.data.creditAt=event.sentAt
        this.changed()
        this.flush(now)
      }
      return
    }
    const final = event.kind === 'completed' || event.kind === 'interrupted' || event.kind === 'error'
    const start = event.kind === 'start' || event.kind === 'model-start'
    if (task && !final && (event.sentAt < task.touched ||
        (task.data.stopped !== undefined && (!start || event.sentAt <= task.data.stopped)))) return
    if (!task) {
      task = {data: {track:!!this.confirm,eligible:!!this.credit,session:event.session, turn:event.turn, number:++this.serial, observed:event.sentAt},
        due:now + 350, touched:event.sentAt, recovered:false, tries:0}
      this.tasks.set(key, task)
      this.changed()
    }
    task.touched = Math.max(task.touched, event.sentAt)
    const d = task.data
    if (event.kind === 'start' && d.started === undefined && !d.stopped) {
      d.started = event.sentAt
      this.changed()
    }
    if (final || event.kind === 'stop' || task.recovered || (start && d.stopped !== undefined)) {
      task.unavailable = false
      task.check?.abort()
      task.check = undefined
      task.tries = 0
      task.due = now
      task.status = undefined
      if (final) {
        d.outcome = event.kind as RecordData['outcome']
        d.ended = event.sentAt
        d.creditAt=event.sentAt
      } else d.stopped = event.kind === 'stop' ? event.sentAt : undefined
      this.changed()
    }
    task.recovered = false
    if (this.dirty) this.flush(now)
  }

  private rollover(now: number) {
    if (this.today === day(now)) return
    this.today = day(now)
    for (const [key, task] of this.tasks) if (!this.keep(task.data)) {
      task.check?.abort()
      this.tasks.delete(key)
      this.changed()
    }
  }

  retryPending(now = Date.now()) {
    for (const task of this.tasks.values()) {
      if (task.data.outcome || task.status || task.check || task.due !== Infinity) continue
      task.tries = 0
      task.due = now
    }
  }

  tick(live: Map<string, Activity>, now = Date.now()) {
    if (this.closed) return
    this.rollover(now)
    for (const [key, task] of this.tasks) {
      const d = task.data
      if (!d.outcome && !task.recovered && task.status !== live.get(key)) {
        task.status = live.get(key)
        if (!task.status) { task.due = now; task.tries = 0 }
        this.revision++
      }
    }
    if (this.running < 3) {
      const due = [...this.tasks.values()].filter(t => !t.check && t.due <= now)
      due.sort((a,b) => Number(!!b.data.stopped) - Number(!!a.data.stopped) || a.due - b.due)
      for (const task of due.slice(0, 3 - this.running)) void this.check(task)
    }
    if ((this.confirmations.length || (this.verified && this.receipts.length)) && now-this.lastSave>=5000) this.dirty=true
    if (this.dirty && (!this.warning || now - this.lastSave >= 5000)) this.flush(now)
  }

  private async check(task: Task) {
    this.running++
    const check = task.check = new AbortController()
    const d = task.data
    const stopped = d.stopped !== undefined && !task.recovered && !d.outcome && task.tries === 0
    let confirmed = false
    const signal = AbortSignal.any([check.signal, AbortSignal.timeout(15_000)])
    try {
      const info = await this.lookup({...d}, stopped, signal)
      if (!info || signal.aborted) return
      confirmed = !!(info.outcome || info.running)
      const before = JSON.stringify(d)
      const previous = task.status
      if (info.title) { d.thread = info.thread; d.title = info.title }
      if (info.started !== undefined) d.started = info.started
      if (info.outcome) {
        const notify = !task.recovered && !d.outcome
        d.outcome ??= info.outcome
        d.duration = info.duration ?? d.duration
        if (d.outcome===info.outcome && d.creditAt===undefined) {
          d.creditAt=info.ended ?? (d.started!==undefined && d.duration!==undefined ? d.started+d.duration : undefined)
        }
        d.ended = info.ended ?? (d.started !== undefined && d.duration !== undefined
          ? d.started + d.duration : d.ended)
        task.status = undefined
        if (notify) this.result({session:d.session, turn:d.turn, sentAt:Date.now(), kind:info.outcome}, d.stopped !== undefined)
      } else if (task.recovered && !d.outcome && info.running) {
        task.status = 'running'
        task.tries = 0
      }
      this.enqueue(d)
      if (!this.keep(d)) this.tasks.delete(keyOf(d))
      if (previous !== task.status) this.revision++
      if (before !== JSON.stringify(d)) { this.changed(); this.flush() }
    } catch { /* Offline or missing history stays unresolved. */ }
    finally {
      this.running--
      if (task.check === check) {
        task.check = undefined
        if (!confirmed && task.recovered && task.status) {
          task.status = undefined
          this.revision++
        }
        const unavailable = !confirmed && !task.status && !d.outcome
        if (!!task.unavailable !== unavailable) { task.unavailable = unavailable; this.revision++ }
        const delay = [2000, 10_000, 60_000][task.tries++]
        const wait = task.recovered && task.status ? 15_000
          : (!d.title || (!d.outcome && !task.status) || (d.track && d.outcome && d.creditAt===undefined)) && delay ? delay
          : task.status ? 120_000 : Infinity
        task.due = Date.now() + wait
      }
    }
  }

  snapshot() {
    const rows = Array.from(this.tasks.values(), ({data:d,status,recovered}) => ({
      number:d.number, title:recovered && this.owner && !this.verified ? undefined : d.title, started:d.started, observed:d.observed, ended:d.ended,
      state:d.outcome ?? (d.ended === undefined && status ? status : 'pending'),
      duration:d.duration ?? (d.ended !== undefined && d.started !== undefined && d.ended >= d.started
        ? d.ended - d.started : undefined),
    }))
    const unavailable = [...this.tasks.values()].some(t => t.unavailable && !t.data.outcome && !t.status)
    return {rows, warning:this.warning || (unavailable ? '部分任务暂时无法核对。' : '')}
  }

  summary() {
    const active = [...this.tasks.values()].filter(t => t.status && !t.data.outcome)
    return {count:active.length, approvals:active.filter(t => t.status === 'WAITING_APPROVAL').length,
      since:active.length && active.every(t => t.data.started != null)
        ? Math.min(...active.map(t => t.data.started!)) : undefined}
  }

  checkpoint() {
    this.flush()
    return !this.dirty
  }

  close() {
    this.closed = true
    for (const task of this.tasks.values()) task.check?.abort()
    this.flush()
  }
}
