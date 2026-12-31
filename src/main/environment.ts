import { powerMonitor, screen, type MenuItemConstructorOptions } from 'electron'
import { cpus } from 'node:os'
import { dayKey } from '../productivity/statistics.js'
import { coversDisplay, FullscreenFilter, watchForeground } from './fullscreen.js'
import { LoadMonitor, Modes, parseRoutine } from './routine.js'
import type { Settings } from './settings.js'
import type { createPetWindow } from './window.js'
import type { startReminders } from './reminders.js'

type Desktop = ReturnType<typeof createPetWindow>
type Reminders = ReturnType<typeof startReminders>
export interface Environment {
  readonly status: string
  configure(value: unknown): void
}

export function startEnvironment(settings: Settings, desktop: Desktop, reminders: Reminders,
    save: () => void, refreshMenu: () => void, resume: () => void, foreground = watchForeground) {
  const state = new Modes()
  state.locked = powerMonitor.getSystemIdleState(60) === 'locked'
  state.onBattery = powerMonitor.onBatteryPower
  const load = new LoadMonitor()
  let nextSample = 0
  let previous = ''
  let closed = false
  let status = ''
  let stopProbe: (() => void) | undefined

  function publish(now = Date.now(), idle = powerMonitor.getSystemIdleTime()) {
    const view = state.view(now, idle, settings.routine, settings.quietUntil)
    const key = JSON.stringify(view)
    if (key !== previous) {
      previous = key
      desktop.setEnvironment(view)
    }
    return view
  }

  function tick() {
    if (closed || state.suspended) return
    const now = Date.now()
    const idle = powerMonitor.getSystemIdleTime()
    if (settings.quietUntil && now >= settings.quietUntil) {
      settings.quietUntil = 0
      save()
      refreshMenu()
    }
    const view = publish(now,idle)
    reminders.tick(now,idle,state.locked)
    const date = new Date(now)
    if (settings.routine.lunch && view.period === 'noon' && date.getHours() === 12 && date.getMinutes() < 5 &&
        settings.lastLunch !== dayKey(now)) {
      settings.lastLunch = dayKey(now)
      save()
      if (!view.hidden && !view.quiet && !view.away && !view.paused) desktop.send('pet:hint','lunch')
    }
    if (settings.routine.highLoad && now >= nextSample) {
      nextSample = now + 30000
      let total = 0, inactive = 0
      for (const {times} of cpus()) {
        total += times.user + times.nice + times.sys + times.irq + times.idle
        inactive += times.idle
      }
      if (load.sample(total,inactive,now) && !view.hidden && !view.quiet && !view.away && !view.paused)
        desktop.send('pet:hint','load')
    }
  }

  function setStatus(value: string) {
    if (value === status) return
    status = value
    desktop.panelSend('panel:fullscreen',status)
  }
  function monitor() {
    stopProbe?.()
    stopProbe = undefined
    if (!settings.routine.fullscreen) {
      state.fullscreen = false
      setStatus('')
      return
    }
    if (state.blocked) return
    setStatus('正在检测…')
    const filter = new FullscreenFilter()
    filter.active = state.fullscreen
    stopProbe = foreground(line => {
      if (closed || desktop.win.isDestroyed()) return
      const display = screen.getDisplayMatching(desktop.win.getBounds())
      const physical = (r: Electron.Rectangle) => process.platform === 'win32' ? screen.dipToScreenRect(null,r) : r
      const result = coversDisplay(line,physical(display.bounds),physical(display.workArea))
      setStatus(result === undefined ? '当前环境不可用' : '检测中')
      state.fullscreen = filter.update(result)
      publish()
    })
  }
  function configure(value: unknown) {
    const next = parseRoutine(value)
    if (!next) return
    const changed = settings.routine.fullscreen !== next.fullscreen
    settings.routine = next
    save()
    if (changed) monitor()
    publish()
  }

  function boundary() {
    reminders.boundary(Date.now(), powerMonitor.getSystemIdleTime(), state.blocked)
  }
  function lock(locked: boolean) {
    if (locked === state.locked) return
    boundary()
    state.locked = locked
    monitor()
    publish()
  }
  function suspend() {
    if (state.suspended) return
    boundary()
    state.suspended = true
    reminders.suspend()
    monitor()
    publish()
  }
  function wake() {
    if (state.suspended) boundary()
    state.suspended = false
    const idleState = powerMonitor.getSystemIdleState(60)
    // A resume notification can precede unlock. Only unlock-screen releases an existing lock.
    if (idleState === 'locked') state.locked = true
    state.onBattery = powerMonitor.onBatteryPower
    reminders.resume()
    monitor()
    tick()
    resume()
  }
  const listeners = {
    'lock-screen': () => lock(true), 'unlock-screen': () => lock(false),
    suspend, resume: wake,
    'on-battery': () => { state.onBattery = true; publish() },
    'on-ac': () => { state.onBattery = false; publish() },
  }
  const events: NodeJS.EventEmitter = powerMonitor
  for (const [name, handler] of Object.entries(listeners)) events.on(name,handler)
  monitor()
  publish()
  const interval = setInterval(tick,500)
  function close() {
    if (closed) return
    closed = true
    desktop.win.off('closed',close)
    clearInterval(interval)
    stopProbe?.()
    for (const [name, handler] of Object.entries(listeners)) events.off(name,handler)
    boundary()
    reminders.close()
  }
  desktop.win.once('closed',close)

  function show(visible: boolean) {
    state.manual = !visible
    publish()
    if (visible && !state.hidden && !desktop.win.isDestroyed()) desktop.win.showInactive()
  }
  function entries(): MenuItemConstructorOptions[] {
    function toggle(key: 'meeting' | 'muted' | 'paused' | 'passthrough', label: string): MenuItemConstructorOptions {
      return { id:key, label, type:'checkbox', checked:state[key], click: () => {
        state[key] = !state[key]
        publish()
        refreshMenu()
      } }
    }
    const until = settings.quietUntil
    const time = new Date(until).toTimeString().slice(0,5)
    return [
      toggle('meeting','会议模式'),
      { label: until ? '临时安静至 ' + time : '临时安静', submenu: [30,60,120,0].map(minutes => ({
        id:'quiet-' + minutes, label:minutes ? minutes + ' 分钟' : '结束临时安静', enabled:!!minutes || !!until,
        click: () => {
          settings.quietUntil = minutes ? Date.now() + minutes*60000 : 0
          save()
          publish()
          refreshMenu()
        },
      })) },
      toggle('muted','快捷静音'), toggle('paused','暂停自主活动'), toggle('passthrough','角色整体穿透'),
    ]
  }
  return { entries, configure, show, close, get status() { return status } }
}
