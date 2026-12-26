import assert from 'node:assert/strict'
import { BrowserWindow, ipcMain, screen } from 'electron'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { recordPet } from './baseline.mjs'

export async function touchSmoke({ win, js, signal, until, inspect, root }) {
  const original = screen.getCursorScreenPoint
  const mode = (await inspect()).mode
  assert.equal(mode, process.argv.includes('--canvas') ? 'canvas' : 'gl')
  const phases = []
  const record = (_, action) => phases.push(action.phase)
  const send = (channel, value) => win.webContents.send('pet:' + channel, value)
  const still = () => js('!__closurePet.stroking && !__closurePet.particles')
  const capture = async (name, target = win) => {
    if (!process.argv.includes('--capture')) return
    const image = await target.webContents.capturePage()
    await writeFile(join(root, 'build', 'touch-' + mode + '-' + name + '.png'), image.toPNG())
  }
  const event = (type, point) => js(`window.dispatchEvent(new PointerEvent('${type}', {
    pointerId: 7, button: 0, buttons: 1, clientX:${point.x}, clientY:${point.y}, screenX:${point.x}, screenY:${point.y}
  }))`)
  ipcMain.on('pet:drag',record)
  screen.getCursorScreenPoint = () => ({ x:-20000, y:-20000 })
  try {
    await js('document.body.setPointerCapture = () => {}; window.closurePet.openSettings()')
    const findPanel = () => BrowserWindow.getAllWindows().find(w => w !== win && w.isVisible())
    let panel = await until(findPanel, 'open panel')
    const settings = code => panel.webContents.executeJavaScript(code)
    await until(() => settings('document.querySelector("#gaze").getAttribute("aria-pressed")==="true"'), 'gaze enabled')
    await settings('document.querySelector("#interaction").open = true')
    for (const key of ['gaze','stroke','particles']) {
      await settings(`document.getElementById('${key}').click()`)
      assert.equal(await settings(`document.getElementById('${key}').getAttribute('aria-pressed')`),'false')
      await settings(`document.getElementById('${key}').click()`)
    }
    await pause(350)
    await capture('settings',panel)
    await settings(`document.querySelector('#profile').scrollIntoView({block:'center'})
      document.querySelector('#nickname').value='测试员'
      document.querySelector('#birthday').value='02-30'
      document.querySelector('#profile').requestSubmit()`)
    await until(() => settings('document.querySelector("#profile-status").textContent.includes("有效")'),'invalid date')
    await pause(150)
    await capture('invalid',panel)
    await settings(`document.querySelector('#birthday').value='02-29';document.querySelector('#profile').requestSubmit()`)
    await until(() => settings('document.querySelector("#profile-status").textContent==="已保存"'),'profile save')
    await pause(180)
    await capture('profile',panel)
    panel.close()
    await until(() => panel.isDestroyed(),'close settings')
    for (const size of [0.6,2,1]) for (const mirror of ['always','never']) {
      await js('window.closurePet.openSettings()')
      panel = await until(findPanel,'settings reopen')
      await until(() => settings('document.getElementById("nickname").value==="测试员"'),'saved name')
      await settings(`document.querySelector('[data-mirror="${mirror}"]').click()
        document.querySelector('#size').value=${size*100}
        document.querySelector('#size').dispatchEvent(new Event('input'))`)
      await until(() => js(`document.querySelector('canvas').offsetWidth === ${size*300}`),'actual size '+size)
      panel.close()
      await until(() => panel.isDestroyed(),'panel closes before stroke')
      await pause(360)
      const home = win.getBounds()
      const rect = await js('document.querySelector("canvas").getBoundingClientRect().toJSON()')
      const head = {x:rect.left+rect.width*0.5, y:rect.top+rect.height*0.21}
      await event('pointerdown',{x:rect.left+2,y:rect.top+2})
      await event('pointerup',{x:rect.left+2,y:rect.top+2})
      await js('window.closurePet.initialize()')
      assert.equal(phases.length,0,'transparent corner ignores clicks')
      if (size === 1 && process.argv.includes('--capture')) {
        await js(`(() => {
          const map = document.createElement('canvas')
          map.id = 'zone-map'
          map.width = innerWidth
          map.height = innerHeight
          map.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483000'
          const ctx = map.getContext('2d')
          const zone = __closurePet.zoneAt
          for (let y=1;y<innerHeight;y++) for (let x=1;x<innerWidth;x++) {
            const area = zone(x,y)
            if (area !== zone(x-1,y) || area !== zone(x,y-1)) {
              ctx.fillStyle = '#00fff0'
              ctx.fillRect(x,y,1,1)
            }
          }
          document.body.appendChild(map)
        })()`)
        await pause(60)
        await capture('zones-'+mirror)
        await js('document.querySelector("#zone-map").remove()')
      }
      const recording = size === 1 && mirror === 'never' && process.argv.includes('--record')
      if (recording) await js('(' + recordPet.toString() + ')()')
      send('pointer',{x:rect.right-5,y:head.y})
      const sign = mirror === 'always' ? -1 : 1
      await until(() => js(`__closurePet.gaze[0] * ${sign} > 1.5`),'eyes follow screen right')
      await pause(250)
      if (size === 1) await capture('look-'+mirror)
      send('pointer',null)
      await until(() => js('__closurePet.gaze.every(v=>v===0)'), 'gaze settles')
      phases.length = 0
      await event('pointermove',head)
      await event('pointerdown',head)
      await until(() => js('__closurePet.stroking'), 'hold head at '+size+' '+mirror,1500)
      assert.equal(await js('__closurePet.particles'),0)
      await event('pointermove',{x:head.x+rect.width*0.04,y:head.y})
      await until(() => js('__closurePet.particles===3'),'one burst')
      await pause(200)
      assert.equal(await js('getComputedStyle(document.getElementById("pet-particles")).pointerEvents'),'none')
      if (size === 1) await capture('hearts-'+mirror)
      if (recording) {
        for (const dx of [-12,12,-12,12]) {
          await pause(315)
          await event('pointermove',{x:head.x+dx,y:head.y})
        }
      }
      await event('pointerup', head)
      await until(still,'particles expire')
      assert.deepEqual(phases,['start','stroke','end'])
      phases.length = 0
      assert.deepEqual(win.getBounds(),home)
    }
    assert.equal(await js('window.closurePet.initialize().then(r=>r.profile.touches)'),6)
    const head = await js('(() => {const r=document.querySelector("canvas").getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height*.21}})()')
    await event('pointerdown',head)
    await until(() => js('__closurePet.stroking'),'begin second stroke')
    await event('lostpointercapture',head)
    await until(still, 'capture loss cancels')
    await until(() => phases.at(-1)==='cancel', 'capture loss releases native capture')
    await event('pointerdown',head)
    await until(() => js('__closurePet.stroking'),'begin interruptible stroke')
    await event('pointermove',{x:head.x+12,y:head.y})
    await signal('approval')
    await until(async () => (await inspect()).animation==='Special_A' && await still(),'approval overrides stroke')
    await until(() => phases.at(-1)==='cancel','approval releases native capture')
    assert.equal(await js('window.closurePet.initialize().then(r=>r.profile.touches)'),6)
    if (process.argv.includes('--record')) {
      await pause(450)
      const video = await js('window.finishRecording()')
      assert.ok(video.length > 0)
      await writeFile(join(root,'build','touch-'+mode+'.webm'),video)
    }
    console.log(mode,'gaze, mirror, stroke, capture loss and approval passed')
  } finally {
    screen.getCursorScreenPoint = original
    ipcMain.removeListener('pet:drag',record)
  }
}
