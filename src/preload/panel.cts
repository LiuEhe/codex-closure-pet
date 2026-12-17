import { contextBridge, ipcRenderer } from 'electron'
import type { PetAppearance } from '../main/settings.js'

contextBridge.exposeInMainWorld('settingsPanel', {
  initialize: () => ipcRenderer.invoke('panel:initialize'),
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
