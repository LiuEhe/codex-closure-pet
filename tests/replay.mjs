// Local, real-time review of the isolated pet recording, without desktop capture.
import { app, BrowserWindow } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const mode = process.argv.includes('--canvas') ? 'canvas' : 'gl'
const root = join(import.meta.dirname,'..','build','environment-'+mode)
const data = process.env.CLOSURE_PET_TEST_DATA
if (!data) throw new Error('Run via tests/run-electron.mjs --replay')
app.setPath('userData',data)
void app.whenReady().then(replay).catch(error=>{console.error(error);app.exit(1)})
async function replay() {
  const win = new BrowserWindow({width:580,height:360,show:false,webPreferences:{
    sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,
  }})
  await win.loadURL('data:text/html,<body style="margin:0;background:%23303645"><video muted></video>')
  const file = await readFile(root+'.webm')
  win.showInactive()
  const result = await win.webContents.executeJavaScript(`new Promise((resolve,reject)=>{
    const video=document.querySelector('video')
    const series=[]
    let ctx, frames=0, last=-1, longest=0
    function copy(_,meta) {
      const t=meta.mediaTime
      if(last>=0)longest=Math.max(longest,t-last)
      last=t
      if(frames%100===0){
        const page=document.createElement('canvas')
        page.width=1200
        page.height=1000
        series.push(page)
        ctx=page.getContext('2d')
      }
      const x=frames%10*120,y=Math.floor(frames%100/10)*100
      ctx.drawImage(video,130,20,300,253,x,y,120,100)
      ctx.fillStyle='white'
      ctx.font='9px monospace'
      ctx.fillText(t.toFixed(2),x,y+9)
      frames++
      video.requestVideoFrameCallback(copy)
    }
    video.requestVideoFrameCallback(copy)
    video.onended=()=>resolve({frames,last,longest,pages:series.map(page=>page.toDataURL().split(',')[1])})
    video.onerror=()=>reject(Error('Unable to decode recording'))
    video.src='data:video/webm;base64,${file.toString('base64')}'
    video.play().catch(reject)
  })`)
  const {pages,...metrics}=result
  for(const [i,bytes] of pages.entries())await writeFile(root+'-review-'+i+'.png',Buffer.from(bytes,'base64'))
  console.log(mode,metrics,pages.length)
  await writeFile(join(data,'processes.json'),JSON.stringify(app.getAppMetrics().map(p=>p.pid)))
  win.destroy()
  app.quit()
}
