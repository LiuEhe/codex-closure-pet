import { app, BrowserWindow, dialog, ipcMain, powerMonitor, screen, Tray } from 'electron'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

import { lines, greeting } from '../build/pet/dialogue.js'

const root = resolve(import.meta.dirname, '..')
const scratch = process.env.CLOSURE_PET_TEST_DATA
if (!scratch) throw new Error('Run this harness via npm run test:electron')
app.setName('Codex Closure Pet')
const firstRun = process.argv.includes('--first-run')
const packagedArchive = process.argv.includes('--asar')
if (packagedArchive && !firstRun) throw new Error('--asar requires --first-run')
const packagedResources = process.platform === 'darwin'
  ? join(root, 'dist', 'mac-arm64', 'Codex Closure Pet.app', 'Contents', 'Resources')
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
let trayMenu
const checkUpdates = process.argv.includes('--updates')
let runUpdates
if (checkUpdates) {
  const { prepareUpdates } = await import('./updates-smoke.mjs')
  runUpdates = await prepareUpdates(appRoot)
}
const checkTerminal = process.argv.includes('--terminal')
const checkEnvironment = process.argv.includes('--environment')
powerMonitor.getSystemIdleTime = () => 0
powerMonitor.getSystemIdleState = () => 'active'
if (['--baseline','--upgrade','--companion'].some(flag=>process.argv.includes(flag))) {
  // Legacy timing scenarios exercise the configured intervals without night multipliers.
  const {defaultRoutine} = await import('../build/main/routine.js')
  await writeFile(join(scratch,'settings.json'),JSON.stringify({routine:{...defaultRoutine,enabled:false}}))
}
if (process.argv.includes('--timers') || checkUpdates || checkTerminal || checkEnvironment) {
  const setMenu = Tray.prototype.setContextMenu
  Tray.prototype.setContextMenu = function (menu) {
    trayMenu = menu
    return setMenu.call(this, menu)
  }
}
if (checkTerminal) {
  const { seed } = await import('./terminal-smoke.mjs')
  seed(scratch)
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
  win.webContents.on('console-message', detail => { if (detail.level === 'error') console.error(detail.message) })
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
    const version = async dir => JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')).version
    assert.equal(await version(appRoot), await version(root), 'packaged version must match package.json')
    const trust = JSON.parse(await readFile(join(appRoot,'build/update-keys.json'),'utf8'))
    const {publicKeys} = await import('../scripts/update-signing.mjs')
    assert.deepEqual(trust,publicKeys())
    const helper = process.platform === 'darwin' ? 'PetUpdate' : 'Update.exe'
    assert.ok((await readFile(join(packagedResources, helper))).length > 1024)
    if (process.platform === 'darwin') {
      assert.ok((await readFile(join(packagedResources,'../Frameworks/Sparkle.framework/Sparkle'))).length > 1024)
      assert.ok((await readFile(join(packagedResources,'Sparkle-LICENSE.txt'))).length)
    }
    for (const file of [
      'assets.sha256', 'NOTICE.md', 'LICENSE',
      'codex-plugin/.codex-plugin/plugin.json', 'codex-plugin/hooks/hooks.json',
      'codex-plugin/hooks/send.cjs', 'scripts/marketplace.json',
    ]) {
      const base = file.includes('/') ? packagedResources : appRoot
      assert.deepEqual(await readFile(join(base, file)), await readFile(join(root, file)), file)
    }
    for (const file of ['build/pet/animation/pose.js','build/pet/animation/walk.js','build/pet/interaction/pointer.js',
      'build/pet/animation/sleep.js','build/main/environment.js','build/main/fullscreen.js','build/main/routine.js',
      'build/main/settings.js','build/main/window.js','build/main/index.js',
      'build/pet/animation/gaze.js','build/pet/animation/touch.js','build/pet/effects/particles.js',
      'build/companion/profile.js','build/storage/store.js','build/preload/index.cjs','build/preload/panel.cjs',
      'build/pet/dialogue-catalog.js','build/main/terminal-window.js','build/preload/terminal.cjs',
      'build/companion/shop.js','build/companion/wallet.js','build/companion/inventory.js','build/storage/pair.js',
      'build/pet/effects/art.js','src/renderer/terminal/shop.js',
      'src/renderer/terminal/work.js','src/renderer/terminal/pin.js','src/renderer/terminal/pin.html',
      'build/preload/pin.cjs','build/productivity/todos.js','build/productivity/notes.js',
      'build/productivity/breaks.js','build/productivity/service.js','build/productivity/statistics.js','build/productivity/reports.js',
      'build/companion/achievements.js','build/companion/progress.js','build/companion/trust.js','build/companion/rewards.js',
      'src/renderer/terminal/index.html','src/renderer/terminal/app.js','src/renderer/terminal/styles.css','icon.png',
      'build/codex/app-server.js','build/codex/integration.js',
      'build/pet/dialogue.js','build/main/task-book.js','assets/pet.js','src/renderer/panel.js',
      'src/renderer/panel.html','src/renderer/timers.js','build/main/reminders.js','build/reminders/service.js',
      'build/reminders/pomodoro.js','build/reminders/schedule.js','build/updates/service.js','build/updates/mac.js','build/updates/windows.js']) {
      assert.deepEqual(await readFile(join(appRoot,file)),await readFile(join(root,file)),file)
    }
    console.log('Packaged version, plugin, notices, dialogue and settings panel verified. Bundled assets rendered without an import prompt.')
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
  const click = () => {
    win.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...clickAt })
    win.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...clickAt })
  }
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
  if (checkEnvironment) {
    const { environmentSmoke } = await import('./environment-smoke.mjs')
    await environmentSmoke({win,js,until,signal,root,scratch,click,menu:()=>trayMenu,mode:idle.mode})
    await writeFile(join(scratch, 'processes.json'), JSON.stringify(app.getAppMetrics().map(entry => entry.pid)))
    win.close()
    return
  }
  if (process.argv.includes('--baseline') || process.argv.includes('--touch')) {
    const run = process.argv.includes('--touch') ? (await import('./touch-smoke.mjs')).touchSmoke :
      (await import('./baseline.mjs')).baseline
    await run({ win, js, signal, until, inspect, root, scratch })
    await writeFile(join(scratch, 'processes.json'), JSON.stringify(app.getAppMetrics().map(entry => entry.pid)))
    win.close()
    return
  }
  if (checkTerminal) {
    const { terminalSmoke } = await import('./terminal-smoke.mjs')
    await terminalSmoke({win,js,until,root,click,signal,menu:()=>trayMenu})
    await writeFile(join(scratch,'processes.json'), JSON.stringify(app.getAppMetrics().map(entry => entry.pid)))
    win.close()
    return
  }
  if (runUpdates) {
    await runUpdates({win, until, root, scratch, menu: () => trayMenu})
    await writeFile(join(scratch,'processes.json'), JSON.stringify(app.getAppMetrics().map(entry => entry.pid)))
    win.close()
    return
  }
  if (process.argv.includes('--timers')) {
    const { testReminders } = await import('./reminders-smoke.mjs')
    await testReminders({win, js, root, until, signal, menu: () => trayMenu})
    await writeFile(join(scratch, 'processes.json'), JSON.stringify(app.getAppMetrics().map(entry => entry.pid)))
    win.close()
    return
  }
  if (process.argv.includes('--companion')) {
    const cursor = screen.getCursorScreenPoint
    screen.getCursorScreenPoint = () => ({ x:-20000, y:-20000 })
    try {
      win.webContents.send('pet:pointer',null)
      const quiet = () => js('!document.getElementById("closure-pet-bubble") || document.getElementById("closure-pet-bubble").style.opacity==="0"')
      const jump = async () => {
        const frames = (await inspect()).frames
        await js('window.testElapsed+=31*60000')
        await until(async () => (await inspect()).frames >= frames+3, 'frames after clock jump')
      }
      await js(`window.testElapsed=0
        const monotonic=performance.now.bind(performance)
        performance.now=()=>monotonic()+window.testElapsed
        const RealDate=Date
        window.Date=class extends RealDate {
          constructor(...args){super(...(args.length?args:[2026,11,10,10]))}
        }
        true`)
      win.webContents.send('pet:timer',{phase:'focus',running:true,preferences:{badge:false}})
      await jump()
      assert.ok(await quiet(), 'focus suppresses idle chatter')
      win.webContents.send('pet:timer',{phase:'idle',running:false,preferences:{badge:false}})
      await pause(200)
      assert.ok(await quiet(), 'no backlog after focus')
      win.webContents.send('pet:appearance',{bubble:false,sound:false})
      await jump()
      assert.ok(await quiet(), 'disabled bubbles')
      win.webContents.send('pet:appearance',{bubble:true})
      await signal('start',undefined,'busy')
      await until(async () => (await inspect()).activity==='THINKING','work starts')
      await jump()
      assert.ok(await quiet(), 'busy tasks suppress chatter')
      await signal('session-end',undefined,'busy')
      await until(async () => (await inspect()).activity==='IDLE','work ended')
      await pause(200)
      assert.ok(await quiet(), 'no backlog after work')
      const bubble = async () => (await js('document.getElementById("closure-pet-bubble")?.textContent || ""')).replaceAll('\n','')
      win.webContents.send('pet:profile',{name:'测试员',birthday:'12-10',greeted:''})
      await jump()
      await until(async () => (await bubble()).includes('测试员，生日快乐'),'personal birthday greeting')
      await until(quiet,'birthday greeting ends')
      win.webContents.send('pet:profile',{name:'博士',birthday:'12-10',greeted:'2026-12-10'})
      await jump()
      await until(async () => lines.birthday.includes(await bubble()),'local birthday greeting')
      const {quotaNotices} = await import('../build/codex/quota.js')
      win.webContents.send('pet:alert',quotaNotices({updatedAt:Date.now(),windows:[{duration:300,remaining:0}]},{}))
      await until(async () => (await bubble()).includes('已用尽'),'empty quota replaces chatter',1000)
      console.log('Quiet focus, offline birthday, no backlog and quota priority passed')
    } finally { screen.getCursorScreenPoint = cursor }
    await writeFile(join(scratch,'processes.json'), JSON.stringify(app.getAppMetrics().map(entry => entry.pid)))
    win.close()
    return
  }
  if (process.argv.includes('--upgrade')) {
    const cursor = screen.getCursorScreenPoint
    const random = Math.random
    const capture = async (window, name) => {
      if (!process.argv.includes('--capture')) return
      const image = await window.webContents.capturePage()
      await writeFile(join(root, 'build', name + '.png'), image.toPNG())
    }
    try {
      screen.getCursorScreenPoint = () => ({ x: -20000, y: -20000 })
      const home = win.getBounds()
      await js('window.realNow=Date.now; window.fast=0; Date.now=()=>realNow()+fast; window.rand=Math.random; Math.random=()=>0.9; true')
      await js('window.closurePet.openSettings()')
      const findPanel = () => BrowserWindow.getAllWindows().find(w => w !== win && w.isVisible())
      let panel = await until(findPanel, 'settings panel')
      const settings = code => panel.webContents.executeJavaScript(code)
      await until(async () => await settings('document.querySelector("#status").textContent !== "查询中…"'), 'quota error or data', 16000)
      assert.deepEqual(win.getBounds(), home)
      panel.webContents.send('panel:quota', { loading: false, quota: { updatedAt: Date.now(), credits:'125.50',resetCards:3,
        windows: [{ duration:300, remaining:80, resetsAt:1893432600 },{ duration:10080, remaining:10, resetsAt:1893782400 }] } })
      await pause(400)
      await capture(panel, 'panel-preview')
      assert.deepEqual(await settings('Array.from(document.querySelectorAll("[role=tab]"), t => t.textContent)'),
        ['桌宠','提醒','番茄钟','更新'])
      assert.deepEqual(await settings('Array.from(document.querySelectorAll("[role=tabpanel]"), p => p.id)'),
        ['pet','reminders','timer','updates'])
      assert.equal(await settings('"onTasks" in window.settingsPanel'), false)
      assert.equal(await settings('initialPanel.then(value => "tasks" in value)'), false)
      for (const [key, target] of [['ArrowLeft','updates'], ['ArrowLeft','timer'], ['ArrowLeft','reminders'],
        ['ArrowRight','timer'], ['ArrowRight','updates'], ['ArrowRight','pet']]) {
        await settings(`document.querySelector('[role=tab][aria-selected=true]').dispatchEvent(new KeyboardEvent('keydown',{key:'${key}'}))`)
        assert.equal(await settings('document.activeElement.getAttribute("aria-controls")'), target)
        assert.deepEqual(await settings('Array.from(document.querySelectorAll("[role=tabpanel]:not([hidden])"), p => p.id)'), [target])
      }
      await pause(300)
      assert.equal(await settings('document.querySelector("#cards").textContent'), '3 张')
      assert.equal(await settings('document.querySelector("#week output").textContent'), '10%')
      const metrics = await settings('const box = document.querySelector("main"); [box.clientHeight,box.scrollHeight,box.clientWidth,box.scrollWidth]')
      console.log('Panel viewport/content', metrics)
      assert.ok(metrics[0] >= metrics[1] && metrics[2] >= metrics[3])
      for (const size of [60, 200, 100]) {
        await settings('document.querySelector("#size").value=' + size + '; document.querySelector("#size").dispatchEvent(new Event("input"))')
        await until(() => js('document.querySelector("canvas").offsetWidth === ' + (3 * size)), 'resize ' + size)
        await pause(250)
        const bounds = panel.getBounds()
        const area = screen.getDisplayMatching(bounds).workArea
        assert.ok(bounds.x >= area.x && bounds.y >= area.y && bounds.x + bounds.width <= area.x + area.width + 1 &&
          bounds.y + bounds.height <= area.y + area.height + 1)
        if (size === 100) continue
        await settings('setTimeout(() => document.querySelector("#done").click(), 50); true')
        await until(() => panel.isDestroyed(), 'panel closes before walk')
        await pause(150)
        const before = win.getBounds()
        await js('fast += 200000')
        await until(() => js('window.__closurePet.walking'), 'walking at size ' + size)
        await until(() => Math.abs(win.getBounds().x - before.x) > 3, 'movement at size ' + size)
        await capture(win, 'walk-size-' + size)
        if (size === 60) {
          win.hide()
          await until(() => js('!window.__closurePet.walking'), 'hiding cancels walking')
          win.showInactive()
        }
        await js('window.closurePet.openSettings()')
        panel = await until(findPanel, 'settings reopen')
        await until(() => js('!window.__closurePet.walking'), 'settings cancel walking')
        await until(() => settings('document.querySelector("#size").value === "' + size + '"'), 'saved size')
      }
      await settings('document.querySelector("#reset").click()')
      await pause(350)
      await settings('setTimeout(() => document.querySelector("#done").click(), 50); true')
      await until(() => panel.isDestroyed(), 'panel closed')
      await pause(300)
      const start = win.getBounds()
      for (const [i, direction] of [[0,-1],[1,1]]) {
        Math.random = () => direction < 0 ? 0 : 0.99
        await js('fast += 200000')
        await until(() => js('window.__closurePet.walking'), 'walking')
        assert.equal(await js('window.__closurePet.flipped'), direction > 0)
        await pause(direction < 0 ? 150 : 450)
        await capture(win, 'walk-' + i + '-a')
        await pause(340)
        await capture(win, 'walk-' + i + '-b')
        await until(() => js('!window.__closurePet.walking'), 'landing')
        await pause(90)
        assert.ok(Math.abs(win.getBounds().x - start.x) <= 121)
        assert.ok(Math.abs(win.getBounds().width - start.width) <= 1 && Math.abs(win.getBounds().height - start.height) <= 1)
        assert.ok(Math.abs(win.getBounds().y - start.y) <= 1)
        if (!i) assert.ok(win.getBounds().x < start.x)
      }
      await js('Math.random=()=>0.1; fast += 200000')
      await until(async () => (await inspect()).animation === 'Interact', 'autonomous interaction')
      win.webContents.send('pet:pointer', clickAt)
      await until(async () => (await inspect()).animation === 'Idle', 'pointer cancels interaction')
      win.webContents.send('pet:pointer', null)
      await js('Math.random=()=>0.9; fast += 200000')
      await until(() => js('window.__closurePet.walking'), 'resume walking')
      await js('Math.random=rand; Date.now=realNow; true')
      await signal('talking', undefined, 'live')
      await until(async () => (await inspect()).animation === 'Talk', 'live talk')
      assert.equal(await js('window.__closurePet.walking'), false)
      await signal('tool-start','one','live')
      await until(async () => (await inspect()).animation === 'Special_B', 'tool interrupts Talk', 1000)
      const { quotaAlerts, quotaNotices } = await import('../build/codex/quota.js')
      const history = {}
      const quota = (hours, week = 100) => win.webContents.send('pet:alert', quotaAlerts({
        updatedAt: Date.now(), windows: [{duration:300,remaining:hours},{duration:10080,remaining:week}]
      }, history))
      const bubble = () => js('document.getElementById("closure-pet-bubble")?.textContent || ""')
      click()
      await until(async () => (await bubble()).includes('1项正在执行'), 'working click gives a summary')
      assert.equal((await inspect()).animation, 'Special_B')
      quota(6)
      await until(async () => (await bubble()).includes('6%'), 'show low quota during tool use', 1500)
      assert.equal((await inspect()).animation, 'Special_B')
      quota(0)
      await until(async () => (await bubble()).includes('已用尽'), 'replace visible warning immediately', 1000)
      await pause(300)
      await capture(win, 'quota-working')
      assert.equal((await inspect()).animation, 'Special_B')
      quota(100)
      await until(() => js('document.getElementById("closure-pet-bubble").style.opacity === "0"'), 'clear recovered quota')
      await signal('session-end',undefined,'live')
      const short = Date.now()
      await fetch('http://127.0.0.1:' + port + '/event', {
        method:'POST',headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'},
        body:JSON.stringify({ kind:'completed',session:'short',turn:'a',hasReply:true,sentAt:short }) })
      await until(async () => (await inspect()).animation === 'Talk', 'short talk')
      quota(20, 9)
      await until(async () => (await inspect()).animation === 'Happy', 'celebration')
      assert.ok(Date.now() - short >= 1450 && Date.now() - short < 2500)
      assert.ok(lines.success.includes((await bubble()).replaceAll('\n','')))
      await until(async () => (await inspect()).animation === 'Idle', 'fallback ends')
      await until(async () => (await bubble()).includes('20%'), 'quota waits for completion')
      await until(async () => (await bubble()).includes('9%'), 'second quota alert is queued')
      quota(100)
      await signal('start', undefined, 'one')
      await signal('start', undefined, 'two')
      const prompts = []
      for (let i = 0; i < lines.approval.length; i++) {
        if (i) {
          await signal('model-start', undefined, 'blocked')
          await until(async () => (await inspect()).activity === 'THINKING', 'previous approval cleared')
        }
        await signal('approval', undefined, 'blocked')
        await until(async () => (await inspect()).activity === 'WAITING_APPROVAL', 'approval takes priority')
        prompts.push(await bubble())
      }
      assert.deepEqual(prompts.map(text => text.replaceAll('\n','')).sort(), [...lines.approval].sort())
      quota(6, 19)
      quota(0, 16)
      await pause(200)
      assert.doesNotMatch(await bubble(), /额度/)
      const approval = await bubble()
      assert.ok(lines.approval.includes(approval.replaceAll('\n','')))
      click()
      win.webContents.send('pet:notice',{id:'test-break', text:lines.shortBreak[0], happy:true})
      await pause(200)
      assert.equal(await bubble(),approval)
      await until(() => js('document.getElementById("closure-pet-bubble").style.opacity === "0"'), 'approval bubble finishes')
      click()
      await until(async () => (await bubble()).replaceAll('\n','').includes('1项等你确认，2项正在执行'), 'parallel summary')
      await pause(300)
      await capture(win, 'parallel-summary')
      await signal('session-end', undefined, 'one')
      await signal('session-end', undefined, 'two')
      await signal('session-end', undefined, 'blocked')
      await until(async () => (await bubble()).includes('额度'), 'queued quota after approval')
      assert.match(await bubble(), /已用尽/)
      await until(async () => (await bubble()).includes('16%'), 'queued week uses latest percentage')
      const recover = remaining => win.webContents.send('pet:alert', quotaNotices({
        updatedAt:Date.now(),windows:[{duration:300,remaining},{duration:10080,remaining:16}]
      },history))
      recover(100)
      await until(async () => (await bubble()).replaceAll('\n','').includes('5小时额度恢复到100%，周额度剩余16%'), 'confirmed recovery with weekly balance')
      await pause(300)
      await capture(win,'quota-recovery')
      quota(100)
      const saved = JSON.parse(await readFile(join(scratch, 'settings.json'), 'utf8'))
      assert.ok(Math.abs(saved.position.x - start.x) <= 1, 'walking never saves over the manual anchor')
      // The separate drag fixture below assumes its initial position is snapped.
      win.setBounds(home)
      await pause(120)
      console.log('Settings, walking, interruption and short Talk passed')
    } finally { screen.getCursorScreenPoint = cursor; Math.random = random }
  }
  // Observe actual starts as well as progress. A fixed delay can sample the
  // same Canvas frame twice, and the nod loop can reverse trackTime.
  await js(`(() => {
    const proto = window.spine.AnimationState.prototype
    const original = proto.setAnimation
    let starts = 0
    proto.setAnimation = function (track, name, loop) {
      if (track === 0 && name === 'Special_B') starts++
      return original.call(this, track, name, loop)
    }
    window.finishThinkingProbe = () => {
      proto.setAnimation = original
      delete window.finishThinkingProbe
      return starts
    }
  })()`)
  await signal('start')
  const work = await until(async () => {
    const pose = await inspect()
    return pose.activity === 'THINKING' && pose.animation === 'Special_B' && pose.trackTime >= 0.2 && pose
  }, 'thinking animation advances')
  for (let i = 0; i < 20; i++) await signal('tool-start', 'tool-1')
  const afterEvents = await inspect()
  const stillWorking = await until(async () => {
    const pose = await inspect()
    return pose.activity === 'WORKING' && pose.frames > afterEvents.frames && pose
  }, 'a working frame rendered after rapid events')
  const starts = await js('window.finishThinkingProbe()')
  console.log('Special_B starts, frames and track times', starts, work.frames, stillWorking.frames, work.trackTime, stillWorking.trackTime)
  assert.equal(starts, 1, 'rapid events do not restart Special_B')
  assert.equal(stillWorking.animation, 'Special_B')
  assert.ok(stillWorking.trackTime > work.trackTime, 'Special_B keeps advancing')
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
      const thread = await triggerNotify(fixture, false, async owner => {
        // Two App Servers share the isolated history. Only the owner executes
        // turns. The pet sees the same persisted headers as it would for Desktop.
        const {thread} = await owner('thread/start', {cwd:fixture.options.cwd, ephemeral:false,
          sandbox:'read-only', approvalPolicy:'never'})
        const threadId = thread.id
        const capture = async name => {
          if (!process.argv.includes('--capture')) return
          const image = await win.webContents.capturePage()
          await writeFile(join(root,'build','resend-' + name + '.png'),image.toPNG())
        }
        const begin = async () => {
          const {turn} = await owner('turn/start', {threadId,input:[{type:'text',text:'Local test'}]})
          const before = (await inspect()).frames
          const sent = Date.now()
          await signal('start',undefined,threadId,turn.id,sent)
          await until(async () => {
            const pose = await inspect()
            return pose.frames > before && pose.activity === 'THINKING' && pose.animation === 'Special_B' && pose.trackTime > 0
          },'prompt preempts prior result',700)
          return {turnId:turn.id, delay:Date.now()-sent}
        }
        const interrupt = async turnId => {
          await owner('turn/interrupt',{threadId,turnId})
          await signal('interrupted',undefined,threadId,turnId)
          await until(async () => (await inspect()).animation === 'Sad_Begin','real interrupt feedback')
        }
        const first = await begin()
        await pause(1200)
        assert.equal((await inspect()).activity,'THINKING')
        await interrupt(first.turnId)
        await capture('interrupt')
        const second = await begin()
        assert.notEqual(second.turnId,first.turnId)
        assert.ok(await js('document.getElementById("closure-pet-bubble").style.opacity === "0"'))
        await capture('start')
        await pause(1500)
        await capture('working')
        const list = await owner('thread/turns/list',{threadId,itemsView:'notLoaded',limit:5})
        assert.equal(list.data.find(row => row.id === second.turnId)?.status,'inProgress')
        assert.equal((await inspect()).activity,'THINKING')
        const data = JSON.parse(await readFile(join(scratch,'tasks.json'),'utf8'))
        assert.equal(data.rows.find(row => row.turn === first.turnId).outcome,'interrupted')
        assert.equal(data.rows.find(row => row.turn === second.turnId).outcome,undefined)
        await signal('tool-start','active',threadId,second.turnId)
        await until(async () => (await inspect()).activity === 'WORKING','tool after resend',700)
        await signal('approval',undefined,threadId,second.turnId)
        await until(async () => (await inspect()).animation === 'Special_A','approval after resend',700)
        await interrupt(second.turnId)
        await until(async () => (await inspect()).animation === 'Idle','interruption ends')
        console.log('Interrupt and immediate resend, local bridge to Special_B:',second.delay,'ms')
      })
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
  await until(() => js('document.getElementById("closure-pet-bubble")?.style.opacity === "0"'), 'completion message finishes before idle interaction')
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
      // Keep the 100% sprite's anchor in the outer quarter of both axes,
      // even on small runner desktops with a menu bar or taskbar.
      const area = screen.getDisplayMatching(from).workArea
      const delta = {
        x: -Math.min(65, Math.floor(area.width / 4 - from.width / 2 - 16)),
        y: -Math.min(45, Math.floor(area.height / 4 - 126 - 16)),
      }
      assert.ok(delta.x < 0 && delta.y < 0, 'room for a two-axis drag inside the snap zone')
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
      assert.equal(win.getBounds().y, from.y + delta.y, 'do not snap vertically before release')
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
          // Close each read before the main process can atomically replace the file on Windows.
          await until(() => {
            try {
              return JSON.parse(readFileSync(join(scratch, 'settings.json'), 'utf8')).position?.y === 0
            } catch (error) {
              if (error.code !== 'ENOENT') throw error
              return false
            }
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
  click()
  await until(async () => {
    const clicked = await inspect()
    return clicked.animation === 'Interact' && (clicked.segment === 0 || clicked.segment === 1)
  }, 'original split interaction')
  const response = async () => (await js("document.getElementById('closure-pet-bubble')?.textContent || ''")).replaceAll('\n','')
  assert.ok([...lines.tap,...lines.shop,...lines.rare,...lines[greeting(new Date())]].includes(await response()))
  if (process.argv.includes('--upgrade')) {
    for (let count = 2; count<=10; count++) {
      const before = await response()
      click()
      const choices = count < 5 ? lines.repeat : count < 10 ? lines.fine : lines.waive
      await until(async () => {
        const now = await response()
        return now !== before && choices.includes(now)
      }, 'consecutive tap ' + count, 1200)
    }
  }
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
