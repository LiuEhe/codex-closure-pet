import { BrowserWindow, ipcMain, screen } from 'electron'
import type { IpcMainEvent, IpcMainInvokeEvent, NativeImage, Rectangle } from 'electron'
import { fileURLToPath } from 'node:url'
import { isRecord, parseAppearance, parsePoint, roundCoordinate } from './settings.js'
import type { Point, Settings } from './settings.js'
import type { PetView } from '../pet/types.js'
import { page } from './resources.js'

export function createPetWindow(settings: Settings, save: () => void, view: () => PetView,
    log: (message: string) => void, forceCanvas: boolean, icon: NativeImage) {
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

  function ignore() {
    const value = !capturing && !hit
    if (value === ignored) return
    win.setIgnoreMouseEvents(value, { forward: true })
    ignored = value
  }

  function remember() {
    const { x, y } = win.getBounds()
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
      win.setPosition(roundCoordinate(from.x + (goal.x - from.x) * progress),
        roundCoordinate(from.y + (goal.y - from.y) * progress))
      if (fraction < 1) return
      stopSnap()
      settle()
    }, 16)
  }

  function refreshBounds() { cachedBounds = win.getBounds() }
  win.on('move', refreshBounds)
  win.on('resize', refreshBounds)
  function samplePointer() {
    if (!ready || !win.isVisible()) return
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
    if (offset) finishDrag(false)
    const current = win.getBounds()
    // Keep the sprite at the bottom center of its window as the size changes.
    const size = dimensions(screen.getDisplayMatching(current).workArea)
    win.setBounds(fit({ x: roundCoordinate(current.x + (current.width - size.width) / 2),
      y: current.y + current.height - size.height }))
    refreshBounds()
    remember()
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
  function listen(channel: string, handler: (input: unknown) => void) {
    const callback = (event: IpcMainEvent, input: unknown) => { if (trusted(event)) handler(input) }
    listeners.push([channel, callback])
    ipcMain.on(channel, callback)
  }

  ipcMain.handle('pet:initialize', (event) => {
    if (!trusted(event)) throw new Error('Invalid renderer')
    ready = true
    previousPointer = null
    return { appearance: settings.appearance, left: leftSide(), view: view() }
  })
  listen('pet:hit', (value) => {
    if (typeof value !== 'boolean' || !win.isVisible()) return
    hit = value
    ignore()
  })
  listen('pet:appearance', (value) => {
    const next = parseAppearance(value)
    if (!next) return
    const resized = settings.appearance.size !== next.size
    settings.appearance = next
    if (resized) reflow()
    else save()
  })
  listen('pet:reset', () => {
    stopSnap()
    win.setBounds(fit())
    refreshBounds()
    remember()
    send('pet:mirror', leftSide())
  })
  listen('pet:drag', (input) => {
    if (!win.isVisible() || !isRecord(input)) return
    const { phase } = input
    if (phase === 'start' && !ignored && !offset) {
      const anchor = parsePoint(input.anchor)
      if (!anchor || anchor.x < 0 || anchor.y < 0 ||
          anchor.x >= cachedBounds.width || anchor.y >= cachedBounds.height) return
      stopSnap()
      offset = anchor
      capturing = true
      ignore()
    } else if (phase === 'move' && offset) {
      const cursor = screen.getCursorScreenPoint()
      moved = true
      win.setPosition(cursor.x - offset.x, cursor.y - offset.y)
      refreshBounds()
    } else if ((phase === 'end' || phase === 'cancel') && offset) finishDrag(phase === 'end')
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
      if (offset) finishDrag(false)
      load()
    }
  })
  const recoveries: number[] = []
  win.webContents.on('render-process-gone', (_event, details) => {
    log('渲染进程退出（' + details.reason + '）')
    if (offset) finishDrag(false)
    const now = Date.now()
    while (recoveries.length && recoveries[0] < now - 60000) recoveries.shift()
    if (recoveries.length >= 2) return
    recoveries.push(now)
    fallback = true
    load()
  })
  win.on('hide', () => {
    if (offset) finishDrag(false)
    stopSnap()
    hit = false
    previousPointer = null
    send('pet:pointer', null)
    ignore()
    remember()
  })
  win.once('ready-to-show', () => win.showInactive())
  win.on('close', remember)
  win.once('closed', () => {
    clearInterval(pointerTimer)
    stopSnap()
    screen.removeListener('display-removed', reflow)
    screen.removeListener('display-metrics-changed', reflow)
    ipcMain.removeHandler('pet:initialize')
    for (const [channel, listener] of listeners) ipcMain.removeListener(channel, listener)
  })

  load()
  return { win, send }
}
