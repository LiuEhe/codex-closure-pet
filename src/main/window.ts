import { BrowserWindow, ipcMain, screen } from 'electron'
import type { createProfile } from '../companion/profile.js'
import type { IpcMainEvent, IpcMainInvokeEvent, NativeImage, Rectangle } from 'electron'
import { fileURLToPath } from 'node:url'
import { isRecord, parseAppearance, parsePoint, roundCoordinate } from './settings.js'
import type { Point, Settings } from './settings.js'
import type { PetView } from '../pet/types.js'
import { initialPanelHeight, panelBounds, walkDistance } from './placement.js'
import type { startReminders } from './reminders.js'
import { page, settingsPage } from './resources.js'
import type { UpdateControls } from './update-view.js'
import type { EnvironmentView } from './routine.js'
import type { Environment } from './environment.js'

export function createPetWindow(settings: Settings, save: () => void, view: () => PetView,
    log: (message: string) => void, forceCanvas: boolean, icon: NativeImage,
    profile: ReturnType<typeof createProfile>, openTerminal:()=>void, refreshQuota: () => void, summary: () => unknown) {
  type Tab = 'pet' | 'reminders' | 'timer' | 'updates'
  let updates: UpdateControls | undefined
  let tab: Tab = 'pet'
  let panelHeight = initialPanelHeight
  let reminders: ReturnType<typeof startReminders> | undefined
  function dimensions(area: Rectangle) {
    const spriteWidth = Math.round(300 * settings.appearance.size)
    return {
      width: Math.min(area.width, Math.max(320, spriteWidth + 12)),
      height: Math.min(area.height, Math.max(336, Math.round(spriteWidth * 373.4 / 443.6) + 88)),
    }
  }

  function fit(position?: Point, snap = false): Rectangle {
    const area = (position ? screen.getDisplayNearestPoint(position) : screen.getPrimaryDisplay()).workArea
    const { width, height } = dimensions(area)
    let x = position?.x ?? area.x + area.width - width - 12
    let y = position?.y ?? area.y + area.height - height - 12
    if (snap) {
      const ratioX = (x + width / 2 - area.x) / area.width
      const ratioY = (y + height - Math.round(126 * settings.appearance.size) - area.y) / area.height
      if (ratioX < 0.25) x = area.x + 12
      if (ratioX > 0.75) x = area.x + area.width - width - 12
      if (ratioY < 0.25) y = area.y + 12
      if (ratioY > 0.75) y = area.y + area.height - height - 12
    }
    return {
      x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
      y: Math.max(area.y, Math.min(y, area.y + area.height - height)),
      width, height,
    }
  }

  const win = new BrowserWindow({
    ...fit(settings.position), title: 'Codex Closure Pet', show: false, icon,
    frame: false, transparent: true, backgroundColor: '#00000000', alwaysOnTop: settings.alwaysOnTop,
    resizable: false, maximizable: false, fullscreenable: false, hasShadow: false, skipTaskbar: true,
    webPreferences: {
      preload: fileURLToPath(new URL('../preload/index.cjs', import.meta.url)),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('will-attach-webview', (event) => event.preventDefault())
  win.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  win.webContents.session.setPermissionCheckHandler(() => false)

  let ready = false
  let canShow = false
  let environment: EnvironmentView | undefined
  let controls: Environment | undefined
  let capturing = false
  let hit = false
  let ignored: boolean | undefined
  let previousPointer: Point | null = null
  let offset: Point | undefined
  let moved = false
  let fallback = forceCanvas
  let snapTimer: NodeJS.Timeout | undefined
  let cachedBounds = win.getBounds()

  function send(channel: string, value: unknown = null) {
    if (ready && !win.isDestroyed()) win.webContents.send(channel, value)
  }

  let homeX = cachedBounds.x
  let walk: { id: number; from: Rectangle; distance: number } | undefined
  let serial = 0
  let panel: BrowserWindow | undefined

  function placePanel() {
    if (!panel || panel.isDestroyed()) return
    const bounds = win.getBounds()
    panel.setBounds(panelBounds(screen.getDisplayMatching(bounds).workArea, bounds, settings.appearance.size, panelHeight))
  }

  function openSettings(target: Tab = 'pet') {
    tab = target
    if (win.isDestroyed()) return
    if (panel) { panel.focus(); panelSend('panel:tab', tab); if (tab === 'pet') refreshQuota(); return }
    walk = undefined
    send('pet:panel', true)
    const popup = new BrowserWindow({
      parent: win.isVisible() ? win : undefined, title: '桌宠设置', show: false, frame: false, transparent: true, hasShadow: false,
      skipTaskbar: true, resizable: false, maximizable: false, fullscreenable: false,
      alwaysOnTop: settings.alwaysOnTop,
      webPreferences: { preload: fileURLToPath(new URL('../preload/panel.cjs', import.meta.url)),
        contextIsolation: true, nodeIntegration: false, sandbox: true },
    })
    panel = popup
    popup.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    popup.webContents.on('will-navigate', event => event.preventDefault())
    popup.once('ready-to-show', () => { placePanel(); popup.show() })
    popup.on('blur', () => popup.close())
    popup.on('closed', () => { panel = undefined; send('pet:panel', false) })
    void popup.loadURL(settingsPage).catch(() => {
      log('设置面板加载失败')
      if (!popup.isDestroyed()) popup.close()
    })
  }

  function panelSend(channel: string, value: unknown) {
    if (panel && !panel.isDestroyed()) panel.webContents.send(channel, value)
  }

  function ignore() {
    const value = !!environment?.passthrough || (!capturing && !hit)
    if (value === ignored) return
    win.setIgnoreMouseEvents(value, { forward: true })
    ignored = value
  }

  function remember() {
    const { x, y } = win.getBounds()
    homeX = x
    settings.position = { x, y }
    save()
  }

  function leftSide() {
    const rect = win.getBounds()
    const area = screen.getDisplayMatching(rect).workArea
    return rect.x + rect.width / 2 < area.x + area.width / 4
  }

  function stopSnap() {
    clearInterval(snapTimer)
    snapTimer = undefined
  }

  function finishDrag(snap: boolean) {
    offset = undefined
    capturing = false
    hit = false
    ignore()
    if (!moved) return
    moved = false
    const from = win.getBounds()
    if (!snap) {
      remember()
      send('pet:mirror', leftSide())
      return
    }
    const goal = fit(from, true)
    function settle() {
      // Electron's DIP rounding can vary by one on a single display.
      if (Math.abs(goal.width - from.width) > 1 || Math.abs(goal.height - from.height) > 1) win.setBounds(goal)
      remember()
      send('pet:mirror', leftSide())
    }
    if (from.x === goal.x && from.y === goal.y) {
      settle()
      return
    }
    const started = Date.now()
    snapTimer = setInterval(() => {
      const fraction = Math.min(1, (Date.now() - started) / 220)
      const progress = 1 - (1 - fraction) ** 3
      win.setBounds({ ...goal, x: roundCoordinate(from.x + (goal.x - from.x) * progress),
        y: roundCoordinate(from.y + (goal.y - from.y) * progress) })
      if (fraction < 1) return
      stopSnap()
      settle()
    }, 16)
  }

  function refreshBounds() { cachedBounds = win.getBounds() }
  win.on('move', refreshBounds)
  win.on('resize', refreshBounds)
  function samplePointer() {
    if (!ready || !win.isVisible() || environment?.passthrough) return
    const cursor = screen.getCursorScreenPoint()
    const { x, y, width, height } = cachedBounds
    const next = cursor.x >= x && cursor.y >= y && cursor.x < x + width && cursor.y < y + height
      ? { x: cursor.x - x, y: cursor.y - y } : null
    if (next?.x === previousPointer?.x && next?.y === previousPointer?.y) return
    previousPointer = next
    if (!next) { hit = false; ignore() }
    send('pet:pointer', next)
  }

  function reflow() {
    stopSnap()
    if (capturing) finishDrag(false)
    walk = undefined
    send('pet:cancel-motion')
    const current = win.getBounds()
    const displacement = current.x - homeX
    // Keep the sprite at the bottom center of its window as the size changes.
    const size = dimensions(screen.getDisplayMatching(current).workArea)
    const home = fit({ x: roundCoordinate(homeX + (current.width - size.width) / 2),
      y: current.y + current.height - size.height })
    const area = screen.getDisplayMatching(home).workArea
    const radius = Math.round(settings.appearance.walkRadius * settings.appearance.size)
    const dx = Math.min(radius, Math.max(-radius, displacement))
    win.setBounds({ ...home, x: Math.max(area.x, Math.min(area.x + area.width - home.width, home.x + dx)) })
    refreshBounds()
    homeX = home.x
    settings.position = { x: home.x, y: home.y }
    save()
    placePanel()
    send('pet:mirror', leftSide())
  }

  const pointerTimer = setInterval(samplePointer, 40)
  screen.on('display-removed', reflow)
  screen.on('display-metrics-changed', reflow)
  ignore()

  function trusted(event: IpcMainEvent | IpcMainInvokeEvent) {
    const frame = event.senderFrame
    return !win.isDestroyed() && event.sender === win.webContents && frame &&
      frame === win.webContents.mainFrame && (frame.url === page || frame.url === page + '?canvas=1')
  }

  const listeners: Array<[string, (event: IpcMainEvent, input: unknown) => void]> = []
  function trustedPanel(event: IpcMainEvent | IpcMainInvokeEvent) {
    return panel && !panel.isDestroyed() && event.sender === panel.webContents &&
      event.senderFrame === panel.webContents.mainFrame && event.senderFrame?.url === settingsPage
  }
  function listen(channel: string, handler: (input: unknown) => void) {
    const callback = (event: IpcMainEvent, input: unknown) => {
      if (channel.startsWith('panel:') ? trustedPanel(event) : trusted(event)) handler(input)
    }
    listeners.push([channel, callback])
    ipcMain.on(channel, callback)
  }

  ipcMain.handle('pet:initialize', (event) => {
    if (!trusted(event)) throw new Error('Invalid renderer')
    ready = true
    previousPointer = null
    return { appearance: settings.appearance, environment, left: leftSide(), view: view(), tasks: summary(), timer: reminders?.snapshot().pomodoro, profile: profile.petView() }
  })
  let previous=profile.petView()
  const unsubscribe=profile.subscribe(change=>{
    const next=profile.petView()
    if (next.name!==previous.name || next.birthday!==previous.birthday || next.level!==previous.level ||
        next.bubble!==previous.bubble || next.effect!==previous.effect) {
      send('pet:profile',next)
    }
    previous=next
    panelSend('panel:profile',next)
    if (!win.isVisible() || environment?.quiet || view().activity!=='IDLE') return
    if (change.reaction) send('pet:shop',{...change.reaction,level:change.level})
    else if (change.level) send('pet:level',change.level)
  })
  listen('pet:line',lineId=>{
    if (typeof lineId==='string' && win.isVisible() && settings.appearance.bubble) {
      profile.record({kind:'pet.dialogueShown',lineId,id:lineId,at:Date.now()})
    }
  })
  listen('pet:touched', input => {
    if (!isRecord(input) || typeof input.id!=='string' || !/^[a-f0-9-]{36}$/.test(input.id)) return
    const {gesture,id}=input
    if ((gesture === 'tap' || gesture === 'stroke') && win.isVisible() && !panel && view().activity === 'IDLE') {
      profile.touch({kind:'pet.touched',gesture,at:Date.now(),id})
    }
  })
  listen('pet:greeted', () => profile.greet(new Date()))
  listen('pet:hit', (value) => {
    if (typeof value !== 'boolean' || !win.isVisible() || environment?.passthrough) return
    hit = value
    ignore()
  })
  ipcMain.handle('pet:walk', event => {
    if (!trusted(event) || !settings.appearance.walk || environment?.paused || environment?.nap || environment?.away ||
        panel || capturing || snapTimer || hit ||
        !win.isVisible() || view().activity !== 'IDLE') return
    const bounds = win.getBounds()
    const area = screen.getDisplayMatching(bounds).workArea
    const distance = walkDistance(area, bounds, homeX, settings.appearance.size, Math.random, settings.appearance.walkRadius)
    if (!distance) return
    walk = { id: ++serial, from: { ...bounds, ...dimensions(area) }, distance }
    return { id: serial, distance }
  })
  listen('pet:step', input => {
    if (!walk || !isRecord(input) || walk.id !== input.id || capturing || panel || !win.isVisible()) return
    const progress = input.progress
    if (typeof progress !== 'number' || !(progress >= 0 && progress <= 1)) { walk = undefined; return }
    if (view().activity !== 'IDLE') { walk = undefined; return }
    // setPosition can round the window size up on every move at 125% DPI.
    const x = roundCoordinate(walk.from.x + walk.distance * progress)
    if (cachedBounds.x !== x) { win.setBounds({ ...walk.from, x }); refreshBounds() }
    if (progress === 1) { walk = undefined; send('pet:mirror', leftSide()) }
  })
  listen('pet:open-settings', () => openSettings())
  listen('pet:notice-ack', input => {
    if (isRecord(input) && typeof input.id === 'string' && typeof input.shown === 'boolean') {
      reminders?.acknowledge(input.id, input.shown)
    }
  })
  listen('panel:height', value => {
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) return
    const h = Math.min(690, Math.max(200, value))
    if (panelHeight !== h) { panelHeight = h; placePanel() }
  })
  ipcMain.handle('panel:command', (event, input) => {
    if (!trustedPanel(event)) throw new Error('Invalid renderer')
    return reminders?.command(input)
  })
  ipcMain.handle('panel:initialize', event => {
    if (!trustedPanel(event)) throw new Error('Invalid renderer')
    return { appearance: settings.appearance, routine: settings.routine, fullscreen: controls?.status,
      tab, timers: reminders?.snapshot(), updates: updates?.view(), profile: profile.view() }
  })
  ipcMain.handle('panel:profile', (event,input) => {
    if (!trustedPanel(event)) throw new Error('Invalid renderer')
    return profile.edit(input)
  })
  listen('panel:update', action => updates?.command(action))
  listen('panel:routine', value => controls?.configure(value))
  listen('panel:terminal',()=>{ panel?.close(); openTerminal() })
  listen('panel:close', () => panel?.close())
  listen('panel:refresh', refreshQuota)
  listen('panel:appearance', (value) => {
    const next = parseAppearance(value)
    if (!next) return
    const resized = settings.appearance.size !== next.size || settings.appearance.walkRadius !== next.walkRadius
    settings.appearance = next
    send('pet:appearance', next)
    if (resized) reflow()
    else save()
  })
  listen('panel:reset', () => {
    stopSnap()
    win.setBounds(fit())
    refreshBounds()
    remember()
    placePanel()
    send('pet:mirror', leftSide())
  })
  listen('pet:drag', (input) => {
    if (!win.isVisible() || environment?.passthrough || !isRecord(input)) return
    const { phase } = input
    if (phase === 'start' && !ignored && !capturing) {
      const anchor = parsePoint(input.anchor)
      if (!anchor || anchor.x < 0 || anchor.y < 0 ||
          anchor.x >= cachedBounds.width || anchor.y >= cachedBounds.height) return
      stopSnap()
      walk = undefined
      offset = anchor
      capturing = true
      ignore()
    } else if (phase === 'stroke' && offset && !moved) {
      // Drop the drag anchor without briefly enabling mouse passthrough.
      offset = undefined
    } else if (phase === 'move' && offset) {
      const cursor = screen.getCursorScreenPoint()
      moved = true
      win.setBounds({ ...dimensions(screen.getDisplayNearestPoint(cursor).workArea),
        x: cursor.x - offset.x, y: cursor.y - offset.y })
      refreshBounds()
    } else if ((phase === 'end' || phase === 'cancel') && capturing) finishDrag(phase === 'end')
  })
  function load() {
    ready = false
    hit = false
    ignore()
    void win.loadURL(page + (fallback ? '?canvas=1' : '')).catch(() => log('桌宠页面加载失败'))
  }
  listen('pet:fault', (kind) => {
    if (kind === 'assets') log('桌宠素材加载失败，请检查本机素材目录')
    if (kind === 'graphics' && !fallback) {
      log('WebGL 初始化或上下文异常，切换到 Canvas 2D')
      fallback = true
      if (capturing) finishDrag(false)
      load()
    }
  })
  const recoveries: number[] = []
  win.webContents.on('render-process-gone', (_event, details) => {
    log('渲染进程退出（' + details.reason + '）')
    if (capturing) finishDrag(false)
    const now = Date.now()
    while (recoveries.length && recoveries[0] < now - 60000) recoveries.shift()
    if (recoveries.length >= 2) return
    recoveries.push(now)
    fallback = true
    load()
  })
  function cancelInput() {
    walk = undefined
    capturing = moved = false
    offset = undefined
    stopSnap()
    hit = false
    previousPointer = null
    send('pet:cancel-motion')
    send('pet:pointer', null)
    ignore()
  }
  function setEnvironment(next: EnvironmentView) {
    const prior = environment
    environment = next
    if (win.isDestroyed()) return
    send('pet:environment', next)
    if (next.hidden && !prior?.hidden || next.passthrough && !prior?.passthrough) cancelInput()
    if (next.passthrough !== prior?.passthrough) ignore()
    if (canShow && next.hidden !== prior?.hidden) {
      if (next.hidden) win.hide()
      else win.showInactive()
    }
  }
  win.on('hide', () => {
    panel?.close()
    if (!environment?.hidden) cancelInput()
  })
  win.once('ready-to-show', () => {
    canShow = true
    if (!environment?.hidden) win.showInactive()
  })
  win.on('close', () => panel?.close())
  win.once('closed', () => {
    unsubscribe()
    clearInterval(pointerTimer)
    stopSnap()
    screen.removeListener('display-removed', reflow)
    screen.removeListener('display-metrics-changed', reflow)
    for (const key of ['pet:initialize', 'pet:walk', 'panel:initialize', 'panel:command', 'panel:profile']) ipcMain.removeHandler(key)
    for (const [channel, listener] of listeners) ipcMain.removeListener(channel, listener)
  })

  load()
  function attachReminders(service: NonNullable<typeof reminders>) { reminders = service }
  function attachUpdates(service: UpdateControls) { updates = service }
  return { win, send, openSettings, panelSend, attachReminders, attachUpdates, setEnvironment,
    get environment() { return environment },
    attachEnvironment(value: Environment) { controls = value },
  }
}
