import { contextBridge, ipcRenderer } from 'electron'
import type { PetAppearance, Point } from '../main/settings.js'
import type { PetView } from '../pet/types.js'

function listen<T>(channel: string, callback: (value: T) => void) {
  const listener = (_event: Electron.IpcRendererEvent, value: T) => callback(value)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld('closurePet', {
  initialize: () => ipcRenderer.invoke('pet:initialize'),
  onAppearance: (callback: (settings: PetAppearance) => void) => listen('pet:appearance', callback),
  walk: () => ipcRenderer.invoke('pet:walk'),
  step: (id: number, progress: number) => ipcRenderer.send('pet:step', { id, progress }),
  onCancelMotion: (callback: () => void) => listen('pet:cancel-motion', callback),
  onAlert: (callback: (text: string) => void) => listen('pet:alert', callback),
  onPanel: (callback: (open: boolean) => void) => listen('pet:panel', callback),
  hit: (value: boolean) => ipcRenderer.send('pet:hit', value),
  drag: (phase: 'start' | 'move' | 'end' | 'cancel', anchor?: Point) => ipcRenderer.send('pet:drag', { phase, anchor }),
  openSettings: () => ipcRenderer.send('pet:open-settings'),
  fault: (kind: 'assets' | 'graphics') => ipcRenderer.send('pet:fault', kind),
  onView: (callback: (view: PetView) => void) => listen('pet:view', callback),
  onPointer: (callback: (value: { x: number; y: number } | null) => void) => listen('pet:pointer', callback),
  onMirror: (callback: (value: boolean) => void) => listen('pet:mirror', callback),
})
