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
const packagedResources = process.platform === 'darwin'
  ? join(root, 'dist', process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'Codex Closure Pet.app', 'Contents', 'Resources')
  : join(root, 'dist', 'win-unpacked', 'resources')
const appRoot = packagedArchive ? join(packagedResources, 'app.asar') : root
app.setAppPath(appRoot)
let selections = 0
let invalidSelections = 0
if (firstRun) {
  app.setPath('userData', scratch)
  Object.defineProperty(app, 'isPackaged', { value: true })
  Object.defineProperty(process, 'resourcesPath', { value: packagedArchive ? dirname(appRoot) : join(root, 'packaging') })
  app.setLoginItemSettings = () => {}
  dialog.showOpenDialog = async () => {
    assert.ok(!packagedArchive, 'packaged assets should render without an import prompt')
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
process.once('uncaughtException', (error) => {
  console.error(error)
  app.exit(1)
})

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
  // The automated probe may run behind the user's active window.
  win.webContents.setBackgroundThrottling(false)
  const js = (code) => win.webContents.executeJavaScript(code)
  const inspect = () => js(`(() => {
    const pet = window.__closurePet
    return pet && { phase: pet.phase, animation: pet.animation, frames: pet.frames, activity: pet.activity, feedback: pet.feedback,
      mode: pet.mode, animations: [...pet.animations], trackTime: pet.trackTime, segment: pet.segment }
  })()`)
  const idle = await until(async () => {
    const data = await inspect().catch(() => null)
    return data?.phase === 'running' && data.frames > 2 && data
  }, 'original Spine skeleton, atlas and texture rendered')
  if (process.argv.includes('--canvas')) assert.equal(idle.mode, 'canvas')
  assert.equal(idle.animation, 'Idle')
  assert.equal(idle.animations.length, 9)
  if (packagedArchive) {
    assert.equal(selections, 0)
    await assert.rejects(readdir(join(scratch, 'assets')), { code: 'ENOENT' })
    console.log('Packaged first launch rendered the bundled assets without prompting or copying them')
  } else if (firstRun) {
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
  const signal = async (kind, tool, session = 'mock-session', turn = 'turn', sentAt = Date.now()) => {
    const result = await fetch('http://127.0.0.1:' + port + '/event', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, session, turn, tool, sentAt }),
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
    await until(async () => (await inspect()).animation === 'Idle', 'Codex completion returns to Idle')
    const previousHome = process.env.CODEX_HOME
    process.env.CODEX_HOME = fixture.codexHome
    try {
      const thread = await triggerNotify(fixture, false)
      assert.ok(thread)
      const { withAppServer, findCodexExecutable } = await import('../build/codex/app-server.js')
      const code = await findCodexExecutable()
      const response = await withAppServer(code, scratch, (call) => call('thread/turns/list', {
        threadId: thread, itemsView: 'notLoaded', limit: 1,
      }))
      assert.equal(response.data[0].status, 'completed')
      const stoppedAt = Date.now()
      await signal('stop', undefined, thread, response.data[0].id, stoppedAt)
      await signal('model-start', undefined, thread, response.data[0].id, stoppedAt - 100)
      await until(async () => (await inspect()).animation === 'Happy', 'read actual turn outcome after a Stop hook')
      await until(async () => (await inspect()).animation === 'Idle', 'verified outcome returns to Idle')
      console.log('A simulated Stop hook resolved a real saved Codex turn via the official read API')
      await confirmPluginDiscovery(fixture)
    } finally {
      if (previousHome === undefined) delete process.env.CODEX_HOME
      else process.env.CODEX_HOME = previousHome
    }
  }
  assert.ok(clickAt, 'found opaque character position')
  win.show()
  if (process.argv.includes('--drag')) {
    const from = win.getBounds()
    const initialPointer = { x: from.x + clickAt.x, y: from.y + clickAt.y }
    let cursor = initialPointer
    const getCursor = screen.getCursorScreenPoint
    screen.getCursorScreenPoint = () => cursor
    const actions = []
    const record = (_, action) => actions.push(action.phase)
    ipcMain.on('pet:drag', record)
    try {
      await js(`document.body.setPointerCapture = () => {};
        window.dispatchEvent(new PointerEvent('pointerdown', {
          pointerId: 7, button: 0, buttons: 1, clientX: ${clickAt.x}, clientY: ${clickAt.y}
        }));`)
      await until(() => actions.includes('start'), 'pointer down reaches main')
      const pressedTime = (await inspect()).trackTime
      await pause(170)
      assert.notEqual((await inspect()).trackTime, pressedTime, 'a stationary left-button hold keeps animating')
      await js(`window.dispatchEvent(new PointerEvent('pointercancel', {pointerId: 7}));
        delete document.body.setPointerCapture;`)
      await until(() => actions.includes('cancel'), 'renderer releases the pointer')

      // Drive the native window with the trusted preload and a known DIP cursor.
      // This keeps actual desktop focus/capture outside the deterministic geometry test.
      await js(`window.closurePet.hit(true); window.closurePet.drag('start', ${JSON.stringify(clickAt)});`)
      await until(() => actions.filter((action) => action === 'start').length === 2, 'native drag begins')
      const delta = { x: -65, y: -45 }
      cursor = { x: cursor.x + delta.x, y: cursor.y + delta.y }
      await js("window.closurePet.drag('move')")
      await until(() => {
        const bounds = win.getBounds()
        return bounds.x === from.x + delta.x && bounds.y === from.y + delta.y
      }, 'desktop window follows the pointer at the drag anchor')

      const held = await inspect()
      await pause(350)
      assert.notEqual((await inspect()).trackTime, held.trackTime, 'keep playing the pose during a drag')
      assert.equal(win.getBounds().x, from.x + delta.x, 'do not snap while the left button remains down')
      const positions = [win.getPosition()]
      const recordPosition = () => positions.push(win.getPosition())
      win.on('move', recordPosition)
      try {
        await js("window.closurePet.drag('end')")
        await until(() => win.getBounds().x === from.x && win.getBounds().y === from.y, 'snap begins only after release')
      } finally { win.off('move', recordPosition) }
      assert.ok(positions.every(([x, y], index) => x <= from.x && y <= from.y &&
        (!index || (x >= positions[index - 1][0] && y >= positions[index - 1][1]))),
      'snap approaches the edge monotonically without rebound')
      console.log('Drag anchor, live animation and monotonic release snap passed')

      if (process.platform === 'win32') {
        const getDisplay = screen.getDisplayNearestPoint
        const display = getDisplay(from)
        // A shorter work area makes the snap clamp to y = 0, passing through (-0.5, 0).
        screen.getDisplayNearestPoint = () => ({ ...display, workArea: { ...display.workArea, y: 0, height: 700 } })
        try {
          await js(`window.closurePet.hit(true); window.closurePet.drag('start', ${JSON.stringify(clickAt)});`)
          await until(() => actions.filter((action) => action === 'start').length === 3, 'drag near the top of the screen begins')
          cursor = { x: initialPointer.x, y: clickAt.y - 1 }
          await js("window.closurePet.drag('move')")
          await until(() => win.getBounds().y === -1, 'window moves just above the screen origin')
          await js("window.closurePet.drag('end')")
          await until(() => win.getBounds().y === 0, 'snap reaches the screen origin')
          await until(async () => {
            const settings = JSON.parse(await readFile(join(scratch, 'settings.json'), 'utf8').catch((error) => {
              if (error.code !== 'ENOENT') throw error
              return '{}'
            }))
            return settings.position?.y === 0
          }, 'snap at the screen origin is persisted')
          console.log('Windows snap across negative zero passed')
        } finally {
          screen.getDisplayNearestPoint = getDisplay
          win.setBounds(from)
        }
      }
    } catch (error) {
      console.error({ from, clickAt, cursor, bounds: win.getBounds(), actions, pose: await inspect() })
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
