import { createWork } from '../productivity/service.js'
import type { Stats } from '../productivity/statistics.js'
import type { Companion } from '../companion/profile.js'
import { Notification } from 'electron'
import { join } from 'node:path'
import type { Settings } from './settings.js'
import type { createPetWindow } from './window.js'
import { ReminderService, type Delivery, type Destination } from '../reminders/service.js'

export type TimerView = ReturnType<ReminderService['pomodoro']['view']>

export function startReminders(directory: string, desktop: ReturnType<typeof createPetWindow>, settings: Settings,
    onTimer: (timer: TimerView) => void, log: (text: string) => void, profile:Companion, stats:Stats, busy:()=>boolean, refresh:()=>void) {
  const service = new ReminderService(join(directory, 'reminders.json'), Date.now(), log, profile.record)
  const work=createWork(directory,service,stats,profile,log)
  let workRevision=-1
  function sample(now:number, idleSeconds:number, blocked:boolean) {
    work.tick(now,idleSeconds*1000,blocked,busy() || !!desktop.environment?.quiet)
    if(workRevision!==work.revision) {workRevision=work.revision; refresh()}
  }
  let revision = -1
  let lastTime = ''
  let suspended = false
  let sending: Delivery | undefined
  let timeout: NodeJS.Timeout | undefined
  let native: Notification | undefined

  function publish(force = false) {
    const timer = service.pomodoro.view()
    if (!force && service.revision === revision && timer.time === lastTime) return
    revision = service.revision
    lastTime = timer.time
    desktop.panelSend('panel:timers', service.snapshot())
    desktop.send('pet:timer', timer)
    onTimer(timer)
  }

  function complete(n: Delivery, via: Destination) {
    if (sending !== n) return
    clearTimeout(timeout)
    sending = undefined
    native = undefined
    if (via === 'system') {
      desktop.send('pet:notice-sound', n.happy)
      if (n.lineId && n.title!=='定时提醒') {
        profile.record({kind:'pet.dialogueShown',id:n.lineId,lineId:n.lineId,at:Date.now()})
      }
    }
    service.delivered(n.id, Date.now(), via)
    publish()
  }
  function fallback(n: Delivery) {
    if (sending !== n || native) return
    if (desktop.environment?.silentTimers) return complete(n,'unread')
    clearTimeout(timeout)
    try {
      if (!Notification.isSupported()) return complete(n, 'unread')
      // Use the pet's mixer so native delivery also respects the configured volume.
      const note = native = new Notification({ title: n.title, body: n.text, silent: true })
      note.once('failed', () => complete(n, 'unread'))
      note.once('show', () => complete(n, 'system'))
      note.once('click', () => desktop.openSettings(['专注完成','休息结束','长休开始'].includes(n.title) ? 'timer' : 'reminders'))
      timeout = setTimeout(() => complete(n, 'unread'), 5000)
      note.show()
    } catch { complete(n, 'unread') }
  }
  function deliver(now: number) {
    if (sending) return
    const notice = service.pending(now)
    if (!notice) return
    sending = notice
    if (desktop.environment?.silentTimers) return complete(notice,'unread')
    if (!settings.appearance.bubble || desktop.win.isDestroyed() || !desktop.win.isVisible()) return fallback(notice)
    desktop.send('pet:notice', notice)
    timeout = setTimeout(() => fallback(notice), 1200)
  }
  function tick(now:number, idleSeconds:number, locked:boolean) {
    if (suspended) return
    sample(now,idleSeconds,locked)
    service.tick(now)
    publish()
    deliver(now)
  }
  function command(input: unknown) {
    try {
      service.command(input, Date.now())
      publish()
      return { ok: true, snapshot: service.snapshot() }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : '请检查输入' }
    }
  }
  function suspend() {
    stats.flush()
    suspended = true
    clearTimeout(timeout)
    sending = undefined
    native = undefined
    service.suspend(Date.now())
  }
  function resume() {
    suspended = false
    service.resume(Date.now())
  }
  desktop.win.webContents.on('did-finish-load', () => publish(true))
  return {
    command,work,tick,suspend,resume,
    boundary(now:number,idleSeconds:number,blocked:boolean) {
      sample(now,idleSeconds,blocked)
      stats.flush()
    },
    workCommand(input:Record<string,unknown>) {
      const error=work.command(input)
      publish()
      return error
    },
    checkpoint: () => service.checkpoint(Date.now()) && work.flush(),
    snapshot: () => service.snapshot(),
    acknowledge(id: string, shown: boolean) {
      if (sending?.id !== id || native) return
      if (shown) complete(sending, 'bubble')
      else fallback(sending)
    },
    close: suspend,
  }
}
