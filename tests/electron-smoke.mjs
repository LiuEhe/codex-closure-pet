import { app, BrowserWindow, dialog, ipcMain, screen } from 'electron'
import assert from 'node:assert/strict'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const root = resolve(import.meta.dirname, '..')
const scratch = process.env.CLOSURE_PET_TEST_DATA
if (!scratch) throw new Error('Run this harness via npm run test:electron')
app.setName('Codex Closure Pet')
const firstRun = process.argv.includes('--first-run')
const packagedArchive = process.argv.includes('--asar')
if (packagedArchive && !firstRun) throw new Error('--asar requires --first-run')
const appRoot = packagedArchive ? join(root, 'dist', 'win-unpacked', 'resources', 'app.asar') : root
app.setAppPath(appRoot)
let selections = 0
let invalidSelections = 0
if (firstRun) {
  app.setPath('userData', scratch)
  Object.defineProperty(app, 'isPackaged', { value: true })
  Object.defineProperty(process, 'resourcesPath', { value: packagedArchive ? dirname(appRoot) : join(root, 'packaging') })
  app.setLoginItemSettings = () => {}
  dialog.showOpenDialog = async () => {
    assert.equal(BrowserWindow.getAllWindows().length, 0, 'prepare materials before creating the renderer')
    selections++
    return { canceled: false, filePaths: [selections === 1 ? scratch : root] }
  }
  dialog.showMessageBox = async (options) => {
    assert.equal(options.type, 'error')
    invalidSelections++
    return { response: 0, checkboxChecked: false }
  }
}
await import(pathToFileURL(join(appRoot, 'build', 'main', 'index.js')).href)

async function until(check, description, ms = 8000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const result = await check()
    if (result) return result
    await pause(50)
  }
  throw new Error('Timed out: ' + description)
}

