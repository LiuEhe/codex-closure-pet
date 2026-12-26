import { BrowserWindow, ipcMain, screen, type IpcMainInvokeEvent, type NativeImage } from 'electron'
import { fileURLToPath } from 'node:url'
import { isRecord } from './settings.js'
import type { Companion } from '../companion/profile.js'
import type { TimerView } from './reminders.js'

const url = 'pet://app/terminal/index.html'

export function createTerminal(profile:Companion, icon:NativeImage, timer:()=>TimerView,
    connected:()=>boolean, busy:()=>boolean, log:(message:string)=>void,
    notifyPrank:(until:number)=>void) {
  let current:BrowserWindow | undefined
  let revision=0
  let lastMinute=''
  // Window changes and profile updates must not restart the countdown.
  let prankUntil=0
  let deadline:NodeJS.Timeout | undefined
  function startPrank() {
    if (prankUntil) return ''
    if (busy() || (timer().running && timer().phase==='focus')) return '等可露希尔忙完再试吧'
    prankUntil=Date.now()+15_000
    notifyPrank(prankUntil)
    deadline=setTimeout(()=>{
      prankUntil=0
      notifyPrank(0)
      refresh()
    },15_000)
    return ''
  }
  const today=()=>{
    const {elapsed,count}=timer().today
    return {minutes:Math.floor(elapsed/60000),count}
  }
  function snapshot() {
    const state=profile.snapshot()
    if (!connected()) {
      state.rewards=state.rewards.filter(row=>row.key!=='codex')
      state.shop.income=state.shop.income.filter(row=>row.key!=='codex')
    }
    return {...state,prankUntil,today:today(),busy:busy(),revision:++revision}
  }
  function refresh() {
    if (!current || current.isDestroyed() || current.webContents.isLoading()) return
    current.webContents.send('terminal:changed',snapshot())
  }
  function clockChanged() {
    if (!current) return
    const {minutes,count}=today()
    const key=minutes+'-'+count
    if (lastMinute===key) return
    lastMinute=key
    refresh()
  }
  function open() {
    if (current && !current.isDestroyed()) {
      if (current.isMinimized()) current.restore()
      current.show()
      current.focus()
      return
    }
    const area=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    const width=Math.min(960,area.width), height=Math.min(680,area.height)
    const win=current=new BrowserWindow({
      x:area.x+Math.floor((area.width-width)/2),y:area.y+Math.floor((area.height-height)/2),
      width,height,minWidth:Math.min(470,width),minHeight:Math.min(400,height),
      title:'采购部终端',show:false,autoHideMenuBar:true,backgroundColor:'#151a21',icon,
      webPreferences:{preload:fileURLToPath(new URL('../preload/terminal.cjs',import.meta.url)),
        contextIsolation:true,nodeIntegration:false,sandbox:true},
    })
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    win.webContents.on('will-navigate',event=>event.preventDefault())
    win.webContents.on('will-attach-webview',event=>event.preventDefault())
    function check(event:IpcMainInvokeEvent) {
      if (win!==current || win.isDestroyed() || event.sender!==win.webContents ||
          event.senderFrame!==win.webContents.mainFrame || event.senderFrame?.url!==url) {
        throw Error('Invalid renderer')
      }
    }
    ipcMain.handle('terminal:initialize',event=>{
      check(event)
      profile.visit(new Date())
      return snapshot()
    })
    ipcMain.handle('terminal:command',(event,input)=>{
      check(event)
      let error:string
      if (isRecord(input) && input.action==='prank' && Object.keys(input).length===1) error=startPrank()
      else if (prankUntil && isRecord(input) && input.action==='buy') error='大涨价期间暂停采购'
      else error=profile.command(input)
      return {error,state:snapshot()}
    })
    const unsubscribe=profile.subscribe(refresh)
    win.once('closed',()=>{
      unsubscribe()
      ipcMain.removeHandler('terminal:initialize')
      ipcMain.removeHandler('terminal:command')
      current=undefined
    })
    win.webContents.on('did-finish-load',refresh)
    void win.loadURL(url).then(()=>{
      if (win.isDestroyed()) return
      win.show()
      // A Windows launcher can override the first show request with SW_HIDE.
      if (process.platform==='win32' && !win.isVisible()) win.show()
      win.focus()
    }).catch(()=>{
      log('采购部终端加载失败')
      if (!win.isDestroyed()) win.close()
    })
  }
  return {open,refresh,clockChanged,close:()=>{clearTimeout(deadline);current?.close()}}
}
