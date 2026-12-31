export const defaultRoutine = {
  enabled: true, bedtime: '00:00', wake: '06:00', lunch: false,
  fullscreen: false, battery: true, highLoad: false, silentApproval: false, silentTimers: false,
}

export type Routine = typeof defaultRoutine
export type Period = 'off' | 'dawn' | 'morning' | 'noon' | 'afternoon' | 'evening' | 'late' | 'night'

export function parseRoutine(input: unknown): Routine | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return
  const value = input as Record<string,unknown>
  const result = { ...defaultRoutine }
  for (const key of Object.keys(result) as (keyof Routine)[]) {
    const item = value[key]
    if (key === 'bedtime' || key === 'wake') {
      if (typeof item !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(item)) return
      result[key] = item
    } else {
      if (typeof item !== 'boolean') return
      result[key] = item
    }
  }
  if (result.bedtime !== result.wake) return result
}

export function periodAt(now: Date, prefs: Routine): Period {
  if (!prefs.enabled) return 'off'
  const hour = now.getHours()
  const time = String(hour).padStart(2,'0') + ':' + String(now.getMinutes()).padStart(2,'0')
  const { bedtime, wake } = prefs
  if (bedtime < wake ? time >= bedtime && time < wake : time >= bedtime || time < wake) return 'night'
  if (hour < 6) return 'morning'
  return hour < 9 ? 'dawn' : hour < 12 ? 'morning' : hour < 14 ? 'noon'
    : hour < 18 ? 'afternoon' : hour < 22 ? 'evening' : 'late'
}

export class Modes {
  manual = false
  fullscreen = false
  locked = false
  suspended = false
  meeting = false
  paused = false
  muted = false
  passthrough = false
  onBattery = false

  get blocked() { return this.locked || this.suspended }
  get hidden() { return this.manual || this.fullscreen || this.blocked }

  view(now: number, idleSeconds: number, prefs: Routine, quietUntil: number) {
    const period = periodAt(new Date(now), prefs)
    const quiet = this.meeting || quietUntil > now
    const away = idleSeconds >= 300
    const nap = prefs.enabled && !this.paused && (away || idleSeconds >=
      (period === 'night' ? 60 : period === 'noon' ? 120 : Infinity))
    return {
      period, nap, away, quiet, hidden: this.hidden, paused: this.paused, passthrough: this.passthrough,
      muted: this.muted || quiet, silentApproval: quiet && prefs.silentApproval,
      silentTimers: quiet && prefs.silentTimers, idleFps: this.onBattery && prefs.battery ? 15 : 30,
    }
  }
}

export type EnvironmentView = ReturnType<Modes['view']>

// Sample deltas, never individual processes. A gap (e.g. sleep) starts a fresh series.
export class LoadMonitor {
  private previous?: { total: number; idle: number; at: number }
  private consecutive = 0
  private next = 0

  sample(total: number, idle: number, at: number) {
    const prior = this.previous
    this.previous = { total, idle, at }
    if (!prior || at <= prior.at || at - prior.at > 45000 || total <= prior.total || idle < prior.idle ||
        (idle - prior.idle) / (total - prior.total) > 0.1) {
      this.consecutive = 0
      return false
    }
    if (++this.consecutive < 3 || at < this.next) return false
    this.next = at + 30 * 60000
    return true
  }
}
