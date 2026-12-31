import { app, dialog, Menu, Tray, nativeImage, shell } from 'electron'
import { startEnvironment } from './environment.js'
import { createStatistics } from '../productivity/statistics.js'
import { createProfile } from '../companion/profile.js'
import { appendFileSync, mkdirSync, readFileSync, statSync, truncateSync } from 'node:fs'
import { Updates } from '../updates/service.js'
import { UpdateError } from '../updates/release.js'
import { installWindows } from '../updates/windows.js'
import { installMac } from '../updates/mac.js'
import { join, resolve } from 'node:path'
import { registerResources } from './resources.js'
import { createTerminal } from './terminal-window.js'
import { createPetWindow } from './window.js'
import { loadSettings, writeJson } from './settings.js'
import type { Activity, Feedback, PetView } from '../pet/types.js'
import { PetStateMachine } from '../pet/state-machine.js'
import { openBridge } from '../bridge/server.js'
import type { Event } from '../bridge/events.js'
import { prepareMaterialDirectory } from './material-setup.js'
import { quotaNotices } from '../codex/quota.js'
import { startReminders, type TimerView } from './reminders.js'
import { createCodexMenu } from './codex-menu.js'
import { updateLabel, type UpdateView } from './update-view.js'

const options = new Set(process.argv.slice(app.isPackaged ? 1 : 2))
const mac = process.platform === 'darwin'
if (process.platform === 'win32') app.setAppUserModelId('io.codexclosurepet.desktop')
const smokeData = !app.isPackaged && process.env.CLOSURE_PET_TEST_DATA
if (smokeData) app.setPath('userData', resolve(smokeData))
if (!app.requestSingleInstanceLock()) app.quit()
else {
  void app.whenReady().then(start).catch((error: unknown) => {
    console.error('Codex Closure Pet startup failed', error)
    app.quit()
  })
}

