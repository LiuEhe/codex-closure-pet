import { app, BrowserWindow, dialog } from 'electron'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { releaseFixture } from './update-fixture.mjs'

export async function prepareUpdates(appRoot) {
  const { Updates } = await import(pathToFileURL(join(appRoot,'build/updates/service.js')).href)
  const { UpdateError } = await import(pathToFileURL(join(appRoot,'build/updates/release.js')).href)
  const fixture = releaseFixture('1.2.3',Buffer.alloc(2*1024*1024,55))
  let state = 'offline'
  let accept = false
  let confirmations = 0
  let installs = 0
  let cancelAuthorization = process.platform === 'win32'
  let downloads = 0
  let finish
  let notes
  const original = Updates.prototype.start
  // Substitute the network and installer only inside the test process.
  Updates.prototype.start = function() {
    assert.ok(!this.options.scheduled)
    Object.assign(this.options,{
      key:fixture.key, open:async url=>{notes=url},
      install:async (pkg, path)=>{
        assert.equal(pkg.version,fixture.version)
        assert.deepEqual(await readFile(path),fixture.bytes)
        if (cancelAuthorization) {
          cancelAuthorization = false
          throw new UpdateError('已取消 Windows 授权，桌宠将继续运行。')
        }
        installs++
      },
      fetcher:async(url,init)=>{
        init.signal.throwIfAborted()
        if (state==='offline') throw new Error('offline')
        if (state==='current') return Response.json({...fixture.release,tag_name:'v1.2.2'})
        if (!url.match(/\.(exe|dmg)$/)) return fixture.fetcher(url,init)
        downloads++
        return new Response(new ReadableStream({
          async start(controller) {
            init.signal.addEventListener('abort',()=>controller.error(init.signal.reason),{once:true})
            await pause(300)
            if (init.signal.aborted) return
            await new Promise(resolve=>{
              finish=resolve
              init.signal.addEventListener('abort',resolve,{once:true})
              controller.enqueue(fixture.bytes.subarray(0,fixture.bytes.length/2))
            })
            if (init.signal.aborted) return
            controller.enqueue(fixture.bytes.subarray(fixture.bytes.length/2))
            controller.close()
          },
        }))
      },
    })
    return original.call(this)
  }
  dialog.showMessageBox=async options=>{
    assert.equal(options.defaultId,0)
    assert.equal(options.cancelId,0)
    assert.match(options.message,/1\.2\.3/)
    confirmations++
    return {response:accept?1:0}
  }
  app.setVersion('1.2.2')
  return async ({win,until,root,scratch,menu})=>{
    let panel
    const evaluate=code=>panel.webContents.executeJavaScript(code)
    const click=id=>evaluate('byId("'+id+'").click();true')
    const phase=expected=>until(()=>evaluate('byId("update-status").dataset.phase==="'+expected+'"'),expected)
    const tray=()=>menu().getMenuItemById('updates')
    const open=async()=>{
      // Simulating a tray command doesn't activate the app like a real click.
      await until(()=>win.isVisible(),'pet visible before opening the transient panel')
      win.focus()
      await pause(100)
      tray().click()
      panel=await until(()=>BrowserWindow.getAllWindows().find(w=>w!==win && w.isVisible()),'updates window')
      await until(()=>evaluate('!byId("updates").hidden'),'fourth tab')
    }
    const close=async(id)=>{
      await evaluate('setTimeout(()=>byId("'+id+'").click(),30);true')
      await until(()=>panel.isDestroyed(),'close settings')
    }
    const capture=async name=>{
      await pause(350)
      assert.equal(await evaluate('document.querySelector("main").scrollWidth-document.querySelector("main").clientWidth'),0)
      assert.equal(await evaluate('document.querySelector("nav").scrollWidth-document.querySelector("nav").clientWidth'),0)
      // getBounds rounds both edges outward on fractional-DPI displays. Check actual content and pixels.
      const [width,scale]=await evaluate('[innerWidth,devicePixelRatio]')
      assert.equal(width,292)
      const image=await panel.webContents.capturePage()
      const png=image.toPNG({scaleFactor:Math.max(...image.getScaleFactors())})
      assert.equal(png.readUInt32BE(16),Math.round(292*scale))
      if(process.argv.includes('--capture')) await writeFile(join(root,'build','update-'+name+'.png'),png)
    }
    await open()
    await phase('idle')
    await click('auto-update')
    await until(()=>evaluate('byId("auto-update").ariaPressed==="false"'),'disable auto check')
    await click('update-action')
    await phase('error')
    await capture('offline')
    state='current'
    await click('update-action')
    await phase('upToDate')
    await capture('current')
    state='available'
    await click('update-action')
    await phase('available')
    assert.equal(downloads,0)
    assert.match(tray().label,/1\.2\.3/)
    assert.ok(await evaluate('!!document.querySelector("nav .new")'))
    await capture('available')
    await click('notes')
    await until(()=>notes?.endsWith('/releases/tag/v1.2.3'),'verified release notes URL')
    await click('update-action')
    await phase('downloading')
    await click('update-action')
    await phase('available')
    await click('update-action')
    await until(()=>tray().label.includes('50%'),'tray download progress')
    await close('update-done')
    await open()
    await phase('downloading')
    await capture('progress')
    finish()
    await phase('ready')
    await capture('ready')
    await close('later')
    assert.equal(installs,0)
    await open()
    await phase('ready')
    const priorDownloads = downloads
    await click('recheck')
    await phase('ready')
    assert.equal(downloads,priorDownloads)
    await click('update-action')
    await until(()=>confirmations===1,'cancel confirmation')
    assert.equal(installs,0)
    accept=true
    await click('update-action')
    if (process.platform === 'win32') {
      await phase('error')
      assert.equal(installs,0)
      assert.match(await evaluate('byId("update-status").textContent'), /已取消 Windows 授权/)
      assert.equal(await evaluate('byId("update-action").textContent'),'重新安装')
      assert.equal(JSON.parse(await readFile(join(scratch,'updates.json'),'utf8')).attempted,undefined)
      await capture('cancelled')
      await click('update-action')
    }
    await until(()=>installs===1,'confirmed installation handoff')
    assert.equal(downloads,priorDownloads)
    assert.equal(JSON.parse(await readFile(join(scratch,'updates.json'),'utf8')).auto,false)
    assert.ok(await win.webContents.executeJavaScript('document.querySelector("#closure-pet-bubble")?.style.opacity!=="1"'))
    console.log('Updates passed: fourth tab, silent checks, cancel, progress, reopen and confirmed handoff')
  }
}
