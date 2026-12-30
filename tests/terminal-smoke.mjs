import assert from 'node:assert/strict'
import { BrowserWindow } from 'electron'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { setTimeout as pause } from 'node:timers/promises'
import { createProfile } from '../build/companion/profile.js'
import { createStatistics, dayKey } from '../build/productivity/statistics.js'
import { ReminderService } from '../build/reminders/service.js'
import { recordPet } from './baseline.mjs'
import { entries } from '../build/pet/dialogue-catalog.js'

// Synthetic history in the smoke harness's isolated user directory only.
export function seed(dir) {
  if(process.argv.includes('--work')) {
    const date=new Date()
    date.setDate(date.getDate()-6)
    const stats=createStatistics(dir,+date,assert.fail)
    const clock=new ReminderService(join(dir,'reminders.json'),Date.now(),assert.fail)
    for(const minutes of [15,0,120,63,805,27,0]) {
      clock.focus[dayKey(+date)]={count:Math.floor(minutes/25),elapsed:minutes*60000}
      stats.accompany(+date,+date+minutes*60000)
      date.setDate(date.getDate()+1)
    }
    clock.checkpoint(Date.now())
    stats.flush()
  }
  const date=new Date()
  date.setDate(date.getDate()-11)
  const p=createProfile(dir,assert.fail,date)
  if(process.argv.includes('--shop')) {
    for(let i=1;i<=80;i++) p.visit(new Date(+date-i*86400000))
  }
  for(let i=0;i<11;i++) {
    date.setDate(date.getDate()+1)
    p.visit(date)
    p.record({kind:'pet.touched',gesture:'stroke',id:'test-'+i,at:date.getTime()})
  }
  if (process.argv.includes('--level')) {
    // 71 + five historical rounds across two days + three strokes = 99.
    for (let i=0;i<5;i++) p.record({kind:'focus.completed',id:'focus-'+i,at:date.getTime()-(1+i%2)*86400000})
    for (let i=0;i<3;i++) p.record({kind:'pet.touched',gesture:'stroke',id:'extra-'+i,at:date.getTime()})
  }
  for (const scene of ['idle','stretch','water','shop']) {
    const line=entries.find(l=>l.scene===scene)
    p.record({kind:'pet.dialogueShown',lineId:line.id,id:line.id,at:Date.now()})
  }
}

