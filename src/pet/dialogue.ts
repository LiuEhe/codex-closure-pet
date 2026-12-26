import { catalog, type Scene } from './dialogue-catalog.js'
export type { Scene } from './dialogue-catalog.js'

export const lines = Object.fromEntries(Object.entries(catalog).map(([scene, list]) =>
  [scene, list.map(line => line.text)])) as Record<Scene, string[]>

export function createLinePicker(random = Math.random) {
  const recent = new Map<Scene,string[]>()
  return (scene: Scene) => {
    const history = recent.get(scene) ?? []
    const candidates = catalog[scene].filter(line => !history.includes(line.id))
    const selected = candidates[Math.floor(random() * candidates.length)]
    history.push(selected.id)
    if (history.length > Math.min(12, catalog[scene].length - 1)) history.shift()
    recent.set(scene,history)
    return selected
  }
}

export function createPicker(random = Math.random) {
  const pick = createLinePicker(random)
  return (scene: Scene) => pick(scene).text
}

export const choose = createLinePicker()
export const say = (scene: Scene) => choose(scene).text

export function greeting(date: Date): Scene {
  const hour = date.getHours()
  return hour < 5 || hour >= 23 ? 'night' : hour < 8 ? 'dawn' : hour < 11 ? 'morning'
    : hour < 14 ? 'noon' : hour < 18 ? 'afternoon' : 'evening'
}

export function specialDay(date: Date): Scene | undefined {
  const key = (date.getMonth() + 1) * 100 + date.getDate()
  if (key === 1210) return 'birthday'
  if (key === 101) return 'newYear'
  if (key === 401) return 'april'
  if (key === 1224 || key === 1225) return 'winter'
}

export function clickScene(count: number, roll = Math.random()): Scene {
  if (count >= 10) return 'waive'
  if (count >= 5) return 'fine'
  if (count >= 2) return 'repeat'
  return roll < 0.03 ? 'rare' : roll < 0.18 ? 'shop' : 'tap'
}

export function workScene(activity: string, count: number, elapsed: number, roll = Math.random()): Scene {
  if (activity === 'WAITING_APPROVAL') return 'sign'
  if (count > 1 && roll < 0.6) return 'parallel'
  if (elapsed >= 600 && roll < 0.85) return 'long'
  return activity === 'WORKING' ? 'working' : activity === 'TALKING' ? 'talking' : 'thinking'
}
