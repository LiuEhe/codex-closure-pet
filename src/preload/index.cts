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
  onEnvironment: (cb: (value: import('../main/routine.js').EnvironmentView) => void) => listen('pet:environment', cb),
  onHint: (cb: (value: 'load' | 'lunch') => void) => listen('pet:hint', cb),
  lineShown: (id:string) => ipcRenderer.send('pet:line', id),
  onShop: (callback:(value:unknown)=>void) => listen('pet:shop',callback),
  onLevel: (callback:(title:string)=>void) => listen('pet:level',callback),
  onProfile: (callback: (value: unknown) => void) => listen('pet:profile', callback),
  touched: (gesture: 'tap' | 'stroke', id:string) => ipcRenderer.send('pet:touched',{gesture,id}),
  greeted: () => ipcRenderer.send('pet:greeted'),
  onAppearance: (callback: (settings: PetAppearance) => void) => listen('pet:appearance', callback),
  walk: () => ipcRenderer.invoke('pet:walk'),
  step: (id: number, progress: number) => ipcRenderer.send('pet:step', { id, progress }),
  onCancelMotion: (callback: () => void) => listen('pet:cancel-motion', callback),
  onTasks: (callback: (value: {count: number; approvals: number; since?: number}) => void) => listen('pet:tasks', callback),
  onTimer: (callback: (value: unknown) => void) => listen('pet:timer', callback),
  onNoticeSound: (callback: (happy: boolean) => void) => listen('pet:notice-sound', callback),
  onNotice: (callback: (value: unknown) => void) => listen('pet:notice', callback),
  acknowledge: (id: string, shown: boolean) => ipcRenderer.send('pet:notice-ack', { id, shown }),
  onAlert: (callback: (alerts: import('../codex/quota.js').QuotaNotice[]) => void) => listen('pet:alert', callback),
  onPanel: (callback: (open: boolean) => void) => listen('pet:panel', callback),
  hit: (value: boolean) => ipcRenderer.send('pet:hit', value),
  drag: (phase: 'start' | 'stroke' | 'move' | 'end' | 'cancel', anchor?: Point) => ipcRenderer.send('pet:drag', { phase, anchor }),
  openSettings: () => ipcRenderer.send('pet:open-settings'),
  fault: (kind: 'assets' | 'graphics') => ipcRenderer.send('pet:fault', kind),
  onView: (callback: (view: PetView) => void) => listen('pet:view', callback),
  onPointer: (callback: (value: { x: number; y: number } | null) => void) => listen('pet:pointer', callback),
  onMirror: (callback: (value: boolean) => void) => listen('pet:mirror', callback),
})
