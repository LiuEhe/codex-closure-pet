import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('terminal', {
  initialize:()=>ipcRenderer.invoke('terminal:initialize'),
  command:(input:unknown)=>ipcRenderer.invoke('terminal:command',input),
  onChange:(callback:(state:unknown)=>void)=>{
    const listener=(_event:Electron.IpcRendererEvent,state:unknown)=>callback(state)
    ipcRenderer.on('terminal:changed',listener)
    return ()=>ipcRenderer.removeListener('terminal:changed',listener)
  },
})
