import { BrowserWindow, Notification, powerMonitor, screen } from 'electron'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { measure, recordPet } from './baseline.mjs'
import { startEnvironment } from '../build/main/environment.js'
import { defaultRoutine } from '../build/main/routine.js'

// Feed simulated native samples into the real controller, using this screen's DPI.
// No foreground window or system lock is needed for this scenario.
function checkForeground(win) {
  const channels=['resume','suspend','lock-screen','unlock-screen','on-battery','on-ac']
  const counts=()=>channels.map(name=>powerMonitor.listenerCount(name))
  const initial=counts()
  const noop=()=>{}
  let sample, stopped=0, changes=0, hidden
  const desktop={win,send:noop,panelSend:noop,setEnvironment:view=>{hidden=view.hidden; changes++}}
  const reminders={tick:noop,boundary:noop,close:noop,suspend:noop,resume:noop}
  const settings={routine:{...defaultRoutine,fullscreen:true},quietUntil:0}
  const controller=startEnvironment(settings,desktop,reminders,noop,noop,noop,receive=>{
    sample=receive
    return ()=>{ sample=undefined; stopped++ }
  })
  try {
    const display=screen.getDisplayMatching(win.getBounds())
    const line=rect=>{
      const r=process.platform==='win32'?screen.dipToScreenRect(null,rect):rect
      return [r.x,r.y,r.width,r.height].join(',')
    }
    const full=line(display.bounds)
    const smaller=line({...display.bounds,height:display.bounds.height-60})
    sample(full)
    sample(smaller)
    sample(full)
    assert.equal(changes,1,'a flicker should not publish a new view')
    sample(full)
    assert.equal(hidden,true)
    controller.show(false)
    sample(smaller)
    sample(smaller)
    assert.equal(hidden,true,'manual hide survives fullscreen exit')
    controller.show(true)
    assert.equal(hidden,false)
    sample(full)
    sample(full)
    powerMonitor.emit('lock-screen')
    assert.equal(sample,undefined)
    powerMonitor.emit('suspend')
    powerMonitor.emit('resume')
    assert.equal(hidden,true)
    assert.equal(sample,undefined,'resume does not clear an existing lock')
    powerMonitor.emit('unlock-screen')
    assert.equal(hidden,true,'fullscreen remains after unlock')
    sample('none')
    sample('none')
    assert.equal(hidden,false)
    sample('unknown')
    assert.equal(controller.status,'当前环境不可用')
    controller.configure(defaultRoutine)
    assert.equal(controller.status,'')
    assert.equal(stopped,2)
  } finally {
    controller.close()
    assert.deepEqual(counts(),initial)
  }
}

