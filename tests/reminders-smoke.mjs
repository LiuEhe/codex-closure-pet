import { BrowserWindow, Notification, powerMonitor } from 'electron'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import assert from 'node:assert/strict'

import { lines } from '../build/pet/dialogue.js'

export async function testReminders({win, js, root, until, signal, menu}) {
  let panel
  const evaluate = code => panel.webContents.executeJavaScript(code)
  const run = code => evaluate(code + '; true')
  const select = async tab => {
    await run('document.querySelector("[aria-controls=' + tab + ']").click()')
    await pause(200)
  }
  const click = id => run('document.getElementById("' + id + '").click()')
  const capture = async (name, target = panel) => {
    await pause(250)
    if (process.argv.includes('--capture')) {
      await writeFile(join(root, 'build', name + '.png'), (await target.webContents.capturePage()).toPNG())
    }
    if (target === panel) {
      const metrics = await evaluate('(() => {const box=document.querySelector("main");return [box.scrollWidth-box.clientWidth,box.scrollHeight-box.clientHeight]})()')
      assert.equal(metrics[0],0)
      console.log(name, 'overflow', metrics)
    }
  }
  assert.ok(!menu().items.some(item => item.label === '今日任务'))
  const trayClick = label => menu().items.find(item => item.label.startsWith(label)).click()
  const open = async label => {
    if (label) trayClick(label)
    else await js('window.closurePet.openSettings()')
    panel = await until(() => BrowserWindow.getAllWindows().find(w => w !== win && w.isVisible()), 'settings')
    panel.webContents.on('console-message', detail => { if (detail.level === 'error') console.error(detail.message) })
    await until(() => evaluate('document.querySelector("#interval")?.value === "60"'), 'timer initialization')
  }
  const close = async () => {
    await run('setTimeout(() => document.getElementById("done").click(),50)')
    await until(() => panel.isDestroyed(), 'panel closed')
  }
  const realNow = Date.now
  let advance = 0
  Date.now = () => realNow()+advance
  const supported = Notification.isSupported
  const show = Notification.prototype.show
  Notification.isSupported = () => false
  try {
    await open('提醒管理')
    assert.ok(await evaluate('!byId("reminders").hidden'))
    await click('add')
    await run('byId("text").value="取快递"; byId("minutes").value=1; editor.requestSubmit()')
    await until(() => evaluate('document.querySelector(".entry p")?.textContent==="取快递"'), 'save countdown')
    await click('add')
    await run('byId("text").value="项目周会"; byId("kind").value="weekly"; showRule()')
    await capture('edit-reminder')
    await run('editor.requestSubmit()')
    await until(() => evaluate('document.querySelectorAll(".entry").length === 2'), 'weekly reminder')
    await click('water-toggle')
    await until(() => evaluate('byId("water-toggle").textContent==="开"'), 'water')
    await capture('reminders')
    await click('water-toggle')
    await until(() => evaluate('!current.water.enabled'), 'disable water')
    await run('command("delete", null, current.items.find(i => i.rule.kind==="weekly").id)')
    await until(() => evaluate('current.items.length === 1'), 'delete weekly')
    await close()
    await open('番茄钟')
    assert.ok(await evaluate('!byId("timer").hidden'))
    await click('toggle-clock')
    await until(() => js('document.querySelector("#closure-timer")?.textContent.includes("专注")'), 'badge starts')
    await until(() => menu().getMenuItemById('timer').label.includes('专注 24:'), 'tray countdown')
    await capture('pomodoro')
    await capture('focus-badge', win)
    await click('toggle-clock')
    await until(() => evaluate('byId("toggle-clock").textContent==="继续"'), 'pause')
    trayClick('继续计时')
    await until(() => evaluate('byId("toggle-clock").textContent==="暂停"'), 'tray resume')
    await click('clock-badge')
    await until(() => js('document.querySelector("#closure-timer").hidden'), 'disable badge')
    await click('clock-badge')
    await until(() => js('!document.querySelector("#closure-timer").hidden'), 'restore badge')
    await select('pet')
    for (const size of [60,200,100]) {
      await run('byId("size").value=' + size + ';byId("size").dispatchEvent(new Event("input"))')
      await pause(400)
      assert.ok(await js('(() => {const b=document.querySelector("#closure-timer");const r=b.getBoundingClientRect();return getComputedStyle(b).pointerEvents==="none" && r.top>=0 && r.bottom<document.querySelector("canvas").getBoundingClientRect().top})()'))
    }
    await close()
    await signal('start', undefined, 'notice')
    advance += 61000
    await until(() => js('document.querySelector("#closure-pet-bubble")?.textContent.includes("取快递")'), 'countdown during work')
    assert.equal(await js('__closurePet.animation'), 'Special_B')
    assert.ok(await js('document.querySelector("#closure-timer").hidden'))
    await signal('approval', undefined, 'notice')
    await until(() => js('__closurePet.activity==="WAITING_APPROVAL"'), 'approval')
    advance += 25*60000
    await pause(1100)
    await open()
    await select('reminders')
    await until(async () => {
      const text = await evaluate('byId("messages").textContent')
      return lines.shortBreak.some(line => text.includes(line))
    }, 'unavailable notification saved')
    await click('read-all')
    await until(() => evaluate('byId("inbox").hidden'), 'clear unread')
    await select('timer')
    await until(() => evaluate('byId("phase").textContent === "短休中"'), 'automatic break')
    await capture('short-break')
    powerMonitor.emit('suspend')
    await until(() => !win.isVisible() && panel.isDestroyed(), 'sleep hides pet and closes popup')
    advance += 3600000
    powerMonitor.emit('resume')
    await until(() => win.isVisible(), 'wake restores pet')
    await open('番茄钟')
    await until(() => evaluate('byId("phase").textContent.includes("已暂停")'), 'sleep pause')
    await click('stop-clock')
    await until(() => evaluate('byId("phase").textContent==="准备专注"'), 'skip break')
    await signal('session-end',undefined,'notice')
    await until(() => js('__closurePet.activity==="IDLE"'), 'approval cleared')
    const schedule = text => evaluate('command("create",{enabled:true,text:' + JSON.stringify(text) + ',rule:{kind:"countdown",minutes:1}})')
    await schedule('隐藏提醒')
    await close()
    trayClick('隐藏桌宠')
    advance += 61000
    await pause(1100)
    trayClick('显示桌宠')
    await open()
    await select('reminders')
    await until(() => evaluate('byId("messages").textContent.includes("隐藏提醒")'), 'hidden fallback')
    await run('byId("recent-notices").open=true;byId("recent-notices").scrollIntoView()')
    await capture('snooze')
    assert.deepEqual(await evaluate('[...byId("history").firstElementChild.querySelectorAll("button")].map(b=>b.textContent)'),['5 分钟','10 分钟','30 分钟'])
    await run('byId("history").firstElementChild.querySelector("button").click()')
    await until(()=>evaluate('byId("history").firstElementChild.textContent.includes("已延后") && !byId("messages").textContent.includes("隐藏提醒")'),'snooze one unread delivery')
    await run('byId("recent-notices").open=false')
    await select('pet')
    await click('bubble')
    await until(() => evaluate('byId("bubble").textContent==="关"'), 'disable bubbles')
    await schedule('静默提醒')
    advance += 61000
    await select('reminders')
    await until(() => evaluate('byId("messages").textContent.includes("静默提醒")'), 'disabled bubble fallback')
    await select('pet')
    await click('bubble')
    await until(() => evaluate('byId("bubble").textContent==="开"'), 'enable bubbles')
    let native
    Notification.prototype.show = function () {
      native = { body: this.body, silent: this.silent }
      this.emit('show')
    }
    Notification.isSupported = () => true
    await schedule('完成时提醒')
    await signal('completed', undefined, 'result')
    const success = async () => lines.success.includes((await js('document.querySelector("#closure-pet-bubble")?.textContent || ""')).replaceAll('\n',''))
    await until(success, 'task result')
    advance += 61000
    await until(() => native, 'result takes priority')
    assert.deepEqual(native, { body:'完成时提醒', silent:true })
    assert.ok(await success())
    await close()
    console.log('Reminder, water, focus, sleep and notification fallback passed')
  } finally {
    Date.now = realNow
    Notification.isSupported = supported
    Notification.prototype.show = show
  }
}