async function start() {
  if (mac) app.setActivationPolicy('accessory')
  const directory = app.getPath('userData')
  mkdirSync(directory, { recursive: true })
  const logPath = join(directory, 'pet.log')
  const log = (message: string) => {
    try {
      if ((statSync(logPath, { throwIfNoEntry: false })?.size ?? 0) >= 128 * 1024) truncateSync(logPath)
      appendFileSync(logPath, new Date().toISOString() + ' ' + message + '\n')
    } catch { console.warn(message) }
  }
  const materialRoot = await prepareMaterialDirectory(directory, log)
  if (!materialRoot) {
    app.quit()
    return
  }
  const settingsPath = join(directory, 'settings.json')
  const settings = loadSettings(settingsPath, log)
  let saveTimer: NodeJS.Timeout | undefined
  function flush() {
    clearTimeout(saveTimer)
    saveTimer = undefined
    try { writeJson(settingsPath, settings); return true }
    catch { log('保存桌宠设置失败'); return false }
  }
  function save() {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(flush, 250)
  }

  let snapshot: PetView = { activity: 'IDLE' }
  const machine = new PetStateMachine()
  const icon = nativeImage.createFromPath(join(app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'packaging'),
    mac ? 'app-icon.png' : 'app-icon.ico'))
  if (icon.isEmpty()) throw new Error('Cannot load the Closure Pet application icon')

  registerResources(materialRoot)
  const profile = createProfile(directory, log)
  const stats=createStatistics(directory,Date.now(),log)
  let owner:string|undefined
  function busy():boolean {return snapshot.activity!=='IDLE' || !!snapshot.feedback || !!codexMenu.tasks.summary().count}
  const terminal=createTerminal(profile, icon, ()=>timing, ()=>owner,busy,log,
    prankUntil=>desktop.send('pet:shop',{prankUntil}),()=>reminders)
  const desktop = createPetWindow(settings, save, () => snapshot, log, options.has('--canvas'), icon, profile, terminal.open,
    () => void codexMenu.refresh(), () => codexMenu.tasks.summary())
  const { win, send } = desktop
  function checkDay() {
    profile.visit(new Date())
    profile.flush()
  }
  const dayTimer = setInterval(checkDay, 60_000)
  function publish() {
    const next = machine.view()
    if (next.activity === snapshot.activity && next.feedback?.sequence === snapshot.feedback?.sequence) return
    codexMenu.setActive(next.activity !== 'IDLE' || codexMenu.tasks.summary().count > 0)
    snapshot = next
    send('pet:view', next)
  }
  function ingest(event: Event) {
    machine.ingest(event)
    publish()
  }
  let firstReading = true
  let recovery: import('../codex/quota.js').QuotaNotice | undefined
  const codexMenu = createCodexMenu(directory, app.isPackaged ? process.resourcesPath : app.getAppPath(), ingest,
    () => desktop.openSettings(), state => {
      const quota = state.quota
      desktop.panelSend('panel:quota', {...state, quota: quota && {...quota, owner:undefined}})
      if (!state.loading && owner!==quota?.owner) {
        owner=quota?.owner
        terminal.refresh()
      }
      if (state.loading) return
      codexMenu.tasks.identify(quota?.owner)
      if (!quota) return
      if (settings.quotaOwner !== quota.owner || (firstReading && !quota.owner)) {
        settings.alerts = {}
        recovery = undefined
        settings.quotaOwner = quota.owner
        send('pet:alert', [])
        save()
      }
      firstReading = false
      const history = settings.alerts ??= {}
      const before = JSON.stringify(history)
      const alerts = quotaNotices(quota, history, recovery)
      recovery = alerts.find(item => item.recovery)
      if (settings.appearance.quotaAlerts && settings.appearance.bubble) send('pet:alert', alerts)
      if (before !== JSON.stringify(history)) save()
    }, log, profile,stats)
  const stateTimer = setInterval(publish, 60)
  let tasksRevision = -1
  function syncTasks() {
    const book = codexMenu.tasks
    book.tick(machine.activities())
    if (tasksRevision === book.revision) return
    tasksRevision = book.revision
    const summary = book.summary()
    codexMenu.setActive(snapshot.activity !== 'IDLE' || summary.count > 0)
    send('pet:tasks', summary)
  }
  const taskTimer = setInterval(syncTasks, 500)
  function resume() {
    checkDay()
    updates.resume()
    codexMenu.tasks.retryPending()
    syncTasks()
    void codexMenu.refresh()
  }
  let closing = false
  let closeBridge: (() => void) | undefined
  let retry: NodeJS.Timeout | undefined
  async function connectBridge() {
    try {
      closeBridge = await openBridge(join(directory, 'bridge.json'), (event) => {
        if (event.kind === 'stop' || event.kind === 'start') log('Codex ' + event.kind + ' 投递 ' + (Date.now() - event.sentAt) + 'ms')
        ingest(event)
        codexMenu.observe(event)
        syncTasks()
      }, log)
      if (closing) closeBridge()
    } catch {
      log('无法启动 Codex 事件桥，将稍后重试')
      if (!closing) retry = setTimeout(() => void connectBridge(), 5000)
    }
  }
  void connectBridge()
  let demo = 0
  let demoTimer: NodeJS.Timeout | undefined
  function preview(activity: Activity, kind?: Feedback) {
    const sentAt = Date.now()
    const session = 'demo-' + (++demo)
    clearTimeout(demoTimer)
    if (demo > 1) machine.ingest({ kind: 'session-end', session: 'demo-' + (demo - 1), sentAt })
    const turn = 'preview'
    if (kind === 'COMPLETED') machine.ingest({ kind: 'completed', session, turn, sentAt })
    else if (kind === 'INTERRUPTED') machine.ingest({ kind: 'interrupted', session, turn, sentAt })
    else if (kind === 'ERROR') machine.ingest({ kind: 'error', session, turn, sentAt })
    else if (activity === 'WORKING') machine.ingest({ kind: 'tool-start', session, turn, tool: 'demo', sentAt })
    else if (activity !== 'IDLE') machine.ingest({
      kind: activity === 'WAITING_APPROVAL' ? 'approval' : activity === 'TALKING' ? 'talking' : 'start',
      session, turn, sentAt,
    })
    if (activity !== 'IDLE') demoTimer = setTimeout(() => {
      machine.ingest({ kind: 'session-end', session, sentAt: Date.now() })
      publish()
    }, 5000)
    publish()
  }

  const tray = new Tray(mac ? nativeImage.createFromBuffer(icon.resize({ width: 36, height: 36 }).toPNG(), { scaleFactor: 2 }) : icon)
  tray.setToolTip('Codex Closure Pet')
  function show() { environment.show(true) }
  function configureLogin() {
    if (!app.isPackaged) return
    try { app.setLoginItemSettings(mac ? { openAtLogin: settings.autoStart }
      : { name: 'Codex Closure Pet', openAtLogin: settings.autoStart }) }
    catch { log('更新登录时启动设置失败') }
  }
  configureLogin()
  let menu: Menu
  let updateState: UpdateView | undefined
  let timing: TimerView
  function timerLabel() {
    return timing.phase === 'idle' ? '番茄钟' :
      '番茄钟 · ' + timing.label + (timing.running ? ' ' : ' · 暂停 ') + timing.time
  }
  function updateTimer(next: TimerView) {
    const changed = !timing || timing.phase !== next.phase || timing.running !== next.running
    timing = next
    terminal.clockChanged()
    if (changed) refreshMenu()
    const label = timerLabel()
    const item = menu.getMenuItemById('timer')
    if (item) item.label = label
    tray.setToolTip(next.phase === 'idle' ? 'Codex Closure Pet' : '可露希尔 · ' + label)
  }
  const reminders = startReminders(directory, desktop, settings, updateTimer, log, profile,stats,busy,terminal.refresh)
  terminal.pins()
  desktop.attachReminders(reminders)
  const environment = startEnvironment(settings, desktop, reminders, save, refreshMenu, resume)
  desktop.attachEnvironment(environment)
  function refreshMenu() {
    const active = timing.phase !== 'idle'
    const action = !active ? 'start' : timing.running ? 'pause' : 'resume'
    const stop = timing.phase === 'focus' ? 'stop' : 'skip'
    menu = Menu.buildFromTemplate([
      { label: '显示桌宠', click: show },
      { label: '隐藏桌宠', click: () => environment.show(false) },
      ...environment.entries(),
      { id:'terminal', label:'采购部终端', click:terminal.open },
      { label: '桌宠设置', click: () => desktop.openSettings() },
      { label: '提醒管理', click: () => desktop.openSettings('reminders') },
      { id: 'timer', label: timerLabel(), click: () => desktop.openSettings('timer') },
      { label: !active ? '开始专注' : timing.running ? '暂停计时' : '继续计时',
        click: () => { reminders.command({ action }) } },
      ...(active ? [{ label: stop === 'stop' ? '结束专注' : '跳过休息',
        click: () => { reminders.command({ action: stop }) } }] : []),
      { type: 'separator' },
      ...codexMenu.entries,
      { type: 'separator' },
      { label: '始终置顶', type: 'checkbox', checked: settings.alwaysOnTop, click: (item) => {
        settings.alwaysOnTop = item.checked
        win.setAlwaysOnTop(item.checked)
        save()
      } },
      { label: '开机启动', type: 'checkbox', enabled: app.isPackaged, checked: settings.autoStart, click: (item) => {
        settings.autoStart = item.checked
        configureLogin()
        save()
      } },
      ...(!app.isPackaged ? [{ label: '模拟动画', submenu: [
        { label: '待机', click: () => preview('IDLE') },
        { label: '思考', click: () => preview('THINKING') },
        { label: '工作', click: () => preview('WORKING') },
        { label: '说话', click: () => preview('TALKING') },
        { label: '等待审批', click: () => preview('WAITING_APPROVAL') },
        { label: '完成', click: () => preview('IDLE', 'COMPLETED') },
        { label: '中断', click: () => preview('IDLE', 'INTERRUPTED') },
        { label: '错误', click: () => preview('IDLE', 'ERROR') },
      ] }] : []),
      { type: 'separator' },
      { id: 'updates', label: updateLabel(updateState), click: () => desktop.openSettings('updates') },
      { type: 'separator' },
      { label: '退出桌宠', click: () => app.quit() },
    ])
    tray.setContextMenu(menu)
  }
  updateTimer(reminders.snapshot().pomodoro)
  let key = ''
  try {
    const keys = app.isPackaged ? 'build/update-keys.json' : 'packaging/update-public.json'
    const trust = JSON.parse(readFileSync(join(app.getAppPath(), keys), 'utf8'))
    key = app.isPackaged ? trust.manifest : trust.UPDATE_PUBLIC_KEY
  } catch { log('此构建未提供更新公钥') }
  const updates = new Updates({
    current:app.getVersion(), key, directory, log, fetcher:fetch, target:process.platform + '-' + process.arch,
    scheduled:app.isPackaged && !process.env.CLOSURE_PET_TEST_DATA,
    open:url => shell.openExternal(url),
    publish(state) {
      const changed = updateLabel(updateState) !== updateLabel(state)
      updateState = state
      desktop.panelSend('panel:updates', state)
      if (changed) refreshMenu()
    },
    async confirm(version) {
      const details = [mac ? '安装期间桌宠将暂时退出，完成后重新启动。'
        : '请确认 Windows 的安全提示。安装程序启动后桌宠将退出。请在安装完成页勾选运行桌宠。']
      if (timing.running) details.push('当前计时将暂停，重启后可继续。')
      if (codexMenu.tasks.summary().count || snapshot.activity !== 'IDLE') details.push('Codex 仍有活动任务，期间桌宠可能错过事件。')
      const result = await dialog.showMessageBox({type:'question',title:'桌宠更新',message:'安装 v' + version + ' 并重启桌宠？',
        detail:details.join('\n'),buttons:['稍后安装','安装并重启'],cancelId:0,defaultId:0})
      return result.response === 1
    },
    async install(pkg, path) {
      if (!app.isPackaged) throw new UpdateError('开发环境无法安装更新。')
      if (!profile.flush() || !flush() || !reminders.checkpoint() || !codexMenu.tasks.checkpoint()) {
        throw new UpdateError('无法保存当前数据，已暂停安装。')
      }
      if (mac) return installMac(process.resourcesPath, pkg, path)
      await installWindows(process.resourcesPath, pkg, path)
      app.quit()
    },
  })
  desktop.attachUpdates(updates)
  updateState = updates.view()
  if (updateState.version) refreshMenu()
  updates.start()
  win.once('closed',terminal.close)
  tray.on('double-click', show)
  app.on('second-instance', show)
  if (mac) app.on('activate', show)
  app.on('window-all-closed', () => app.quit())
  app.once('will-quit', () => {
    closing = true
    updates.close()
    clearInterval(stateTimer)
    clearInterval(taskTimer)
    clearInterval(dayTimer)
    profile.flush()
    environment.close()
    clearTimeout(demoTimer)
    clearTimeout(retry)
    codexMenu.close()
    closeBridge?.()
    if (saveTimer) flush()
    tray.destroy()
  })
}
