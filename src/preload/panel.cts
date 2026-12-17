import { contextBridge, ipcRenderer } from 'electron'
import type { PetAppearance } from '../main/settings.js'

contextBridge.exposeInMainWorld('settingsPanel', {
  initialize: () => ipcRenderer.invoke('panel:initialize'),
  save: (value: PetAppearance) => ipcRenderer.send('panel:appearance', value),
  reset: () => ipcRenderer.send('panel:reset'),
  close: () => ipcRenderer.send('panel:close'),
  refresh: () => ipcRenderer.send('panel:refresh'),
  onQuota: (callback: (value: unknown) => void) => {
    ipcRenderer.on('panel:quota', (_, value) => callback(value))
  },
})