export async function terminalSmoke({win,js,until,root,menu,click,signal}) {
  const windows=()=>BrowserWindow.getAllWindows().filter(w=>w.webContents.getURL().endsWith('/terminal/index.html'))
  const open=()=>menu().getMenuItemById('terminal').click()
  let terminal
  const run=code=>terminal.webContents.executeJavaScript(code)
  const ready=async()=>{
    terminal=await until(()=>windows().find(w=>w.isVisible()),'terminal visible')
    terminal.webContents.setBackgroundThrottling(false)
    await until(()=>run('document.querySelector(".portrait img")?.naturalWidth > 0'),'terminal data and artwork')
  }
  const go=key=>run('document.querySelector("nav [data-page='+key+']").click()')
  const capture=async name=>{
    await run('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))')
    await pause(220)
    const overflow=await run('["main","body","#content"].map(q=>{const e=document.querySelector(q);return e.scrollWidth-e.clientWidth})')
    assert.deepEqual(overflow,[0,0,0],name+' no horizontal overflow')
    if(process.argv.includes('--capture')) await writeFile(join(root,'build','terminal-'+name+'.png'),
      (await terminal.webContents.capturePage()).toPNG())
  }
  open()
  for(const w of BrowserWindow.getAllWindows()) if(w!==win) {
    w.webContents.on('console-message',detail=>{ if(detail.level==='error') console.error(detail.message) })
    w.webContents.on('did-fail-load',(_,code)=>console.error('load failed',code))
  }
  await ready()
  const prefs=terminal.webContents.getLastWebPreferences()
  assert.ok(prefs.contextIsolation && prefs.sandbox && !prefs.nodeIntegration)
  assert.equal(await run('typeof require'), 'undefined')
  assert.deepEqual(await run('Object.keys(window.terminal).sort()'),['command','initialize','onChange'])
  const snapshot=()=>run('window.terminal.initialize()')
  const initial=await snapshot()
  assert.equal(initial.lines.length,500)
  assert.equal(initial.badges.length,24)
  assert.ok(initial.lines.filter(l=>!l.at).every(l=>!l.text))
  assert.ok(!initial.rewards.some(r=>r.key==='codex'))
  assert.ok(await run('window.terminal.command({action:"favorite",id:"L499",value:true}).then(r=>r.error)'))
  assert.ok(await run('window.terminal.command({action:"profile",name:"x",birthday:"",trust:999}).then(r=>r.error)'))
  assert.equal((await snapshot()).rank.points,initial.rank.points)
  if(process.argv.includes('--work')) {
    const {workSmoke}=await import('./work-smoke.mjs')
    await workSmoke({terminal,run,go,capture,snapshot,until,root})
    terminal.close()
    return
  }
  if(process.argv.includes('--prank')) {
    const {prankSmoke}=await import('./shop-smoke.mjs')
    await prankSmoke({win,js,until,root,terminal,run,go,capture,snapshot,signal,open,ready})
    terminal.close()
    return
  }
  if(process.argv.includes('--shop')) {
    const {shopSmoke}=await import('./shop-smoke.mjs')
    await shopSmoke({win,js,until,root,terminal,run,go,capture,snapshot,signal,click})
    terminal.close()
    return
  }
  await capture('home')
  terminal.minimize()
  await until(()=>terminal.isMinimized(),'minimized')
  open()
  await until(()=>!terminal.isMinimized(),'restored')
  assert.equal(windows().length,1)
  await go('archive')
  await capture('archive')
  await go('badges')
  await until(()=>run('document.getElementById("unread").hidden'),'mark as read')
  await capture('badges')
  await run('document.querySelector("[data-group=隐藏]").click()')
  assert.equal(await run('document.querySelectorAll(".badge").length'),4)
  await go('lines')
  await capture('lines')
  await run('document.querySelector("#scene").value="喝水";document.querySelector("#scene").dispatchEvent(new Event("change"))')
  assert.equal(await run('document.querySelectorAll("[data-detail]").length'),1)
  await run('document.querySelector("#scene").value="";document.querySelector("#scene").dispatchEvent(new Event("change"))')
  await run('document.querySelector("[data-detail]").click()')
  assert.ok(await run('document.querySelector("dialog").open'))
  await run('document.querySelector("dialog").close();document.querySelector("[data-favorite]").click()')
  await until(()=>run('document.querySelector("[data-favorite]").getAttribute("aria-pressed")==="true"'),'star saved')
  const favorite=(await snapshot()).lines.find(l=>l.favorite)
  await run('document.querySelector("[data-mode=favorites]").click()')
  assert.equal(await run('document.querySelectorAll(".line").length'),1)
  await run('document.querySelector("#search").value="no matches";document.querySelector("#search").dispatchEvent(new Event("input"))')
  assert.ok(await run('!!document.querySelector(".empty")'))
  await go('settings')
  const save=day=>run('document.querySelector("#nickname").value="测试员";document.querySelector("#birthday").value="'+day+'";document.querySelector("#profile").requestSubmit()')
  await save('02-30')
  await until(()=>run('document.getElementById("toast").textContent.includes("有效")'),'invalid day')
  await save('02-29')
  await until(async()=> (await snapshot()).profile.name==='测试员','save')
  await capture('settings')
  await run('document.querySelector("nav [data-page=lines]").click(); document.querySelector("[data-mode=all]").click(); document.getElementById("search").value="";document.getElementById("search").dispatchEvent(new Event("input"))')
  terminal.setSize(480,460)
  for(const key of ['home','badges','archive','lines','settings']) {
    await go(key)
    await capture('small-'+key)
  }
  await js('window.closurePet.openSettings()')
  const panel=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/panel.html') && w.isVisible()),'quick settings')
  assert.ok(!terminal.isDestroyed())
  const settings=code=>panel.webContents.executeJavaScript(code)
  assert.equal(await settings('document.getElementById("nickname").value'),'测试员')
  await settings('window.settingsPanel.saveProfile("博士","")')
  await until(()=>run('document.getElementById("name").textContent==="博士"'),'panel to terminal')
  await settings('document.getElementById("terminal").click()')
  await until(()=>panel.isDestroyed(),'shortcut closes')
  assert.equal(windows().length,1)
  for(let i=0;i<3;i++){
    terminal.close()
    await until(()=>!windows().length,'closed')
    assert.ok(win.isVisible())
    open()
    await ready()
  }
  assert.equal((await snapshot()).lines.find(l=>l.favorite).id,favorite.id)
  const known=async()=> (await snapshot()).lines.filter(l=>l.at).length
  const before=await known()
  if (process.argv.includes('--level')) {
    assert.equal((await snapshot()).rank.points,99)
    if (process.argv.includes('--record')) await js('('+recordPet.toString()+')()')
    await js('window.testGesture=crypto.randomUUID(); window.closurePet.touched("stroke",testGesture); window.closurePet.touched("stroke",testGesture)')
    await until(()=>js('__closurePet.animation==="Happy" && __closurePet.particles>0'),'level celebration')
    assert.equal((await snapshot()).rank.level,2)
    assert.equal((await snapshot()).strokes,initial.strokes+1)
    await pause(250)
    if (process.argv.includes('--capture')) await writeFile(join(root,'build','terminal-level.png'),
      (await win.webContents.capturePage()).toPNG())
    await until(()=>js('__closurePet.animation==="Idle" && __closurePet.particles===0'),'celebration settles')
    if (process.argv.includes('--record')) {
      await pause(350)
      const video=await js('window.finishRecording()')
      assert.ok(video.length>0)
      await writeFile(join(root,'build','terminal-level.webm'),video)
    }
  }
  // No seeded entries from the tap, repeat or approval pools.
  await js(`Math.random=()=>0.55
    window.stopObservingBubble = window.closurePet.onAppearance(value=>{ window.bubbleEnabled=value.bubble })
    true`)
  // Mouse events and IPC use different queues. Confirm the renderer received the
  // switch before clicking, then verify the tap, visible bubble and saved ID separately.
  const bubbles=async enabled=>{
    win.webContents.send('pet:appearance',{bubble:enabled})
    await until(()=>js('window.bubbleEnabled==='+enabled),'renderer received bubble setting')
  }
  await bubbles(false)
  const touches=(await snapshot()).profile.touches
  click()
  await until(async()=> (await snapshot()).profile.touches===touches+1,'disabled bubble still handles tap')
  await pause(170)
  assert.equal(await known(),before,'no collection while disabled')
  await bubbles(true)
  await js('window.stopObservingBubble();true')
  click()
  await until(async()=> (await snapshot()).profile.touches===touches+2,'visible second tap lands')
  await until(()=>js('document.getElementById("closure-pet-bubble")?.style.opacity==="1"'),'visible second bubble')
  await until(async()=>await known()===before+1,'only visible click dialogue is collected')
  const text=await js('document.getElementById("closure-pet-bubble").textContent')
  assert.ok((await snapshot()).lines.some(line=>line.text===text.replaceAll('\n','')))
  await signal('approval')
  await until(async()=>await known()===before+2,'approval dialogue collected')
  assert.doesNotMatch(JSON.stringify(await snapshot()),/mock-session|private-title|threadId|turnId/)
  terminal.close()
  console.log('Terminal singleton, isolated APIs, responsive layouts, favorites, shared profile and collection passed')
}
