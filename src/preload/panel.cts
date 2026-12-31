import { contextBridge, ipcRenderer } from 'electron'
import type { PetAppearance } from '../main/settings.js'

contextBridge.exposeInMainWorld('settingsPanel', {
  initialize: () => ipcRenderer.invoke('panel:initialize'),
  saveRoutine: (value: import('../main/routine.js').Routine) => ipcRenderer.send('panel:routine', value),
  onFullscreen: (cb: (value: string) => void) => { ipcRenderer.on('panel:fullscreen', (_,value) => cb(value)) },
  openTerminal: () => ipcRenderer.send('panel:terminal'),
  saveProfile: (name: string, birthday: string) => ipcRenderer.invoke('panel:profile', {name,birthday}),
  onProfile: (cb: (value: unknown) => void) => { ipcRenderer.on('panel:profile', (_,value) => cb(value)) },
  checkUpdate: () => ipcRenderer.send('panel:update', 'check'),
  downloadUpdate: () => ipcRenderer.send('panel:update', 'download'),
  cancelDownload: () => ipcRenderer.send('panel:update', 'cancel'),
  installUpdate: () => ipcRenderer.send('panel:update', 'install'),
  setAutoCheck: (enabled: boolean) => ipcRenderer.send('panel:update', enabled),
  openReleaseNotes: () => ipcRenderer.send('panel:update', 'notes'),
  onUpdateState: (cb: (value: unknown) => void) => {
    ipcRenderer.on('panel:updates', (_, value) => cb(value))
  },
  command: (input: unknown) => ipcRenderer.invoke('panel:command', input),
  height: (value: number) => ipcRenderer.send('panel:height', value),
  onTimers: (cb: (value: unknown) => void) => { ipcRenderer.on('panel:timers', (_, value) => cb(value)) },
  onTab: (cb: (value: string) => void) => { ipcRenderer.on('panel:tab', (_, value) => cb(value)) },
  save: (value: PetAppearance) => ipcRenderer.send('panel:appearance', value),
  reset: () => ipcRenderer.send('panel:reset'),
  close: () => ipcRenderer.send('panel:close'),
  refresh: () => ipcRenderer.send('panel:refresh'),
  onQuota: (callback: (value: unknown) => void) => {
    ipcRenderer.on('panel:quota', (_, value) => callback(value))
  },
})
