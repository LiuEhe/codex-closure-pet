import { randomUUID } from 'node:crypto'
import { validId } from '../companion/wallet.js'
import { isRecord } from '../main/settings.js'
import { choose } from '../pet/dialogue.js'
import { integer, minute } from './schedule.js'

export type Phase = 'idle' | 'focus' | 'short' | 'long'
export interface Preferences {
  focus: number
  short: number
  long: number
  rounds: number
  badge: boolean
}
export interface PomodoroState {
  preferences: Preferences
  round?: string
  phase: Phase
  duration: number
  remaining: number
  cycle: number
  today: { day: number; count: number; elapsed: number }
}
export interface Notice {
  lineId?: string
  title: string
  text: string
  happy: boolean
}
function midnight(now: number) { return new Date(now).setHours(0, 0, 0, 0) }
function newDay(now: number) { return { day: midnight(now), count: 0, elapsed: 0 } }

function parsePreferences(input: unknown): Preferences {
  if (!isRecord(input)) throw new Error('请检查番茄钟设置')
  const { focus, short, long, rounds, badge } = input
  if (!integer(focus, 1, 180) || !integer(short, 1, 180) || !integer(long, 1, 180) ||
      !integer(rounds, 1, 12) || typeof badge !== 'boolean') {
    throw new Error('时长为 1–180 分钟，长休间隔为 1–12 轮')
  }
  return { focus, short, long, rounds, badge }
}

export function clock(ms: number) {
  const seconds = Math.ceil(ms / 1000)
  return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
}

export class Pomodoro {
  readonly state: PomodoroState
  private deadline: number | null = null
  constructor(now: number, saved?: unknown) {
    this.state = {
      preferences: { focus: 25, short: 5, long: 15, rounds: 4, badge: true },
      phase: 'idle', duration: 0, remaining: 0, cycle: 0, today: newDay(now),
    }
    if (!isRecord(saved)) return
    const { phase, duration, remaining, cycle, today } = saved
    this.state.preferences = parsePreferences(saved.preferences)
    if (integer(cycle, 0, 12)) this.state.cycle = cycle
    if (isRecord(today) && today.day === midnight(now) && integer(today.count, 0, 2000) &&
        integer(today.elapsed, 0, 26 * 60 * minute)) {
      this.state.today = { day: today.day, count: today.count, elapsed: today.elapsed }
    }
    // Persist only remaining time. A restored phase always waits for the user.
    if ((phase === 'focus' || phase === 'short' || phase === 'long') &&
        integer(duration, minute, 180 * minute) && integer(remaining, 1, duration)) {
      Object.assign(this.state, { phase, duration, remaining })
      if(phase==='focus') this.state.round=validId(saved.round)?saved.round:randomUUID()
    }
  }

  get running() { return this.deadline !== null }
  get endsAt() { return this.deadline }
  view() {
    const s = this.state
    const label = { idle: '待开始', focus: '专注', short: '短休', long: '长休' }[s.phase]
    const time = clock(s.phase === 'idle' ? s.preferences.focus * minute : s.remaining)
    return { ...s, time, label, running: this.running }
  }

  private begin(phase: Phase, now: number, round?:string) {
    this.state.round=phase==='focus'?round??randomUUID():undefined
    const duration = phase === 'idle' ? 0 : this.state.preferences[phase] * minute
    Object.assign(this.state, { phase, duration, remaining: duration })
    this.deadline = duration ? now + duration : null
  }

  tick(now: number, completed?: (at:number)=>void, interval?:(start:number,end:number)=>void): Notice | undefined {
    const s = this.state
    if (s.today.day !== midnight(now)) s.today = newDay(now)
    if (this.deadline === null) return
    const previous = this.deadline - s.remaining
    if (s.phase === 'focus') {
      if(now>previous) interval?.(previous,Math.min(now,this.deadline))
      s.today.elapsed += Math.max(0, Math.min(now, this.deadline) - Math.max(previous, s.today.day))
    }
    if(now<previous) this.deadline=now+s.remaining
    s.remaining = Math.min(s.duration, Math.max(0, this.deadline - now))
    if (s.remaining > 0) return
    if (s.phase === 'focus') {
      if (this.deadline >= s.today.day) s.today.count++
      const rounds = ++s.cycle
      const long = rounds >= s.preferences.rounds
      if (long) s.cycle = 0
      completed?.(this.deadline)
      const line = choose(long ? 'longBreak' : 'shortBreak')
      this.begin(long ? 'long' : 'short', now)
      return { title: long ? '长休开始' : '专注完成', happy: true,
        lineId:line.id, text: long ? '已完成' + rounds + '轮！' + line.text : line.text }
    }
    this.begin('idle', now)
    const line = choose('breakEnd')
    return { title: '休息结束', happy: false, text: line.text, lineId:line.id }
  }

  // The caller settles due transitions before processing a command.
  command(action: unknown, now: number, value?: unknown, round?:string) {
    const s = this.state
    if (action === 'preferences') s.preferences = parsePreferences(value)
    else if (action === 'start' && s.phase === 'idle') this.begin('focus', now, round)
    else if (action === 'pause' && this.running) this.deadline = null
    else if (action === 'resume' && !this.running && s.phase !== 'idle') this.deadline = now + s.remaining
    else if (action === 'stop' && s.phase === 'focus') this.begin('idle', now)
    else if (action === 'skip' && (s.phase === 'short' || s.phase === 'long')) this.begin('idle', now)
    else throw new Error('计时状态已变化，请重试')
  }
}