export async function environmentSmoke({win,js,until,signal,root,scratch,click,menu,mode}) {
  const recording = process.argv.includes('--record')
  const timed = (name,ms) => measure({win,js,mode,recording},name,ms)
  const capture = async (name,target=win) => {
    if (process.argv.includes('--capture'))
      await writeFile(join(root,'build',name+'-'+mode+'.png'), (await target.webContents.capturePage()).toPNG())
  }
  const check = (code,description) => until(()=>js('__closurePet.'+code),description)
  const tray = id => menu().getMenuItemById(id).click()
  const select = name => menu().items.find(item=>item.label===name).click()
  const now=Date.now, cursor=screen.getCursorScreenPoint
  const supported=Notification.isSupported, show=Notification.prototype.show
  const idle=powerMonitor.getSystemIdleTime
  let seconds=0, offset=0, delivered=0
  const home=win.getBounds()
  const saved=async()=>JSON.parse(await readFile(join(scratch,'settings.json'),'utf8'))
  const quiet = () => js('!document.getElementById("closure-pet-bubble") || document.getElementById("closure-pet-bubble").style.opacity==="0"')
  try {
    Date.now=()=>now()+offset
    powerMonitor.getSystemIdleTime=()=>seconds
    screen.getCursorScreenPoint=()=>({x:-20000,y:-20000})
    Notification.isSupported=()=>true
    Notification.prototype.show=function(){ delivered++; this.emit('show') }
    powerMonitor.emit('on-ac')
    await check('targetFps===30','ordinary idle')
    await pause(500)
    if (recording) await js('('+recordPet.toString()+')()')
    await pause(500)
    seconds=310
    await check('sleep.asleep && __closurePet.targetFps===15','nap enters')
    assert.deepEqual(await js('__closurePet.expression'),['HM_L3_Eyelash','HM_R3_Eyelash','HM_Mouth5'])
    await capture('nap')
    await timed('nap',4200)
    click()
    await check('sleep.depth<1','click wakes even before next system poll')
    seconds=0
    await check('sleep.depth===0 && __closurePet.sleep.active','wake stretch')
    await pause(900)
    await capture('stretch')
    await check('sleep.active===false && __closurePet.targetFps===30','stretch settles')
    assert.deepEqual(await js('__closurePet.expression.slice(0,2)'),['HM_L_Eyelash','HM_R_Eyelash'])
    await pause(500)
    seconds=310
    await check('sleep.asleep','second nap')
    const start=performance.now()
    await signal('start')
    await check('animation==="Special_B" && !__closurePet.sleep.active && __closurePet.targetFps===60','work interrupts sleep')
    console.log('Work observed after',Math.round(performance.now()-start),'ms (50ms polling)')
    await pause(600)
    assert.deepEqual(await js('__closurePet.expression.slice(0,2)'),['HM_L_Eyelash','HM_R_Eyelash'])
    seconds=0
    await signal('session-end')
    await check('animation==="Idle"','return to idle')
    await pause(600)
    if (recording) {
      const video=await js('window.finishRecording()')
      assert.ok(video.length>0)
      await writeFile(join(root,'build','environment-'+mode+'.webm'),video)
    }
    powerMonitor.emit('on-battery')
    await check('targetFps===15','battery idle')
    await timed('battery',2000)
    powerMonitor.emit('on-ac')
    await check('targetFps===30','AC restores idle')
    tray('passthrough')
    await check('environment.passthrough','whole pet passthrough')
    tray('passthrough')
    await check('environment.passthrough===false','tray restores input')
    tray('muted')
    await check('environment.muted','quick mute')
    tray('muted')
    tray('paused')
    await check('environment.paused','autonomy pause')
    tray('paused')
    tray('meeting')
    await check('environment.quiet && __closurePet.environment.muted','meeting')
    assert.equal(await js('__closurePet.environment.silentTimers'),false)
    win.webContents.send('pet:level','测试')
    win.webContents.send('pet:hint','load')
    await pause(200)
    assert.ok(await quiet())
    await signal('approval',undefined,'retained')
    await check('animation==="Special_A"','approval retained by default')
    await signal('session-end',undefined,'retained')
    await check('activity==="IDLE"','approval cleared')
    select('桌宠设置')
    const panel=await until(()=>BrowserWindow.getAllWindows().find(w=>w!==win && w.isVisible()),'preferences')
    const prefs=code=>panel.webContents.executeJavaScript(code)
    await until(()=>prefs('byId("wake").value==="06:00"'),'defaults')
    await prefs('byId("routine").open=true;byId("routine").scrollIntoView();true')
    await pause(400)
    await prefs('byId("routine").scrollIntoView({block:"center"});true')
    await pause(150)
    assert.ok(await prefs('main.scrollWidth===main.clientWidth'))
    await capture('environment',panel)
    await prefs('byId("wake").value="00:00";byId("wake").onchange();true')
    assert.ok(await prefs('byId("routine-error").textContent.includes("暂未保存")'))
    await prefs('byId("wake").value="07:15";byId("bedtime").value="23:35";byId("wake").onchange();byId("silentTimers").click();byId("silentApproval").click();true')
    await check('environment.silentTimers && __closurePet.environment.silentApproval','quiet options')
    await prefs('command("create",{enabled:true,text:"静默测试",rule:{kind:"countdown",minutes:1}})')
    await pause(400)
    const config=await saved()
    assert.equal(config.routine.bedtime,'23:35')
    assert.equal(config.routine.wake,'07:15')
    panel.close()
    await until(()=>panel.isDestroyed(),'closed preferences')
    await signal('approval',undefined,'silent')
    await check('activity==="WAITING_APPROVAL" && __closurePet.animation==="Idle"','silent approval preserved')
    assert.ok(await quiet())
    click()
    await until(async()=>!(await quiet()),'approval query on click')
    await signal('session-end',undefined,'silent')
    select('隐藏桌宠')
    await until(()=>!win.isVisible(),'manual hide')
    await pause(200)
    const frames=await js('__closurePet.frames')
    offset+=61000
    await signal('start',undefined,'hidden')
    await check('activity==="THINKING"','hidden work state')
    await pause(900)
    assert.equal(await js('__closurePet.frames'),frames)
    assert.equal(delivered,0)
    const inbox=JSON.parse(await readFile(join(scratch,'reminders.json'),'utf8')).unread
    assert.ok(inbox.some(row=>row.text==='静默测试'))
    powerMonitor.emit('lock-screen')
    powerMonitor.emit('unlock-screen')
    assert.ok(!win.isVisible())
    select('显示桌宠')
    await check('animation==="Special_B" && __closurePet.frames>'+frames,'restore work')
    await signal('session-end',undefined,'hidden')
    powerMonitor.emit('lock-screen')
    assert.ok(!win.isVisible())
    select('显示桌宠')
    assert.ok(!win.isVisible())
    powerMonitor.emit('unlock-screen')
    await until(()=>win.isVisible(),'unlock')
    tray('quiet-30')
    tray('meeting')
    await check('environment.quiet','quiet survives meeting end')
    powerMonitor.emit('suspend')
    offset+=31*60000
    powerMonitor.emit('resume')
    await check('environment.quiet===false && __closurePet.environment.muted===false','quiet expires over suspend')
    assert.deepEqual(win.getBounds(),home)
    assert.equal((await saved()).position,undefined)
    checkForeground(win)
    console.log('Environment, sleep/wake, DND, tray controls, lock and hidden delivery passed',mode)
  } finally {
    Date.now=now
    screen.getCursorScreenPoint=cursor
    powerMonitor.getSystemIdleTime=idle
    Notification.isSupported=supported
    Notification.prototype.show=show
  }
}