async function smoke() {
  const win = await until(() => BrowserWindow.getAllWindows()[0], 'window')
  const js = (code) => win.webContents.executeJavaScript(code)
  const inspect = () => js(`(() => {
    const pet = window.__closurePet
    return pet && { phase: pet.phase, animation: pet.animation, frames: pet.frames,
      mode: pet.mode, animations: [...pet.animations], trackTime: pet.trackTime, segment: pet.segment }
  })()`)
  const idle = await until(async () => {
    const data = await inspect().catch(() => null)
    return data?.phase === 'running' && data.frames > 2 && data
  }, 'original Spine skeleton, atlas and texture rendered')
  if (process.argv.includes('--canvas')) assert.equal(idle.mode, 'canvas')
  assert.equal(idle.animation, 'Idle')
  assert.equal(idle.animations.length, 9)
  if (firstRun) {
    assert.equal(selections, 2)
    assert.equal(invalidSelections, 1)
    const assets = await readdir(join(scratch, 'assets'), { recursive: true, withFileTypes: true })
    assert.equal(assets.filter((entry) => entry.isFile()).length, 11)
    assert.deepEqual(await readFile(join(scratch, 'assets', 'spine', 'ac_s_closur_spine.atlas')),
      await readFile(join(root, 'assets', 'spine', 'ac_s_closur_spine.atlas')))
    console.log('Packaged first launch rejected the wrong folder, imported the local assets, and started rendering')
  }
  assert.ok((await inspect()).frames >= idle.frames)
  assert.equal(await js("typeof process + '/' + typeof require"), 'undefined/undefined')
  const isolation = win.webContents.getLastWebPreferences()
  assert.equal(isolation.contextIsolation, true)
  assert.equal(isolation.sandbox, true)
  assert.equal(isolation.nodeIntegration, false)
  const { alpha, clickAt } = await js(`(() => {
    const canvas = document.querySelector('canvas')
    const gl = canvas.getContext('webgl')
    const pixels = gl ? new Uint8Array(canvas.width * canvas.height * 4)
      : canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
    if (gl) gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    let painted = 0
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 24) painted++
    const rect = canvas.getBoundingClientRect()
    const cx = Math.floor(canvas.width / 2)
    let clickAt
    for (let delta = 0; delta < canvas.height / 3; delta++) {
      const y = Math.floor(canvas.height / 2) + delta
      if (pixels[(y * canvas.width + cx) * 4 + 3] < 220) continue
      const topY = gl ? canvas.height - y - 1 : y
      clickAt = { x: Math.round(rect.left + cx * rect.width / canvas.width),
        y: Math.round(rect.top + topY * rect.height / canvas.height) }
      break
    }
    return { alpha: painted / (pixels.length / 4), clickAt }
  })()`)
  assert.ok(alpha > 0.02 && alpha < 0.95, 'character pixels and transparent area are present')
  const { port, token } = await until(async () => {
    try { return JSON.parse(await readFile(join(scratch, 'bridge.json'), 'utf8')) }
    catch { return null }
  }, 'local bridge')
  const signal = async (kind, tool, session = 'mock-session') => {
    const result = await fetch('http://127.0.0.1:' + port + '/event', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, session, turn: 'turn', tool, sentAt: Date.now() }),
    })
    assert.equal(result.status, 204)
  }
  await signal('start')
  await until(async () => (await inspect()).animation === 'Special_B', 'thinking animation')
  await pause(400)
  const work = await inspect()
  for (let i = 0; i < 20; i++) await signal('tool-start', 'tool-1')
  await pause(100)
  const stillWorking = await inspect()
  assert.equal(stillWorking.animation, 'Special_B')
  assert.ok(stillWorking.trackTime > work.trackTime, 'rapid events do not restart Special_B')
  await signal('completed')
  await until(async () => (await inspect()).animation === 'Happy', 'completion feedback')
  await until(async () => (await inspect()).animation === 'Idle', 'return to idle')
  if (process.argv.includes('--codex')) {
    const { cliFixture, triggerNotify, confirmPluginDiscovery } = await import('./codex-cli.mjs')
    const fixture = await cliFixture(scratch, join(scratch, 'bridge.json'))
    await triggerNotify(fixture)
    await until(async () => (await inspect()).animation === 'Happy', 'actual Codex CLI notify animation')
    console.log('Actual Codex CLI notify -> local bridge -> Happy passed (local mock model)')
    await confirmPluginDiscovery(fixture)
    await until(async () => (await inspect()).animation === 'Idle', 'Codex completion returns to Idle')
  }
  assert.ok(clickAt, 'found opaque character position')
  win.show()
  if (process.argv.includes('--drag')) {
    const from = win.getBounds()
    const initialPointer = { x: from.x + clickAt.x, y: from.y + clickAt.y }
    let cursor = initialPointer
    const getCursor = screen.getCursorScreenPoint
    screen.getCursorScreenPoint = () => cursor
    const mouse = (type, point) => win.webContents.sendInputEvent({
      type, button: 'left', clickCount: 1, ...point,
      modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [],
    })
    const actions = []
    const record = (_, action) => actions.push(action)
    ipcMain.on('pet:drag', record)
    await js(`window.dragEvents = [];
      for (const type of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture'])
        window.addEventListener(type, e => window.dragEvents.push([type,e.clientX,e.clientY,e.screenX,e.screenY,e.buttons,e.pointerId]), true);`)
    try {
      await pause(150)
      mouse('mouseDown', clickAt)
      await pause(150)
      const delta = { x: -65, y: -45 }
      cursor = { x: cursor.x + delta.x, y: cursor.y + delta.y }
      // Electron's sendInputEvent leaves screenX/Y at zero. Supply those coordinates
      // for the move while retaining the real pointer-down capture and IPC.
      await js(`window.dispatchEvent(new PointerEvent('pointermove', {
        pointerId: window.dragEvents[0][6], screenX: ${delta.x}, screenY: ${delta.y}, buttons: 1
      }))`)
      await until(() => {
        const bounds = win.getBounds()
        return bounds.x === from.x + delta.x && bounds.y === from.y + delta.y
      }, 'desktop window follows the pointer at the drag anchor')
      const held = await inspect()
      const heldPixels = await js("document.querySelector('canvas').toDataURL()")
      await pause(420)
      assert.equal((await inspect()).trackTime, held.trackTime, 'hold the rendered pose while dragging')
      assert.equal(await js("document.querySelector('canvas').toDataURL()"), heldPixels,
        'the character frame stays fixed inside the moving window')
      await signal('completed', undefined, 'during-drag')
      await pause(230)
      assert.equal((await inspect()).animation, held.animation, 'hold feedback until release')
      mouse('mouseUp', clickAt)
      await until(async () => (await inspect()).animation === 'Happy', 'resume queued feedback after release')
      await until(async () => (await inspect()).animation === 'Idle', 'idle after drag feedback')
      await until(() => win.getBounds().x === from.x && win.getBounds().y === from.y, 'snap begins only after release')
      console.log('Windows drag anchor, held pose, queued feedback and release snap passed')
    } catch (error) {
      console.error({ from, clickAt, cursor, bounds: win.getBounds(), actions, events: await js('window.dragEvents') })
      throw error
    } finally {
      ipcMain.removeListener('pet:drag', record)
      screen.getCursorScreenPoint = getCursor
    }
  }
  win.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...clickAt })
  win.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...clickAt })
  await until(async () => {
    const clicked = await inspect()
    return clicked.animation === 'Interact' && (clicked.segment === 0 || clicked.segment === 1)
  }, 'original split interaction')
  assert.ok(await js("document.getElementById('closure-pet-bubble')?.textContent.includes('等候博士')"))
  await signal('completed', undefined, 'parallel-outcome')
  await signal('start', undefined, 'parallel-work')
  await until(async () => (await inspect()).animation !== 'Interact', 'interaction finishes')
  await pause(180)
  assert.equal((await inspect()).animation, 'Special_B', 'a deferred celebration cannot cover another active turn')
  win.hide()
  win.showInactive()
  const resumed = (await inspect()).frames
  await until(async () => (await inspect()).frames > resumed, 'resuming rendering after hide and show')
  await writeFile(join(scratch, 'processes.json'), JSON.stringify(app.getAppMetrics().map((entry) => entry.pid)))
  console.log('Electron smoke passed (' + idle.mode + ', alpha ' + alpha.toFixed(3) + ')')
  win.close()
}

void smoke().catch(async (error) => {
  console.error(error)
  console.error(await readFile(join(scratch, 'pet.log'), 'utf8').catch(() => ''))
  app.exit(1)
})
