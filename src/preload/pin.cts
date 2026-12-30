import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('notes',{
  listen:(show:(rows:unknown)=>void)=>{ ipcRenderer.on('notes:changed',(_event,rows)=>show(rows)) }
})
